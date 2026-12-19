"""Large uploads, in pieces that can be resumed (phase E1, ADR 0050).

    POST   /cases/{case}/uploads              start: says what is coming, gets an id
    GET    /uploads                           your own unfinished uploads
    GET    /uploads/{id}                      which chunks are held
    PUT    /uploads/{id}/chunks/{index}       one chunk, with its SHA-256
    POST   /uploads/{id}/complete             check everything, file it
    DELETE /uploads/{id}                      give it up

**Every call is authorized from scratch**, exactly as `upload_document` is: the case must
be readable, at disclosure ORIGINAL, by a post holding `document.upload`. An upload begun
before a transfer cannot be finished after it. And an upload belongs to the person who
began it: to anyone else, on the same case or not, its id answers 404.

Nothing here holds more than one chunk, except that a document small enough for the
ordinary route (25 MB) is read whole to be sanitised, as that route does.
"""
import asyncio
import hashlib
import logging
import shutil
import uuid
from datetime import datetime, timezone

import sqlalchemy as sa
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from api.deps import policy as get_policy
from api.deps import require_capability, require_subject
from api.documents import (
    DOC_CLASSES,
    NOT_FOUND,
    _case_disclosure,
    _clean_filename,
    _require_original,
    filed_document,
    vault_of,
)
from domain.enums import AuditAction
from domain.policy import Policy
from domain.subject import Subject
from infra.audit_log import append_audit
from infra.intake import MAX_BYTES, UploadRejected
from infra.media import MEDIA_KINDS, kind_of, refuse_first_chunk
from infra.pipeline import Original, Pipeline
from infra.uploads import close_session
from infra.vault import VaultDamaged, VaultUnreadable, chunk_count, chunk_length, destroy_unshared, is_digest

log = logging.getLogger("ordin.api.uploads")
router = APIRouter(tags=["uploads"])


def _no(status: int, detail: str) -> HTTPException:
    return HTTPException(status_code=status, detail=detail)


class StartUpload(BaseModel):
    filename: str = Field(min_length=1, max_length=512)
    size: int = Field(ge=0)
    doc_class: str = "other"
    level: int | None = Field(default=None, ge=0, le=3)

    @field_validator("doc_class")
    @classmethod
    def _known(cls, value: str) -> str:
        if value not in DOC_CLASSES:
            raise ValueError("unknown_doc_class")
        return value


class CompleteUpload(BaseModel):
    # The whole file's SHA-256, if the sender computed it. Each chunk's digest has been
    # checked already, so this is a second, end-to-end check and not the only one.
    sha256: str | None = Field(default=None, pattern=r"^[0-9a-f]{64}$")


class UploadOut(BaseModel):
    upload_id: str
    case_id: str
    status: str
    # The cleaned name the document will be filed under; None once the upload has ended.
    filename: str | None
    size: int
    doc_class: str
    level: int | None
    chunk_size: int
    chunk_count: int
    # Indexes already held, ascending. Send the others.
    held: list[int]
    received_bytes: int
    expires_at: datetime
    refusal: str | None = None
    version_id: str | None = None


_COLUMNS = ("id, case_id, filename, size, chunk_size, doc_class, level, status, expires_at, content_sha256, "
            "refusal, version_id, duplicate, expires_at <= now() AS expired")


async def _authorize(conn, policy: Policy, subject: Subject, case_id) -> None:
    _require_original(await _case_disclosure(conn, policy, subject, str(case_id), datetime.now(timezone.utc)))
    await require_capability(conn, subject, "document.upload", resource_id=str(case_id))


async def _mine(conn, policy: Policy, subject: Subject, upload_id: uuid.UUID, *, lock: str | None = None) -> dict:
    """This person's own session, re-authorized; locked for `SHARE` or `UPDATE` if asked."""
    # Whose it is, in the query: somebody else's session is not found, never refused.
    query = f"SELECT {_COLUMNS} FROM upload_session WHERE id = :s AND user_id = :u"
    params = {"s": upload_id, "u": subject.user_id}
    row = (await conn.execute(sa.text(query), params)).mappings().one_or_none()
    if row is None:
        raise NOT_FOUND
    await _authorize(conn, policy, subject, row["case_id"])
    if lock:
        row = (await conn.execute(sa.text(f"{query} FOR {lock} SKIP LOCKED"), params)).mappings().one_or_none()
        if row is None:
            # Being completed, or written to, at this moment. Trying again is right.
            raise _no(409, "upload_busy")
    return dict(row)


def _must_be_open(row: dict) -> None:
    if row["status"] != "open":
        raise _no(409, f"upload_{row['status']}")
    if row["expired"]:
        raise _no(409, "upload_expired")


async def _shown(conn, row: dict) -> UploadOut:
    held = list((await conn.execute(sa.text(
        "SELECT idx FROM upload_chunk WHERE session_id = :s ORDER BY idx"), {"s": row["id"]})).scalars())
    size, step = row["size"], row["chunk_size"]
    received = size if row["status"] == "completed" else sum(chunk_length(size, step, i) for i in held)
    return UploadOut(
        upload_id=str(row["id"]), case_id=str(row["case_id"]),
        status="expired" if row["status"] == "open" and row["expired"] else row["status"],
        filename=row["filename"], size=size, doc_class=row["doc_class"], level=row["level"], chunk_size=step,
        chunk_count=chunk_count(size, step), held=held, received_bytes=received, expires_at=row["expires_at"],
        refusal=row["refusal"], version_id=str(row["version_id"]) if row["version_id"] else None)


@router.post("/cases/{case_id}/uploads", status_code=201)
async def start_upload(case_id: uuid.UUID, body: StartUpload, request: Request,
                       subject: Subject = Depends(require_subject),
                       policy: Policy = Depends(get_policy)) -> UploadOut:
    settings, vault = request.app.state.settings, vault_of(request)
    async with request.app.state.engine.begin() as conn:
        await _authorize(conn, policy, subject, case_id)
        if not body.size:
            raise _no(422, "empty_upload")
        if body.size > settings.ordin_upload_max_bytes:
            raise _no(413, "exceeds_upload_limit")
        # One start at a time per person, so two at once cannot both be the last allowed.
        await conn.execute(sa.text("SELECT pg_advisory_xact_lock(hashtextextended('upload:' || :u, 0))"),
                           {"u": subject.user_id})
        mine = (await conn.execute(sa.text(
            "SELECT count(*) FROM upload_session WHERE user_id = :u AND status = 'open' AND expires_at > now()"),
            {"u": subject.user_id})).scalar_one()
        if mine >= settings.ordin_upload_max_open:
            raise _no(409, "too_many_open_uploads")
        # Room for this one, for what others have been promised, and a margin: a full disk
        # stops the database that lives beside it.
        promised = (await conn.execute(sa.text(
            "SELECT coalesce(sum(size), 0) FROM upload_session WHERE status = 'open' AND expires_at > now()"
        ))).scalar_one()
        vault.root.mkdir(parents=True, exist_ok=True)
        if shutil.disk_usage(vault.root).free - int(promised) - body.size < settings.ordin_upload_min_free_bytes:
            raise _no(507, "not_enough_space")
        upload_id = uuid.uuid4()
        row = (await conn.execute(sa.text(
            "INSERT INTO upload_session (id, case_id, user_id, filename, size, chunk_size, doc_class, level, "
            "  expires_at) VALUES (:i, :c, :u, :f, :n, :k, :d, :l, now() + make_interval(hours => :h)) "
            f"RETURNING {_COLUMNS}"),
            {"i": upload_id, "c": case_id, "u": subject.user_id, "f": _clean_filename(body.filename),
             "n": body.size, "k": vault.chunk_size, "d": body.doc_class, "l": body.level,
             "h": settings.ordin_upload_ttl_hours})).mappings().one()
        await append_audit(conn, case_id=str(case_id), actor_id=subject.user_id,
                           action=AuditAction.UPLOAD_STARTED, object_type="upload_session",
                           object_id=str(upload_id))
        return await _shown(conn, dict(row))


@router.get("/uploads")
async def my_uploads(request: Request, subject: Subject = Depends(require_subject),
                     policy: Policy = Depends(get_policy)) -> list[UploadOut]:
    """Unfinished uploads of the caller's, so a closed browser can find and resume them.
    One whose case they can no longer file into is left out."""
    async with request.app.state.engine.connect() as conn:
        ids = (await conn.execute(sa.text(
            "SELECT id FROM upload_session WHERE user_id = :u AND status = 'open' AND expires_at > now() "
            "ORDER BY created_at"), {"u": subject.user_id})).scalars().all()
        out = []
        for upload_id in ids:
            try:
                out.append(await _shown(conn, await _mine(conn, policy, subject, upload_id)))
            except HTTPException:
                continue
        await conn.commit()
    return out


@router.get("/uploads/{upload_id}")
async def upload_status(upload_id: uuid.UUID, request: Request, subject: Subject = Depends(require_subject),
                        policy: Policy = Depends(get_policy)) -> UploadOut:
    async with request.app.state.engine.connect() as conn:
        row = await _mine(conn, policy, subject, upload_id)
        await conn.commit()
        return await _shown(conn, row)


@router.put("/uploads/{upload_id}/chunks/{index}")
async def put_chunk(upload_id: uuid.UUID, index: int, request: Request,
                    subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy)):
    """One chunk: the body is its bytes, `X-Chunk-SHA256` their digest. Sending the same
    chunk again is answered as before; sending different bytes for it is a 409."""
    vault, engine = vault_of(request), request.app.state.engine
    async with engine.connect() as conn:
        row = await _mine(conn, policy, subject, upload_id)
        already = (await conn.execute(sa.text(
            "SELECT sha256 FROM upload_chunk WHERE session_id = :s AND idx = :i"),
            {"s": upload_id, "i": index})).scalar_one_or_none() if index == 0 else None
        await conn.commit()
    _must_be_open(row)
    if not 0 <= index < chunk_count(row["size"], row["chunk_size"]):
        raise _no(422, "no_such_chunk")
    claimed = request.headers.get("x-chunk-sha256", "")
    if not is_digest(claimed):
        raise _no(422, "chunk_sha256_required")
    # Everything that can be refused is refused before a byte of the body is read.
    declared = request.headers.get("content-length", "")
    if not declared.isdigit():
        raise _no(411, "length_required")
    expected = chunk_length(row["size"], row["chunk_size"], index)
    if int(declared) > row["chunk_size"]:
        raise _no(413, "chunk_too_large")
    if int(declared) != expected:
        raise _no(422, "wrong_chunk_length")

    data = bytearray()
    async for piece in request.stream():
        data += piece
        if len(data) > expected:
            raise _no(413, "chunk_too_large")
    data = bytes(data)
    if len(data) != expected:
        raise _no(422, "wrong_chunk_length")
    if hashlib.sha256(data).hexdigest() != claimed:
        raise _no(422, "chunk_digest_mismatch")
    if index == 0 and already != claimed:  # these exact bytes have not passed before
        try:
            await asyncio.to_thread(refuse_first_chunk, data)
        except UploadRejected as rejected:
            raise _no(422, rejected.code.value) from None
    try:
        temporary = await asyncio.to_thread(vault.stage_chunk, str(upload_id), index, data)
    except OSError:
        raise _no(507, "not_enough_space") from None
    try:
        async with engine.begin() as conn:
            _must_be_open(await _mine(conn, policy, subject, upload_id, lock="SHARE"))
            inserted = (await conn.execute(sa.text(
                "INSERT INTO upload_chunk (session_id, idx, sha256) VALUES (:s, :i, :h) "
                "ON CONFLICT DO NOTHING RETURNING idx"),
                {"s": upload_id, "i": index, "h": claimed})).scalar_one_or_none()
            if inserted is None:
                held = (await conn.execute(sa.text(
                    "SELECT sha256 FROM upload_chunk WHERE session_id = :s AND idx = :i"),
                    {"s": upload_id, "i": index})).scalar_one()
                if held != claimed:
                    raise _no(409, "chunk_conflict")
            # Also when already held: these bytes have just matched the recorded digest, so
            # sending a chunk again repairs one the disk lost.
            vault.place_chunk(temporary)
    finally:
        temporary.unlink(missing_ok=True)
    return {"index": index, "already_held": inserted is None}


@router.delete("/uploads/{upload_id}")
async def cancel_upload(upload_id: uuid.UUID, request: Request, subject: Subject = Depends(require_subject),
                        policy: Policy = Depends(get_policy)):
    async with request.app.state.engine.begin() as conn:
        row = await _mine(conn, policy, subject, upload_id, lock="UPDATE")
        if row["status"] == "completed":
            raise _no(409, "upload_completed")
        if row["status"] == "open":
            await close_session(conn, upload_id, "cancelled")
            await append_audit(conn, case_id=str(row["case_id"]), actor_id=subject.user_id,
                               action=AuditAction.UPLOAD_CANCELLED, object_type="upload_session",
                               object_id=str(upload_id))
    vault_of(request).discard(str(upload_id))
    await _forget_kept(request, row)
    return {"upload_id": str(upload_id), "status": "cancelled" if row["status"] == "open" else row["status"]}


async def _forget_kept(request: Request, row: dict) -> None:
    """An upload that ended without a version: if a completion that died had already moved
    the whole file into the vault, remove it, unless a version needs the same bytes."""
    if row["content_sha256"]:
        await destroy_unshared(request.app.state.engine, request.app.state.blobs, vault_of(request),
                               sha256=None, vault_sha256=row["content_sha256"])


@router.post("/uploads/{upload_id}/complete", status_code=202)
async def complete_upload(upload_id: uuid.UUID, request: Request, body: CompleteUpload | None = None,
                          subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy)):
    """Check every chunk and the whole, put the original in the vault, file the version.

    Two transactions. The first re-reads everything from disk and records the whole file's
    digest; the second moves the file into the vault and files it. A crash between them is
    resumed by calling this again. Calling it again after it succeeded answers the same.
    """
    vault, engine = vault_of(request), request.app.state.engine
    async with engine.begin() as conn:
        row = await _mine(conn, policy, subject, upload_id, lock="UPDATE")
        if row["status"] == "completed":
            return await filed_document(conn, subject=subject, version_id=str(row["version_id"]),
                                        duplicate=row["duplicate"])
        if row["status"] == "refused":
            raise _no(422, row["refusal"])
        _must_be_open(row)
        chunks = list((await conn.execute(sa.text(
            "SELECT sha256 FROM upload_chunk WHERE session_id = :s ORDER BY idx"), {"s": upload_id})).scalars())
        if len(chunks) != chunk_count(row["size"], row["chunk_size"]):
            raise _no(409, "chunks_missing")
        try:
            held = await asyncio.to_thread(
                vault.check_staged, str(upload_id), chunks, row["size"], row["chunk_size"])
        except VaultDamaged:
            held = await _kept_by_an_earlier_attempt(vault, row)
            if held is None:
                # A chunk on disk is not what was received. Sending it again repairs it.
                raise _no(409, "upload_damaged") from None
        if body and body.sha256 and body.sha256 != held.sha256:
            raise _no(409, "file_digest_mismatch")
        await conn.execute(sa.text("UPDATE upload_session SET content_sha256 = :h WHERE id = :s"),
                           {"h": held.sha256, "s": upload_id})

    try:
        kind = await asyncio.to_thread(kind_of, held)
        original = Original(sha256=held.sha256, size=held.size, kind=kind, sha3_512=held.sha3_512, keep=held.keep)
        settings = request.app.state.settings
        pipeline = Pipeline(blobs=request.app.state.blobs, vault=vault, text_source=None, signer=None,
                            second_digest=settings.ordin_second_digest,
                            parse_max_bytes=settings.ordin_parse_max_bytes)
        filing = {"case_id": str(row["case_id"]), "filename": row["filename"], "doc_class": row["doc_class"],
                  "level": row["level"], "uploader": subject, "original": original}
        async with engine.begin() as conn:
            _must_be_open(await _mine(conn, policy, subject, upload_id, lock="UPDATE"))
            if kind in MEDIA_KINDS or held.size > MAX_BYTES:
                filed = await pipeline.keep_original(conn, **filing)
            else:
                data = await asyncio.to_thread(lambda: b"".join(held.stream()))
                filed = await pipeline.ingest(conn, data=data, **filing)
            version_id, created = filed[1], filed[4]
            await append_audit(conn, case_id=str(row["case_id"]), actor_id=subject.user_id,
                               action=AuditAction.DOCUMENT_UPLOADED, object_type="document_version",
                               object_id=version_id)
            await close_session(conn, upload_id, "completed", version_id=version_id, duplicate=not created)
            answer = await filed_document(conn, subject=subject, version_id=version_id, duplicate=not created)
    except UploadRejected as rejected:
        async with engine.begin() as conn:
            await _mine(conn, policy, subject, upload_id, lock="UPDATE")
            await close_session(conn, upload_id, "refused", refusal=rejected.code.value)
        vault.discard(str(upload_id))
        await _forget_kept(request, {"content_sha256": held.sha256})
        raise _no(422, rejected.code.value) from None
    except VaultUnreadable:
        raise _no(409, "upload_damaged") from None
    vault.discard(str(upload_id))  # already renamed away, unless the case held these bytes
    return answer


async def _kept_by_an_earlier_attempt(vault, row: dict):
    """The original, if an attempt that died had already moved it into the vault."""
    if not row["content_sha256"]:
        return None
    try:
        return await asyncio.to_thread(vault.held, row["content_sha256"])
    except VaultUnreadable:
        return None
