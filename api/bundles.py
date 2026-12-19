"""Court bundles (slice 14 P7, ADR 0041).

The SHO, the investigating officer or the prosecutor sends a court a **frozen** set of
document versions from a filed case. The court's post reads exactly those versions,
read-only, and nothing else of the case - it has no `case_read` rule at all, so no case
list, search, count or export can reach the case through it. A version added to the case
later reaches the court only in a new bundle. The sender can withdraw a bundle; a
withdrawn bundle stays withdrawn.

What goes in: only versions of this case that the sender may read in the original. What
comes out: a version above the court post's level, or protecting an identity (L3), is
listed as withheld and never rendered - the court post holds no `identity.unmask`.
"""
from __future__ import annotations

import logging
import uuid
from datetime import datetime, timezone

import sqlalchemy as sa
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field

from api.deps import policy as get_policy
from api.deps import require_capability, require_subject
from api.documents import protected_title, render_page
from api.postings import NOT_FOUND, _open_case
from api.written import Prose
from domain.enums import AuditAction
from domain.policy import Policy
from domain.subject import Subject
from infra.audit_log import append_audit
from infra.authz import capability_policy
from infra.disclosure import Disclosure, readable_version_ids
from infra.notices import notify
from infra.prosecution import posts_over_case

log = logging.getLogger("ordin.api.bundles")
router = APIRouter(tags=["court bundles"])

SENDABLE_STATES = ("filed", "in_trial")


class BundleRequest(BaseModel):
    court_post_id: uuid.UUID
    version_ids: list[uuid.UUID] = Field(min_length=1, max_length=200)
    note: Prose | None = Field(default=None, max_length=500)


async def _courts(conn, case_id: str) -> list[dict]:
    return await posts_over_case(conn, case_id, kinds=capability_policy().kinds_with("case.bundle.read"),
                                 organization_kind="court")


@router.get("/cases/{case_id}/bundles")
async def case_bundles(case_id: str, request: Request,
                       subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy)):
    """The courts this case can be sent to, and what has been sent."""
    async with request.app.state.engine.connect() as conn:
        await _open_case(conn, policy, subject, case_id)
        await conn.commit()
        rows = (await conn.execute(sa.text(
            "SELECT b.id, b.sent_at, b.note, b.revoked_at, p.title || ', ' || o.name AS court, u.display_name AS sender, "
            "       (SELECT count(*) FROM court_bundle_version v WHERE v.bundle_id = b.id) AS documents "
            "FROM court_bundle b JOIN post p ON p.id = b.court_post_id JOIN organization o ON o.id = p.organization_id "
            "JOIN app_user u ON u.id = b.sent_by WHERE b.case_id = :c ORDER BY b.sent_at DESC"),
            {"c": case_id})).mappings().all()
        courts = await _courts(conn, case_id)
        state = (await conn.execute(sa.text("SELECT state FROM case_record WHERE id = :c"), {"c": case_id})).scalar_one()
    return {
        "may_send": subject.can("case.bundle") and state in SENDABLE_STATES,
        "courts": courts,
        "bundles": [{"bundle_id": str(r["id"]), "court": r["court"], "sent_by": r["sender"],
                     "sent_at": r["sent_at"].isoformat(), "note": r["note"], "documents": r["documents"],
                     "withdrawn": r["revoked_at"] is not None} for r in rows],
    }


@router.post("/cases/{case_id}/bundles", status_code=201)
async def send_bundle(case_id: str, body: BundleRequest, request: Request,
                      subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy)):
    """Freeze these versions into a bundle for that court."""
    async with request.app.state.engine.begin() as conn:
        await _open_case(conn, policy, subject, case_id)
        await require_capability(conn, subject, "case.bundle", resource_id=case_id)
        state = (await conn.execute(sa.text(
            "SELECT state FROM case_record WHERE id = :c FOR NO KEY UPDATE"), {"c": case_id})).scalar_one()
        if state not in SENDABLE_STATES:
            raise HTTPException(status_code=409, detail="case_not_filed")
        if str(body.court_post_id) not in {c["post_id"] for c in await _courts(conn, case_id)}:
            raise HTTPException(status_code=422, detail="not_a_court_for_this_case")
        wanted = sorted({str(v) for v in body.version_ids})
        owners = dict((await conn.execute(sa.text(
            "SELECT v.id, v.document_id FROM document_version v JOIN document d ON d.id = v.document_id "
            "WHERE v.id = ANY(CAST(:v AS uuid[])) AND d.case_id = :c AND v.lifecycle_state <> 'disposed'"),
            {"v": wanted, "c": case_id})).all())
        owners = {str(k): str(v) for k, v in owners.items()}
        if len(owners) != len(wanted):
            # Not of this case, or no such version: the same answer, as everywhere.
            raise NOT_FOUND
        # Only what the sender may themselves read in the original.
        for document_id in set(owners.values()):
            readable = set(await readable_version_ids(conn, document_id=document_id,
                                                      disclosure=Disclosure.ORIGINAL, subject=subject))
            if any(v not in readable for v, d in owners.items() if d == document_id):
                raise NOT_FOUND
        bundle_id = str(uuid.uuid4())
        await conn.execute(sa.text(
            "INSERT INTO court_bundle (id, case_id, court_post_id, sent_by, note) VALUES (:b, :c, :p, :u, :n)"),
            {"b": bundle_id, "c": case_id, "p": body.court_post_id, "u": subject.user_id,
             "n": (body.note or "").strip() or None})
        for version_id in wanted:
            await conn.execute(sa.text("INSERT INTO court_bundle_version (bundle_id, version_id) VALUES (:b, :v)"),
                               {"b": bundle_id, "v": version_id})
        await append_audit(conn, case_id=case_id, actor_id=subject.user_id, action=AuditAction.BUNDLE_SENT,
                           object_type="court_bundle", object_id=bundle_id)
        await notify(conn, kind="bundle_received", case_id=case_id, actor_id=subject.user_id, object_id=bundle_id,
                     post_ids=[str(body.court_post_id)])
    log.info("bundle sent", extra={"actor": subject.user_id, "case_id": case_id, "bundle_id": bundle_id,
                                   "versions": len(wanted)})
    return {"bundle_id": bundle_id, "documents": len(wanted)}


@router.delete("/cases/{case_id}/bundles/{bundle_id}")
async def withdraw_bundle(case_id: str, bundle_id: uuid.UUID, request: Request,
                          subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy)):
    """The court stops seeing this bundle at once. It cannot be undone; send a new one."""
    async with request.app.state.engine.begin() as conn:
        await _open_case(conn, policy, subject, case_id)
        await require_capability(conn, subject, "case.bundle", resource_id=case_id)
        done = (await conn.execute(sa.text(
            "UPDATE court_bundle SET revoked_at = now(), revoked_by = :u "
            "WHERE id = :b AND case_id = :c AND revoked_at IS NULL RETURNING id"),
            {"u": subject.user_id, "b": bundle_id, "c": case_id})).scalar_one_or_none()
        if done is None:
            raise NOT_FOUND
        await append_audit(conn, case_id=case_id, actor_id=subject.user_id, action=AuditAction.BUNDLE_WITHDRAWN,
                           object_type="court_bundle", object_id=str(bundle_id))
    return {"withdrawn": True}


# --- the court's side ------------------------------------------------------------------

# A bundle this court post may read: sent to the post the subject holds now, not withdrawn.
_MINE = "b.court_post_id = CAST(:me AS uuid) AND b.revoked_at IS NULL"
# Reading only: in explore mode (development only, ADR 0043) the administrator reads every
# live bundle. Nothing writes through this.
_READABLE = "b.revoked_at IS NULL AND (:all OR b.court_post_id = CAST(:me AS uuid))"


def _withheld(level: int, subject: Subject) -> bool:
    """Above the post's level, or protecting an identity: listed, never shown."""
    return level >= 3 or level > subject.max_level


@router.get("/court")
async def court_bundles(request: Request, subject: Subject = Depends(require_subject)):
    """The bundles sent to this court post, newest first, each with its documents."""
    async with request.app.state.engine.connect() as conn:
        await require_capability(conn, subject, "case.bundle.read", resource_type="court",
                                 resource_id=subject.post_id)
        await conn.commit()
        bundles = (await conn.execute(sa.text(
            "SELECT b.id, b.sent_at, b.note, c.reference, u.display_name AS sender, p.title AS sender_post "
            "FROM court_bundle b JOIN case_record c ON c.id = b.case_id JOIN app_user u ON u.id = b.sent_by "
            f"LEFT JOIN post p ON p.id = u.post_id WHERE {_READABLE} ORDER BY b.sent_at DESC"),
            {"me": subject.post_id, "all": subject.exploring})).mappings().all()
        docs = (await conn.execute(sa.text(
            "SELECT bv.bundle_id, v.id AS version_id, d.id AS document_id, d.title, d.doc_class, d.level, "
            "       v.derived_from_version_id IS NOT NULL AS redacted, v.sha256 "
            "FROM court_bundle_version bv JOIN court_bundle b ON b.id = bv.bundle_id "
            "JOIN document_version v ON v.id = bv.version_id JOIN document d ON d.id = v.document_id "
            f"WHERE {_READABLE} ORDER BY d.doc_class, d.title"),
            {"me": subject.post_id, "all": subject.exploring})).mappings().all()
    by_bundle: dict[str, list] = {}
    for d in docs:
        withheld = _withheld(d["level"], subject)
        by_bundle.setdefault(str(d["bundle_id"]), []).append({
            "version_id": str(d["version_id"]), "doc_class": d["doc_class"], "level": d["level"],
            # An uploaded file's name can be the victim's: a withheld document is named
            # by its class, as everywhere a protected title is not open.
            "title": protected_title(d["doc_class"], d["document_id"]) if withheld else d["title"],
            "masked": withheld, "redacted": d["redacted"], "sha256": None if withheld else d["sha256"]})
    return [{"bundle_id": str(b["id"]), "case_reference": b["reference"], "sent_at": b["sent_at"].isoformat(),
             "sent_by": b["sender"], "sender_post": b["sender_post"], "note": b["note"],
             "documents": by_bundle.get(str(b["id"]), [])} for b in bundles]


async def _bundled(conn, subject: Subject, bundle_id: uuid.UUID, version_id: uuid.UUID):
    """(case_id, document_id) when this version is in a live bundle to this post and may
    be shown; otherwise the shared 404."""
    row = (await conn.execute(sa.text(
        "SELECT b.case_id, d.id AS document_id, d.level FROM court_bundle b "
        "JOIN court_bundle_version bv ON bv.bundle_id = b.id JOIN document_version v ON v.id = bv.version_id "
        f"JOIN document d ON d.id = v.document_id WHERE b.id = :b AND bv.version_id = :v AND {_READABLE}"),
        {"b": bundle_id, "v": version_id, "me": subject.post_id, "all": subject.exploring})).mappings().one_or_none()
    if row is None or _withheld(row["level"], subject):
        raise NOT_FOUND
    return str(row["case_id"]), str(row["document_id"])


@router.get("/court/bundles/{bundle_id}/versions/{version_id}/pages")
async def court_pages(bundle_id: uuid.UUID, version_id: uuid.UUID, request: Request,
                      subject: Subject = Depends(require_subject)):
    import fitz

    from api.documents import _read_blob

    async with request.app.state.engine.connect() as conn:
        await require_capability(conn, subject, "case.bundle.read", resource_type="court_bundle",
                                 resource_id=str(bundle_id))
        await conn.commit()
        await _bundled(conn, subject, bundle_id, version_id)
        sha256 = (await conn.execute(sa.text("SELECT sha256 FROM document_version WHERE id = :v"),
                                     {"v": version_id})).scalar_one()
    from api.documents import IntegrityMismatch
    from infra.blobstore import sha256_bytes

    try:
        data = _read_blob(request.app.state.blobs, sha256)
    except IntegrityMismatch:
        raise HTTPException(status_code=409, detail="integrity_mismatch") from None
    if data is None:
        raise HTTPException(status_code=409, detail="bytes_unavailable")
    if sha256_bytes(data) != sha256:
        raise HTTPException(status_code=409, detail="integrity_mismatch")
    with fitz.open(stream=data, filetype="pdf") as doc:
        return {"page_count": doc.page_count}


@router.get("/court/bundles/{bundle_id}/versions/{version_id}/page.png")
async def court_page(bundle_id: uuid.UUID, version_id: uuid.UUID, request: Request, page: int = 0,
                     subject: Subject = Depends(require_subject)) -> Response:
    """One page of a bundled version: verified, watermarked with the reader, logged."""
    now = datetime.now(timezone.utc)
    async with request.app.state.engine.connect() as conn:
        await require_capability(conn, subject, "case.bundle.read", resource_type="court_bundle",
                                 resource_id=str(bundle_id))
        await conn.commit()
        case_id, _ = await _bundled(conn, subject, bundle_id, version_id)
        png = await render_page(conn, request.app.state.blobs, subject=subject, case_id=case_id,
                                version_id=str(version_id), page=page, now=now)
    return Response(content=png, media_type="image/png", headers={"Cache-Control": "no-store, private"})
