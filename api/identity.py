"""Opening a protected identity, and the notices that say it was opened (slice 14, P4).

An L3 document is masked for everybody: they are told it is there, its class and its
safe fields, and nothing that names anyone. Opening it takes a post that may
(`identity.unmask`), a written reason and a window; the reason is kept, the act goes on
the audit chain, and the nearest supervising post is told at once.

The masking itself is not here. It is `infra/disclosure.effective_disclosure`, which
every route to a document already passes through.
"""
from __future__ import annotations

import logging
import re
import uuid
from datetime import datetime, timedelta, timezone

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
from infra.authz import classification_policy, original_case_ids
from infra.notices import notify, supervisors_of

log = logging.getLogger("ordin.api.identity")
router = APIRouter(tags=["protected identities"])

# Mirrors migration 0023's CHECK.
MINIMUM_REASON = 20


class UnmaskRequest(BaseModel):
    reason: str = Field(max_length=1000)
    minutes: int = Field(default=60, ge=5, le=480)

    @field_validator("reason")
    @classmethod
    def _written(cls, value: str) -> str:
        if len(value.strip()) < MINIMUM_REASON:
            raise ValueError(f"write the reason, at least {MINIMUM_REASON} characters")
        if "\x00" in value:
            raise ValueError("not text")
        return no_full_aadhaar(value.strip())


async def _unmask(conn, subject: Subject, *, case_id: str, document_id: str | None,
                  body: UnmaskRequest) -> dict:
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(minutes=body.minutes)
    record_id = str(uuid.uuid4())
    await conn.execute(sa.text(
        "INSERT INTO identity_unmask (id, case_id, document_id, actor_id, post_id, reason, declared_at, expires_at) "
        "VALUES (:i, :c, :d, :u, :p, :r, :t, :e)"),
        {"i": record_id, "c": case_id, "d": document_id, "u": subject.user_id, "p": subject.post_id,
         "r": body.reason, "t": now, "e": expires_at})
    # The chain carries the record's id, never the reason (invariant 4).
    await append_audit(conn, case_id=case_id, actor_id=subject.user_id,
                       action=AuditAction.IDENTITY_UNMASKED, object_type="identity_unmask",
                       object_id=record_id)
    told = await notify(conn, kind="identity_unmasked", case_id=case_id, actor_id=subject.user_id,
                        object_id=record_id, post_ids=await supervisors_of(conn, subject))
    log.info("identity unmasked", extra={"actor": subject.user_id, "case_id": case_id,
                                         "record_id": record_id, "supervisors_told": told})
    return {"unmasked": True, "expires_at": expires_at.isoformat(), "supervisors_told": told}


@router.post("/documents/{document_id}/unmask", status_code=201)
async def unmask_document(
    document_id: uuid.UUID, body: UnmaskRequest, request: Request,
    subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy),
):
    """Open one protected document, for a while, with a reason that stays."""
    async with request.app.state.engine.begin() as conn:
        row = (await conn.execute(sa.text(
            "SELECT case_id, level FROM document WHERE id = :d AND level <= :lvl"),
            {"d": str(document_id), "lvl": subject.max_level})).mappings().one_or_none()
        if row is None:
            raise NOT_FOUND
        case_id = str(row["case_id"])
        await _open_case(conn, policy, subject, case_id)
        await require_capability(conn, subject, "identity.unmask", resource_id=case_id)
        if row["level"] < PROTECTED_LEVEL:
            raise HTTPException(status_code=409, detail="not_protected")
        return await _unmask(conn, subject, case_id=case_id, document_id=str(document_id), body=body)


@router.post("/cases/{case_id}/diary/unmask", status_code=201)
async def unmask_diary(
    case_id: str, body: UnmaskRequest, request: Request,
    subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy),
):
    """Open the diary of a case that protects an identity. One reason covers the diary,
    and none of the case's documents."""
    from api.diary import diary_level

    async with request.app.state.engine.begin() as conn:
        await _open_case(conn, policy, subject, case_id)
        level = await diary_level(conn, case_id)
        if level > subject.max_level:
            raise NOT_FOUND
        await require_capability(conn, subject, "identity.unmask", resource_id=case_id)
        if level < PROTECTED_LEVEL:
            raise HTTPException(status_code=409, detail="not_protected")
        return await _unmask(conn, subject, case_id=case_id, document_id=None, body=body)


# --- what a masked document may still say -------------------------------------------


A_DATE = re.compile(r"\d{1,2}[-/. ](\d{1,2}|[A-Za-z]{3,9})[-/. ,]{1,2}\d{2,4}|\d{4}-\d{2}-\d{2}")
A_PROVISION = re.compile(r"(BNSS|BNS|BSA) \d{1,3}[A-Z]?")


def _plain(value: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", value.upper())


def safe_to_show(field_key: str, value: str, *, case_reference: str) -> bool:
    """Listed as open, and the value is really that kind of thing.

    Comparing against names the case already holds was the first attempt, and held
    nothing when nobody had labelled the name. What a date looks like does not depend on
    knowing whose name to look for.
    """
    if not classification_policy().shows_field(field_key):
        return False
    if field_key == "case_reference":
        # The case's own, which the reader can see anyway - and nothing after it. `_plain`
        # drops what is not a Latin letter or a digit, a name in Hindi included.
        return value.isascii() and _plain(value) == _plain(case_reference)
    shape = A_DATE if field_key.startswith("date_") else A_PROVISION
    return shape.fullmatch(value.strip()) is not None


async def masked_fields(conn, document_id: str) -> list[dict]:
    """The latest original's fields: the few that name nobody, and the rest as `None`."""
    from domain.extraction import EXTRACTORS

    rows = (await conn.execute(sa.text(
        "SELECT DISTINCT ON (f.field_key) f.field_key, f.value, c.reference FROM extracted_field f "
        "JOIN case_record c ON c.id = f.case_id "
        "WHERE f.version_id = (SELECT id FROM document_version WHERE document_id = :d "
        "  AND derived_from_version_id IS NULL ORDER BY version_no DESC LIMIT 1) "
        "ORDER BY f.field_key, (f.source = 'human') DESC"), {"d": document_id})).mappings().all()
    # A key somebody typed can itself be a name, so only the system's own are echoed.
    known = {e.key for e in EXTRACTORS}
    return [{
        "field_key": r["field_key"] if r["field_key"] in known or shown else "other",
        "value": r["value"] if shown else None,
    } for r in rows for shown in [safe_to_show(r["field_key"], r["value"], case_reference=r["reference"])]]


# --- notices ------------------------------------------------------------------------


# Addressed to the post the reader holds now, never to their own act. The last line is
# the administrator's: what nobody supervises.
MINE = (
    "n.actor_id <> CAST(:me AS uuid) AND ("
    "  (n.recipient_post_id = CAST(:post AS uuid) "
    "   AND coalesce(n.recipient_user_id, CAST(:me AS uuid)) = CAST(:me AS uuid))"
    "  OR (n.recipient_post_id IS NULL AND :administers))"
)


def _mine(subject: Subject) -> dict:
    return {"me": subject.user_id, "post": subject.post_id, "administers": subject.post_is_administrative}


@router.get("/notices/count")
async def notice_count(request: Request, subject: Subject = Depends(require_subject)):
    async with request.app.state.engine.connect() as conn:
        unseen = (await conn.execute(sa.text(
            f"SELECT count(*) FROM notice n WHERE n.seen_at IS NULL AND {MINE}"), _mine(subject))).scalar_one()
    return {"unseen": unseen}


@router.get("/notices")
async def list_notices(
    request: Request, subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy),
):
    """What the holder of this post has been told, newest first.

    The case's reference and the written reason appear only where the reader may open
    that case's originals, decided inside the query. Everyone else learns who acted and
    when, which is enough to pick up a telephone.
    """
    openable = original_case_ids(policy, subject, datetime.now(timezone.utc))
    async with request.app.state.engine.connect() as conn:
        cases = [str(r) for r in (await conn.execute(openable)).scalars()]
        rows = (await conn.execute(sa.text(
            "SELECT n.id, n.kind, n.created_at, n.seen_at, u.display_name AS actor, p.title AS post, "
            "       j.name AS station, c.id AS case_id, c.reference, "
            "       c.id = ANY(CAST(:cases AS uuid[])) AS openable, "
            "       CASE n.kind WHEN 'identity_unmasked' THEN x.reason "
            "                   WHEN 'seal_broken' THEN b.justification "
            "                   WHEN 'access_given' THEN coalesce(ca.purpose, ag.purpose) END AS reason, "
            "       coalesce(x.expires_at, b.expires_at, ca.valid_to, ag.expires_at) AS until, d.doc_class "
            "FROM notice n JOIN app_user u ON u.id = n.actor_id LEFT JOIN post p ON p.id = u.post_id "
            "JOIN case_record c ON c.id = n.case_id JOIN jurisdiction j ON j.id = c.jurisdiction_id "
            "LEFT JOIN identity_unmask x ON n.kind = 'identity_unmasked' AND x.id = n.object_id "
            "LEFT JOIN document d ON d.id = x.document_id "
            "LEFT JOIN break_glass_access b ON n.kind = 'seal_broken' AND b.id = n.object_id "
            "LEFT JOIN case_assignment ca ON n.kind = 'access_given' AND ca.id = n.object_id "
            "LEFT JOIN access_grant ag ON n.kind = 'access_given' AND ag.id = n.object_id "
            f"WHERE {MINE} ORDER BY n.created_at DESC LIMIT 100"),
            {**_mine(subject), "cases": cases})).mappings().all()
    return [{
        "id": str(r["id"]), "kind": r["kind"], "at": r["created_at"].isoformat(),
        "seen": r["seen_at"] is not None, "actor": r["actor"], "post": r["post"], "station": r["station"],
        "case_id": str(r["case_id"]) if r["openable"] else None,
        "case_reference": r["reference"] if r["openable"] else None,
        "reason": r["reason"] if r["openable"] else None,
        # The class, never the title: an uploaded file's name can be the victim's.
        "document_class": r["doc_class"] if r["openable"] else None,
        "until": r["until"].isoformat() if r["until"] else None,
    } for r in rows]


@router.post("/notices/seen")
async def mark_seen(request: Request, subject: Subject = Depends(require_subject)):
    """Everything on this post's list has been looked at. Who looked is kept."""
    async with request.app.state.engine.begin() as conn:
        done = (await conn.execute(sa.text(
            "UPDATE notice n SET seen_at = now(), seen_by = CAST(:me AS uuid) "
            f"WHERE n.seen_at IS NULL AND {MINE} RETURNING n.id"), _mine(subject))).scalars().all()
    return {"seen": len(done)}
