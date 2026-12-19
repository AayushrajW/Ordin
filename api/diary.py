"""The case diary: written, submitted, locked, and after that only corrected (slice 14, P5).

  draft      its author edits it; read by those who write or lock the diary, nobody else
  submitted  waiting for the station house officer, who locks it or returns it
  locked     final. A correction is a further version with its reason, and the text it
             corrects stays readable beside it

Locking typesets the entry and files it as a `case_diary` document, so it is signed,
anchored and verified by the thread every other document goes through. A trigger in
migration 0023 refuses any change to a locked row, whoever asks.

Case diary: BNSS 2023 s.192 / CrPC 1973 s.172 (builder-supplied, unverified).
"""
from __future__ import annotations

import hashlib
import logging
import uuid
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone

import sqlalchemy as sa
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from api.deps import policy as get_policy
from api.deps import require_capability, require_subject
from api.postings import NOT_FOUND, _open_case
from api.written import no_full_aadhaar
from domain.capabilities import PROTECTED_LEVEL
from domain.enums import AuditAction
from domain.policy import Policy
from domain.subject import Subject
from infra.audit_log import append_audit
from infra.authz import capability_policy, classification_policy
from infra.notices import notify

log = logging.getLogger("ordin.api.diary")
router = APIRouter(tags=["case diary"])

MAX_BODY = 20_000
# Short of what the page it is locked onto can hold (intake's 200 pages).
MAX_LINES = 2_000
INDIA = timezone(timedelta(hours=5, minutes=30))


def _text(value: str, *, least: int, what: str) -> str:
    """Typed text, kept as typed: only invisible control characters are refused."""
    value = value.replace("\r\n", "\n").replace("\r", "\n").strip()
    if len(value) < least:
        raise ValueError(f"write {what}, at least {least} characters")
    if any(ord(c) < 32 and c not in "\n\t" for c in value):
        raise ValueError("not text")
    if value.count("\n") >= MAX_LINES:
        raise ValueError(f"no more than {MAX_LINES} lines")
    return no_full_aadhaar(value)


class EntryIn(BaseModel):
    entry_date: date
    body: str = Field(max_length=MAX_BODY)

    @field_validator("body")
    @classmethod
    def _written(cls, value: str) -> str:
        return _text(value, least=1, what="the entry")

    @field_validator("entry_date")
    @classmethod
    def _not_ahead(cls, value: date) -> date:
        if value > datetime.now(INDIA).date():
            raise ValueError("an entry is not dated ahead")
        return value


class CorrectionIn(EntryIn):
    reason: str = Field(max_length=500)

    @field_validator("reason")
    @classmethod
    def _why(cls, value: str) -> str:
        return _text(value, least=10, what="why it is corrected")


class ReturnIn(BaseModel):
    remark: str = Field(max_length=500)

    @field_validator("remark")
    @classmethod
    def _what(cls, value: str) -> str:
        return _text(value, least=5, what="what needs changing")


async def diary_level(conn, case_id: str) -> int:
    """The diary's floor for this case, or higher if any locked entry's document was
    raised by hand: the same text must not be masked in one place and open in the other."""
    tags, raised = (await conn.execute(sa.text(
        "SELECT c.offence_tags, (SELECT max(d.level) FROM diary_version v "
        "  JOIN document_version dv ON dv.id = v.document_version_id JOIN document d ON d.id = dv.document_id "
        "  WHERE d.case_id = c.id) FROM case_record c WHERE c.id = :c"), {"c": case_id})).one()
    return max(classification_policy().floor("case_diary", tags), raised or 0)


@dataclass(frozen=True)
class Access:
    level: int
    # The post reads this level at all.
    reads: bool
    # It does, and the case protects an identity this person has not opened.
    masked: bool
    unmasked_until: datetime | None
    # Drafts are for the people who write and lock the diary, not everyone who reads it.
    works: bool

    @property
    def open(self) -> bool:
        return self.reads and not self.masked


async def _access(conn, subject: Subject, case_id: str) -> Access:
    level = await diary_level(conn, case_id)
    reads, until = subject.max_level >= level, None
    if reads and level >= PROTECTED_LEVEL and subject.can("identity.unmask"):
        until = (await conn.execute(sa.text(
            "SELECT max(expires_at) FROM identity_unmask WHERE case_id = :c AND document_id IS NULL "
            "AND actor_id = :u AND post_id = :p AND expires_at > now()"),
            {"c": case_id, "u": subject.user_id, "p": subject.post_id})).scalar_one()
    return Access(level=level, reads=reads,
                  masked=reads and level >= PROTECTED_LEVEL and until is None, unmasked_until=until,
                  works=subject.can("diary.write") or subject.can("diary.lock"))


def _require_open(access: Access) -> None:
    if not access.reads:
        raise NOT_FOUND
    if access.masked:
        raise HTTPException(status_code=403, detail="identity_masked")


def _is_mine(subject: Subject, v) -> bool:
    """The author, while they hold the post they wrote it in - or, once they have left
    it, whoever holds that post now. Work in progress goes with the posting."""
    return str(v["post_id"]) == subject.post_id and (
        str(v["author_id"]) == subject.user_id or not v["author_holds_post"])


def _reveals(subject: Subject, v, access: Access) -> bool:
    """May they see the text of a draft that is theirs, without the diary being open?

    Yes when they typed it. Where the diary protects an identity, not when it came with
    the post, and not for a correction: that begins as a copy of the locked text, which
    would then outlast the window somebody opened it for.
    """
    return access.level < PROTECTED_LEVEL or access.open or (
        str(v["author_id"]) == subject.user_id and v["version_no"] == 1)


VERSION = (
    "SELECT v.*, e.case_id, e.entry_no, a.display_name AS author, p.title AS author_post, "
    "       l.display_name AS locker, "
    "       coalesce(a.post_id = v.post_id AND a.is_active, false) AS author_holds_post, dv.document_id "
    "FROM diary_version v JOIN diary_entry e ON e.id = v.entry_id "
    "JOIN app_user a ON a.id = v.author_id JOIN post p ON p.id = v.post_id "
    "LEFT JOIN app_user l ON l.id = v.locked_by "
    "LEFT JOIN document_version dv ON dv.id = v.document_version_id "
)


async def _load(conn, policy: Policy, subject: Subject, version_id: uuid.UUID):
    """A version of a diary in a case this subject opens, held for the transaction; or 404.

    The row lock is what makes two people's submit, return, lock and correct happen one
    after the other instead of both succeeding.
    """
    row = (await conn.execute(sa.text(VERSION + "WHERE v.id = :v FOR UPDATE OF v"),
                              {"v": str(version_id)})).mappings().one_or_none()
    if row is None:
        raise NOT_FOUND
    await _open_case(conn, policy, subject, str(row["case_id"]))
    return row


async def _audit(conn, subject: Subject, action: AuditAction, case_id, version_id) -> None:
    await append_audit(conn, case_id=str(case_id), actor_id=subject.user_id, action=action,
                       object_type="diary_version", object_id=str(version_id))


def _digest(body: str) -> str:
    return hashlib.sha256(body.encode("utf-8")).hexdigest()


# --- reading ------------------------------------------------------------------------


@router.get("/cases/{case_id}/diary")
async def read_diary(
    case_id: str, request: Request,
    subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy),
):
    """The diary as this person may see it.

    A post that does not read the diary's level - a writer's - gets its own unfinished
    entries and nothing else, not even a number: how many entries a confidential diary
    holds is itself something it would be telling.
    """
    async with request.app.state.engine.connect() as conn:
        await _open_case(conn, policy, subject, case_id)
        await conn.commit()
        access = await _access(conn, subject, case_id)
        rows = (await conn.execute(sa.text(
            VERSION + "WHERE e.case_id = :c ORDER BY e.entry_no DESC, v.version_no DESC"),
            {"c": case_id})).mappings().all()

    entries: dict[str, dict] = {}
    for v in rows:
        mine = v["state"] == "draft" and subject.can("diary.write") and _is_mine(subject, v)
        if mine and not _reveals(subject, v, access):
            # Theirs to finish once the diary is open. Until then it is listed like any other.
            mine = False
            if not access.reads:
                continue
        if not (mine or (access.reads and (v["state"] != "draft" or access.works))):
            continue
        shown = mine or access.open
        entry = entries.setdefault(str(v["entry_id"]), {
            "entry_id": str(v["entry_id"]),
            "entry_no": v["entry_no"] if access.reads else None, "versions": []})
        entry["versions"].append({
            "version_id": str(v["id"]), "version_no": v["version_no"], "state": v["state"],
            "entry_date": v["entry_date"].isoformat(),
            "body": v["body"] if shown else None,
            "reason": v["reason"] if shown else None,
            "return_remark": v["return_remark"] if shown else None,
            "author": v["author"], "author_post": v["author_post"],
            "submitted_at": v["submitted_at"].isoformat() if v["submitted_at"] else None,
            "locked_at": v["locked_at"].isoformat() if v["locked_at"] else None,
            "locked_by": v["locker"],
            # A state, never a tick (invariant 5): does the text still hash to what was locked?
            "integrity": None if v["state"] != "locked"
            else "VERIFIED" if _digest(v["body"]) == v["body_sha256"] else "MISMATCH",
            "document_id": str(v["document_id"]) if v["document_id"] and access.reads else None,
            "editable": mine,
        })
    return {
        "level": access.level, "reads": access.reads, "masked": access.masked,
        "may_unmask": access.masked and subject.can("identity.unmask"),
        "unmasked_until": access.unmasked_until.isoformat() if access.unmasked_until else None,
        "may_write": subject.can("diary.write"),
        "may_lock": subject.can("diary.lock") and access.open,
        "may_correct": subject.can("diary.write") and access.open,
        "entries": list(entries.values()),
    }


# --- writing ------------------------------------------------------------------------


async def _insert(conn, subject: Subject, *, entry_id: str, version_no: int,
                  body: EntryIn, reason: str | None = None) -> str:
    version_id = str(uuid.uuid4())
    await conn.execute(sa.text(
        "INSERT INTO diary_version (id, entry_id, version_no, entry_date, body, reason, author_id, post_id) "
        "VALUES (:i, :e, :n, :d, :b, :r, :u, :p)"),
        {"i": version_id, "e": entry_id, "n": version_no, "d": body.entry_date, "b": body.body,
         "r": reason, "u": subject.user_id, "p": subject.post_id})
    return version_id


@router.post("/cases/{case_id}/diary", status_code=201)
async def write_entry(
    case_id: str, body: EntryIn, request: Request,
    subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy),
):
    """Begin an entry. A draft, until it is submitted and the station house officer locks it."""
    async with request.app.state.engine.begin() as conn:
        await _open_case(conn, policy, subject, case_id)
        await require_capability(conn, subject, "diary.write", resource_id=case_id)
        # The case row is the lock: two entries begun together must not share a number.
        # NO KEY, so it does not stop another transaction, already holding the audit lock
        # this one is about to ask for, from inserting a row that refers to the case.
        await conn.execute(sa.text("SELECT 1 FROM case_record WHERE id = :c FOR NO KEY UPDATE"), {"c": case_id})
        entry_id = str(uuid.uuid4())
        await conn.execute(sa.text(
            "INSERT INTO diary_entry (id, case_id, entry_no) VALUES (:i, :c, "
            " (SELECT coalesce(max(entry_no), 0) + 1 FROM diary_entry WHERE case_id = :c))"),
            {"i": entry_id, "c": case_id})
        version_id = await _insert(conn, subject, entry_id=entry_id, version_no=1, body=body)
        await _audit(conn, subject, AuditAction.DIARY_WRITTEN, case_id, version_id)
    return {"entry_id": entry_id, "version_id": version_id, "state": "draft"}


async def _my_draft(conn, policy: Policy, subject: Subject, version_id: uuid.UUID):
    """A draft this person may change. Somebody else's is not confirmed to exist to a post
    that does not read the diary; one's own, once locked, is said plainly to be locked."""
    v = await _load(conn, policy, subject, version_id)
    access = await _access(conn, subject, str(v["case_id"]))
    mine = _is_mine(subject, v)
    if not mine and not access.reads:
        raise NOT_FOUND
    await require_capability(conn, subject, "diary.write", resource_id=str(v["case_id"]))
    if v["state"] != "draft":
        raise HTTPException(status_code=409, detail=f"diary_{v['state']}")
    if not mine:
        raise HTTPException(status_code=403, detail="not_the_author")
    if not _reveals(subject, v, access):
        _require_open(access)
    return v


@router.put("/diary/{version_id}")
async def edit_draft(
    version_id: uuid.UUID, body: EntryIn, request: Request,
    subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy),
):
    """Change a draft. Its author's alone; refused the moment it is submitted or locked."""
    async with request.app.state.engine.begin() as conn:
        v = await _my_draft(conn, policy, subject, version_id)
        # Someone finishing a draft that came with the post becomes its author - except
        # where the diary protects an identity: "I typed it" is what shows a draft there
        # without a reason, and saving another person's text is not typing it.
        level = await diary_level(conn, str(v["case_id"]))
        author = str(v["author_id"]) if level >= PROTECTED_LEVEL else subject.user_id
        await conn.execute(sa.text(
            "UPDATE diary_version SET body = :b, entry_date = :d, author_id = :u, written_at = now() "
            "WHERE id = :v"),
            {"b": body.body, "d": body.entry_date, "u": author, "v": str(version_id)})
        await _audit(conn, subject, AuditAction.DIARY_WRITTEN, v["case_id"], version_id)
    return {"version_id": str(version_id), "state": "draft"}


@router.post("/diary/{version_id}/submit")
async def submit_entry(
    version_id: uuid.UUID, request: Request,
    subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy),
):
    """Ask for the lock. The text cannot change from here unless it is returned."""
    async with request.app.state.engine.begin() as conn:
        v = await _my_draft(conn, policy, subject, version_id)
        await conn.execute(sa.text(
            "UPDATE diary_version SET state = 'submitted', submitted_at = now(), return_remark = NULL "
            "WHERE id = :v"), {"v": str(version_id)})
        await _audit(conn, subject, AuditAction.DIARY_SUBMITTED, v["case_id"], version_id)
        lockers = (await conn.execute(sa.text(
            "SELECT p.id FROM post p JOIN case_record c ON c.organization_id = p.organization_id "
            "  AND c.jurisdiction_id = p.jurisdiction_id "
            "WHERE c.id = :c AND p.kind = ANY(:k) AND EXISTS ("
            "  SELECT 1 FROM app_user u WHERE u.post_id = p.id AND u.is_active)"),
            {"c": str(v["case_id"]), "k": capability_policy().kinds_with("diary.lock")})).scalars().all()
        told = 0
        if lockers:
            told = await notify(conn, kind="diary_submitted", case_id=str(v["case_id"]),
                                actor_id=subject.user_id, object_id=str(version_id),
                                post_ids=[str(p) for p in lockers])
    return {"state": "submitted", "told": told}


async def _submitted(conn, policy: Policy, subject: Subject, version_id: uuid.UUID):
    """A submitted version, for somebody who may lock it and has it open to read."""
    v = await _load(conn, policy, subject, version_id)
    access = await _access(conn, subject, str(v["case_id"]))
    if not access.reads:
        raise NOT_FOUND
    await require_capability(conn, subject, "diary.lock", resource_id=str(v["case_id"]))
    # Nobody approves a text they have not been shown.
    _require_open(access)
    if v["state"] != "submitted":
        raise HTTPException(status_code=409, detail=f"diary_{v['state']}")
    return v


async def _tell_author(conn, subject: Subject, v, kind: str) -> None:
    if str(v["author_id"]) != subject.user_id:
        await notify(conn, kind=kind, case_id=str(v["case_id"]), actor_id=subject.user_id,
                     object_id=str(v["id"]), post_ids=[str(v["post_id"])],
                     user_id=str(v["author_id"]) if v["author_holds_post"] else None)


@router.post("/diary/{version_id}/return")
async def return_entry(
    version_id: uuid.UUID, body: ReturnIn, request: Request,
    subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy),
):
    """Send a submitted entry back to its author, saying what needs changing."""
    async with request.app.state.engine.begin() as conn:
        v = await _submitted(conn, policy, subject, version_id)
        await conn.execute(sa.text(
            "UPDATE diary_version SET state = 'draft', submitted_at = NULL, return_remark = :r WHERE id = :v"),
            {"r": body.remark, "v": str(version_id)})
        await _audit(conn, subject, AuditAction.DIARY_RETURNED, v["case_id"], version_id)
        await _tell_author(conn, subject, v, "diary_returned")
    return {"state": "draft"}


@router.post("/diary/{version_id}/lock")
async def lock_entry(
    version_id: uuid.UUID, request: Request,
    subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy),
):
    """Approve it. The entry becomes a document of the case, and can only be superseded.

    A station house officer may lock an entry they wrote: in a small station they are the
    investigating officer too, and nobody else there holds the lock. Both names are on
    the record and on the page.
    """
    from infra.intake import pdf_from_text
    from infra.pipeline import Pipeline

    now = datetime.now(timezone.utc)
    async with request.app.state.engine.begin() as conn:
        v = await _submitted(conn, policy, subject, version_id)
        case_id = str(v["case_id"])
        reference = (await conn.execute(
            sa.text("SELECT reference FROM case_record WHERE id = :c"), {"c": case_id})).scalar_one()
        locker = (await conn.execute(sa.text(
            "SELECT u.display_name || ', ' || p.title FROM app_user u JOIN post p ON p.id = u.post_id "
            "WHERE u.id = :u"), {"u": subject.user_id})).scalar_one()
        digest = _digest(v["body"])
        page = "\n".join([
            "CASE DIARY", "",
            f"Case: {reference}",
            f"Entry {v['entry_no']}, version {v['version_no']}, for {v['entry_date']:%d %B %Y}",
            f"Written by: {v['author']}, {v['author_post']}",
            f"Locked by: {locker}, {now.astimezone(INDIA):%d %B %Y %H:%M} IST",
            *([f"Corrects version {v['version_no'] - 1}: {v['reason']}"] if v["reason"] else []),
            f"SHA-256 of the text: {digest}",
            "", "-" * 60, "", v["body"],
        ])
        from api.documents import vault_of

        pipeline = Pipeline(blobs=request.app.state.blobs, vault=vault_of(request), text_source=None, signer=None,
                            second_digest=request.app.state.settings.ordin_second_digest)
        # One title for every version of an entry, so a correction becomes a further
        # version of the same document. Uploads may not take a title of this shape.
        document_id, document_version_id, _, _, _ = await pipeline.ingest(
            conn, case_id=case_id, data=pdf_from_text(page), doc_class="case_diary",
            filename=f"Case diary entry {v['entry_no']} ({str(v['entry_id'])[:8]}).pdf")
        await conn.execute(sa.text(
            "UPDATE diary_version SET state = 'locked', locked_at = :t, locked_by = :u, body_sha256 = :h, "
            "document_version_id = :dv WHERE id = :v"),
            {"t": now, "u": subject.user_id, "h": digest, "dv": document_version_id, "v": str(version_id)})
        await _audit(conn, subject, AuditAction.DIARY_LOCKED, case_id, version_id)
        # Its author uploaded it, in the sense the authenticity review asks about: they
        # may not then be the one who vouches for it.
        await append_audit(conn, case_id=case_id, actor_id=str(v["author_id"]),
                           action=AuditAction.DOCUMENT_UPLOADED, object_type="document_version",
                           object_id=str(document_version_id))
        await _tell_author(conn, subject, v, "diary_locked")
    log.info("diary entry locked", extra={"actor": subject.user_id, "case_id": case_id,
                                          "version_id": str(version_id)})
    return {"state": "locked", "document_id": str(document_id)}


@router.post("/diary/{version_id}/correct", status_code=201)
async def correct_entry(
    version_id: uuid.UUID, body: CorrectionIn, request: Request,
    subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy),
):
    """Begin a correction of a locked entry: a further version, which goes through the
    same submission and lock. The text it corrects is untouched and stays readable."""
    async with request.app.state.engine.begin() as conn:
        v = await _load(conn, policy, subject, version_id)
        access = await _access(conn, subject, str(v["case_id"]))
        if not access.reads:
            raise NOT_FOUND
        await require_capability(conn, subject, "diary.write", resource_id=str(v["case_id"]))
        _require_open(access)
        if v["state"] != "locked":
            raise HTTPException(status_code=409, detail=f"diary_{v['state']}")
        latest = (await conn.execute(sa.text(
            "SELECT id, state, version_no FROM diary_version WHERE entry_id = :e "
            "ORDER BY version_no DESC LIMIT 1"), {"e": v["entry_id"]})).mappings().one()
        if latest["state"] == "draft" and subject.can("diary.lock"):
            # Somebody began a correction and left it. Only one may be open, so without
            # this the entry could never be corrected again. Whoever locks the diary takes
            # it over; the audit trail has both names.
            await conn.execute(sa.text(
                "UPDATE diary_version SET body = :b, entry_date = :d, reason = :r, author_id = :u, "
                "post_id = :p, written_at = now(), return_remark = NULL WHERE id = :v"),
                {"b": body.body, "d": body.entry_date, "r": body.reason, "u": subject.user_id,
                 "p": subject.post_id, "v": str(latest["id"])})
            await _audit(conn, subject, AuditAction.DIARY_WRITTEN, v["case_id"], latest["id"])
            return {"entry_id": str(v["entry_id"]), "version_id": str(latest["id"]), "state": "draft"}
        if latest["state"] != "locked":
            raise HTTPException(status_code=409, detail="correction_already_open")
        if str(latest["id"]) != str(version_id):
            raise HTTPException(status_code=409, detail="already_superseded")
        new_id = await _insert(conn, subject, entry_id=str(v["entry_id"]),
                               version_no=latest["version_no"] + 1, body=body, reason=body.reason)
        await _audit(conn, subject, AuditAction.DIARY_WRITTEN, v["case_id"], new_id)
    return {"entry_id": str(v["entry_id"]), "version_id": new_id, "state": "draft"}
