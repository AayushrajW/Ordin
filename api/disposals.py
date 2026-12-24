"""Disposal by two people: the records officer proposes, the SHO of the case's station decides
(ADR 0060, closing AR-15 for the case route; the administrator's route is ADR 0049).

Who may decide is `policies/disposal.v1.yaml`, evaluated against the case like every other
decision and logged with the policy that made it. What the policy cannot see - that the
decider is a different person from the proposer, by account and by the human acting, that
the case is still at the station it was proposed at, that the proposer still holds the post -
is checked here and, for the two people, again by the database.

Nothing is destroyed until the approval, and then exactly as before: `record_disposal`, in the
approval's transaction, with the order recorded beside it; the bytes after it commits.
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone

import sqlalchemy as sa
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from api.deps import policy as get_policy
from api.deps import require_capability, require_subject
from domain.enums import AuditAction
from domain.policy import Policy
from domain.subject import Subject
from infra.acting import acting_viewer
from infra.admin_orders import clean_reference, pending_proposal_for, record_order
from infra.audit_log import append_audit
from infra.authz import load_case_facts, load_subject
from infra.decisions import record_decision
from infra.logging_context import current_correlation_id
from infra.notices import notify

log = logging.getLogger("ordin.api.disposals")
router = APIRouter(tags=["disposals"])

PROPOSAL_DAYS = 7


def _actor(subject: Subject) -> str:
    """The human: the administrator viewing as this account, or the account's own holder."""
    return acting_viewer.get() or subject.user_id


async def _station_shos(conn, case_id: str) -> list[str]:
    """The SHO posts of the case's own station: whom a proposal is addressed to."""
    return [str(r) for r in (await conn.execute(sa.text(
        "SELECT p.id FROM post p JOIN case_record c ON c.jurisdiction_id = p.jurisdiction_id "
        "AND c.organization_id = p.organization_id WHERE c.id = :c AND p.kind = 'sho'"),
        {"c": case_id})).scalars()]


async def _pending_elsewhere(conn, version_id: str) -> bool:
    """A proposal for this version waiting on the administrator's route (ADR 0049)."""
    return bool(await pending_proposal_for(conn, kind="disposal", key="version_id", value=str(version_id)))


async def propose_disposal(request: Request, subject: Subject, policy: Policy, version_id: str, body) -> JSONResponse:
    """The records officer's half. Called by `POST /versions/{id}/dispose`."""
    from api.documents import _require_original, _resolve_version, disposal_blocked

    now = datetime.now(timezone.utc)
    async with request.app.state.engine.begin() as conn:
        _, case_id, disclosure = await _resolve_version(conn, policy, subject, version_id, now)
        # Destroying a document you are only permitted to see redacted is not a thing to
        # allow, for the same reason attesting to one is not (ADR 0014).
        _require_original(disclosure)
        # Only a records officer's post holds this (policies/capabilities).
        await require_capability(conn, subject, "document.dispose", resource_id=case_id)
        # Asked after the post's right to propose, so a refusal says nothing to anyone else.
        reference = clean_reference(body.order_reference)
        if reference is None:
            raise HTTPException(status_code=400, detail="order_reference_required")
        blocked = await disposal_blocked(conn, version_id)
        if blocked:
            raise HTTPException(status_code=409, detail=blocked)
        await _expire(conn, version_id=version_id)
        if await _pending_elsewhere(conn, version_id) or (await conn.execute(sa.text(
                "SELECT 1 FROM disposal_proposal WHERE version_id = :v AND status = 'pending'"),
                {"v": version_id})).first():
            raise HTTPException(status_code=409, detail="proposal_pending")
        place = (await conn.execute(sa.text("SELECT jurisdiction_id FROM case_record WHERE id = :c"),
                                    {"c": case_id})).scalar_one()
        proposal = str((await conn.execute(sa.text(
            "INSERT INTO disposal_proposal (version_id, case_id, jurisdiction_id, basis, order_reference, "
            "  proposed_by, proposed_by_actor, expires_at) "
            "VALUES (:v, :c, :j, :b, :r, :u, :a, now() + make_interval(days => :d)) RETURNING id"),
            {"v": version_id, "c": case_id, "j": place, "b": body.basis, "r": reference, "u": subject.user_id,
             "a": _actor(subject), "d": PROPOSAL_DAYS})).scalar_one())
        await append_audit(conn, case_id=case_id, actor_id=subject.user_id, action=AuditAction.PROPOSAL_MADE,
                           object_type="disposal_proposal", object_id=proposal)
        await notify(conn, kind="disposal_proposed", case_id=case_id, actor_id=subject.user_id,
                     object_id=version_id, post_ids=await _station_shos(conn, case_id))
    log.info("disposal proposed", extra={"version_id": version_id, "case_id": case_id, "proposal_id": proposal})
    return JSONResponse(status_code=202, content={"proposal_id": proposal, "status": "pending"})


async def _expire(conn, *, version_id: str | None = None, proposal_id: str | None = None) -> None:
    """A proposal past its week is expired when anybody next touches it, as the admin route does."""
    await conn.execute(sa.text(
        "UPDATE disposal_proposal SET status = 'expired', decided_at = now() "
        "WHERE status = 'pending' AND expires_at <= now() "
        "  AND (CAST(:v AS uuid) IS NULL OR version_id = CAST(:v AS uuid)) "
        "  AND (CAST(:p AS uuid) IS NULL OR id = CAST(:p AS uuid))"), {"v": version_id, "p": proposal_id})


async def _proposal(conn, proposal_id: str) -> dict:
    try:
        row = (await conn.execute(sa.text(
            "SELECT id, version_id, case_id, jurisdiction_id, basis, order_reference, proposed_by, "
            "       proposed_by_actor, status, expires_at <= now() AS expired "
            "FROM disposal_proposal WHERE id = CAST(:p AS uuid) FOR UPDATE"), {"p": proposal_id})).mappings().one_or_none()
    except sa.exc.DBAPIError:
        row = None
    if row is None:
        raise HTTPException(status_code=404, detail="no_such_proposal")
    return dict(row)


async def _decider(conn, request: Request, policy: Policy, subject: Subject, row: dict, now: datetime) -> None:
    """The second person: reaches the case with originals, is the SHO of its station by
    `policies/disposal`, and is neither the proposer's account nor the human behind it."""
    from api.documents import _require_original, _resolve_version

    _, case_id, disclosure = await _resolve_version(conn, policy, subject, str(row["version_id"]), now)
    _require_original(disclosure)
    facts = await load_case_facts(conn, subject, case_id, now)
    decision = request.app.state.disposal_policy.evaluate(subject, facts, now)
    await record_decision(conn, decision, subject=subject, resource_type="case", resource_id=case_id,
                          action="document.dispose.approve", correlation_id=current_correlation_id())
    if not decision.allowed:
        await conn.commit()
        raise HTTPException(status_code=403, detail="post_may_not:document.dispose.approve")
    if subject.user_id == str(row["proposed_by"]) or _actor(subject) == str(row["proposed_by_actor"]):
        raise HTTPException(status_code=403, detail="second_person_required")


async def _still_stands(conn, row: dict) -> bool:
    """The case has not moved since, and the proposer still holds the records post there."""
    place = (await conn.execute(sa.text("SELECT jurisdiction_id FROM case_record WHERE id = :c"),
                                {"c": row["case_id"]})).scalar_one()
    proposer = await load_subject(conn, str(row["proposed_by"]))
    return (place == row["jurisdiction_id"] and proposer is not None and proposer.is_active
            and proposer.can("document.dispose") and str(proposer.jurisdiction_id) == str(place))


async def _close(conn, proposal_id: str, status: str, subject: Subject) -> None:
    await conn.execute(sa.text(
        "UPDATE disposal_proposal SET status = :s, decided_by = :u, decided_by_actor = :a, decided_at = now() "
        "WHERE id = :p"), {"s": status, "u": subject.user_id, "a": _actor(subject), "p": proposal_id})


@router.post("/disposals/{proposal_id}/approve")
async def approve(proposal_id: str, request: Request, subject: Subject = Depends(require_subject),
                  policy: Policy = Depends(get_policy)):
    """The SHO approves: the disposal happens now, and the order is recorded with it."""
    from api.documents import DISPOSAL_NOTE_RETAINED_HERE, DISPOSAL_NOTE_UNDISCLOSED, record_disposal, vault_of
    from infra.vault import destroy_unshared

    now = datetime.now(timezone.utc)
    engine = request.app.state.engine
    async with engine.begin() as conn:
        row = await _proposal(conn, proposal_id)
        await _decider(conn, request, policy, subject, row, now)
        if row["status"] != "pending":
            raise HTTPException(status_code=409, detail="proposal_not_pending")
        if row["expired"]:
            await _expire(conn, proposal_id=proposal_id)
            await conn.commit()
            raise HTTPException(status_code=409, detail="proposal_expired")
        if not await _still_stands(conn, row):
            await conn.execute(sa.text("UPDATE disposal_proposal SET status = 'lapsed', decided_at = now() "
                                       "WHERE id = :p"), {"p": proposal_id})
            await conn.commit()
            raise HTTPException(status_code=409, detail="proposal_lapsed")
        if await _pending_elsewhere(conn, str(row["version_id"])):
            raise HTTPException(status_code=409, detail="proposal_pending")
        version_id, case_id = str(row["version_id"]), str(row["case_id"])
        sha256, vault_sha256, shared_here = await record_disposal(
            conn, actor_id=subject.user_id, case_id=case_id, version_id=version_id, basis=row["basis"], now=now,
            disposed_by=str(row["proposed_by"]), approved_by=subject.user_id, proposal_id=proposal_id)
        await record_order(conn, kind="disposal", reference=row["order_reference"], object_type="document_version",
                           object_id=version_id, issued_by=subject.user_id, jurisdiction_ids={row["jurisdiction_id"]})
        await _close(conn, proposal_id, "approved", subject)
        await append_audit(conn, case_id=case_id, actor_id=subject.user_id, action=AuditAction.PROPOSAL_APPROVED,
                           object_type="disposal_proposal", object_id=proposal_id)
        proposer = await load_subject(conn, str(row["proposed_by"]))
        await notify(conn, kind="disposal_decided", case_id=case_id, actor_id=subject.user_id, object_id=version_id,
                     post_ids=[proposer.post_id] if proposer and proposer.post_id else [])

    destroyed = await destroy_unshared(engine, request.app.state.blobs, vault_of(request), sha256=sha256,
                                       vault_sha256=vault_sha256)
    log.info("disposal approved", extra={"version_id": version_id, "case_id": case_id, "proposal_id": proposal_id,
                                         "bytes_destroyed": destroyed})
    # As before: definite only where it discloses nothing (api/documents.dispose_version's history).
    return {"version_id": version_id, "lifecycle_state": "disposed", "basis": row["basis"],
            "bytes_destroyed": False if shared_here else None,
            "note": DISPOSAL_NOTE_RETAINED_HERE if shared_here else DISPOSAL_NOTE_UNDISCLOSED}


@router.post("/disposals/{proposal_id}/decline")
async def decline(proposal_id: str, request: Request, subject: Subject = Depends(require_subject),
                  policy: Policy = Depends(get_policy)):
    """The SHO declines: nothing is destroyed, and the proposer is told."""
    now = datetime.now(timezone.utc)
    async with request.app.state.engine.begin() as conn:
        row = await _proposal(conn, proposal_id)
        await _decider(conn, request, policy, subject, row, now)
        if row["status"] != "pending":
            raise HTTPException(status_code=409, detail="proposal_not_pending")
        await _close(conn, proposal_id, "declined", subject)
        await append_audit(conn, case_id=str(row["case_id"]), actor_id=subject.user_id,
                           action=AuditAction.PROPOSAL_DECLINED, object_type="disposal_proposal", object_id=proposal_id)
        proposer = await load_subject(conn, str(row["proposed_by"]))
        await notify(conn, kind="disposal_decided", case_id=str(row["case_id"]), actor_id=subject.user_id,
                     object_id=str(row["version_id"]), post_ids=[proposer.post_id] if proposer and proposer.post_id else [])
    return {"proposal_id": proposal_id, "status": "declined"}


@router.post("/disposals/{proposal_id}/withdraw")
async def withdraw(proposal_id: str, request: Request, subject: Subject = Depends(require_subject),
                   policy: Policy = Depends(get_policy)):
    """The proposer takes it back. Nobody else may."""
    from api.documents import _resolve_version

    now = datetime.now(timezone.utc)
    async with request.app.state.engine.begin() as conn:
        row = await _proposal(conn, proposal_id)
        await _resolve_version(conn, policy, subject, str(row["version_id"]), now)
        if subject.user_id != str(row["proposed_by"]) or _actor(subject) != str(row["proposed_by_actor"]):
            raise HTTPException(status_code=403, detail="not_your_proposal")
        if row["status"] != "pending":
            raise HTTPException(status_code=409, detail="proposal_not_pending")
        await conn.execute(sa.text("UPDATE disposal_proposal SET status = 'withdrawn', decided_at = now() "
                                   "WHERE id = :p"), {"p": proposal_id})
        await append_audit(conn, case_id=str(row["case_id"]), actor_id=subject.user_id,
                           action=AuditAction.PROPOSAL_WITHDRAWN, object_type="disposal_proposal",
                           object_id=proposal_id)
    return {"proposal_id": proposal_id, "status": "withdrawn"}


class PendingOut(BaseModel):
    proposal_id: str
    basis: str
    order_reference: str
    proposed_by: str
    proposed_at: datetime
    expires_at: datetime
    may_decide: bool
    may_withdraw: bool


@router.get("/versions/{version_id}/disposal-proposal")
async def pending_for_version(version_id: str, request: Request, subject: Subject = Depends(require_subject),
                              policy: Policy = Depends(get_policy)) -> PendingOut | None:
    """The proposal waiting on this version, for anyone who reads its originals; None if none."""
    from api.documents import _resolve_version

    now = datetime.now(timezone.utc)
    async with request.app.state.engine.connect() as conn:
        _, case_id, disclosure = await _resolve_version(conn, policy, subject, version_id, now)
        if disclosure != "original":
            await conn.commit()
            return None
        row = (await conn.execute(sa.text(
            "SELECT x.id, x.basis, x.order_reference, x.proposed_by, x.proposed_by_actor, x.proposed_at, x.expires_at, "
            "       u.display_name FROM disposal_proposal x JOIN app_user u ON u.id = x.proposed_by "
            "WHERE x.version_id = :v AND x.status = 'pending' AND x.expires_at > now()"),
            {"v": version_id})).mappings().one_or_none()
        if row is None:
            await conn.commit()
            return None
        facts = await load_case_facts(conn, subject, case_id, now)
        own = subject.user_id == str(row["proposed_by"]) or _actor(subject) == str(row["proposed_by_actor"])
        may_decide = (not own and facts is not None
                      and request.app.state.disposal_policy.evaluate(subject, facts, now).allowed)
        await conn.commit()
    return PendingOut(proposal_id=str(row["id"]), basis=row["basis"], order_reference=row["order_reference"],
                      proposed_by=row["display_name"], proposed_at=row["proposed_at"], expires_at=row["expires_at"],
                      may_decide=may_decide, may_withdraw=own and subject.user_id == str(row["proposed_by"]))


@router.get("/disposals/pending")
async def pending_list(request: Request, subject: Subject = Depends(require_subject),
                       policy: Policy = Depends(get_policy)) -> list[dict]:
    """Proposals waiting on the caller: those they may decide, and their own.

    Inside the query, as every list (invariant 1): the cases are the ones `policies/disposal`
    lets the caller decide, compiled to SQL, plus those `case_read` opens to them with originals
    for their own proposals; levels and unopened identities as on the document itself.
    """
    from infra.authz import AUTHZ_TABLES
    from infra.authz_sql import case_read_filter
    from infra.disclosure import UNMASKED_SQL, unmask_params
    from infra.tables import case_record

    now = datetime.now(timezone.utc)
    deciding = case_read_filter(request.app.state.disposal_policy, subject, case_record, AUTHZ_TABLES, now)
    reading = case_read_filter(policy, subject, case_record, AUTHZ_TABLES, now, originals_only=True)
    async with request.app.state.engine.connect() as conn:
        mine = [r[0] for r in await conn.execute(sa.select(case_record.c.id).where(deciding))]
        open_ = [r[0] for r in await conn.execute(sa.select(case_record.c.id).where(reading))]
        rows = (await conn.execute(sa.text(
            "SELECT x.id, x.version_id, x.basis, x.order_reference, x.proposed_at, x.expires_at, x.proposed_by, "
            "       u.display_name AS proposer, d.id AS document_id, d.title, dv.version_no, c.id AS case_id, "
            "       c.reference, x.case_id = ANY(:mine) AND x.proposed_by <> :me AS may_decide "
            "FROM disposal_proposal x JOIN document_version dv ON dv.id = x.version_id "
            "JOIN document d ON d.id = dv.document_id JOIN case_record c ON c.id = x.case_id "
            "JOIN app_user u ON u.id = x.proposed_by "
            "WHERE x.status = 'pending' AND x.expires_at > now() AND x.case_id = ANY(:open) "
            "  AND (x.case_id = ANY(:mine) OR x.proposed_by = :me) "
            "  AND d.level <= :lvl AND " + UNMASKED_SQL + " ORDER BY x.proposed_at"),
            {"mine": mine, "open": open_, "me": subject.user_id, "lvl": subject.max_level,
             **unmask_params(subject)})).mappings().all() if open_ else []
        await conn.commit()
    return [{"proposal_id": str(r["id"]), "version_id": str(r["version_id"]), "document_id": str(r["document_id"]),
             "title": r["title"], "version_no": r["version_no"], "case_id": str(r["case_id"]),
             "case_reference": r["reference"], "basis": r["basis"], "order_reference": r["order_reference"],
             "proposed_by": r["proposer"], "proposed_at": r["proposed_at"].isoformat(),
             "expires_at": r["expires_at"].isoformat(), "may_decide": bool(r["may_decide"]),
             "own": str(r["proposed_by"]) == subject.user_id} for r in rows]
