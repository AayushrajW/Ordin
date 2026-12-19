"""Work across stations (slice 15): moving a case, and bringing someone in.

**Transfer.** The SHO of the case's station asks another station to take it, with a
reason. Nothing moves until the receiving station's SHO accepts. Then the case belongs to
the new station: its SHO, officers and supervisors read it, and the old station's
designations end. Either side can stop it while it is pending - the sender by cancelling,
the receiver by declining.

**Access.** The SHO or investigating officer can bring an officer of another station in
to work the case (`assist`: originals, a purpose, at most 90 days). They, and the
supervising posts, can give anyone in the same police organization a read-only view
(`read`: redacted copies, a purpose, at most 30 days). Another organization - prosecution,
court, laboratory - is still reached only through an administrator's grant.

Who may do each is `policies/capabilities` (`case.transfer`, `case.assist`, `case.share`).
Whether what was given actually opens the case is asked of `ordin.case_read` inside the
transaction that wrote it, and rolled back if it would not.
"""
from __future__ import annotations

import dataclasses
import logging
import uuid
from datetime import datetime, timedelta, timezone

import sqlalchemy as sa
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field, field_validator

from api.deps import policy as get_policy
from api.deps import require_capability, require_subject
from api.postings import NOT_FOUND, _open_case
from api.written import Prose, no_full_aadhaar
from domain.enums import AuditAction
from domain.policy import Policy
from domain.subject import Subject
from infra.audit_log import append_audit
from infra.authz import capability_policy, load_case_facts, load_subject
from infra.notices import notify

log = logging.getLogger("ordin.api.transfers")
router = APIRouter(tags=["cross-station work"])

MAX_ASSIST_DAYS = 90
MAX_READ_DAYS = 30


def _written(value: str, least: int, what: str) -> str:
    value = value.strip()
    if len(value) < least:
        raise ValueError(f"write {what}, at least {least} characters")
    if any(ord(c) < 32 and c not in "\n\t" for c in value):
        raise ValueError("not text")
    return no_full_aadhaar(value)


# --- transfer -----------------------------------------------------------------------------


class TransferRequest(BaseModel):
    to_jurisdiction_id: uuid.UUID
    reason: str = Field(max_length=1000)

    @field_validator("reason")
    @classmethod
    def _why(cls, value: str) -> str:
        return _written(value, 20, "why it should move")


class Remark(BaseModel):
    remark: Prose = Field(default="", max_length=500)


async def _station_posts(conn, *, organization_id, jurisdiction_id) -> list[str]:
    """The posts at a station that hold `case.transfer` and somebody active in them."""
    rows = await conn.execute(sa.text(
        "SELECT p.id FROM post p WHERE p.organization_id = :o AND p.jurisdiction_id = :j "
        "AND p.kind = ANY(:k) AND EXISTS (SELECT 1 FROM app_user u WHERE u.post_id = p.id AND u.is_active)"),
        {"o": organization_id, "j": jurisdiction_id, "k": capability_policy().kinds_with("case.transfer")})
    return [str(r[0]) for r in rows]


@router.get("/cases/{case_id}/transfer")
async def transfer_status(
    case_id: str, request: Request,
    subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy),
):
    """Where this case could go, and whether a request is already waiting."""
    async with request.app.state.engine.connect() as conn:
        await _open_case(conn, policy, subject, case_id)
        await require_capability(conn, subject, "case.transfer", resource_id=case_id)
        await conn.commit()
        pending = (await conn.execute(sa.text(
            "SELECT t.id, t.reason, t.requested_at, j.name AS station, u.display_name AS requester "
            "FROM case_transfer t JOIN jurisdiction j ON j.id = t.to_jurisdiction_id "
            "JOIN app_user u ON u.id = t.requested_by WHERE t.case_id = :c AND t.state = 'pending'"),
            {"c": case_id})).mappings().one_or_none()
        stations = (await conn.execute(sa.text(
            "SELECT j.id, j.name, j.code, pj.name AS division FROM jurisdiction j "
            "JOIN case_record c ON c.id = :c LEFT JOIN jurisdiction pj ON pj.id = j.parent_id "
            "WHERE j.level = 'station' AND j.id <> c.jurisdiction_id AND EXISTS ("
            "  SELECT 1 FROM post p WHERE p.jurisdiction_id = j.id AND p.organization_id = c.organization_id) "
            "ORDER BY pj.name NULLS LAST, j.name"), {"c": case_id})).mappings().all()
        history = (await conn.execute(sa.text(
            "SELECT t.state, t.requested_at, t.decided_at, t.remark, f.name AS from_station, "
            "       d.name AS to_station FROM case_transfer t JOIN jurisdiction f ON f.id = t.from_jurisdiction_id "
            "JOIN jurisdiction d ON d.id = t.to_jurisdiction_id WHERE t.case_id = :c AND t.state <> 'pending' "
            "ORDER BY t.requested_at DESC LIMIT 10"), {"c": case_id})).mappings().all()
    return {
        "pending": None if pending is None else {
            "transfer_id": str(pending["id"]), "to_station": pending["station"], "reason": pending["reason"],
            "requested_by": pending["requester"], "requested_at": pending["requested_at"].isoformat()},
        "stations": [{"jurisdiction_id": str(s["id"]), "name": s["name"], "code": s["code"],
                      "division": s["division"]} for s in stations],
        "history": [{"state": h["state"], "from": h["from_station"], "to": h["to_station"],
                     "at": (h["decided_at"] or h["requested_at"]).isoformat(), "remark": h["remark"]}
                    for h in history],
    }


@router.post("/cases/{case_id}/transfer", status_code=201)
async def request_transfer(
    case_id: str, body: TransferRequest, request: Request,
    subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy),
):
    """Ask another station to take this case. Nothing moves yet."""
    async with request.app.state.engine.begin() as conn:
        await _open_case(conn, policy, subject, case_id)
        await require_capability(conn, subject, "case.transfer", resource_id=case_id)
        case = (await conn.execute(sa.text(
            "SELECT organization_id, jurisdiction_id, state FROM case_record WHERE id = :c FOR NO KEY UPDATE"),
            {"c": case_id})).mappings().one()
        if case["state"] == "closed":
            raise HTTPException(status_code=409, detail="case_closed")
        target = (await conn.execute(sa.text("SELECT level FROM jurisdiction WHERE id = :j"),
                                     {"j": body.to_jurisdiction_id})).scalar_one_or_none()
        if target != "station":
            raise HTTPException(status_code=400, detail="not_a_station")
        if str(body.to_jurisdiction_id) == str(case["jurisdiction_id"]):
            raise HTTPException(status_code=400, detail="already_there")
        receivers = await _station_posts(conn, organization_id=case["organization_id"],
                                         jurisdiction_id=body.to_jurisdiction_id)
        transfer_id = str(uuid.uuid4())
        try:
            async with conn.begin_nested():
                await conn.execute(sa.text(
                    "INSERT INTO case_transfer (id, case_id, from_jurisdiction_id, to_jurisdiction_id, reason, requested_by) "
                    "VALUES (:i, :c, :f, :t, :r, :u)"),
                    {"i": transfer_id, "c": case_id, "f": case["jurisdiction_id"], "t": body.to_jurisdiction_id,
                     "r": body.reason, "u": subject.user_id})
        except sa.exc.IntegrityError:
            raise HTTPException(status_code=409, detail="transfer_pending") from None
        await append_audit(conn, case_id=case_id, actor_id=subject.user_id, action=AuditAction.TRANSFER_REQUESTED,
                           object_type="case_transfer", object_id=transfer_id)
        told = 0
        if receivers:
            told = await notify(conn, kind="transfer_requested", case_id=case_id, actor_id=subject.user_id,
                                object_id=transfer_id, post_ids=receivers)
    log.info("transfer requested", extra={"actor": subject.user_id, "case_id": case_id, "transfer_id": transfer_id})
    return {"transfer_id": transfer_id, "state": "pending", "told": told}


@router.get("/transfers/incoming")
async def incoming_transfers(request: Request, subject: Subject = Depends(require_subject)):
    """Cases other stations have asked this station to take.

    The receiving SHO cannot open the case yet, so they are shown what they need to
    decide and no more: the reference, where it comes from, who asks and why, and how
    much it holds.
    """
    async with request.app.state.engine.connect() as conn:
        await require_capability(conn, subject, "case.transfer", resource_type="jurisdiction",
                                 resource_id=subject.jurisdiction_id)
        await conn.commit()
        rows = (await conn.execute(sa.text(
            "SELECT t.id, t.reason, t.requested_at, c.reference, c.state, c.access_class, f.name AS from_station, "
            "       d.name AS to_station, u.display_name AS requester, p.title AS requester_post, "
            "       (SELECT count(*) FROM document x WHERE x.case_id = c.id) AS documents "
            "FROM case_transfer t JOIN case_record c ON c.id = t.case_id "
            "JOIN jurisdiction f ON f.id = t.from_jurisdiction_id JOIN jurisdiction d ON d.id = t.to_jurisdiction_id "
            "JOIN app_user u ON u.id = t.requested_by LEFT JOIN post p ON p.id = u.post_id "
            "WHERE t.state = 'pending' AND c.organization_id = CAST(:o AS uuid) "
            "  AND (t.to_jurisdiction_id = CAST(:j AS uuid) OR :all) ORDER BY t.requested_at"),
            {"o": subject.organization_id, "j": subject.jurisdiction_id, "all": subject.exploring})).mappings().all()
    return [{
        "transfer_id": str(r["id"]), "reference": r["reference"], "case_state": r["state"],
        "sealed": r["access_class"] == "sealed", "from_station": r["from_station"], "to_station": r["to_station"],
        "requested_by": r["requester"], "requester_post": r["requester_post"], "reason": r["reason"],
        "requested_at": r["requested_at"].isoformat(), "documents": r["documents"],
    } for r in rows]


async def _pending(conn, transfer_id: uuid.UUID):
    row = (await conn.execute(sa.text(
        "SELECT t.*, c.organization_id, c.jurisdiction_id AS now_at FROM case_transfer t "
        "JOIN case_record c ON c.id = t.case_id WHERE t.id = :t FOR UPDATE OF t"),
        {"t": str(transfer_id)})).mappings().one_or_none()
    if row is None:
        raise NOT_FOUND
    return row


async def _as_receiver(conn, subject: Subject, transfer_id: uuid.UUID):
    """A pending request addressed to the station this person is SHO of; or 404."""
    t = await _pending(conn, transfer_id)
    here = str(t["organization_id"]) == subject.organization_id and (
        str(t["to_jurisdiction_id"]) == subject.jurisdiction_id or subject.exploring)
    if not here:
        raise NOT_FOUND
    await require_capability(conn, subject, "case.transfer", resource_id=str(t["case_id"]))
    if t["state"] != "pending":
        raise HTTPException(status_code=409, detail=f"transfer_{t['state']}")
    return t


async def _decide(conn, subject: Subject, t, state: str, remark: str | None) -> None:
    await conn.execute(sa.text(
        "UPDATE case_transfer SET state = :s, decided_by = :u, decided_at = now(), remark = :r WHERE id = :t"),
        {"s": state, "u": subject.user_id, "r": remark or None, "t": str(t["id"])})
    # The request has been dealt with, by whoever dealt with it: it no longer waits on
    # anybody's list as unread.
    await conn.execute(sa.text(
        "UPDATE notice SET seen_at = now(), seen_by = :u WHERE object_id = :t AND kind = 'transfer_requested' "
        "AND seen_at IS NULL"), {"u": subject.user_id, "t": str(t["id"])})


async def _tell_sender(conn, subject: Subject, t, kind: str) -> None:
    requester_post = (await conn.execute(sa.text("SELECT post_id FROM app_user WHERE id = :u"),
                                         {"u": t["requested_by"]})).scalar_one_or_none()
    posts = await _station_posts(conn, organization_id=t["organization_id"], jurisdiction_id=t["from_jurisdiction_id"])
    if requester_post and str(requester_post) not in posts:
        posts.append(str(requester_post))
    if posts:
        await notify(conn, kind=kind, case_id=str(t["case_id"]), actor_id=subject.user_id,
                     object_id=str(t["id"]), post_ids=posts)


@router.post("/transfers/{transfer_id}/accept")
async def accept_transfer(transfer_id: uuid.UUID, request: Request, subject: Subject = Depends(require_subject)):
    """Take the case. It is this station's from now on, and no longer the other's."""
    async with request.app.state.engine.begin() as conn:
        t = await _as_receiver(conn, subject, transfer_id)
        case_id = str(t["case_id"])
        moved = (await conn.execute(sa.text(
            "UPDATE case_record SET jurisdiction_id = :to WHERE id = :c AND jurisdiction_id = :from RETURNING id"),
            {"to": t["to_jurisdiction_id"], "c": case_id, "from": t["from_jurisdiction_id"]})).scalar_one_or_none()
        if moved is None:
            # It was moved some other way while the request waited.
            await _decide(conn, subject, t, "cancelled", "The case had already left the sending station.")
            raise HTTPException(status_code=409, detail="case_moved_meanwhile")
        # A station designation holds only within the station; it would stop opening the
        # case on its own. Closing it says so on the record and in every count.
        ended = (await conn.execute(sa.text(
            "UPDATE case_assignment SET valid_to = now() WHERE case_id = :c AND scope = 'station' "
            "AND (valid_to IS NULL OR valid_to > now()) RETURNING id"), {"c": case_id})).scalars().all()
        await _decide(conn, subject, t, "accepted", None)
        await append_audit(conn, case_id=case_id, actor_id=subject.user_id, action=AuditAction.CASE_TRANSFERRED,
                           object_type="case_transfer", object_id=str(transfer_id))
        await _tell_sender(conn, subject, t, "transfer_accepted")
    log.info("case transferred", extra={"actor": subject.user_id, "case_id": case_id,
                                        "transfer_id": str(transfer_id), "designations_ended": len(ended)})
    return {"state": "accepted", "case_id": case_id, "designations_ended": len(ended)}


@router.post("/transfers/{transfer_id}/decline")
async def decline_transfer(transfer_id: uuid.UUID, body: Remark, request: Request,
                           subject: Subject = Depends(require_subject)):
    """Refuse it. The case stays where it is, and the sender is told why."""
    async with request.app.state.engine.begin() as conn:
        t = await _as_receiver(conn, subject, transfer_id)
        await _decide(conn, subject, t, "declined", body.remark.strip())
        await append_audit(conn, case_id=str(t["case_id"]), actor_id=subject.user_id,
                           action=AuditAction.TRANSFER_DECLINED, object_type="case_transfer",
                           object_id=str(transfer_id))
        await _tell_sender(conn, subject, t, "transfer_declined")
    return {"state": "declined"}


@router.post("/transfers/{transfer_id}/cancel")
async def cancel_transfer(transfer_id: uuid.UUID, request: Request,
                          subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy)):
    """Withdraw a request this station made."""
    async with request.app.state.engine.begin() as conn:
        t = await _pending(conn, transfer_id)
        await _open_case(conn, policy, subject, str(t["case_id"]))
        await require_capability(conn, subject, "case.transfer", resource_id=str(t["case_id"]))
        if t["state"] != "pending":
            raise HTTPException(status_code=409, detail=f"transfer_{t['state']}")
        await _decide(conn, subject, t, "cancelled", None)
        await append_audit(conn, case_id=str(t["case_id"]), actor_id=subject.user_id,
                           action=AuditAction.TRANSFER_CANCELLED, object_type="case_transfer",
                           object_id=str(transfer_id))
        receivers = await _station_posts(conn, organization_id=t["organization_id"],
                                         jurisdiction_id=t["to_jurisdiction_id"])
        if receivers:
            await notify(conn, kind="transfer_cancelled", case_id=str(t["case_id"]), actor_id=subject.user_id,
                         object_id=str(transfer_id), post_ids=receivers)
    return {"state": "cancelled"}


# --- access across stations ---------------------------------------------------------------------


class AccessRequest(BaseModel):
    user_id: uuid.UUID
    mode: str = Field(pattern="^(assist|read)$")
    purpose: str = Field(max_length=300)
    days: int = Field(ge=1, le=MAX_ASSIST_DAYS)

    @field_validator("purpose")
    @classmethod
    def _why(cls, value: str) -> str:
        return _written(value, 10, "the purpose")


# The rule each kind of access is meant to satisfy. Named once: if the policy renames
# one, giving that access is refused - fail closed - rather than accepted and inert.
OPENS_BY = {"assist": "assisting-officer", "read": "purpose-limited-grant"}
CAPABILITY = {"assist": "case.assist", "read": "case.share"}


@router.get("/cases/{case_id}/access")
async def case_access(case_id: str, request: Request,
                      subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy)):
    """Who from outside the station holds this case, and how."""
    async with request.app.state.engine.connect() as conn:
        await _open_case(conn, policy, subject, case_id)
        may = [m for m, cap in CAPABILITY.items() if subject.can(cap)]
        if not may:
            await require_capability(conn, subject, "case.share", resource_id=case_id)
        await conn.commit()
        assists = (await conn.execute(sa.text(
            "SELECT a.id, u.display_name, p.title, j.name AS station, a.purpose, a.valid_to "
            "FROM case_assignment a JOIN app_user u ON u.id = a.user_id JOIN post p ON p.id = a.post_id "
            "JOIN jurisdiction j ON j.id = p.jurisdiction_id "
            "WHERE a.case_id = :c AND a.scope = 'assist' AND a.valid_to > now() ORDER BY a.valid_to"),
            {"c": case_id})).mappings().all()
        reads = (await conn.execute(sa.text(
            "SELECT g.id, u.display_name, p.title, j.name AS station, g.purpose, g.expires_at, "
            "       i.display_name AS given_by "
            "FROM access_grant g JOIN app_user u ON u.id = g.grantee_id LEFT JOIN post p ON p.id = g.post_id "
            "LEFT JOIN jurisdiction j ON j.id = p.jurisdiction_id JOIN app_user i ON i.id = g.granted_by "
            "WHERE g.case_id = :c AND g.kind = 'read' AND g.revoked_at IS NULL AND g.expires_at > now() "
            "ORDER BY g.expires_at"),
            {"c": case_id})).mappings().all()
    return {
        "may": may,
        "limits": {"assist": MAX_ASSIST_DAYS, "read": MAX_READ_DAYS},
        "assisting": [{"id": str(r["id"]), "display_name": r["display_name"], "title": r["title"],
                       "station": r["station"], "purpose": r["purpose"], "until": r["valid_to"].isoformat()}
                      for r in assists],
        "reading": [{"id": str(r["id"]), "display_name": r["display_name"], "title": r["title"],
                     "station": r["station"], "purpose": r["purpose"], "until": r["expires_at"].isoformat(),
                     "given_by": r["given_by"]} for r in reads],
    }


@router.get("/cases/{case_id}/access/candidates")
async def access_candidates(case_id: str, request: Request, mode: str = Query(pattern="^(assist|read)$"),
                            q: str = Query(default="", max_length=60),
                            subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy)):
    """People in the same police organization who could be given this kind of access."""
    async with request.app.state.engine.connect() as conn:
        await _open_case(conn, policy, subject, case_id)
        await require_capability(conn, subject, CAPABILITY[mode], resource_id=case_id)
        await conn.commit()
        kinds = capability_policy().kinds_with("case.designated" if mode == "assist" else "case.granted")
        rows = (await conn.execute(sa.text(
            "SELECT u.id, u.display_name, p.title, p.rank, j.name AS station FROM app_user u "
            "JOIN post p ON p.id = u.post_id JOIN jurisdiction j ON j.id = p.jurisdiction_id "
            "JOIN case_record c ON c.id = :c AND c.organization_id = p.organization_id "
            "WHERE u.is_active AND u.id <> CAST(:me AS uuid) AND p.kind = ANY(:k) "
            "  AND NOT p.is_administrative AND (:mode = 'read' OR p.jurisdiction_id <> c.jurisdiction_id) "
            "  AND (u.display_name ILIKE :q OR j.name ILIKE :q OR p.title ILIKE :q) "
            "ORDER BY j.name, u.display_name LIMIT 50"),
            {"c": case_id, "me": subject.user_id, "k": kinds, "mode": mode, "q": f"%{q.strip()}%"})).mappings().all()
        tags = (await conn.execute(sa.text("SELECT offence_tags FROM case_record WHERE id = :c"),
                                   {"c": case_id})).scalar_one() or []
    if mode == "assist" and tags:
        # Assisting is investigating: offer only those whose post meets the case's rules (P8).
        from infra.offence_rules import offence_rules

        rows = [r for r in rows if offence_rules().refusal(tags, r["rank"]) is None]
    return [{"user_id": str(r["id"]), "display_name": r["display_name"], "title": r["title"],
             "station": r["station"]} for r in rows]


@router.post("/cases/{case_id}/access", status_code=201)
async def give_access(case_id: str, body: AccessRequest, request: Request,
                      subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy)):
    """Bring someone in. Refused unless the read policy then opens the case to them, by the
    rule meant for this kind of access - the decision is the policy's, not this route's."""
    if str(body.user_id) == subject.user_id:
        raise HTTPException(status_code=400, detail="not_yourself")
    if body.mode == "read" and body.days > MAX_READ_DAYS:
        raise HTTPException(status_code=422, detail="too_long")
    now = datetime.now(timezone.utc)
    until = now + timedelta(days=body.days)
    async with request.app.state.engine.begin() as conn:
        await _open_case(conn, policy, subject, case_id)
        await require_capability(conn, subject, CAPABILITY[body.mode], resource_id=case_id)
        target = (await conn.execute(sa.text(
            "SELECT u.post_id, p.organization_id, p.jurisdiction_id, c.organization_id AS case_org, "
            "       c.jurisdiction_id AS case_at FROM app_user u JOIN post p ON p.id = u.post_id "
            "JOIN case_record c ON c.id = :c WHERE u.id = :u AND u.is_active"),
            {"u": str(body.user_id), "c": case_id})).mappings().one_or_none()
        if target is None:
            raise HTTPException(status_code=404, detail="no_such_active_account")
        if target["organization_id"] != target["case_org"]:
            # Prosecution, courts and laboratories: an administrator's grant, never this.
            raise HTTPException(status_code=400, detail="other_organization")
        if body.mode == "assist" and target["jurisdiction_id"] == target["case_at"]:
            raise HTTPException(status_code=400, detail="same_station")
        record_id = str(uuid.uuid4())
        if body.mode == "assist":
            # Assisting is investigating: the same rank rule as a designation (P8).
            from infra.offence_rules import investigator_refusal

            if await investigator_refusal(conn, case_id=case_id, user_id=str(body.user_id)) is not None:
                raise HTTPException(status_code=409, detail="rank_below_required")
            live = (await conn.execute(sa.text(
                "SELECT 1 FROM case_assignment WHERE case_id = :c AND user_id = :u AND post_id = :p "
                "AND scope = 'assist' AND valid_to > now()"),
                {"c": case_id, "u": str(body.user_id), "p": target["post_id"]})).first()
            if live:
                raise HTTPException(status_code=409, detail="already_assisting")
            await conn.execute(sa.text(
                "INSERT INTO case_assignment (id, case_id, user_id, valid_from, valid_to, assigned_by, scope, purpose) "
                "VALUES (:i, :c, :u, :f, :t, :by, 'assist', :p)"),
                {"i": record_id, "c": case_id, "u": str(body.user_id), "f": now, "t": until,
                 "by": subject.user_id, "p": body.purpose})
        else:
            await conn.execute(sa.text(
                "INSERT INTO access_grant (id, grantee_id, case_id, purpose, expires_at, granted_by) "
                "VALUES (:i, :g, :c, :p, :e, :by)"),
                {"i": record_id, "g": str(body.user_id), "c": case_id, "p": body.purpose, "e": until,
                 "by": subject.user_id})
        # Does it open the case, by the rule meant for it? The seal is set aside: that is
        # the person's clearance, which break-glass exists for.
        person = await load_subject(conn, str(body.user_id))
        facts = await load_case_facts(conn, person, case_id, now) if person else None
        decision = policy.evaluate(person, dataclasses.replace(facts, is_sealed=False), now) if facts else None
        if decision is None or decision.rule_id != OPENS_BY[body.mode]:
            raise HTTPException(status_code=400, detail="would_not_open")
        await append_audit(conn, case_id=case_id, actor_id=subject.user_id,
                           action=AuditAction.ASSIGNMENT_CHANGED if body.mode == "assist" else AuditAction.GRANT_ISSUED,
                           object_type="case_assignment" if body.mode == "assist" else "access_grant",
                           object_id=record_id)
        await notify(conn, kind="access_given", case_id=case_id, actor_id=subject.user_id, object_id=record_id,
                     post_ids=[str(target["post_id"])], user_id=str(body.user_id))
    log.info("access given", extra={"actor": subject.user_id, "case_id": case_id, "mode": body.mode,
                                    "record_id": record_id, "days": body.days})
    return {"id": record_id, "mode": body.mode, "until": until.isoformat()}


@router.delete("/cases/{case_id}/access/{mode}/{record_id}")
async def end_access(case_id: str, mode: str, record_id: uuid.UUID, request: Request,
                     subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy)):
    """End it early. The row stays, closed: it says who could see what, and when."""
    if mode not in CAPABILITY:
        raise NOT_FOUND
    async with request.app.state.engine.begin() as conn:
        await _open_case(conn, policy, subject, case_id)
        await require_capability(conn, subject, CAPABILITY[mode], resource_id=case_id)
        if mode == "assist":
            closed = (await conn.execute(sa.text(
                "UPDATE case_assignment SET valid_to = now() WHERE id = :i AND case_id = :c AND scope = 'assist' "
                "AND valid_to > now() RETURNING id"), {"i": str(record_id), "c": case_id})).scalar_one_or_none()
        else:
            closed = (await conn.execute(sa.text(
                # A read view only: the prosecution grant is the system's, ended by closing (ADR 0041).
                "UPDATE access_grant SET revoked_at = now() WHERE id = :i AND case_id = :c AND kind = 'read' "
                "AND revoked_at IS NULL AND expires_at > now() RETURNING id"),
                {"i": str(record_id), "c": case_id})).scalar_one_or_none()
        if closed is None:
            raise HTTPException(status_code=404, detail="nothing_live")
        await append_audit(conn, case_id=case_id, actor_id=subject.user_id,
                           action=AuditAction.ASSIGNMENT_CHANGED if mode == "assist" else AuditAction.GRANT_REVOKED,
                           object_type="case_assignment" if mode == "assist" else "access_grant",
                           object_id=str(record_id))
    return {"ended": True}
