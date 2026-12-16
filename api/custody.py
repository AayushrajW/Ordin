"""The Malkhana custody register (slice 14, P6).

An officer who works a case records what was seized (`custody.seize`, on a case the read
policy opens to them with originals). The station's Malkhana in-charge receives it under a
register number with the seal checked, and records every movement after: sent out to a
laboratory or a court, returned, released on an order, destroyed on an order
(`custody.keep`).

**The in-charge reads no case.** `GET /malkhana` returns the items kept at the in-charge's
own station - what each object is, its seal, its number and its movements - and the case's
reference, which is the number written on the packet. Never a document, a person or the
case's state. The station scope is a predicate in the query, not a filter afterwards.

An item stays with the Malkhana that received it when its case moves to another station:
the object is on that shelf until a movement says otherwise.

Movements are append-only (migration 0025 grants no UPDATE or DELETE); what may follow
what is `domain/custody.py`.
"""
from __future__ import annotations

import logging
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Literal

import sqlalchemy as sa
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy.exc import IntegrityError

from api.deps import policy as get_policy
from api.deps import require_capability, require_subject
from api.postings import NOT_FOUND, _open_case
from domain.custody import MovementRefused, next_state, state_of
from domain.enums import AuditAction
from domain.policy import Policy
from domain.subject import Subject
from infra.audit_log import append_audit
from infra.authz import capability_policy
from infra.notices import notify

log = logging.getLogger("ordin.api.custody")
IST = timezone(timedelta(hours=5, minutes=30))
router = APIRouter(tags=["malkhana"])


def _text(value: str | None, least: int = 0) -> str | None:
    if value is None:
        return None
    value = value.strip()
    if any(ord(c) < 32 for c in value):
        raise ValueError("not text")
    if len(value) < least:
        raise ValueError(f"at least {least} characters")
    return value or None


class Seizure(BaseModel):
    # The idempotency key: the form carries one made when it was drawn, so a double click
    # or a retried request records the object once. The register cannot delete a duplicate.
    item_id: uuid.UUID | None = None
    description: str = Field(max_length=300)
    quantity: str | None = Field(default=None, max_length=60)
    seal_no: str | None = Field(default=None, max_length=60)
    seized_on: date

    @field_validator("description")
    @classmethod
    def _what(cls, value: str) -> str:
        return _text(value, 3)

    @field_validator("quantity", "seal_no")
    @classmethod
    def _short(cls, value: str | None) -> str | None:
        return _text(value)

    @field_validator("seized_on")
    @classmethod
    def _not_ahead(cls, value: date) -> date:
        # Today where the seizure happened. UTC is still on yesterday until 05:30 IST,
        # and an officer recording a seizure at 01:00 was told the date was ahead.
        if value > datetime.now(IST).date():
            raise ValueError("a seizure is not dated ahead")
        return value


class Movement(BaseModel):
    kind: Literal["received", "sent_out", "returned", "released", "destroyed"]
    register_no: str | None = Field(default=None, max_length=40)
    party: str | None = Field(default=None, max_length=200)
    reference: str | None = Field(default=None, max_length=200)
    seal_intact: bool | None = None
    remark: str | None = Field(default=None, max_length=500)

    @field_validator("register_no", "party", "reference", "remark")
    @classmethod
    def _clean(cls, value: str | None) -> str | None:
        return _text(value)

    @model_validator(mode="after")
    def _complete(self) -> "Movement":
        # The same rules the table's CHECKs hold, said here so the reply is a 422 naming
        # what is missing rather than a database error.
        if self.kind == "received" and not self.register_no:
            raise ValueError("an item is received under a register number")
        if self.kind != "received" and self.register_no:
            raise ValueError("a register number is given only on receipt")
        if self.kind in ("received", "returned") and self.seal_intact is None:
            raise ValueError("say whether the seal was intact")
        if self.kind in ("sent_out", "released") and not (self.party and len(self.party) >= 2):
            raise ValueError("say to whom")
        if self.kind in ("released", "destroyed") and not (self.reference and len(self.reference) >= 2):
            raise ValueError("name the order it rests on")
        return self


async def _items(conn, where: str, params: dict) -> list[dict]:
    """Items and their movements, oldest movement first. `where` is the scope."""
    items = (await conn.execute(sa.text(
        "SELECT i.id, i.register_no, i.description, i.quantity, i.seal_no, i.seized_on, i.recorded_at, "
        "       u.display_name AS recorded_by, c.reference "
        "FROM custody_item i JOIN case_record c ON c.id = i.case_id JOIN app_user u ON u.id = i.recorded_by "
        f"WHERE {where} ORDER BY i.recorded_at, i.id"), params)).mappings().all()
    moves = (await conn.execute(sa.text(
        "SELECT m.item_id, m.kind, m.party, m.reference, m.seal_intact, m.remark, m.at, u.display_name AS actor "
        "FROM custody_movement m JOIN app_user u ON u.id = m.actor_id "
        "WHERE m.item_id = ANY(CAST(:ids AS uuid[])) ORDER BY m.item_id, m.seq"),
        {"ids": [str(i["id"]) for i in items]})).mappings().all()
    by_item: dict[str, list] = {}
    for m in moves:
        by_item.setdefault(str(m["item_id"]), []).append({
            "kind": m["kind"], "party": m["party"], "reference": m["reference"], "seal_intact": m["seal_intact"],
            "remark": m["remark"], "at": m["at"].isoformat(), "by": m["actor"]})
    return [{
        "item_id": str(i["id"]), "case_reference": i["reference"], "register_no": i["register_no"],
        "description": i["description"], "quantity": i["quantity"], "seal_no": i["seal_no"],
        "seized_on": i["seized_on"].isoformat(), "recorded_by": i["recorded_by"],
        "recorded_at": i["recorded_at"].isoformat(),
        "state": state_of([m["kind"] for m in by_item.get(str(i["id"]), [])]).value,
        "movements": by_item.get(str(i["id"]), []),
    } for i in items]


@router.get("/cases/{case_id}/custody")
async def case_custody(
    case_id: str, request: Request,
    subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy),
):
    """What was seized in this case, where each object is, and every hand it passed through."""
    async with request.app.state.engine.connect() as conn:
        await _open_case(conn, policy, subject, case_id)
        await conn.commit()
        return await _items(conn, "i.case_id = :c", {"c": case_id})


@router.post("/cases/{case_id}/custody", status_code=201)
async def seize(
    case_id: str, body: Seizure, request: Request,
    subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy),
):
    """Record an object seized in this case. It waits for the station's Malkhana."""
    async with request.app.state.engine.begin() as conn:
        await _open_case(conn, policy, subject, case_id)
        await require_capability(conn, subject, "custody.seize", resource_id=case_id)
        case = (await conn.execute(sa.text(
            "SELECT organization_id, jurisdiction_id FROM case_record WHERE id = :c"), {"c": case_id})).mappings().one()
        item_id = str(body.item_id or uuid.uuid4())
        inserted = (await conn.execute(sa.text(
            "INSERT INTO custody_item (id, case_id, jurisdiction_id, description, quantity, seal_no, seized_on, "
            "recorded_by) VALUES (:i, :c, :j, :d, :q, :s, :on, :u) ON CONFLICT (id) DO NOTHING RETURNING id"),
            {"i": item_id, "c": case_id, "j": case["jurisdiction_id"], "d": body.description, "q": body.quantity,
             "s": body.seal_no, "on": body.seized_on, "u": subject.user_id})).scalar_one_or_none()
        if inserted is None:
            # Already recorded under this key. The same case answers as before and records
            # nothing more; another case is refused rather than told the key's owner.
            same = (await conn.execute(sa.text(
                "SELECT 1 FROM custody_item WHERE id = :i AND case_id = :c"), {"i": item_id, "c": case_id})).scalar()
            if not same:
                raise HTTPException(status_code=409, detail="item_id_taken")
            return {"item_id": item_id, "state": "awaiting", "repeated": True}
        await append_audit(conn, case_id=case_id, actor_id=subject.user_id, action=AuditAction.CUSTODY_RECORDED,
                           object_type="custody_item", object_id=item_id)
        keepers = [str(r[0]) for r in await conn.execute(sa.text(
            "SELECT p.id FROM post p WHERE p.organization_id = :o AND p.jurisdiction_id = :j AND p.kind = ANY(:k) "
            "AND EXISTS (SELECT 1 FROM app_user u WHERE u.post_id = p.id AND u.is_active)"),
            {"o": case["organization_id"], "j": case["jurisdiction_id"],
             "k": capability_policy().kinds_with("custody.keep")})]
        await notify(conn, kind="custody_awaited", case_id=case_id, actor_id=subject.user_id,
                     object_id=item_id, post_ids=keepers)
    log.info("item seized", extra={"actor": subject.user_id, "case_id": case_id, "item_id": item_id})
    return {"item_id": item_id, "state": "awaiting"}


# The in-charge's station: its own organization and jurisdiction, from the post held now.
_KEPT_HERE = ("i.jurisdiction_id = CAST(:j AS uuid) AND c.organization_id = CAST(:o AS uuid)")


@router.get("/malkhana")
async def register(request: Request, subject: Subject = Depends(require_subject)):
    """This station's Malkhana: every item it keeps or awaits. Item and movement metadata only."""
    async with request.app.state.engine.connect() as conn:
        await require_capability(conn, subject, "custody.keep", resource_type="malkhana",
                                 resource_id=subject.jurisdiction_id)
        await conn.commit()
        items = await _items(conn, _KEPT_HERE, {"j": subject.jurisdiction_id, "o": subject.organization_id})
        station = (await conn.execute(sa.text("SELECT name FROM jurisdiction WHERE id = :j"),
                                      {"j": subject.jurisdiction_id})).scalar_one_or_none()
    return {"station": station, "items": items}


@router.post("/custody/{item_id}/movements", status_code=201)
async def record_movement(item_id: uuid.UUID, body: Movement, request: Request,
                          subject: Subject = Depends(require_subject)):
    """Receive, send out, take back, release or destroy. Never changes an earlier entry."""
    async with request.app.state.engine.begin() as conn:
        await require_capability(conn, subject, "custody.keep", resource_type="custody_item",
                                 resource_id=str(item_id))
        item = (await conn.execute(sa.text(
            "SELECT i.id, i.case_id FROM custody_item i JOIN case_record c ON c.id = i.case_id "
            f"WHERE i.id = :i AND {_KEPT_HERE} FOR NO KEY UPDATE OF i"),
            {"i": item_id, "j": subject.jurisdiction_id, "o": subject.organization_id})).mappings().one_or_none()
        if item is None:
            raise NOT_FOUND
        kinds = [r[0] for r in await conn.execute(sa.text(
            "SELECT kind FROM custody_movement WHERE item_id = :i ORDER BY seq"), {"i": item_id})]
        try:
            after = next_state(state_of(kinds), body.kind)
        except MovementRefused as refused:
            raise HTTPException(status_code=409, detail=str(refused))
        if body.kind == "received":
            try:
                async with conn.begin_nested():
                    await conn.execute(sa.text("UPDATE custody_item SET register_no = :r WHERE id = :i"),
                                       {"r": body.register_no, "i": item_id})
            except IntegrityError:
                raise HTTPException(status_code=409, detail="register_no_taken")
        await conn.execute(sa.text(
            "INSERT INTO custody_movement (id, item_id, seq, kind, party, reference, seal_intact, remark, actor_id) "
            "VALUES (gen_random_uuid(), :i, :s, :k, :p, :r, :seal, :rem, :u)"),
            {"i": item_id, "s": len(kinds) + 1, "k": body.kind, "p": body.party, "r": body.reference,
             "seal": body.seal_intact, "rem": body.remark, "u": subject.user_id})
        await append_audit(conn, case_id=str(item["case_id"]), actor_id=subject.user_id,
                           action=AuditAction.CUSTODY_RECORDED, object_type="custody_item", object_id=str(item_id))
    log.info("custody movement", extra={"actor": subject.user_id, "item_id": str(item_id), "kind": body.kind})
    return {"item_id": str(item_id), "state": after.value}
