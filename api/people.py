"""The people recorded on a case (phase E2, ADR 0052).

Names are what redaction burns out of a copy, so they are for a reader of originals only,
and in a case that protects an identity they are not read back at all: the document itself,
opened with a written reason, is where such a name is read. Of an Aadhaar number only the
last four digits can be recorded, and no biometric can: NCRB's is named by its reference.
"""
import logging
import re
import uuid
from typing import Literal

import sqlalchemy as sa
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy.dialects.postgresql import ARRAY

from api.deps import policy as get_policy
from api.deps import require_capability, require_subject
from api.postings import NOT_FOUND, _open_case
from api.written import Prose
from domain.enums import AuditAction
from domain.policy import Policy
from domain.subject import Subject
from infra.audit_log import append_audit
from infra.authz import classification_policy

log = logging.getLogger("ordin.api.people")
router = APIRouter(tags=["people"])


class NewPerson(BaseModel):
    # Anything else - a fingerprint, a photograph - is refused, not ignored.
    model_config = ConfigDict(extra="forbid")

    # Made by the form when it is drawn, so sending it twice records one person.
    person_id: uuid.UUID | None = None
    role: Literal["accused", "victim", "witness", "complainant", "other"]
    display_name: Prose = Field(min_length=2, max_length=120)
    aadhaar_last4: str | None = Field(default=None, pattern=r"^[0-9]{4}$")
    ncrb_reference: Prose | None = Field(default=None, max_length=60)
    external_reference: Prose | None = Field(default=None, max_length=60)

    @field_validator("display_name", "ncrb_reference", "external_reference", mode="before")
    @classmethod
    def _trim(cls, value):
        return value.strip() or None if isinstance(value, str) else value


    @field_validator("display_name")
    @classmethod
    def _a_name(cls, value: str) -> str:
        # A name carries no number. This is also where an ungrouped Aadhaar number, which
        # `Prose` lets pass because it may be a bank reference, would be typed.
        if re.search(r"\d{4}", value):
            raise ValueError("a name holds no number")
        return value


class Person(BaseModel):
    person_id: str
    role: str
    # Null when the case protects an identity.
    display_name: str | None
    # Null, too, for a reader who may not record people.
    aadhaar_last4: str | None
    ncrb_reference: str | None
    external_reference: str | None


class People(BaseModel):
    people: list[Person]
    names_withheld: bool
    may_write: bool


async def names_protected(conn, case_id: str) -> bool:
    """Does this case protect somebody's identity: by its tags, or by a document at L3?"""
    return (await conn.execute(sa.text(
        "SELECT c.offence_tags && :tags OR EXISTS (SELECT 1 FROM document d WHERE d.case_id = c.id AND d.level >= 3) "
        "FROM case_record c WHERE c.id = :c").bindparams(sa.bindparam("tags", type_=ARRAY(sa.Text()))),
        {"c": case_id, "tags": sorted(classification_policy().protected_tags)})).scalar_one()


@router.get("/cases/{case_id}/people")
async def list_people(case_id: str, request: Request, subject: Subject = Depends(require_subject),
                      policy: Policy = Depends(get_policy)) -> People:
    async with request.app.state.engine.connect() as conn:
        await _open_case(conn, policy, subject, case_id)
        await conn.commit()
        withheld = await names_protected(conn, case_id)
        writes = subject.can("case.people")
        # What this reader may not have is never read out of the database.
        rows = (await conn.execute(sa.text(
            "SELECT id, role, CASE WHEN :named THEN display_name END AS display_name, "
            "       CASE WHEN :named AND :writes THEN aadhaar_last4 END AS aadhaar_last4, "
            "       CASE WHEN :named AND :writes THEN ncrb_reference END AS ncrb_reference, "
            "       CASE WHEN :named AND :writes THEN external_reference END AS external_reference "
            "FROM party WHERE case_id = :c AND withdrawn_at IS NULL ORDER BY role, recorded_at NULLS FIRST, id"),
            {"c": case_id, "named": not withheld, "writes": writes})).mappings().all()
    return People(people=[Person(person_id=str(r["id"]), **{k: r[k] for k in r if k != "id"}) for r in rows],
                  names_withheld=withheld, may_write=writes)


@router.post("/cases/{case_id}/people", status_code=201)
async def add_person(case_id: str, body: NewPerson, request: Request, subject: Subject = Depends(require_subject),
                     policy: Policy = Depends(get_policy)):
    """Record somebody on the case. Answers with an id only: never the name back."""
    person_id = str(body.person_id or uuid.uuid4())
    values = {"i": person_id, "c": case_id, "r": body.role, "n": body.display_name, "a": body.aadhaar_last4,
              "ncrb": body.ncrb_reference, "x": body.external_reference, "u": subject.user_id}
    async with request.app.state.engine.begin() as conn:
        await _open_case(conn, policy, subject, case_id)
        await require_capability(conn, subject, "case.people", resource_id=case_id)
        added = (await conn.execute(sa.text(
            "INSERT INTO party (id, case_id, role, display_name, aadhaar_last4, ncrb_reference, external_reference, "
            "recorded_by) VALUES (:i, :c, :r, :n, :a, :ncrb, :x, :u) ON CONFLICT (id) DO NOTHING RETURNING id"),
            values)).scalar_one_or_none()
        if added is None:
            same = (await conn.execute(sa.text(
                "SELECT 1 FROM party WHERE id = :i AND case_id = :c AND role = :r AND display_name = :n "
                "AND recorded_by = :u"), values)).scalar()
            if not same:
                raise HTTPException(status_code=409, detail="person_id_taken")
            return {"person_id": person_id, "repeated": True}
        await append_audit(conn, case_id=case_id, actor_id=subject.user_id, action=AuditAction.PERSON_RECORDED,
                           object_type="party", object_id=person_id)
    log.info("person recorded", extra={"actor": subject.user_id, "case_id": case_id, "person_id": person_id})
    return {"person_id": person_id}


@router.delete("/cases/{case_id}/people/{person_id}")
async def withdraw_person(case_id: str, person_id: uuid.UUID, request: Request,
                          subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy)):
    """Take a mistaken record off the case. The row stays, with who withdrew it and when."""
    async with request.app.state.engine.begin() as conn:
        await _open_case(conn, policy, subject, case_id)
        await require_capability(conn, subject, "case.people", resource_id=case_id)
        gone = (await conn.execute(sa.text(
            "UPDATE party SET withdrawn_by = :u, withdrawn_at = now() "
            "WHERE id = :i AND case_id = :c AND withdrawn_at IS NULL RETURNING id"),
            {"u": subject.user_id, "i": person_id, "c": case_id})).scalar_one_or_none()
        if gone is None:
            raise NOT_FOUND
        await append_audit(conn, case_id=case_id, actor_id=subject.user_id, action=AuditAction.PERSON_WITHDRAWN,
                           object_type="party", object_id=str(person_id))
    log.info("person withdrawn", extra={"actor": subject.user_id, "case_id": case_id, "person_id": str(person_id)})
    return {"person_id": str(person_id), "withdrawn": True}
