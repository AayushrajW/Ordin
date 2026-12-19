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
from api.written import no_full_aadhaar
from domain.custody import SHELVING, CustodyState, MovementRefused, Place, next_state, place_of, state_of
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
    return no_full_aadhaar(value) or None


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
    kind: Literal["received", "placed", "sent_out", "returned", "released", "destroyed", "lab_received"]
    # Sent to a laboratory or court post chosen from `/custody/destinations` (P7): the lab
    # then sees the item. A typed `party` reaches nobody in Ordin.
    to_post_id: uuid.UUID | None = None
    register_no: str | None = Field(default=None, max_length=40)
    party: str | None = Field(default=None, max_length=200)
    reference: str | None = Field(default=None, max_length=200)
    seal_intact: bool | None = None
    remark: str | None = Field(default=None, max_length=500)
    # Where it is put (phase E2): on receipt, on return, or by an entry of its own.
    room: str | None = Field(default=None, max_length=40)
    rack: str | None = Field(default=None, max_length=40)
    shelf: str | None = Field(default=None, max_length=40)

    @field_validator("register_no", "party", "reference", "remark", "room", "rack", "shelf")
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
        if self.to_post_id is not None and self.kind != "sent_out":
            raise ValueError("only an item sent out goes to a post")
        if self.kind in ("received", "returned", "lab_received") and self.seal_intact is None:
            raise ValueError("say whether the seal was intact")
        if (self.kind == "released" or (self.kind == "sent_out" and self.to_post_id is None)) \
                and not (self.party and len(self.party) >= 2):
            raise ValueError("say to whom")
        if self.kind in ("released", "destroyed") and not (self.reference and len(self.reference) >= 2):
            raise ValueError("name the order it rests on")
        if (self.rack and not self.room) or (self.shelf and not self.rack):
            raise ValueError("a rack is in a room, and a shelf is on a rack")
        if self.room and self.kind not in SHELVING:
            raise ValueError("a place is given to what is being put on a shelf")
        if self.kind == "placed" and not self.room:
            raise ValueError("say which room")
        return self


def _place(row) -> dict | None:
    return {"room": row["room"], "rack": row["rack"], "shelf": row["shelf"]} if row["room"] else None


async def _items(conn, where: str, params: dict, *, reader_organization: str) -> list[dict]:
    """Items and their movements, oldest movement first. `where` is the scope.

    Where an item is kept is read only for the organization that keeps it, decided in the
    query: a laboratory or a prosecutor has no need of the shelf evidence sits on."""
    items = (await conn.execute(sa.text(
        "SELECT i.id, i.register_no, i.description, i.quantity, i.seal_no, i.seized_on, i.recorded_at, "
        "       u.display_name AS recorded_by, c.reference "
        "FROM custody_item i JOIN case_record c ON c.id = i.case_id JOIN app_user u ON u.id = i.recorded_by "
        f"WHERE {where} ORDER BY i.recorded_at, i.id"), params)).mappings().all()
    moves = (await conn.execute(sa.text(
        "SELECT m.item_id, m.kind, m.party, m.reference, m.seal_intact, m.remark, m.at, u.display_name AS actor, "
        "       CASE WHEN c.organization_id = CAST(:org AS uuid) THEN m.room END AS room, "
        "       CASE WHEN c.organization_id = CAST(:org AS uuid) THEN m.rack END AS rack, "
        "       CASE WHEN c.organization_id = CAST(:org AS uuid) THEN m.shelf END AS shelf "
        "FROM custody_movement m JOIN app_user u ON u.id = m.actor_id "
        "JOIN custody_item i ON i.id = m.item_id JOIN case_record c ON c.id = i.case_id "
        "WHERE m.item_id = ANY(CAST(:ids AS uuid[])) ORDER BY m.item_id, m.seq"),
        {"ids": [str(i["id"]) for i in items], "org": reader_organization})).mappings().all()
    by_item: dict[str, list] = {}
    for m in moves:
        by_item.setdefault(str(m["item_id"]), []).append({
            "kind": m["kind"], "party": m["party"], "reference": m["reference"], "seal_intact": m["seal_intact"],
            "remark": m["remark"], "at": m["at"].isoformat(), "by": m["actor"], "place": _place(m)})
    return [{
        "item_id": str(i["id"]), "case_reference": i["reference"], "register_no": i["register_no"],
        "description": i["description"], "quantity": i["quantity"], "seal_no": i["seal_no"],
        "seized_on": i["seized_on"].isoformat(), "recorded_by": i["recorded_by"],
        "recorded_at": i["recorded_at"].isoformat(),
        "state": state_of([m["kind"] for m in by_item.get(str(i["id"]), [])]).value,
        "place": _now_at(by_item.get(str(i["id"]), [])),
        "movements": by_item.get(str(i["id"]), []),
    } for i in items]


def _now_at(movements: list[dict]) -> dict | None:
    at = place_of([(m["kind"], Place(**m["place"]) if m["place"] else None) for m in movements])
    return {"room": at.room, "rack": at.rack, "shelf": at.shelf} if at else None


@router.get("/cases/{case_id}/custody")
async def case_custody(
    case_id: str, request: Request,
    subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy),
):
    """What was seized in this case, where each object is, and every hand it passed through."""
    async with request.app.state.engine.connect() as conn:
        await _open_case(conn, policy, subject, case_id)
        await conn.commit()
        return await _items(conn, "i.case_id = :c", {"c": case_id}, reader_organization=subject.organization_id)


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


# What the register shows. In explore mode (development only, ADR 0037/0043) the
# administrator reads any station's register, chosen by `station`; everyone else reads
# their own, and `station` is ignored. Reading only: every write keeps `_KEPT_HERE`.
_REGISTER_VIEW = "i.jurisdiction_id = CAST(:j AS uuid) AND (:all OR c.organization_id = CAST(:o AS uuid))"


@router.get("/malkhana")
async def register(request: Request, station: uuid.UUID | None = None,
                   subject: Subject = Depends(require_subject)):
    """This station's Malkhana: every item it keeps or awaits. Item and movement metadata only."""
    async with request.app.state.engine.connect() as conn:
        await require_capability(conn, subject, "custody.keep", resource_type="malkhana",
                                 resource_id=subject.jurisdiction_id)
        await conn.commit()
        where = str(station) if (station and subject.exploring) else subject.jurisdiction_id
        if subject.exploring and not station:
            here = (await conn.execute(sa.text("SELECT level FROM jurisdiction WHERE id = :j"),
                                       {"j": where})).scalar_one_or_none()
            if here != "station":
                where = str((await conn.execute(sa.text(
                    "SELECT id FROM jurisdiction WHERE level = 'station' ORDER BY name LIMIT 1"))).scalar_one())
        items = await _items(conn, _REGISTER_VIEW, {"j": where, "o": subject.organization_id,
                                                    "all": subject.exploring},
                             reader_organization=subject.organization_id)
        name = (await conn.execute(sa.text("SELECT name FROM jurisdiction WHERE id = :j"),
                                   {"j": where})).scalar_one_or_none()
        # The stations to choose from, offered only in explore mode.
        stations = [{"jurisdiction_id": str(r[0]), "name": r[1]} for r in await conn.execute(sa.text(
            "SELECT id, name FROM jurisdiction WHERE level = 'station' ORDER BY name"))] if subject.exploring else []
    return {"station": name, "station_id": where, "items": items, "exploring": subject.exploring,
            "stations": stations}


# Where an item may be sent so that somebody in Ordin receives it: a laboratory post
# (`custody.examine`) or a post of a court. Organization kind decides "court", as it does
# for the court's bundles.
_DESTINATION = ("(p.kind = ANY(CAST(:examiners AS text[])) "
                " OR EXISTS (SELECT 1 FROM organization o WHERE o.id = p.organization_id AND o.kind = 'court'))")


def _destination_params() -> dict:
    return {"examiners": capability_policy().kinds_with("custody.examine")}


@router.get("/custody/destinations")
async def destinations(request: Request, subject: Subject = Depends(require_subject)):
    """The laboratory and court posts an item can be sent to, for the Malkhana's picker."""
    async with request.app.state.engine.connect() as conn:
        await require_capability(conn, subject, "custody.keep", resource_type="malkhana",
                                 resource_id=subject.jurisdiction_id)
        await conn.commit()
        rows = (await conn.execute(sa.text(
            "SELECT p.id, p.title, p.kind, o.name AS organization, j.name AS place FROM post p "
            "JOIN organization o ON o.id = p.organization_id JOIN jurisdiction j ON j.id = p.jurisdiction_id "
            f"WHERE {_DESTINATION} ORDER BY o.name, j.name, p.title"), _destination_params())).mappings().all()
    return [{"post_id": str(r["id"]), "title": r["title"], "kind": r["kind"], "organization": r["organization"],
             "place": r["place"]} for r in rows]


@router.post("/custody/{item_id}/movements", status_code=201)
async def record_movement(item_id: uuid.UUID, body: Movement, request: Request,
                          subject: Subject = Depends(require_subject)):
    """Receive, shelve, send out, take back, release or destroy. Never changes an earlier entry.

    `lab_received` is the laboratory's own entry: only the post the item was last sent to,
    only while it is still out there. Everything else is the station's Malkhana."""
    async with request.app.state.engine.begin() as conn:
        if body.kind == "lab_received":
            await require_capability(conn, subject, "custody.examine", resource_type="custody_item",
                                     resource_id=str(item_id))
            item = (await conn.execute(sa.text(
                "SELECT i.id, i.case_id FROM custody_item i "
                f"WHERE i.id = :i AND {_WITH_ME} FOR NO KEY UPDATE OF i"),
                {"i": item_id, "me": subject.post_id})).mappings().one_or_none()
        else:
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
        if body.kind == "lab_received":
            if after is not CustodyState.OUT:
                raise NOT_FOUND
            if kinds and kinds[-1] == "lab_received":
                raise HTTPException(status_code=409, detail="already_received")
        party = body.party
        if body.to_post_id is not None:
            destination = (await conn.execute(sa.text(
                "SELECT p.title || ', ' || o.name FROM post p JOIN organization o ON o.id = p.organization_id "
                f"WHERE p.id = :p AND {_DESTINATION}"), {"p": body.to_post_id, **_destination_params()})).scalar()
            if destination is None:
                raise HTTPException(status_code=422, detail="not_a_destination")
            party = destination
        if body.kind == "received":
            try:
                async with conn.begin_nested():
                    await conn.execute(sa.text("UPDATE custody_item SET register_no = :r WHERE id = :i"),
                                       {"r": body.register_no, "i": item_id})
            except IntegrityError:
                raise HTTPException(status_code=409, detail="register_no_taken")
        await conn.execute(sa.text(
            "INSERT INTO custody_movement (id, item_id, seq, kind, party, reference, seal_intact, remark, actor_id, "
            "to_post_id, room, rack, shelf) "
            "VALUES (gen_random_uuid(), :i, :s, :k, :p, :r, :seal, :rem, :u, :to, :room, :rack, :shelf)"),
            {"i": item_id, "s": len(kinds) + 1, "k": body.kind, "p": party, "r": body.reference,
             "seal": body.seal_intact, "rem": body.remark, "u": subject.user_id, "to": body.to_post_id,
             "room": body.room, "rack": body.rack, "shelf": body.shelf})
        await append_audit(conn, case_id=str(item["case_id"]), actor_id=subject.user_id,
                           action=AuditAction.CUSTODY_RECORDED, object_type="custody_item", object_id=str(item_id))
        if body.to_post_id is not None:
            examines = (await conn.execute(sa.text("SELECT kind = ANY(CAST(:examiners AS text[])) FROM post "
                                                   "WHERE id = :p"), {"p": body.to_post_id, **_destination_params()})
                        ).scalar()
            if examines:
                await notify(conn, kind="lab_dispatched", case_id=str(item["case_id"]), actor_id=subject.user_id,
                             object_id=str(item_id), post_ids=[str(body.to_post_id)])
    log.info("custody movement", extra={"actor": subject.user_id, "item_id": str(item_id), "kind": body.kind})
    return {"item_id": str(item_id), "state": after.value}


# --- the laboratory --------------------------------------------------------------------

# Items whose most recent dispatch went to this post. "Most recent", so an item sent to a
# laboratory and later on to a court is no longer that laboratory's to acknowledge.
_LAST_SENT_TO_ME = (
    "(SELECT m.to_post_id FROM custody_movement m WHERE m.item_id = i.id AND m.kind = 'sent_out' "
    " ORDER BY m.seq DESC LIMIT 1) = CAST(:me AS uuid)")
# ...and still out there: no return since.
_WITH_ME = (_LAST_SENT_TO_ME + " AND NOT EXISTS (SELECT 1 FROM custody_movement r WHERE r.item_id = i.id "
            " AND r.kind = 'returned' AND r.seq > (SELECT max(s.seq) FROM custody_movement s "
            "   WHERE s.item_id = i.id AND s.kind = 'sent_out'))")
# Ever sent to this post: what the laboratory's list shows.
_EVER_SENT_TO_ME = ("EXISTS (SELECT 1 FROM custody_movement m WHERE m.item_id = i.id AND m.kind = 'sent_out' "
                    " AND m.to_post_id = CAST(:me AS uuid))")
REPORT_WINDOW_DAYS = 30
# Sent to this post and returned from it within the window - whatever was sent where since.
_RETURNED_FROM_ME = (
    "EXISTS (SELECT 1 FROM custody_movement s JOIN custody_movement r ON r.item_id = s.item_id "
    " AND r.kind = 'returned' AND r.seq > s.seq "
    f" AND r.at > now() - make_interval(days => {REPORT_WINDOW_DAYS}) "
    " WHERE s.item_id = i.id AND s.kind = 'sent_out' AND s.to_post_id = CAST(:me AS uuid) "
    " AND NOT EXISTS (SELECT 1 FROM custody_movement x WHERE x.item_id = s.item_id AND x.kind = 'returned' "
    "   AND x.seq > s.seq AND x.seq < r.seq))")
_MAY_REPORT = f"(({_WITH_ME}) OR {_RETURNED_FROM_ME})"


def _for_the_lab(item: dict) -> dict:
    """What a laboratory sees of an item's movements: up to the return that closed its own
    latest dispatch, and of everybody else's movements only what happened and when - no
    names of parties, references or remarks, which can be the owner's name."""
    moves, cut, mine = item["movements"], None, item.pop("_mine_seqs", [])
    for n, m in enumerate(moves, start=1):
        if mine and n > mine[-1] and m["kind"] == "returned":
            cut = n
            break
    shown = moves[:cut] if cut else moves
    # Not even an empty place: the laboratory is not told there is a shelf to ask about.
    item.pop("place", None)
    for m in shown:
        m.pop("place", None)
    item["movements"] = [m if (n in mine or (mine and n > mine[-1])) else
                         {**m, "party": None, "reference": None, "remark": None}
                         for n, m in enumerate(shown, start=1)]
    return item


@router.get("/lab")
async def lab(request: Request, subject: Subject = Depends(require_subject)):
    """What has been sent to this laboratory post: the object, its seal, its movements and
    the number on its packet. Nothing of the case."""
    async with request.app.state.engine.connect() as conn:
        await require_capability(conn, subject, "custody.examine", resource_type="lab",
                                 resource_id=subject.post_id)
        await conn.commit()
        # Explore mode (development only): everything sent to any laboratory or court.
        items = await _items(conn, f"(({_EVER_SENT_TO_ME}) OR (:all AND EXISTS (SELECT 1 FROM custody_movement x "
                                   "WHERE x.item_id = i.id AND x.kind = 'sent_out' AND x.to_post_id IS NOT NULL)))",
                             {"me": subject.post_id, "all": subject.exploring},
                             reader_organization=subject.organization_id)
        with_me = {str(r[0]) for r in await conn.execute(sa.text(
            f"SELECT i.id FROM custody_item i WHERE {_WITH_ME}"), {"me": subject.post_id})}
        may_report = {str(r[0]) for r in await conn.execute(sa.text(
            f"SELECT i.id FROM custody_item i WHERE {_MAY_REPORT}"), {"me": subject.post_id})}
        mine: dict[str, list[int]] = {}
        for item_id, seq in await conn.execute(sa.text(
                "SELECT item_id, seq FROM custody_movement WHERE to_post_id = CAST(:me AS uuid) "
                "OR (kind = 'lab_received' AND actor_id = CAST(:u AS uuid)) ORDER BY seq"),
                {"me": subject.post_id, "u": subject.user_id}):
            mine.setdefault(str(item_id), []).append(seq)
    for item in items:
        item["with_you"] = item["item_id"] in with_me
        item["may_report"] = item["item_id"] in may_report
        item["_mine_seqs"] = mine.get(item["item_id"], [])
        _for_the_lab(item)
    return {"items": items}


@router.post("/custody/{item_id}/report", status_code=202)
async def file_report(item_id: uuid.UUID, request: Request, filename: str | None = None,
                      subject: Subject = Depends(require_subject)):
    """The laboratory files its report into the item's case, as a forensic report. While
    the item is with it, or within REPORT_WINDOW_DAYS of its return. The examiner is told it
    was filed and is given nothing to open: the case is not theirs to read."""
    from api.documents import file_document
    from infra.intake import MAX_BYTES

    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="exceeds_size_limit")
    async with request.app.state.engine.connect() as conn:
        await require_capability(conn, subject, "custody.examine", resource_type="custody_item",
                                 resource_id=str(item_id))
        item = (await conn.execute(sa.text(
            "SELECT i.case_id, coalesce(i.register_no, left(CAST(i.id AS text), 8)) AS label "
            f"FROM custody_item i WHERE i.id = :i AND {_MAY_REPORT}"),
            {"i": item_id, "me": subject.post_id})).mappings().one_or_none()
        await conn.commit()
    if item is None:
        raise NOT_FOUND
    data = await request.body()
    if len(data) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="exceeds_size_limit")
    suffix = (filename or "").rsplit(".", 1)[-1].lower() if filename and "." in filename else "pdf"
    safe_label = "".join(c if c.isalnum() or c in "-_" else "-" for c in item["label"])
    filed = await file_document(
        request, case_id=str(item["case_id"]), subject=subject, data=data,
        filename=f"forensic-report-{safe_label}.{suffix[:5]}", doc_class="forensic_report", level=None,
        adopt_existing=False)
    log.info("lab report filed", extra={"actor": subject.user_id, "item_id": str(item_id)})
    # Nothing more: whether the case already held these bytes, or how it classed them, is
    # the case's business, not the laboratory's.
    return {"filed": True}
