"""A version's original file, and how far the worker has got with it (E1, ADR 0050)."""
import logging
from datetime import datetime, timezone

import sqlalchemy as sa
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from api.deps import policy as get_policy
from api.deps import require_subject
from api.documents import (
    ReadingOut,
    _clean_filename,
    _require_original,
    _resolve_version,
    _stage_states,
    reading_of,
    vault_of,
)
from domain.certificate import CannotCertify, CertifiedRecord, draft_part_a
from domain.enums import AuditAction, JobStatus, WorkingCopy
from domain.integrity import VerificationState
from domain.policy import Policy
from domain.subject import Subject
from infra.audit_log import append_audit
from infra.pipeline import MAX_STAGE_ATTEMPTS, stages_owed
from infra.vault import VaultUnreadable
from infra.verification import check_original, version_record

log = logging.getLogger("ordin.api.originals")
router = APIRouter(tags=["originals"])


@router.get("/versions/{version_id}/original")
async def download_original(version_id: str, request: Request, subject: Subject = Depends(require_subject),
                            policy: Policy = Depends(get_policy)) -> StreamingResponse:
    """The file exactly as it arrived, as an attachment. Readers of originals only.

    Nothing here has been sanitised: it is the sender's file, so it is never shown inline
    and never given a type a browser would act on. **Checked in full before the first byte
    leaves**, like an export, and again chunk by chunk as it goes: an original that fails
    half-way ends the response short of its declared length rather than send a wrong byte.
    """
    from api.export import _record_export

    vault = vault_of(request)
    now = datetime.now(timezone.utc)
    engine = request.app.state.engine
    async with engine.connect() as conn:
        _, case_id, disclosure = await _resolve_version(conn, policy, subject, version_id, now)
        _require_original(disclosure)
        row = await version_record(conn, version_id)
        await conn.commit()
    if row["lifecycle_state"] == "disposed":
        raise HTTPException(status_code=409, detail=f"not_exportable:{VerificationState.DISPOSED_ANCHOR_ONLY.value}")
    if row["vault_sha256"] is None:
        raise HTTPException(status_code=409, detail="original_not_kept")
    verdict = await check_original(row, vault, engine)
    if verdict.state is not VerificationState.VERIFIED:
        raise HTTPException(status_code=409, detail=f"not_exportable:{verdict.state.value}")

    async with engine.begin() as conn:
        # Asked again: checking a large file takes seconds, and access can end in them.
        _, case_id, disclosure = await _resolve_version(conn, policy, subject, version_id, now)
        _require_original(disclosure)
        await _record_export(conn, case_id=case_id, subject=subject, scope="original", disclosure=disclosure,
                             row_count=1, byte_count=row["original_size"])
        await append_audit(conn, case_id=case_id, actor_id=subject.user_id, action=AuditAction.ORIGINAL_DOWNLOADED,
                           object_type="document_version", object_id=version_id)
    try:
        blocks = vault.open_stream(row["vault_sha256"])
    except VaultUnreadable:
        blocks = None
    if blocks is None:
        raise HTTPException(status_code=409, detail="bytes_unavailable")
    return StreamingResponse(blocks, media_type="application/octet-stream", headers={
        "Content-Disposition": f'attachment; filename="{_clean_filename(row["title"])}"',
        "Content-Length": str(row["original_size"]),
        "X-Content-Type-Options": "nosniff",
        "X-Ordin-SHA256": row["vault_sha256"],
        "Cache-Control": "no-store, private",
    })


class CertificateRecordOut(BaseModel):
    case_reference: str
    document_class: str
    version_no: int
    original_sha256: str
    size_bytes: int
    received_at: datetime


class CertificateDraftOut(BaseModel):
    """Part A of the Schedule's form with the digest filled in, and nothing else."""
    part: str
    lines: list[str]
    algorithm: str
    hash_report: list[CertificateRecordOut]
    signed: bool
    act_title: str
    source: str
    source_url: str


@router.get("/versions/{version_id}/certificate")
async def certificate_draft(version_id: str, request: Request, subject: Subject = Depends(require_subject),
                            policy: Policy = Depends(get_policy)) -> CertificateDraftOut:
    """A draft of Part A of the BSA s.63(4) certificate for one version (E5).

    For readers of originals, as the original itself is: the digest is of the file as it
    arrived. **The original is re-read in full first**, and nothing is drafted unless it
    verifies now. Recorded in the audit chain. Ordin states the digest and its algorithm
    only; every statement about the device, its control and its working is left for the
    person who signs (domain/certificate.py).
    """
    vault = vault_of(request)
    now = datetime.now(timezone.utc)
    engine = request.app.state.engine
    form = request.app.state.law.act("BSA").certificate[0]
    async with engine.connect() as conn:
        _, case_id, disclosure = await _resolve_version(conn, policy, subject, version_id, now)
        _require_original(disclosure)
        row = await version_record(conn, version_id)
        facts = (await conn.execute(sa.text(
            "SELECT c.reference, d.doc_class, dv.version_no, dv.original_size, dv.created_at "
            "FROM document_version dv JOIN document d ON d.id = dv.document_id "
            "JOIN case_record c ON c.id = d.case_id WHERE dv.id = :v"), {"v": version_id})).mappings().one()
        await conn.commit()
    if row["lifecycle_state"] == "disposed":
        raise HTTPException(status_code=409, detail=f"cannot_certify:{VerificationState.DISPOSED_ANCHOR_ONLY.value}")
    if row["vault_sha256"] is None:
        raise HTTPException(status_code=409, detail="cannot_certify:original_not_held")
    verdict = await check_original(row, vault, engine)
    record = CertifiedRecord(
        case_reference=facts["reference"], document_class=facts["doc_class"], version_no=facts["version_no"],
        original_sha256=row["vault_sha256"], size_bytes=facts["original_size"] or 0,
        received_at=facts["created_at"], state=verdict.state)
    try:
        draft = draft_part_a(form, [record])
    except CannotCertify as refused:
        raise HTTPException(status_code=409, detail=f"cannot_certify:{refused.reason}") from None

    async with engine.begin() as conn:
        # Asked again: re-reading a large original takes seconds, and access can end in them.
        _, case_id, disclosure = await _resolve_version(conn, policy, subject, version_id, now)
        _require_original(disclosure)
        await append_audit(conn, case_id=case_id, actor_id=subject.user_id, action=AuditAction.CERTIFICATE_DRAFTED,
                           object_type="document_version", object_id=version_id)
    bsa = request.app.state.law.act("BSA")
    return CertificateDraftOut(
        part="A", lines=list(draft.lines), algorithm=draft.algorithm, signed=draft.signed,
        act_title=bsa.title, source=bsa.source, source_url=bsa.source_url,
        hash_report=[CertificateRecordOut(
            case_reference=r.case_reference, document_class=r.document_class, version_no=r.version_no,
            original_sha256=r.original_sha256, size_bytes=r.size_bytes, received_at=r.received_at)
            for r in draft.hash_report])


class ProgressOut(BaseModel):
    version_id: str
    # queued | running | interrupted | done | failed
    status: str
    # queued | working_copy | ocr | extract | sign | anchor | done
    stage: str
    pages_done: int | None
    pages_total: int | None
    # Pages read out of pages there are. None while that is not known; 100 only when done.
    percent: int | None
    # Seconds, from the pages of this same document already read. None until there are some.
    seconds_left: int | None
    started_at: datetime | None
    updated_at: datetime | None
    reading: ReadingOut


# Pages to have been read before their pace means anything.
PAGES_FOR_AN_ESTIMATE = 3
# A page has three minutes before OCR gives up on it, and the sanitiser ten for a file.
SILENT_AFTER_SECONDS = 660


@router.get("/versions/{version_id}/progress")
async def version_progress(version_id: str, request: Request, subject: Subject = Depends(require_subject),
                           policy: Policy = Depends(get_policy)) -> ProgressOut:
    """How far processing has got, for anyone who may read the version."""
    async with request.app.state.engine.connect() as conn:
        await _resolve_version(conn, policy, subject, version_id, datetime.now(timezone.utc))
        await conn.commit()
        version = (await conn.execute(sa.text(
            "SELECT working_copy, not_read_reason, lifecycle_state, derived_from_version_id IS NOT NULL AS derivative "
            "FROM document_version WHERE id = :v"), {"v": version_id})).mappings().one()
        jobs = {j.stage: j for j in await _stage_states(conn, version_id)}
        live = (await conn.execute(sa.text(
            "SELECT stage, pages_done, pages_total, starts, started_at, updated_at, "
            "  extract(epoch FROM updated_at - stage_started_at) AS reading_for, "
            "  extract(epoch FROM clock_timestamp() - updated_at) AS silent_for "
            "FROM version_progress WHERE version_id = :v"), {"v": version_id})).mappings().one_or_none()

    owed = stages_owed(version["working_copy"])
    left = [s for s in owed if s not in jobs or jobs[s].status != JobStatus.SUCCEEDED]
    done, total = (live["pages_done"], live["pages_total"]) if live else (None, None)
    percent = seconds = None
    # A redacted copy is made whole and is never processed (ADR 0047).
    if version["derivative"] or version["lifecycle_state"] == "disposed" or not left:
        status = stage = "done"
        percent = 100
    elif any(j.status != JobStatus.SUCCEEDED and j.attempts >= MAX_STAGE_ATTEMPTS for j in jobs.values()):
        status, stage = "failed", left[0]
    elif live and live["starts"]:
        status = "interrupted" if live["silent_for"] > SILENT_AFTER_SECONDS else "running"
        stage = live["stage"]
        if total:
            percent = min(99, done * 100 // total)
            if status == "running" and done >= PAGES_FOR_AN_ESTIMATE and done < total and stage == "ocr":
                seconds = round(float(live["reading_for"]) / done * (total - done))
    else:
        status = stage = "queued"
        done = total = None
        percent = 0
    if version["working_copy"] == WorkingCopy.NONE:
        done = total = None
    return ProgressOut(
        version_id=version_id, status=status, stage=stage, pages_done=done, pages_total=total,
        percent=percent, seconds_left=seconds, started_at=live["started_at"] if live else None,
        updated_at=live["updated_at"] if live else None,
        reading=reading_of(version["working_copy"], version["not_read_reason"]))
