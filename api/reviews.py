"""Human authenticity review of documents (slice 12, B3).

A named person examines a document and records whether it is what it claims to be.
Who may is `policies/review.v2.yaml` - an officer designated on the case, or a reviewer
post in the case's organization and jurisdiction - compiled into the queue's SQL so the
queue never lists what the caller may not review (invariant 1). Nobody reviews what
they uploaded (`domain/review.may_review_version`).

**These endpoints are the reviewer post's only way to a document.** case_read does not
admit it, so it gains no upload, field, export or stage power - and everything a
reviewer sees is integrity-checked, watermarked with their name and audited, exactly as
the officer's workbench is. Anyone without a route gets 404, never a hint the document
exists.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

import sqlalchemy as sa
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

from api.deps import require_subject
from api.written import Prose
from domain.enums import AuditAction
from domain.review import CHECKLIST, ReviewInvalid, may_review_version, validate
from domain.subject import Subject
from infra.acting import acting_viewer
from infra.audit_log import append_audit
from infra.authz import AUTHZ_TABLES, load_case_facts
from infra.authz_sql import case_read_filter
from infra.decisions import record_decision
from infra.disclosure import UNMASKED_SQL, unmask_params
from infra.logging_context import current_correlation_id
from infra.tables import case_record

router = APIRouter(tags=["reviews"])
NOT_FOUND = HTTPException(status_code=404, detail="not_found")


class ReviewIn(BaseModel):
    decision: str
    checklist: dict[str, bool] = Field(default_factory=dict)
    reason: Prose | None = Field(default=None, max_length=2000)


async def _uploaders(conn, version_id: str) -> set[str]:
    rows = await conn.execute(
        sa.text("SELECT DISTINCT actor_id FROM audit_event "
                "WHERE action = 'document_uploaded' AND object_id = :v"),
        {"v": version_id},
    )
    return {str(r[0]) for r in rows}


async def _access(conn, request: Request, subject: Subject, version_id: str, at: datetime):
    """(version row, policy decision) for a reviewable version, or 404."""
    try:
        uuid.UUID(str(version_id))
    except ValueError:
        raise NOT_FOUND
    row = (await conn.execute(sa.text(
        "SELECT dv.id, dv.document_id, dv.version_no, dv.sha256, dv.sha3_512, dv.created_at, "
        "       dv.lifecycle_state, d.title, d.doc_class, d.case_id, c.reference "
        "FROM document_version dv JOIN document d ON d.id = dv.document_id "
        "JOIN case_record c ON c.id = d.case_id "
        "WHERE dv.id = :v AND dv.derived_from_version_id IS NULL AND dv.lifecycle_state <> 'disposed' "
        f"  AND d.level <= :lvl AND {UNMASKED_SQL}"),
        {"v": version_id, **unmask_params(subject), "lvl": subject.max_level})).mappings().one_or_none()
    if row is None:
        raise NOT_FOUND
    facts = await load_case_facts(conn, subject, str(row["case_id"]), at)
    if facts is None:
        raise NOT_FOUND
    policy = request.app.state.review_policy
    decision = policy.evaluate(subject, facts, at)
    await record_decision(conn, decision, subject=subject, resource_type="case",
                          resource_id=str(row["case_id"]), action="review",
                          correlation_id=current_correlation_id())
    if not decision.allowed:
        await conn.commit()
        raise NOT_FOUND
    return row, decision


def _route(decision) -> str:
    return "designation" if decision.rule_id == "designated-reviewer" else "reviewer_post"


LATEST = (
    "(SELECT r.decision FROM document_review r WHERE r.version_id = dv.id "
    " ORDER BY r.reviewed_at DESC LIMIT 1)"
)


@router.get("/reviews/queue")
async def review_queue(request: Request, subject: Subject = Depends(require_subject)):
    """Documents the caller may review: waiting, doubtful, and their own recent decisions."""
    at = datetime.now(timezone.utc)
    where = case_read_filter(request.app.state.review_policy, subject, case_record, AUTHZ_TABLES, at)
    # Compiled policy as an IN over case ids, then four eyes, all inside the query.
    sql = sa.text(
        "SELECT dv.id AS version_id, dv.document_id, dv.created_at, d.title, d.doc_class, "
        "       c.id AS case_id, c.reference, " + LATEST + " AS latest, "
        "       (SELECT u.display_name FROM audit_event a JOIN app_user u ON u.id::text = a.actor_id "
        "         WHERE a.action = 'document_uploaded' AND a.object_id = dv.id::text "
        "         ORDER BY a.seq LIMIT 1) AS uploader "
        "FROM document_version dv JOIN document d ON d.id = dv.document_id "
        "JOIN case_record c ON c.id = d.case_id "
        "WHERE dv.derived_from_version_id IS NULL AND dv.lifecycle_state = 'active' "
        "  AND c.id = ANY(:cases) AND d.level <= :lvl AND " + UNMASKED_SQL + " "
        "  AND NOT EXISTS (SELECT 1 FROM audit_event a WHERE a.action = 'document_uploaded' "
        "                  AND a.object_id = dv.id::text AND a.actor_id = :me_text) "
        "ORDER BY dv.created_at"
    )
    async with request.app.state.engine.connect() as conn:
        case_ids = [r[0] for r in await conn.execute(sa.select(case_record.c.id).where(where))]
        rows = (await conn.execute(sql, {"cases": case_ids, "me_text": subject.user_id, **unmask_params(subject),
                                         "lvl": subject.max_level})).mappings().all() if case_ids else []
        mine = (await conn.execute(sa.text(
            "SELECT r.id, r.version_id, r.decision, r.reviewed_at, d.title, c.reference "
            "FROM document_review r JOIN document_version dv ON dv.id = r.version_id "
            "JOIN document d ON d.id = dv.document_id JOIN case_record c ON c.id = r.case_id "
            "WHERE r.reviewer_id = :me AND r.case_id = ANY(:cases) AND d.level <= :lvl AND " + UNMASKED_SQL + " "
            "ORDER BY r.reviewed_at DESC LIMIT 20"), {**unmask_params(subject), "cases": case_ids,
                                                      "lvl": subject.max_level})).mappings().all() \
            if case_ids else []
        await conn.commit()

    def item(r):
        return {"version_id": str(r["version_id"]), "document_id": str(r["document_id"]),
                "title": r["title"], "doc_class": r["doc_class"], "case_id": str(r["case_id"]),
                "case_reference": r["reference"], "uploaded_at": r["created_at"].isoformat(),
                "uploader": r["uploader"], "state": r["latest"] or "pending"}

    pending = [item(r) for r in rows if r["latest"] is None]
    doubtful = [item(r) for r in rows if r["latest"] == "doubtful"]
    return {
        "items": pending,
        "doubtful": doubtful,
        "mine": [{"review_id": str(r["id"]), "version_id": str(r["version_id"]), "decision": r["decision"],
                  "reviewed_at": r["reviewed_at"].isoformat(), "title": r["title"],
                  "case_reference": r["reference"]} for r in mine],
        "counts": {
            "pending": len(pending), "doubtful": len(doubtful),
            "accepted": sum(1 for r in rows if r["latest"] == "accepted"),
            "rejected": sum(1 for r in rows if r["latest"] == "rejected"),
        },
        "checklist": CHECKLIST,
    }


@router.get("/reviews/{version_id}")
async def review_detail(version_id: str, request: Request, subject: Subject = Depends(require_subject)):
    """Everything a reviewer needs beside the page: provenance, both digests, integrity, history."""
    from api.documents import _read_blob, IntegrityMismatch  # noqa: F401
    from domain.integrity import AnchorFacts, VersionFacts, verify_version

    at = datetime.now(timezone.utc)
    async with request.app.state.engine.connect() as conn:
        row, decision = await _access(conn, request, subject, version_id, at)
        uploaders = await _uploaders(conn, version_id)
        uploader_names = [r[0] for r in await conn.execute(sa.text(
            "SELECT u.display_name || ' (' || coalesce(p.title, '-') || ')' FROM app_user u "
            "LEFT JOIN post p ON p.id = u.post_id WHERE u.id = ANY(:ids)"),
            {"ids": [uuid.UUID(u) for u in uploaders]})] if uploaders else []
        anchor = (await conn.execute(sa.text(
            "SELECT a.content_sha256, EXISTS (SELECT 1 FROM disposition x WHERE x.version_id = :v) "
            "FROM anchor_record a WHERE a.version_id = :v"), {"v": version_id})).one_or_none()
        signature = (await conn.execute(sa.text(
            "SELECT algorithm FROM version_signature WHERE version_id = :v"), {"v": version_id})).scalar_one_or_none()
        history = (await conn.execute(sa.text(
            "SELECT r.decision, r.reason, r.checklist, r.route, r.reviewed_at, "
            "       u.display_name || ' (' || coalesce(p.title, '-') || ')' AS reviewer "
            "FROM document_review r JOIN app_user u ON u.id = r.reviewer_id "
            "LEFT JOIN post p ON p.id = u.post_id WHERE r.version_id = :v "
            "ORDER BY r.reviewed_at DESC"), {"v": version_id})).mappings().all()
        await conn.commit()

    live = request.app.state.blobs.digests_of_stored(row["sha256"])
    verdict = verify_version(VersionFacts(
        version_id=version_id, lifecycle_state=row["lifecycle_state"], recorded_sha256=row["sha256"],
        anchor=AnchorFacts(anchor[0]) if anchor else None, live_sha256=live[0] if live else None,
        disposition_recorded=bool(anchor[1]) if anchor else False,
        recorded_sha3_512=row["sha3_512"], live_sha3_512=live[1] if live else None,
    ))
    pages = 0
    data = None
    try:
        from api.documents import _read_blob
        data = _read_blob(request.app.state.blobs, row["sha256"])
    except Exception:  # noqa: BLE001 - the verdict above already says why
        data = None
    if data is not None:
        import fitz

        with fitz.open(stream=data, filetype="pdf") as doc:
            pages = doc.page_count

    return {
        "version_id": version_id, "document_id": str(row["document_id"]), "title": row["title"],
        "doc_class": row["doc_class"], "version_no": row["version_no"],
        "case_id": str(row["case_id"]), "case_reference": row["reference"],
        "uploaded_at": row["created_at"].isoformat(), "uploaded_by": uploader_names,
        "sha256": row["sha256"], "sha3_512": row["sha3_512"],
        "integrity": {"state": verdict.state.value, "detail": verdict.detail},
        "signature": signature,
        "page_count": pages,
        "route": _route(decision),
        "may_decide": may_review_version(subject.user_id, uploaders),
        "state": history[0]["decision"] if history else "pending",
        "history": [{"decision": h["decision"], "reason": h["reason"], "checklist": h["checklist"],
                     "route": h["route"], "reviewed_at": h["reviewed_at"].isoformat(),
                     "reviewer": h["reviewer"]} for h in history],
        "checklist": CHECKLIST,
    }


@router.get("/reviews/{version_id}/page.png")
async def review_page(version_id: str, request: Request, page: int = 0,
                      subject: Subject = Depends(require_subject)) -> Response:
    """The page, as the officer's workbench renders it: verified, watermarked, audited."""
    import fitz

    from api.documents import IntegrityMismatch, _read_blob, _watermark, page_zoom
    from infra.blobstore import sha256_bytes

    at = datetime.now(timezone.utc)
    async with request.app.state.engine.connect() as conn:
        row, _ = await _access(conn, request, subject, version_id, at)
        viewer = (await conn.execute(sa.text(
            "SELECT u.display_name || ' (' || p.title || ')' FROM app_user u "
            "JOIN post p ON p.id = u.post_id WHERE u.id = :u"),
            # The person really looking: the administrator, while viewing as someone (ADR 0043).
            {"u": acting_viewer.get() or subject.user_id})).scalar_one()
        try:
            data = _read_blob(request.app.state.blobs, row["sha256"])
        except IntegrityMismatch:
            await conn.commit()
            raise HTTPException(status_code=409, detail="integrity_mismatch") from None
        if data is None:
            await conn.commit()
            raise HTTPException(status_code=409, detail="bytes_unavailable")
        if sha256_bytes(data) != row["sha256"]:
            await conn.commit()
            raise HTTPException(status_code=409, detail="integrity_mismatch")
        with fitz.open(stream=data, filetype="pdf") as doc:
            if page < 0 or page >= doc.page_count:
                await conn.commit()
                raise NOT_FOUND
        await append_audit(conn, case_id=row["case_id"], actor_id=subject.user_id,
                           action=AuditAction.DOCUMENT_VIEWED, object_type="document_version",
                           object_id=version_id)
        await conn.commit()

    with fitz.open(stream=data, filetype="pdf") as doc:
        target = doc[page]
        _watermark(target, viewer=viewer, stamp=at.strftime("%Y-%m-%d %H:%M UTC"))
        zoom = page_zoom(target.rect.width, target.rect.height)
        png = target.get_pixmap(matrix=fitz.Matrix(zoom, zoom)).tobytes("png")
    return Response(content=png, media_type="image/png", headers={"Cache-Control": "no-store, private"})


@router.post("/reviews/{version_id}", status_code=201)
async def submit_review(version_id: str, body: ReviewIn, request: Request,
                        subject: Subject = Depends(require_subject)):
    """Record a named person's authenticity decision. Append-only; the latest is the state."""
    at = datetime.now(timezone.utc)
    async with request.app.state.engine.connect() as conn:
        row, decision = await _access(conn, request, subject, version_id, at)
        if not may_review_version(subject.user_id, await _uploaders(conn, version_id)):
            await conn.commit()
            raise HTTPException(status_code=409, detail="four_eyes")
        try:
            review = validate(body.decision, body.checklist, body.reason)
        except ReviewInvalid as invalid:
            await conn.commit()
            raise HTTPException(status_code=422, detail=invalid.code) from None
        review_id = uuid.uuid4()
        import json

        await conn.execute(sa.text(
            "INSERT INTO document_review (id, version_id, case_id, reviewer_id, decision, route, "
            " checklist, reason, policy_id, rule_id, reviewed_at) "
            "VALUES (:i, :v, :c, :u, :d, :r, CAST(:k AS json), :why, :p, :rule, :at)"),
            {"i": review_id, "v": version_id, "c": row["case_id"], "u": subject.user_id,
             "d": review.decision.value, "r": _route(decision), "k": json.dumps(review.checklist),
             "why": review.reason, "p": f"{decision.policy_id} v{decision.policy_version}",
             "rule": decision.rule_id, "at": at})
        await append_audit(conn, case_id=row["case_id"], actor_id=subject.user_id,
                           action=AuditAction.DOCUMENT_REVIEWED, object_type="document_review",
                           object_id=review_id)
        await conn.commit()
    return {"review_id": str(review_id), "decision": review.decision.value, "route": _route(decision)}
