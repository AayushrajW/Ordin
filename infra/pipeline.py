"""The golden thread, headless.

    upload -> validate -> version -> OCR -> extract -> sign -> hash -> anchor

Every stage is a `ProcessingJob` carrying the idempotency key from docs/adr/0004:

    key = SHA256(case_id || content_sha256 || operation || params_hash)

**The acceptance criterion is that running this twice on one upload yields exactly
one version, one extraction run, one field set, one anchor.** That is a property of
the database, not of this file: a UNIQUE constraint enforces it where a code path
merely intends it. The job's `idempotency_key` is UNIQUE, `ocr_text.version_id` is
UNIQUE, `extracted_field` is UNIQUE per (version, key, source), and
`anchor_record.version_id` is UNIQUE. This module's job is to *notice* the conflict
and skip rather than to be the thing preventing duplication.

Why the key is scoped to the case (ADR 0004): keyed on content alone, uploading a
document you already hold into your own sandbox case would report "already exists"
for a copy held in a case you cannot read - a cross-case existence oracle (threat
INS-06). `params_hash` covers stage parameters so a corrected redaction manifest
produces a new key rather than returning the flawed derivative.

Invariant 9 holds throughout: nothing here writes `status='verified'`. Extraction
produces drafts. The database refuses anything else (ck_verified_names_a_human).
"""
import asyncio
import hashlib
import json
import os
import tempfile
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

import sqlalchemy as sa

from domain.enums import JobStage, JobStatus, NotRead, WorkingCopy
from domain.subject import Subject
from domain.extraction import extract_fields, extract_statutory_references
from infra.authz import classification_policy
from infra.anchor import ANCHOR_ORIGINAL, LocalAnchorStore
from infra.blobstore import BlobStore, sha256_bytes
from infra.disclosure import UNMASKED_SQL, unmask_params
from infra.esign import SimulatedESignProvider
from infra.intake import (
    MAX_BYTES,
    RejectionCode,
    UploadRejected,
    sanitise_file_off_loop,
    sanitise_off_loop,
)
from infra.malware import MalwareScanner, NoOpMalwareScanner
from infra.media import HEAD_BYTES, MEDIA_KINDS, known_head, media_kind
from infra.progress import ProgressRecorder
from infra.textsource import TextSource, TextSourceUnavailable
from infra.vault import OriginalVault, VaultDamaged, lock_address, vault_beside

# How many times a stage may fail before the pipeline stops offering it.
#
# Bounded because the worker's ready set is ordered oldest-first and takes one row per
# tick: a document that fails on every attempt held the only slot and starved every
# upload behind it, indefinitely, while the heartbeat stayed green. Five attempts over
# five ten-second ticks is long enough to ride out a transient (a lock, a brief anchor
# outage) and short enough that a genuinely broken document stops blocking the queue
# within a minute. `worker/intake_queue.py` reads the same constant to exclude
# exhausted versions from the ready set - one number, two places, no drift.
MAX_STAGE_ATTEMPTS = 5

# The largest PDF a working copy is made of. `Settings.ordin_parse_max_bytes` is the
# same number and what a deployment changes; this is the default without one.
PARSE_MAX_BYTES = 50 * 1024 * 1024

PARSE_PREFIX = "ordin-parse-"


def stages_owed(working_copy: str) -> list[str]:
    """What a version must go through, given what there is of it to read.

    An original kept without a working copy owes a signature and its anchors and nothing
    else: an OCR stage that could never run would leave it unfinished for ever.
    """
    stages = [JobStage.SIGN, JobStage.ANCHOR]
    if working_copy != WorkingCopy.NONE:
        stages = [JobStage.OCR, JobStage.EXTRACT, *stages]
    if working_copy == WorkingCopy.PENDING:
        stages = [JobStage.WORKING_COPY, *stages]
    return [s.value for s in stages]


@dataclass(frozen=True)
class Original:
    """A file as it arrived, complete and hashed. `keep` puts it in the vault, and is
    called only once it is known that a version will refer to it."""

    sha256: str
    size: int
    kind: str
    sha3_512: str | None
    keep: Callable[[], object] = field(repr=False)


def idempotency_key(
    *,
    case_id: str,
    content_sha256: str,
    operation: str,
    params: dict | None = None,
    version_id: str | None = None,
) -> str:
    """docs/adr/0004. Case-scoped, so it cannot answer questions across a boundary.

    **`version_id` is part of the key, and leaving it out was a real bug.** Keyed on
    (case, content, operation) alone, two DIFFERENT versions of the same bytes in one
    case collide - and the second one is told every stage has already succeeded. That
    became reachable the moment disposal did: dispose a document, re-file the same file,
    and `_upsert_version` correctly creates a new version (the disposed one is not
    reused), which then skipped OCR, extraction, signing and **anchoring**, leaving a
    version that could never verify as anything but PENDING. A skipped anchor is the
    worst of the four, because the whole record rests on it.

    Idempotency is unaffected, which is the test worth keeping in mind: re-running the
    pipeline on the same upload resolves to the same version through `source_sha256`,
    so the same version_id, so the same key. It is a genuinely new version that now does
    its own work.

    Optional, so a caller that has no version yet - or a test about case scoping - keeps
    the old shape.
    """
    params_hash = hashlib.sha256(
        json.dumps(params or {}, sort_keys=True, separators=(",", ":")).encode("utf-8")
    ).hexdigest()
    material = f"{case_id}|{content_sha256}|{operation}|{params_hash}"
    if version_id is not None:
        material = f"{material}|{version_id}"
    return hashlib.sha256(material.encode("utf-8")).hexdigest()


@dataclass
class StageOutcome:
    stage: str
    status: str
    skipped: bool = False
    output_ref: str | None = None
    error_code: str | None = None


@dataclass
class PipelineResult:
    document_id: str
    version_id: str
    content_sha256: str
    stages: list[StageOutcome] = field(default_factory=list)
    # Set when the version was refused before any stage ran (an enumerated reason).
    refused: str | None = None

    @property
    def ok(self) -> bool:
        return self.refused is None and all(
            s.status != JobStatus.FAILED for s in self.stages
        )


def second_digest(data: bytes, *, enabled: bool) -> str | None:
    """SHA3-512 of the stored bytes, or None where the deployment has switched it off."""
    return hashlib.sha3_512(data).hexdigest() if enabled else None


class Pipeline:
    def __init__(
        self,
        blobs: BlobStore,
        text_source: TextSource,
        signer: SimulatedESignProvider,
        anchors: LocalAnchorStore | None = None,
        scanner: MalwareScanner | None = None,
        second_digest: bool = True,
        vault: OriginalVault | None = None,
        progress: ProgressRecorder | None = None,
        parse_max_bytes: int = PARSE_MAX_BYTES,
    ) -> None:
        self.second_digest = second_digest
        self.blobs = blobs
        # Where the file as it arrived is kept (ADR 0050). Beside the blobs unless told
        # otherwise, so no caller can file a version and forget its original.
        self.vault = vault or vault_beside(blobs)
        # The worker's, and only the worker's: recording progress also moves OCR off the
        # event loop, which is safe in a process that does nothing else with PyMuPDF.
        self.progress = progress
        self.parse_max_bytes = parse_max_bytes
        self.text_source = text_source
        self.signer = signer
        self.anchors = anchors or LocalAnchorStore()
        # Defaulted rather than required: every caller would otherwise have to pass the
        # same do-nothing object, and a parameter everyone fills in identically is one
        # somebody eventually forgets.
        self.scanner = scanner or NoOpMalwareScanner()

    # --- job bookkeeping ------------------------------------------------------

    async def _claim(
        self, conn, *, version_id, stage: str, key: str
    ) -> tuple[bool, str | None, bool]:
        """Claim a stage, or report that it already ran, or that it is exhausted.

        ON CONFLICT DO NOTHING on the unique key is what makes a concurrent second
        worker lose the race cleanly instead of duplicating the work. Returns
        (claimed, existing_output_ref, exhausted).

        **The third value exists because retrying for ever is not resilience.** A stage
        that fails on every attempt - a blob whose envelope will not open, a raster
        PyMuPDF crashes on - was retried without a cap, and because the ready set was
        ordered oldest-first with one row per tick, that one document occupied the only
        slot and nothing behind it was ever processed. The worker logged a healthy
        heartbeat throughout and the API kept answering 202 queued, so nothing said the
        pipeline had stopped.

        `attempts` is compared rather than a new status value, so no migration and no
        second source of truth: a job is exhausted when it has failed MAX_STAGE_ATTEMPTS
        times, and that is visible in the column the reliability invariant already
        requires.
        """
        inserted = (
            await conn.execute(
                sa.text(
                    "INSERT INTO processing_job "
                    "(id, document_version_id, stage, status, idempotency_key, attempts, started_at) "
                    "VALUES (:id, :v, :stage, 'running', :key, 1, clock_timestamp()) "
                    "ON CONFLICT (idempotency_key) DO NOTHING RETURNING id"
                ),
                {"id": uuid.uuid4(), "v": version_id, "stage": stage, "key": key},
            )
        ).scalar_one_or_none()
        if inserted is not None:
            return True, None, False

        existing = (
            await conn.execute(
                sa.text(
                    "SELECT status, output_ref, attempts FROM processing_job "
                    "WHERE idempotency_key = :key"
                ),
                {"key": key},
            )
        ).mappings().one()
        if existing["status"] == JobStatus.SUCCEEDED:
            return False, existing["output_ref"], False
        if existing["attempts"] >= MAX_STAGE_ATTEMPTS:
            # Out of attempts. Not claimed, and deliberately NOT reported as skipped:
            # a stage that never ran is not a stage that succeeded.
            return False, None, True
        # A previous attempt failed or died mid-flight. Retry it, counting the attempt
        # - "retry count" is one of the things the reliability invariant requires.
        await conn.execute(
            sa.text(
                "UPDATE processing_job SET status='running', attempts = attempts + 1, "
                "started_at = clock_timestamp(), error_code = NULL WHERE idempotency_key = :key"
            ),
            {"key": key},
        )
        return True, None, False

    async def _finish(self, conn, key: str, *, status: str, output_ref: str | None = None,
                      error_code: str | None = None, provider: str | None = None,
                      maturity: str | None = None) -> None:
        await conn.execute(
            sa.text(
                "UPDATE processing_job SET status=:s, finished_at=clock_timestamp(), "
                "output_ref=:o, error_code=:e, provider=:p, maturity=:m "
                "WHERE idempotency_key = :key"
            ),
            {"s": status, "o": output_ref, "e": error_code, "p": provider,
             "m": maturity, "key": key},
        )

    # --- the thread -----------------------------------------------------------

    async def ingest(
        self,
        conn,
        *,
        case_id: str,
        filename: str,
        data: bytes,
        doc_class: str = "other", level: int | None = None, uploader: Subject | None = None,
        adopt_existing: bool = True, original: Original | None = None,
    ) -> tuple[str, str, str, str, bool]:
        """Validate and version, without running a single stage.

        `original` is given when the bytes already came in through the vault's staging
        (a resumed upload); otherwise they are kept from `data`. Either way the file as it
        arrived is kept as well as the sanitised copy made here (ADR 0050).

        Split out from `run` so the api can accept an upload **without needing an OCR
        engine**. `docker/python.Dockerfile` states the reason plainly: the api target
        deliberately has no Tesseract, because an api that could run OCR invites
        somebody to call it synchronously on a request. Honouring that means the
        upload route ends here and the worker picks the version up.

        `uploader` limits which document of the same name this becomes a version of to
        those they can open. Without it, filing a guess at a name and getting an existing
        document's id back would say that a protected document is called that.

        Returns (document_id, version_id, content_sha256, source_sha256, created) -
        `created` is False when identical bytes already had a version in this case.
        """
        # Slice 4b: validate before version. The thread is upload -> validate ->
        # version, and this is the validate. Sanitising here rather than at the HTTP
        # boundary means **no caller can create a version from unsanitised bytes** -
        # not a route added later, not a fixture loader, not a test. `sanitise` raises
        # `UploadRejected` with an enumerated code; nothing is written when it does.
        #
        # What is stored, hashed, signed and anchored is the sanitised file. Anchoring
        # the digest of the upload would anchor something the system does not hold.
        #
        # Awaited in a worker PROCESS (`sanitise_off_loop`): typesetting a long Hindi
        # text file is seconds of CPU, and inline it held the api's whole event loop.
        # The guarantee above is unchanged - the helper returns what `sanitise`
        # returned or raises, falling back to in-process if the pool cannot start, and
        # never hands back the bytes it was given.
        #
        # Video and audio go no further than their first bytes: kept, never parsed.
        kind = media_kind(data[:HEAD_BYTES])
        if kind is None:
            intake = await sanitise_off_loop(data)
            kind = known_head(data[:HEAD_BYTES]) or "text"
            kind = "docx" if kind == "zip" else kind
        elif len(data) > MAX_BYTES:
            raise UploadRejected(RejectionCode.TOO_LARGE)
        original = original or Original(
            sha256=sha256_bytes(data), size=len(data), kind=kind,
            sha3_512=second_digest(data, enabled=True), keep=lambda: self.vault.put(data))
        if kind in MEDIA_KINDS:
            return await self.keep_original(
                conn, case_id=case_id, filename=filename, original=original, doc_class=doc_class,
                level=level, uploader=uploader, adopt_existing=adopt_existing)

        # The malware seam. `NoOpMalwareScanner` returns NOT_SCANNED and never CLEAN,
        # so nothing downstream can mistake a verdict for clearance - AR-12: "Ordin
        # proves the bytes are the bytes that arrived, an authenticity claim, never a
        # safety claim." Only INFECTED refuses, which this implementation cannot
        # produce; the call exists so the seam a real scanner slots into is on the real
        # path rather than in a docstring. Four documents described this as a declared
        # stub before it existed (infra/malware.py has the history).
        scan = self.scanner.scan(intake.data)
        if not scan.may_store:
            raise UploadRejected(RejectionCode.SANITISATION_FAILED)

        # **Identity is the digest of what arrived, not of what is stored** (ADR 0017,
        # migration 0008). Keying on the stored digest made the identity of an upload
        # depend on the sanitiser being byte-stable for the life of the process, and
        # PyMuPDF very nearly is: its output occasionally differs by a few bytes as
        # mupdf compacts object numbering. The symptom was the idempotency tests
        # failing intermittently in full runs and passing alone, in a different test
        # each time.
        document_id, version_id, created = await self._upsert_version(
            conn, case_id=case_id, filename=filename, data=intake.data,
            content_sha256=intake.sha256, source_sha256=intake.original_sha256,
            doc_class=doc_class, level=level, uploader=uploader, adopt_existing=adopt_existing,
            original=original,
        )
        return (
            str(document_id), str(version_id), intake.sha256, intake.original_sha256,
            created,
        )

    async def keep_original(
        self, conn, *, case_id: str, filename: str, original: Original, doc_class: str = "other",
        level: int | None = None, uploader: Subject | None = None, adopt_existing: bool = True,
    ) -> tuple[str, str, str, str, bool]:
        """File an original that is not read here: media, or more than an api should parse.

        A PDF within the worker's limit is left `pending`, for the worker to make a working
        copy of. Everything else is kept, signed and anchored, and says why it is not read.
        Nothing has scanned it for malware (there is no scanner, AR-12) and nothing has
        sanitised it: it leaves this system only as a download, never on a screen.
        """
        if original.kind in MEDIA_KINDS:
            reason = NotRead.AUDIO_VIDEO.value
        elif original.kind == "pdf" and original.size <= self.parse_max_bytes:
            reason = None
        else:
            reason = NotRead.OVER_PARSE_LIMIT.value
        document_id, version_id, created = await self._upsert_version(
            conn, case_id=case_id, filename=filename, data=None, content_sha256=original.sha256,
            source_sha256=original.sha256, doc_class=doc_class, level=level, uploader=uploader,
            adopt_existing=adopt_existing, original=original,
            working_copy=WorkingCopy.NONE if reason else WorkingCopy.PENDING, not_read_reason=reason)
        return str(document_id), str(version_id), original.sha256, original.sha256, created

    async def run(
        self, conn, *, case_id: str, actor_id: str, filename: str, data: bytes,
        at: datetime | None = None, doc_class: str = "other",
    ) -> PipelineResult:
        """Ingest and then process, in one call. The headless path and the tests."""
        at = at or datetime.now(timezone.utc)
        document_id, version_id, content_sha256, source_sha256, _created = await self.ingest(
            # Passed through rather than defaulted here: `run` and `ingest` must
            # classify identically, or a document filed through the headless path is
            # invisible to the completeness engine while the same file uploaded through
            # the API is counted.
            conn, case_id=case_id, filename=filename, data=data, doc_class=doc_class
        )
        return await self.process_version(
            conn, case_id=case_id, document_id=document_id, version_id=version_id,
            content_sha256=content_sha256, source_sha256=source_sha256,
            actor_id=actor_id, at=at,
        )

    async def process_version(
        self, conn, *, case_id: str, document_id: str, version_id: str,
        content_sha256: str, source_sha256: str, actor_id: str,
        at: datetime | None = None,
    ) -> PipelineResult:
        """Run the four stages against a version that already exists.

        Deliberately does **not** re-sanitise. Sanitising is deterministic but is not
        its own fixed point (ADR 0017), so a worker that re-ran it on stored bytes
        could produce a second version of a document it was only supposed to process.
        """
        at = at or datetime.now(timezone.utc)
        result = PipelineResult(
            document_id=str(document_id), version_id=str(version_id),
            content_sha256=content_sha256,
        )

        # **A redacted derivative is never processed** (ADR 0047). It is rasterised,
        # its text layer stripped and its regions burned in; OCR-ing it would mint a
        # second field set from redacted content and could re-surface partial text
        # beside a burned region. The worker's claim already excludes derivatives;
        # this is the same rule at the one door every caller goes through, so a
        # derivative handed here directly gets no job, no ocr_text and no field.
        row = await self._what_there_is(conn, version_id)
        if row.derived_from_version_id is not None:
            result.refused = "derivative_not_processed"
            return result

        if self.progress:
            starts = await self.progress.begin(str(version_id))
            if starts > MAX_STAGE_ATTEMPTS:
                # The worker has died on this one that many times. Its transaction died
                # with it, so no job row ever counted an attempt: without this it would be
                # claimed again for ever, and take the worker down every time.
                await self._stop_reading(conn, version_id, row.working_copy, case_id, source_sha256)
                row = await self._what_there_is(conn, version_id)

        runners = {
            JobStage.WORKING_COPY: self._stage_working_copy, JobStage.OCR: self._stage_ocr,
            JobStage.EXTRACT: self._stage_extract, JobStage.SIGN: self._stage_sign,
            JobStage.ANCHOR: self._stage_anchor,
        }
        left = [JobStage(s) for s in stages_owed(row.working_copy)]
        while left:
            stage = left.pop(0)
            runner = runners[stage]
            key = idempotency_key(
                case_id=str(case_id), content_sha256=source_sha256, operation=stage.value,
                version_id=str(version_id),
            )
            claimed, existing, exhausted = await self._claim(
                conn, version_id=version_id, stage=stage.value, key=key
            )
            if exhausted:
                # Give up loudly. Reporting this as skipped-and-succeeded is what let a
                # permanently failing document look processed while producing nothing.
                result.stages.append(
                    StageOutcome(stage.value, JobStatus.FAILED,
                                 error_code="attempts_exhausted")
                )
                break
            if not claimed:
                result.stages.append(
                    StageOutcome(stage.value, JobStatus.SUCCEEDED, skipped=True,
                                 output_ref=existing)
                )
                continue
            if self.progress:
                await self.progress.stage(str(version_id), stage.value)
            try:
                output_ref, provider, maturity = await runner(
                    conn, case_id=case_id, document_id=document_id, version_id=version_id,
                    actor_id=actor_id, content_sha256=content_sha256, at=at,
                )
            except TextSourceUnavailable:
                # A missing engine is a failed stage with a code, never a fallback.
                await self._finish(conn, key, status=JobStatus.FAILED,
                                   error_code="text_source_unavailable")
                result.stages.append(
                    StageOutcome(stage.value, JobStatus.FAILED,
                                 error_code="text_source_unavailable")
                )
                break
            except Exception as exc:  # noqa: BLE001
                # Enumerated code only. Persisting the exception text would carry
                # document content back out over the job-status route (threat CD-01).
                await self._finish(conn, key, status=JobStatus.FAILED,
                                   error_code=type(exc).__name__)
                result.stages.append(
                    StageOutcome(stage.value, JobStatus.FAILED, error_code=type(exc).__name__)
                )
                break

            await self._finish(conn, key, status=JobStatus.SUCCEEDED, output_ref=output_ref,
                               provider=provider, maturity=maturity)
            result.stages.append(StageOutcome(stage.value, JobStatus.SUCCEEDED,
                                              output_ref=output_ref))
            if stage is JobStage.WORKING_COPY:
                # There is now a copy with a digest of its own - or there will never be
                # one, and then nothing is left to read.
                row = await self._what_there_is(conn, version_id)
                result.content_sha256 = content_sha256 = row.sha256
                left = [JobStage(s) for s in stages_owed(row.working_copy)]
                if row.working_copy == WorkingCopy.READY:
                    # Stop here, so the caller commits: the copy is on disk and only this
                    # transaction names it. Reading it can kill the worker, and a rolled
                    # back row would leave a readable copy no disposal knows of. The next
                    # claim finds the version ready and reads it.
                    break

        if self.progress:
            await self.progress.end(str(version_id))
        return result

    @staticmethod
    async def _what_there_is(conn, version_id):
        return (await conn.execute(sa.text(
            "SELECT derived_from_version_id, working_copy, sha256 FROM document_version WHERE id = :v"),
            {"v": str(version_id)})).one()

    async def _stop_reading(self, conn, version_id, working_copy, case_id, source_sha256) -> None:
        if working_copy == WorkingCopy.PENDING:
            await self._not_read(conn, version_id, NotRead.READING_STOPPED.value)
            return
        key = idempotency_key(case_id=str(case_id), content_sha256=source_sha256,
                              operation=JobStage.OCR.value, version_id=str(version_id))
        await conn.execute(sa.text(
            "INSERT INTO processing_job (id, document_version_id, stage, status, idempotency_key, attempts, "
            "  error_code) VALUES (:id, :v, 'ocr', 'failed', :key, :n, 'reading_stopped') "
            "ON CONFLICT (idempotency_key) DO UPDATE SET attempts = :n, status = 'failed', "
            "  error_code = 'reading_stopped' WHERE processing_job.status <> 'succeeded'"),
            {"id": uuid.uuid4(), "v": version_id, "key": key, "n": MAX_STAGE_ATTEMPTS})

    @staticmethod
    async def _classify_if_unclassified(conn, document_id, doc_class: str) -> None:
        """A later upload may classify a document filed as `other`; it never
        RE-classifies. A document already declared an FIR is not silently turned into
        something else by whoever uploads next, because that would move a case's
        completeness without anybody deciding to."""
        if doc_class == "other":
            return
        await conn.execute(
            sa.text(
                "UPDATE document SET doc_class = :k "
                "WHERE id = :i AND doc_class = 'other'"
            ),
            {"k": doc_class, "i": document_id},
        )

    @staticmethod
    async def _raise_level(conn, document_id, level: int) -> None:
        """Filing again may protect a document more, never less. Lowering a level is a
        person's act with a written reason (`POST /documents/{id}/level`)."""
        await conn.execute(
            sa.text("UPDATE document SET level = :l WHERE id = :i AND level < :l"),
            {"l": level, "i": document_id},
        )

    async def _upsert_version(
        self, conn, *, case_id, filename, data, content_sha256, source_sha256=None,
        doc_class="other", level=None, uploader=None, adopt_existing=True,
        original: Original, working_copy=WorkingCopy.READY, not_read_reason=None,
    ):
        """Store the bytes and find-or-create the version.

        Found by the **source** digest — what arrived — falling back to the stored
        digest for rows written before migration 0008. Originals are never overwritten
        (reliability invariant); this either matches what is there or adds a new
        version number.

        **The lookup happens before the bytes are stored, and a disposed version is
        invisible to it.** Both halves of that sentence are load-bearing:

        `put` used to run first, unconditionally. Re-uploading a lawfully disposed
        document therefore wrote its bytes back to the same content address — the
        address is a digest of the plaintext, so it is the same file — and then matched
        the disposed row and returned it. The result was a document whose disposition
        record, `lifecycle_state` and `verify()` all said "lawfully disposed; bytes not
        retained" while the bytes sat in the store. `verify()` checks disposal *before*
        the bytes, correctly and by design (invariant 5), so nothing could ever notice.
        A system that exists to say truthfully what it holds was saying the opposite.

        Excluding disposed rows is the other half. Re-filing a document that was
        disposed in error is legitimate, and versions are append-only, so it becomes a
        **new** version rather than resurrecting the old record. A second re-upload then
        matches that new active version, so idempotency survives.
        """
        tags = (
            await conn.execute(
                # Shared lock, held to commit: tagging a case raises the documents it can
                # see, so a filing must either see the tag or be seen by the tagging.
                sa.text("SELECT offence_tags FROM case_record WHERE id = :c FOR SHARE"), {"c": case_id}
            )
        ).scalar_one_or_none()
        filed_level = classification_policy().resolve(doc_class, tags, level)
        # Held to commit: a disposal of the same content elsewhere must not delete bytes
        # this filing is about to rely on, nor two filings of one file both be the first.
        await lock_address(conn, original.sha256)

        existing = (
            await conn.execute(
                sa.text(
                    "SELECT dv.id, dv.document_id FROM document_version dv "
                    "JOIN document d ON d.id = dv.document_id "
                    "WHERE d.case_id = :c "
                    "  AND dv.lifecycle_state <> 'disposed' "
                    "  AND (dv.source_sha256 = :src "
                    "       OR (dv.source_sha256 IS NULL AND dv.sha256 = :h)) "
                    "LIMIT 1"
                ),
                {"c": case_id, "h": content_sha256, "src": source_sha256 or content_sha256},
            )
        ).mappings().one_or_none()
        if existing:
            # Deliberately no `put` here. The bytes for a version that already exists
            # are already stored, or they are gone and `verify()` must say so - and
            # silently restoring them on re-upload would erase the one signal that says
            # a document went missing.
            #
            # The classify-never-reclassify rule below applies to a repeat too. This
            # branch returned before it, so an FIR filed as `other` and filed again as
            # an FIR stayed `other` while the person was told "uploaded".
            # A filer who may not read the case (a laboratory, P7) does not change what the
            # case already holds: no class, no level, and nothing said about it.
            if adopt_existing:
                await self._classify_if_unclassified(conn, existing["document_id"], doc_class)
                await self._raise_level(conn, existing["document_id"], filed_level)
            return existing["document_id"], existing["id"], False

        await asyncio.to_thread(original.keep)
        # An upload resumed after its first completion died was kept back then, with no
        # version and no lock to protect it. Under the lock now, what is there will stay.
        if not await asyncio.to_thread(self.vault.exists, original.sha256):
            raise VaultDamaged("original gone before it was filed")
        if data is not None:
            if content_sha256 != original.sha256:
                await lock_address(conn, content_sha256)
            self.blobs.put(data)

        document_id = (
            await conn.execute(
                sa.text("SELECT d.id FROM document d WHERE d.case_id = :c AND d.title = :t "
                        + ("" if uploader is None else f"AND d.level <= :lvl AND {UNMASKED_SQL} ")
                        + "ORDER BY d.id LIMIT 1"),
                {"c": case_id, "t": filename, **(unmask_params(uploader) if uploader else {})},
            )
        ).scalar_one_or_none()
        if document_id is None:
            document_id = uuid.uuid4()
            await conn.execute(
                sa.text(
                    "INSERT INTO document (id, case_id, title, doc_class, level) "
                    "VALUES (:i,:c,:t,:k,:l)"
                ),
                {"i": document_id, "c": case_id, "t": filename, "k": doc_class,
                 "l": filed_level},
            )
        else:
            await self._classify_if_unclassified(conn, document_id, doc_class)
            await self._raise_level(conn, document_id, filed_level)

        # **Lock the document row before allocating.** `MAX(version_no) + 1` read
        # without a lock lets two writers in separate processes - an upload and a
        # redaction, or two uploads of the same filename - both read 2 and both
        # insert 3. `uq_document_version_no` correctly refuses the second, so the
        # record stays sound, but the loser gets an unhandled IntegrityError: a 500
        # with no enumerated detail, on the upload path, which is the first screen
        # of the demo. FOR UPDATE serialises the allocation per document.
        await conn.execute(
            sa.text("SELECT id FROM document WHERE id = :d FOR UPDATE"),
            {"d": document_id},
        )
        next_no = (
            await conn.execute(
                sa.text(
                    "SELECT COALESCE(MAX(version_no), 0) + 1 FROM document_version "
                    "WHERE document_id = :d"
                ),
                {"d": document_id},
            )
        ).scalar_one()
        version_id = uuid.uuid4()
        await conn.execute(
            sa.text(
                "INSERT INTO document_version "
                "(id, document_id, version_no, sha256, source_sha256, sha3_512, "
                " vault_sha256, original_size, original_kind, working_copy, not_read_reason) "
                "VALUES (:i,:d,:n,:h,:src,:h3,:src,:size,:kind,:wc,:why)"
            ),
            # SHA3-512 of the same stored bytes: a second, independent digest that
            # integrity checks alongside the anchored SHA-256 (slice 12, A1).
            {"i": version_id, "d": document_id, "n": next_no, "h": content_sha256,
             "src": source_sha256 or content_sha256,
             # With nothing to read, those bytes are the original's; while a working copy
             # is awaited there are none yet.
             "h3": (second_digest(data, enabled=self.second_digest) if data is not None
                    else original.sha3_512 if self.second_digest and working_copy == WorkingCopy.NONE else None),
             "size": original.size, "kind": original.kind, "wc": working_copy.value, "why": not_read_reason},
        )
        return document_id, version_id, True

    # --- stages ---------------------------------------------------------------

    async def _stage_working_copy(self, conn, *, version_id, **_):
        """Sanitise a large PDF from disk, in a process of its own (ADR 0050).

        The parser needs a file, so the plaintext is on the worker's own disk while this
        runs - never on the evidence volume - and is deleted when it ends.
        """
        row = (await conn.execute(sa.text(
            "SELECT vault_sha256, original_size FROM document_version WHERE id = :v"), {"v": version_id})).one()
        if row.original_size > self.parse_max_bytes:
            return await self._not_read(conn, version_id, NotRead.OVER_PARSE_LIMIT.value)
        with tempfile.TemporaryDirectory(prefix=PARSE_PREFIX) as tmp:
            source, target = Path(tmp) / "original", Path(tmp) / "working"
            await asyncio.to_thread(self.vault.write_to, row.vault_sha256, source)
            try:
                await sanitise_file_off_loop(str(source), str(target))
            except UploadRejected as refused:
                # It is evidence that arrived, so it is kept; it only cannot be read.
                return await self._not_read(conn, version_id, refused.code.value)
            source.unlink()
            if os.path.getsize(target) > self.parse_max_bytes:
                return await self._not_read(conn, version_id, NotRead.OVER_PARSE_LIMIT.value)
            data = target.read_bytes()
        if not self.scanner.scan(data).may_store:
            return await self._not_read(conn, version_id, RejectionCode.SANITISATION_FAILED.value)
        address = sha256_bytes(data)
        await lock_address(conn, address)
        self.blobs.put(data)
        await conn.execute(sa.text(
            "UPDATE document_version SET sha256 = :h, sha3_512 = :h3, working_copy = 'ready' "
            "WHERE id = :v AND working_copy = 'pending'"),
            {"h": address, "h3": second_digest(data, enabled=self.second_digest), "v": version_id})
        return f"working_copy:{version_id}", "pymupdf", "mvp"

    async def _not_read(self, conn, version_id, reason: str):
        """Settle that an original is kept and not read. It is then signed and anchored
        under its own digest like any other."""
        await conn.execute(sa.text(
            "UPDATE document_version SET working_copy = 'none', not_read_reason = :r "
            "WHERE id = :v AND working_copy = 'pending'"), {"r": reason, "v": version_id})
        return f"not_read:{reason}", "pymupdf", "mvp"

    async def _read_pages(self, version_id, data: bytes):
        if self.progress is None:
            return self.text_source.extract(data)
        loop = asyncio.get_running_loop()

        def on_page(done: int, total: int) -> None:
            asyncio.run_coroutine_threadsafe(
                self.progress.pages(str(version_id), done, total), loop).result(timeout=60)

        return await asyncio.to_thread(self.text_source.extract, data, on_page)

    async def _stage_ocr(self, conn, *, version_id, content_sha256, **_):
        data = self.blobs.get(content_sha256)
        if data is None:
            raise FileNotFoundError("blob missing")
        outcome = await self._read_pages(version_id, data)

        await conn.execute(
            sa.text(
                "INSERT INTO ocr_text (id, version_id, text, method, provider, model, "
                " maturity, mean_confidence, requires_manual_entry) "
                "VALUES (:i,:v,:t,:me,:p,:mo,:ma,:c,:r) "
                "ON CONFLICT (version_id) DO NOTHING"
            ),
            {"i": uuid.uuid4(), "v": version_id, "t": outcome.text, "me": outcome.method,
             "p": outcome.provider, "mo": outcome.model, "ma": outcome.maturity,
             "c": outcome.mean_confidence, "r": outcome.requires_manual_entry},
        )
        already = (
            await conn.execute(
                sa.text("SELECT count(*) FROM ocr_word WHERE version_id = :v"),
                {"v": version_id},
            )
        ).scalar_one()
        if not already:
            for w in outcome.words:
                await conn.execute(
                    sa.text(
                        "INSERT INTO ocr_word (version_id, page_no, char_start, char_end, "
                        " x0, y0, x1, y1, confidence) "
                        "VALUES (:v,:pg,:cs,:ce,:x0,:y0,:x1,:y1,:cf)"
                    ),
                    {"v": version_id, "pg": w.page_no, "cs": w.char_start, "ce": w.char_end,
                     "x0": w.x0, "y0": w.y0, "x1": w.x1, "y1": w.y1, "cf": w.confidence},
                )
        return f"ocr_text:{version_id}", outcome.provider, outcome.maturity

    async def _stage_extract(self, conn, *, version_id, case_id, **_):
        row = (
            await conn.execute(
                sa.text("SELECT text, requires_manual_entry FROM ocr_text WHERE version_id = :v"),
                {"v": version_id},
            )
        ).mappings().one_or_none()
        if row is None:
            raise LookupError("no ocr text")
        if row["requires_manual_entry"]:
            # Deliberately extracts nothing. Low-confidence OCR routed to a human is
            # not a page to run patterns over and call draft evidence.
            return f"manual_entry_required:{version_id}", "ordin.regex", "mvp"

        count = 0
        # Labelled fields, then statutory references. Both land in the same table, with
        # the same draft status and the same human commit, because a detected citation
        # is exactly as provisional as a detected name: a pattern matched, and nobody
        # has agreed with it yet (invariant 9).
        for found in [*extract_fields(row["text"]), *extract_statutory_references(row["text"])]:
            await conn.execute(
                sa.text(
                    "INSERT INTO extracted_field "
                    "(id, version_id, case_id, field_key, value, source, source_span_start, "
                    " source_span_end, confidence, provider, model, status) "
                    "VALUES (:i,:v,:c,:k,:val,'regex',:s,:e,:cf,'ordin.regex',:m,'draft') "
                    "ON CONFLICT (version_id, field_key, source) DO NOTHING"
                ),
                {"i": uuid.uuid4(), "v": version_id, "c": case_id, "k": found.field_key,
                 "val": found.value, "s": found.span_start, "e": found.span_end,
                 "cf": found.confidence, "m": found.extractor_version},
            )
            count += 1
        return f"extracted_field:{count}", "ordin.regex", "mvp"

    async def _stage_sign(self, conn, *, case_id, document_id, version_id, actor_id,
                          content_sha256, at):
        sha3 = (
            await conn.execute(
                sa.text("SELECT sha3_512 FROM document_version WHERE id = :v"), {"v": version_id}
            )
        ).scalar_one_or_none()
        signature = self.signer.sign(
            case_id=case_id, document_id=document_id, version_id=version_id,
            content_sha256=content_sha256, actor_id=actor_id, at=at, content_sha3_512=sha3,
        )
        # **Persisted, because it used to be discarded.** The stage returned
        # `signature:{value[:16]}` as the job's output_ref and stored nothing else, so
        # the record said a document was signed while holding nothing that could
        # demonstrate it - `verify` needs the full value and the whole `bound_to`
        # structure, and neither survived. Migration 0015 has the reasoning.
        #
        # ON CONFLICT DO NOTHING on the unique version_id: a retried stage must not mint
        # a second signature, the same rule the anchor and the version already follow.
        signature_id = uuid.uuid4()
        await conn.execute(
            sa.text(
                "INSERT INTO version_signature "
                "(id, version_id, value, algorithm, provider, maturity, "
                " case_id, document_id, content_sha256, actor_id, signed_at, "
                " content_sha3_512, key_id) "
                "VALUES (:i, :v, :val, :alg, :prov, :mat, :c, :d, :h, :a, :ts, :h3, :k) "
                "ON CONFLICT (version_id) DO NOTHING"
            ),
            {
                "i": signature_id, "v": version_id, "val": signature.value,
                "alg": signature.algorithm, "prov": signature.provider,
                "mat": signature.maturity,
                "c": signature.bound_to["case_id"],
                "d": signature.bound_to["document_id"],
                "h": signature.bound_to["content_sha256"],
                "a": signature.bound_to["actor_id"],
                "ts": signature.bound_to["signed_at"],
                "h3": signature.bound_to.get("content_sha3_512"),
                "k": signature.bound_to.get("key_id"),
            },
        )
        return str(signature_id), signature.provider, signature.maturity

    async def _stage_anchor(self, conn, *, case_id, document_id, version_id, actor_id,
                            content_sha256, at):
        """Separately retryable, and an outage here never corrupts case state.

        It is the last stage for that reason: everything before it is already durable,
        so a case whose anchor is pending is valid (and verify() reports PENDING).
        """
        row_hash = await self.anchors.anchor(
            conn, case_id=case_id, document_id=document_id, version_id=version_id,
            content_sha256=content_sha256, actor_id=actor_id, at=at,
        )
        # The file as it arrived has an anchor of its own (ADR 0050), in the same
        # transaction: the seven fields of invariant 4, told apart by `action`.
        original = (await conn.execute(sa.text(
            "SELECT vault_sha256 FROM document_version WHERE id = :v"), {"v": version_id})).scalar_one_or_none()
        if original:
            await self.anchors.anchor(
                conn, case_id=case_id, document_id=document_id, version_id=version_id,
                content_sha256=original, actor_id=actor_id, at=at, action=ANCHOR_ORIGINAL)
        return f"anchor:{row_hash[:16]}", "LocalAnchorStore", "mvp"
