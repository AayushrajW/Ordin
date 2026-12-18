"""The OCR fine-tuning set: line crops of what officers confirmed (ADR 0046).

A field a named person verified has a span into the OCR text, the span has word boxes,
and the boxes have pixels. Cropping them gives the two things Tesseract's training tools
read - a line image and its true text. Where the officer corrected a misreading, the
correction is the truth, and that is exactly the line the stock model got wrong.

**What may become a sample** is decided inside the selection query (invariant 1):
  - document level L0 or L1; the case and the version `normal`, never sealed; the
    version not disposed, and an original, never a redacted derivative;
  - a field verified by a person (invariant 9: a draft is not ground truth);
  - **a field that names no one**: references, dates and statutory references only
    (`TRAINABLE_KEYS`). Names, phone numbers and addresses never leave the blob store
    for this, whatever their document's level.

**What stays a sample** is re-decided on every worker tick (`reconcile`): a sample whose
document was since raised, sealed or disposed, or whose value an officer has since
corrected, is deleted and stamped. Eligibility is not a one-time check.

**At rest** the crop and its text are sealed with the master key (`infra/crypto`, the
same envelope as the blob store) whenever one is configured, which every compose
deployment requires. The trainer opens them only into memory (a tmpfs).

Rows record which field went in and the file stem - never the text and no hash of it.
Logs carry counts and error types only (invariant 12). Maturity `mvp`.
"""
from __future__ import annotations

import difflib
import logging
import shutil
import uuid
from datetime import datetime, timezone
from pathlib import Path

import sqlalchemy as sa

from domain.enums import AuditAction
from infra.audit_log import append_audit

log = logging.getLogger("ordin.ocr_training")

maturity = "mvp"
production_adapter = "a managed training job on the department's own hardware"

MAX_LEVEL_FOR_TRAINING = 1
CROP_DPI = 300
# A crop is one line: boxes whose vertical centres differ by more than this share of the
# tallest box are on different lines, and a two-line crop teaches a line that never existed.
SAME_LINE = 0.6
MAX_PER_BUILD = 5000
# Fields that identify nobody. Never *_name, *_phone or *_address (ADR 0046).
TRAINABLE_KEYS = ("case_reference", "date_of_incident", "date_of_report", "date_of_filing")
TRAINABLE_PREFIX = "statutory_reference_"
# A correction is taken as the truth for the machine's span only if it is plausibly the
# same text misread. A value typed for a different line would label pixels it is not on.
MIN_CORRECTION_SIMILARITY = 0.6
SEALED_SUFFIX = ".sealed"

# The current truth for every trainable field, with every eligibility rule. Used both to
# select new samples and to find held ones that no longer qualify.
_CURRENT = """
    WITH truth AS (
      SELECT r.version_id, r.field_key, r.value AS machine_value,
             r.source_span_start AS span_start, r.source_span_end AS span_end,
             COALESCE(h.id, r.id) AS field_id,
             COALESCE(h.value, r.value) AS value,
             COALESCE(h.verified_at, r.verified_at) AS verified_at
        FROM extracted_field r
        LEFT JOIN extracted_field h
               ON h.version_id = r.version_id AND h.field_key = r.field_key
              AND h.source = 'human' AND h.status = 'verified'
       WHERE r.source <> 'human'
         AND r.source_span_start IS NOT NULL AND r.source_span_end IS NOT NULL
         AND (h.id IS NOT NULL OR r.status = 'verified')
         AND (r.field_key = ANY(CAST(:keys AS text[])) OR r.field_key LIKE :prefix)
    )
    SELECT t.field_id, t.verified_at, t.value, t.machine_value, t.span_start, t.span_end,
           t.version_id, v.sha256
      FROM truth t
      JOIN document_version v ON v.id = t.version_id
      JOIN document d ON d.id = v.document_id
      JOIN case_record c ON c.id = d.case_id
     WHERE d.level <= :max_level
       AND c.access_class = 'normal'
       AND v.access_class = 'normal'
       AND v.lifecycle_state <> 'disposed'
       AND v.derived_from_version_id IS NULL
       AND t.verified_at IS NOT NULL
"""

ELIGIBLE = sa.text(
    _CURRENT
    + """
       AND NOT EXISTS (SELECT 1 FROM ocr_training_sample s
                        WHERE s.field_id = t.field_id AND s.verified_at = t.verified_at
                          AND s.purged_at IS NULL)
     ORDER BY t.verified_at, t.field_id
     LIMIT :cap
    """
)

# Held samples that are no longer the current, eligible truth for their field.
STALE = sa.text(
    "SELECT s.id, s.file_stem FROM ocr_training_sample s WHERE s.purged_at IS NULL "
    "AND NOT EXISTS (SELECT 1 FROM (" + _CURRENT + ") cur "
    "                WHERE cur.field_id = s.field_id AND cur.verified_at = s.verified_at)"
)


def selection_params(cap: int = MAX_PER_BUILD) -> dict:
    return {"max_level": MAX_LEVEL_FOR_TRAINING, "cap": cap, "keys": list(TRAINABLE_KEYS),
            "prefix": TRAINABLE_PREFIX.replace("_", r"\_") + "%"}


def set_root(base: Path | str) -> Path:
    return Path(base) / "ocr-training"


def training_root(base: Path | str) -> Path:
    return set_root(base) / "ground-truth"


def plausible_correction(machine: str, truth: str) -> bool:
    """Whether a typed value can be the truth for the pixels the machine value came from."""
    if machine == truth:
        return True
    a, b = machine.strip().casefold(), truth.strip().casefold()
    if not a or not b:
        return False
    return difflib.SequenceMatcher(None, a, b).ratio() >= MIN_CORRECTION_SIMILARITY


def line_boxes(words: list[dict], start: int, end: int) -> tuple[int, tuple[float, float, float, float]] | None:
    """The page and the one rectangle covering a span's words, or None if it is not one line."""
    hit = [w for w in words if w["char_start"] < end and w["char_end"] > start]
    if not hit or len({w["page_no"] for w in hit}) != 1:
        return None
    tallest = max(w["y1"] - w["y0"] for w in hit) or 1.0
    centres = [(w["y0"] + w["y1"]) / 2 for w in hit]
    if max(centres) - min(centres) > SAME_LINE * tallest:
        return None
    pad = 0.15 * tallest
    return hit[0]["page_no"], (min(w["x0"] for w in hit) - pad, min(w["y0"] for w in hit) - pad,
                               max(w["x1"] for w in hit) + pad, max(w["y1"] for w in hit) + pad)


def crop_png(pdf_bytes: bytes, page_no: int, rect: tuple[float, float, float, float]) -> bytes:
    """The rectangle, in PDF points (the unit `ocr_word` is stored in), at CROP_DPI in grey."""
    import fitz

    with fitz.open(stream=pdf_bytes, filetype="pdf") as doc:
        page = doc[page_no]
        clip = fitz.Rect(*rect) & page.rect
        if clip.is_empty:
            raise ValueError("empty crop")
        return page.get_pixmap(clip=clip, dpi=CROP_DPI, colorspace=fitz.csGRAY).tobytes("png")


def _write(path: Path, data: bytes, master) -> Path:
    """Sealed with the master key when there is one; the name says which."""
    if master is not None:
        from infra.crypto import seal

        path = path.with_name(path.name + SEALED_SUFFIX)
        data = seal(data, master)
    path.write_bytes(data)
    try:
        path.chmod(0o600)
    except OSError:  # pragma: no cover - not every filesystem has modes
        pass
    return path


def _remove_stem(root: Path, stem: str) -> None:
    for name in (f"{stem}.png", f"{stem}.gt.txt"):
        for candidate in (root / name, root / (name + SEALED_SUFFIX)):
            candidate.unlink(missing_ok=True)


def _clear(root: Path) -> None:
    """Empty a directory without removing it: in compose it is a volume's mount point,
    and removing the mount point itself fails (EBUSY)."""
    if not root.exists():
        return
    for child in root.iterdir():
        if child.is_dir() and not child.is_symlink():
            shutil.rmtree(child)
        else:
            child.unlink()


def write_manifest(root: Path, stems: list[str]) -> None:
    """The stems held, for the trainer: it trains on these and nothing else on disk."""
    root.mkdir(parents=True, exist_ok=True)
    (root / "held.txt").write_text("".join(f"{s}\n" for s in sorted(stems)), encoding="utf-8")


async def request(conn, *, kind: str, requested_by: str, policy_id: str, at: datetime) -> str:
    """Queue a build or a purge. The caller has already been authorised."""
    build_id = str(uuid.uuid4())
    await conn.execute(
        sa.text("INSERT INTO ocr_training_build (id, kind, requested_by, requested_at, policy_id) "
                "VALUES (:i, :k, :u, :t, :p)"),
        {"i": build_id, "k": kind, "u": requested_by, "t": at, "p": policy_id},
    )
    await append_audit(conn, case_id="-", actor_id=requested_by, action=AuditAction.OCR_TRAINING_REQUESTED,
                       object_type="ocr_training_build", object_id=build_id, at=at)
    return build_id


async def summary(conn) -> dict:
    """Counts only. There is no route that returns a crop or its text."""
    held = (await conn.execute(sa.text(
        "SELECT count(*) FROM ocr_training_sample WHERE purged_at IS NULL"))).scalar_one()
    builds = (await conn.execute(sa.text(
        "SELECT id, kind, status, requested_at, finished_at, samples_added, skipped "
        "FROM ocr_training_build ORDER BY requested_at DESC LIMIT 10"))).mappings().all()
    return {"samples_held": int(held), "builds": [dict(b) for b in builds]}


async def reconcile(conn, base: Path | str, *, at: datetime | None = None) -> int:
    """Retire every held sample that no longer qualifies; rewrite the manifest. Returns how many.

    Run before each build and on every worker tick, so a document raised, sealed or
    disposed - or a value corrected again - leaves the set within one tick."""
    stale = (await conn.execute(STALE, selection_params())).mappings().all()
    root = training_root(base)
    if stale:
        await conn.execute(sa.text(
            "UPDATE ocr_training_sample SET purged_at = :t WHERE id = ANY(CAST(:ids AS uuid[]))"),
            {"t": at or datetime.now(timezone.utc), "ids": [str(s["id"]) for s in stale]})
        for s in stale:
            _remove_stem(root, s["file_stem"])
        log.info("ocr training samples retired", extra={"count": len(stale)})
    held = (await conn.execute(sa.text(
        "SELECT file_stem FROM ocr_training_sample WHERE purged_at IS NULL"))).scalars().all()
    if held or root.exists():
        write_manifest(root, list(held))
    return len(stale)


async def process_pending(conn, blobs, base: Path | str, *, actor_id: str) -> int:
    """Run the oldest pending request, if any. Returns 1 if one ran, else 0.

    The work runs in a savepoint: a failure rolls back every sample row it wrote and
    deletes every file it wrote, and the request is then marked failed in a clean
    transaction - never left pending, never half-built."""
    row = (await conn.execute(sa.text(
        "SELECT id, kind FROM ocr_training_build WHERE status = 'pending' "
        "ORDER BY requested_at LIMIT 1 FOR UPDATE SKIP LOCKED"))).mappings().first()
    if row is None:
        return 0
    build_id, kind = str(row["id"]), row["kind"]
    now = datetime.now(timezone.utc)
    written: list[str] = []
    savepoint = await conn.begin_nested()
    try:
        if kind == "purge":
            added, skipped = 0, await _purge(conn, base, at=now)
            action = AuditAction.OCR_TRAINING_PURGED
        else:
            await reconcile(conn, base, at=now)
            added, skipped = await _build(conn, blobs, base, build_id, written)
            action = AuditAction.OCR_TRAINING_BUILT
        await savepoint.commit()
    except Exception as exc:  # noqa: BLE001
        await savepoint.rollback()
        for stem in written:
            _remove_stem(training_root(base), stem)
        # Type only: a parser error can carry a fragment of the document (invariant 12).
        await conn.execute(sa.text(
            "UPDATE ocr_training_build SET status = 'failed', finished_at = :t, error_type = :e "
            "WHERE id = :i"), {"t": now, "e": type(exc).__name__, "i": build_id})
        log.warning("ocr training request failed", extra={"kind": kind, "error_type": type(exc).__name__})
        return 1
    await conn.execute(sa.text(
        "UPDATE ocr_training_build SET status = 'done', finished_at = :t, samples_added = :a, "
        "skipped = :s WHERE id = :i"), {"t": now, "a": added, "s": skipped, "i": build_id})
    await append_audit(conn, case_id="-", actor_id=actor_id, action=action,
                       object_type="ocr_training_build", object_id=build_id, at=now)
    log.info("ocr training request done", extra={"kind": kind, "added": added, "skipped": skipped})
    return 1


async def _build(conn, blobs, base, build_id: str, written: list[str]) -> tuple[int, int]:
    root = training_root(base)
    root.mkdir(parents=True, exist_ok=True)
    master = getattr(blobs, "master", None)
    rows = (await conn.execute(ELIGIBLE, selection_params())).mappings().all()
    added = skipped = 0
    pages: dict[str, list[dict]] = {}
    for r in rows:
        version_id = str(r["version_id"])
        value = (r["value"] or "").strip()
        if not value or "\n" in value or not plausible_correction(r["machine_value"] or "", value):
            skipped += 1
            continue
        if version_id not in pages:
            pages[version_id] = [dict(w) for w in (await conn.execute(sa.text(
                "SELECT page_no, char_start, char_end, x0, y0, x1, y1 FROM ocr_word "
                "WHERE version_id = :v ORDER BY char_start"), {"v": version_id})).mappings().all()]
        placed = line_boxes(pages[version_id], r["span_start"], r["span_end"])
        if not placed:
            skipped += 1
            continue
        try:
            data = blobs.get(r["sha256"])
            png = crop_png(data, *placed) if data is not None else None
        except Exception:  # noqa: BLE001 - one unreadable page skips one sample
            png = None
        if png is None:
            skipped += 1
            continue
        stem = uuid.uuid4().hex
        inserted = (await conn.execute(sa.text(
            "INSERT INTO ocr_training_sample (id, build_id, field_id, verified_at, version_id, file_stem) "
            "VALUES (:i, :b, :f, :t, :v, :s) "
            "ON CONFLICT (field_id, verified_at) WHERE purged_at IS NULL DO NOTHING RETURNING id"),
            {"i": str(uuid.uuid4()), "b": build_id, "f": str(r["field_id"]), "t": r["verified_at"],
             "v": version_id, "s": stem})).scalar_one_or_none()
        if inserted is None:
            skipped += 1  # another worker took it first
            continue
        written.append(stem)
        _write(root / f"{stem}.png", png, master)
        _write(root / f"{stem}.gt.txt", (value + "\n").encode("utf-8"), master)
        added += 1
    held = (await conn.execute(sa.text(
        "SELECT file_stem FROM ocr_training_sample WHERE purged_at IS NULL"))).scalars().all()
    write_manifest(root, list(held))
    return added, skipped


async def _purge(conn, base, *, at: datetime) -> int:
    """Delete every file of the set - and any model trained from it, which sits at the level
    of its data (ADR 0046) - and stamp its rows. Returns how many samples were purged."""
    held = (await conn.execute(sa.text(
        "UPDATE ocr_training_sample SET purged_at = :t WHERE purged_at IS NULL RETURNING id"),
        {"t": at})).all()
    _clear(set_root(base))
    return len(held)
