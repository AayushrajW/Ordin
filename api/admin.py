"""Administration: placing accounts, designating officers, issuing grants.

Every route here depends on `require_admin`, which is a **policy decision** made by
`ordin.admin` and logged with the policy and rule id that made it. There is no role
conditional in this file, by construction: CLAUDE.md forbids hand-rolled role
conditionals anywhere, and an administration surface is precisely where one gets
written.

**Administration is not case access.** Nothing here returns a document, an extracted
field, a party name or any OCR text, and `ordin.admin` names no predicate that could
route to one. An administrator can give Kavya Raut a case and cannot read it.

**One bounded disclosure, stated rather than hidden.** `GET /admin/cases` returns case
*references and states* so that a person can be assigned to a case by picking it. That is
metadata about cases the administrator cannot open, and it is a real disclosure: a
reference like `MUM-COL/2026/0001` says a case exists in that station in that year. It is
accepted here because assignment is unusable without it, it is the narrowest thing that
makes assignment possible, and the alternative — typing a reference blind — moves the
same knowledge into the administrator's head without removing it. Recorded as AR-19.

**The audit feed shows administration, not casework.** `GET /admin/audit-feed` returns
only the rows this module writes - case registered, designation changed, grant issued
or revoked. Who viewed, exported or broke the seal on which case is not shown here: an
administrator holds no designation, and for a sealed case that fact is what the seal
protects.

**The production model** (ADR 0049, docs/PLAN-PRODUCTION-ADMIN.md):

  - every list here is filtered to the administrator's area inside its query (explore
    mode, development only, lists everything);
  - every act is decided by `ordin.admin` against what it touches (`authorize_admin_act`):
    nothing beyond the area, and nothing to the administrator's own account;
  - placement, rank, designation, grant, revocation and disposal each cite the office
    order behind them (`order_reference`), kept in the append-only `administrative_order`;
  - placing somebody on an administrative post, and disposing of a version, are proposals
    that a second administrator in scope approves (AR-15 for those two acts).
"""
import dataclasses
import logging
import uuid
from datetime import datetime, timedelta, timezone

import sqlalchemy as sa
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, model_validator

from api.deps import authorize_admin_act, require_admin
from api.written import Prose
from domain.capabilities import RANK_LABELS, RANKS
from domain.enums import AuditAction
from domain.subject import AdminTarget, Subject
from infra.admin_orders import clean_reference, create_proposal, pending_proposal_for, record_order
from infra.audit_log import append_audit
from infra.authz import capability_policy, load_case_facts, load_subject
from infra.system_actor import SYSTEM_ACTOR_ID

# The `ordin.case_read` rule a designation is meant to satisfy. Named once: if the
# policy renames it, every designation is refused - fail closed - rather than accepted.
DESIGNATION_RULE = "designated-officer"

log = logging.getLogger("ordin.api.admin")
router = APIRouter(tags=["administration"], prefix="/admin")

MAX_GRANT_DAYS = 365


# --- the area, and the order ----------------------------------------------------------------


def _scope(subject: Subject) -> dict:
    """Query parameters for `_in_area`. Explore mode (development only) lists everything."""
    return {"scope": sorted(subject.jurisdiction_scope), "all": bool(subject.exploring)}


def _in_area(column: str) -> str:
    """A WHERE fragment: this jurisdiction column is at or beneath the administrator's post.
    Inside the query, so a count, an order and a page all see the same rows (invariant 1)."""
    return f"({column} = ANY(CAST(:scope AS uuid[])) OR :all)"


def _canonical(value: str) -> str:
    """A uuid as the database spells it, so it compares equal to the scope's; anything
    that is not a uuid stays as it is, and is in nobody's scope."""
    try:
        return str(uuid.UUID(str(value)))
    except ValueError:
        return str(value)


def _reference(value: str | None) -> str:
    reference = clean_reference(value)
    if reference is None:
        raise HTTPException(status_code=400, detail="order_reference_required")
    return reference


def _account_id(value) -> str:
    """The account id of a path, in the one spelling every query below compares.

    **Once, at the top of every route that takes one.** The places of an account were read
    by comparing text with the database's lowercase hyphenated spelling, while the act
    itself matched the uuid column, which also accepts capitals or no hyphens. An id spelt
    another way found no post, so no place, so nothing out of scope - and the act still
    found the account (adversarial review, 2026-12-19). Not a uuid: no such account.
    """
    try:
        return str(uuid.UUID(str(value)))
    except ValueError:
        raise HTTPException(status_code=404, detail="no_such_account") from None


# Fails closed: the place of an account that does not exist is in nobody's area.
_NOWHERE = frozenset({"-"})


async def _account_facts(conn, user_id) -> tuple[frozenset[str], bool]:
    """Where an account's post sits (one jurisdiction, or none for an account unplaced),
    and whether that post is administrative. An account not found is nowhere: out of
    every administrator's scope, never an empty set that every scope contains."""
    try:
        canonical = str(uuid.UUID(str(user_id)))
    except ValueError:
        return _NOWHERE, False
    rows = (await conn.execute(sa.text(
        "SELECT p.jurisdiction_id, COALESCE(p.is_administrative, false) AS administrative "
        "FROM app_user u LEFT JOIN post p ON p.id = u.post_id WHERE u.id = CAST(:u AS uuid)"),
        {"u": canonical})).all()
    if not rows:
        return _NOWHERE, False
    places = frozenset(str(r.jurisdiction_id) for r in rows if r.jurisdiction_id is not None)
    return places, any(r.administrative for r in rows)


async def _places_of_user(conn, user_id) -> frozenset[str]:
    return (await _account_facts(conn, user_id))[0]


async def _account_target(conn, user_id: str, **facts) -> AdminTarget:
    """What an act on one account touches: the account, its place, and whether it is an
    administrator's (policies/admin.v3, `administrator-account-alone`)."""
    places, administrative = await _account_facts(conn, user_id)
    return AdminTarget(user_id=user_id, jurisdiction_ids=places, holds_administrative_post=administrative,
                       **facts)


async def _place_of_case(conn, case_id) -> str | None:
    found = (await conn.execute(sa.text(
        "SELECT jurisdiction_id FROM case_record WHERE CAST(id AS text) = :c"),
        {"c": str(case_id)})).scalar_one_or_none()
    return str(found) if found else None


class AccountOut(BaseModel):
    user_id: str
    display_name: str
    email: str | None
    is_active: bool
    placed: bool
    post_title: str | None
    organization: str | None
    jurisdiction: str | None = None
    # What their post lets an administrator give them (policies/capabilities), so the
    # screen does not offer a designation or grant the read policy would never honour.
    may_be_designated: bool = False
    may_hold_grant: bool = False
    clearance_level: int
    is_administrative: bool
    last_login_at: datetime | None
    locked: bool
    # Passkeys (ADR 0036): how many the account holds, and whether a password alone
    # is refused for it.
    passkeys: int = 0
    second_factor_required: bool = False


class SecondFactorRequest(BaseModel):
    required: bool
    # Needed only for an administrator's account, whose acts are proposals on an order.
    order_reference: str | None = None


class PostOut(BaseModel):
    post_id: str
    title: str
    organization: str
    jurisdiction: str
    is_administrative: bool
    # What the post does, and what that lets its holder do (policies/capabilities).
    kind: str = ""
    can_upload: bool = False


class JurisdictionOut(BaseModel):
    jurisdiction_id: str
    name: str
    code: str
    level: str = "station"


class CreateCaseRequest(BaseModel):
    reference: str = Field(min_length=3, max_length=64)
    jurisdiction_id: str
    organization_id: str | None = None
    access_class: str = Field(default="normal")
    assigned_user_id: str | None = None
    # Needed only when an officer is designated with the case (ADR 0049).
    order_reference: str | None = None


class AuditEntryOut(BaseModel):
    id: str
    case_id: str | None
    actor_id: str | None
    actor_name: str | None
    case_reference: str | None
    action: str
    object_type: str | None
    object_id: str | None
    timestamp: str


class AuditFeedOut(BaseModel):
    """The newest administrative rows, and how many such rows the chain holds."""

    total: int
    entries: list[AuditEntryOut]


# The only rows this screen may show: what administration itself writes. An officer's
# view, export, break-glass or disposal on a case is that case's business, and the
# administrator holds no designation on it - showing "who opened which sealed case,
# when" here would disclose exactly what the seal protects.
FEED_ACTIONS: tuple[str, ...] = (
    AuditAction.CASE_CREATED.value,
    AuditAction.ASSIGNMENT_CHANGED.value,
    AuditAction.GRANT_ISSUED.value,
    AuditAction.GRANT_REVOKED.value,
    AuditAction.PROPOSAL_MADE.value,
    AuditAction.PROPOSAL_APPROVED.value,
    AuditAction.PROPOSAL_WITHDRAWN.value,
)
FEED_LIMIT = 30


class CaseBriefOut(BaseModel):
    """Reference and state only. Never content — see the module docstring."""

    case_id: str
    reference: str
    state: str
    is_sealed: bool


class RoleRequest(BaseModel):
    """A role at a place. The post is found or made from it (`_post_for_role`)."""

    # Codes only (policies/capabilities): a role can be copied into a proposal's payload,
    # which is ids and codes and never free text - a name typed here would sit in the
    # proposal register, which cannot be corrected, for every administrator to read.
    kind: str = Field(max_length=40, pattern=r"^[a-z][a-z_]*$")
    jurisdiction_id: uuid.UUID
    # Only needed when two organizations of the role's kind exist.
    organization_id: uuid.UUID | None = None
    rank: str | None = Field(default=None, max_length=40, pattern=r"^[a-z][a-z_]*$")


class PlaceRequest(BaseModel):
    # An existing post, or a role. One of them.
    post_id: str | None = None
    role: RoleRequest | None = None
    clearance_level: int = Field(ge=1, le=3)
    is_active: bool = True
    order_reference: str | None = None

    @model_validator(mode="after")
    def _one_of_them(self) -> "PlaceRequest":
        if (self.post_id is None) == (self.role is None):
            raise ValueError("give a post or a role, not both")
        return self


class AssignmentRequest(BaseModel):
    user_id: str
    case_id: str
    order_reference: str | None = None


class GrantRequest(BaseModel):
    grantee_id: str
    case_id: str
    purpose: Prose = Field(min_length=3, max_length=200)
    days: int = Field(ge=1, le=MAX_GRANT_DAYS)
    order_reference: str | None = None


class OrderRequest(BaseModel):
    """A body that carries only the order behind the act (a revocation)."""

    order_reference: str | None = None


@router.get("/users")
async def list_accounts(
    request: Request, subject: Subject = Depends(require_admin)
) -> list[AccountOut]:
    engine = request.app.state.engine
    async with engine.connect() as conn:
        rows = (
            await conn.execute(
                sa.text(
                    "SELECT u.id, u.display_name, u.email, u.is_active, u.clearance_level, "
                    "       u.last_login_at, u.locked_until, u.post_id, u.require_second_factor, "
                    "       (SELECT count(*) FROM passkey_credential k WHERE k.user_id = u.id) AS passkeys, "
                    "       p.title AS post_title, p.is_administrative, p.kind, o.name AS organization, "
                    "       j.name AS jurisdiction "
                    "  FROM app_user u "
                    "  LEFT JOIN post p ON p.id = u.post_id "
                    "  LEFT JOIN jurisdiction j ON j.id = p.jurisdiction_id "
                    "  LEFT JOIN organization o ON o.id = p.organization_id "
                    # The pipeline's own account is an attribution, not a person: it
                    # was listed as awaiting placement beside a Place button.
                    " WHERE u.id <> :system "
                    # The area (ADR 0049). An account that holds no post is in nobody's
                    # area yet, so every administrator sees it to place it.
                    f"  AND (u.post_id IS NULL OR {_in_area('p.jurisdiction_id')}) "
                    " ORDER BY u.post_id IS NOT NULL, u.display_name"
                ),
                {"system": SYSTEM_ACTOR_ID, **_scope(subject)},
            )
        ).mappings().all()
    now = datetime.now(timezone.utc)
    return [
        AccountOut(
            user_id=str(r["id"]),
            display_name=r["display_name"],
            email=r["email"],
            is_active=r["is_active"],
            placed=r["post_id"] is not None,
            post_title=r["post_title"],
            organization=r["organization"],
            jurisdiction=r["jurisdiction"],
            may_be_designated=bool(r["kind"]) and not r["is_administrative"]
            and "case.designated" in capability_policy().for_kind(r["kind"]).can,
            may_hold_grant=bool(r["kind"]) and not r["is_administrative"]
            and "case.granted" in capability_policy().for_kind(r["kind"]).can,
            clearance_level=r["clearance_level"],
            is_administrative=bool(r["is_administrative"]),
            last_login_at=r["last_login_at"],
            locked=bool(r["locked_until"] and r["locked_until"] > now),
            passkeys=r["passkeys"],
            second_factor_required=bool(r["require_second_factor"]),
        )
        for r in rows
    ]


@router.get("/posts")
async def list_posts(
    request: Request, subject: Subject = Depends(require_admin)
) -> list[PostOut]:
    engine = request.app.state.engine
    async with engine.connect() as conn:
        rows = (
            await conn.execute(
                sa.text(
                    "SELECT p.id, p.title, p.kind, p.is_administrative, o.name AS organization, "
                    "       j.name AS jurisdiction "
                    "  FROM post p "
                    "  JOIN organization o ON o.id = p.organization_id "
                    "  JOIN jurisdiction j ON j.id = p.jurisdiction_id "
                    f" WHERE {_in_area('p.jurisdiction_id')} "
                    " ORDER BY o.name, j.name, p.title"
                ),
                _scope(subject),
            )
        ).mappings().all()
    return [
        PostOut(
            post_id=str(r["id"]),
            title=r["title"],
            organization=r["organization"],
            jurisdiction=r["jurisdiction"],
            is_administrative=bool(r["is_administrative"]),
            kind=r["kind"],
            can_upload="document.upload" in capability_policy().for_kind(r["kind"]).can,
        )
        for r in rows
    ]


@router.get("/cases")
async def list_cases_for_assignment(
    request: Request, subject: Subject = Depends(require_admin)
) -> list[CaseBriefOut]:
    """References and states, so that a case can be picked. See AR-19."""
    engine = request.app.state.engine
    async with engine.connect() as conn:
        rows = (
            await conn.execute(
                sa.text(
                    "SELECT id, reference, state, access_class FROM case_record "
                    f"WHERE {_in_area('jurisdiction_id')} ORDER BY reference"
                ),
                _scope(subject),
            )
        ).mappings().all()
    return [
        CaseBriefOut(
            case_id=str(r["id"]),
            reference=r["reference"],
            state=r["state"],
            is_sealed=r["access_class"] == "sealed",
        )
        for r in rows
    ]


@router.get("/jurisdictions")
async def list_jurisdictions(
    request: Request, subject: Subject = Depends(require_admin)
) -> list[JurisdictionOut]:
    engine = request.app.state.engine
    async with engine.connect() as conn:
        rows = (
            await conn.execute(
                sa.text("SELECT id, name, code, level FROM jurisdiction "
                        f"WHERE {_in_area('id')} ORDER BY name"),
                _scope(subject),
            )
        ).mappings().all()
    return [
        JurisdictionOut(
            jurisdiction_id=str(r["id"]),
            name=r["name"],
            code=r["code"],
            level=r["level"],
        )
        for r in rows
    ]


async def _designate(conn, *, case_id: str, user_id: str, by: str, policy) -> str | None:
    """Designate an account on a case. Returns the designation's id, or None if the
    account was already designated.

    One implementation for both routes that designate. Registration used to insert its
    own assignment with weaker checks - any active account, post or none - which is a
    row that looks like access and grants none, the exact thing `/admin/assignments`
    was written to refuse.
    """
    # Selected as a row, not a scalar: `post_id` is nullable since migration 0009,
    # so a scalar None cannot tell "no such account" from "account holds no post" —
    # two different answers with two different fixes.
    target = (
        await conn.execute(
            sa.text("SELECT id, post_id FROM app_user WHERE id = :u AND is_active"),
            {"u": user_id},
        )
    ).mappings().one_or_none()
    if target is None:
        raise HTTPException(status_code=404, detail="no_such_active_account")
    if target["post_id"] is None:
        # A designation on a case would otherwise be held by an account with no
        # organization or jurisdiction, which no case_read rule can ever satisfy:
        # a row that looks like access and grants none.
        raise HTTPException(status_code=400, detail="account_holds_no_post")
    # What the case is may require a rank (policies/offence_rules, P8): an IT Act case
    # is investigated by an Inspector or above.
    from infra.offence_rules import investigator_refusal

    if await investigator_refusal(conn, case_id=case_id, user_id=user_id) is not None:
        raise HTTPException(status_code=409, detail="rank_below_required")

    live = (
        await conn.execute(
            sa.text(
                "SELECT id FROM case_assignment WHERE case_id = :c AND user_id = :u AND scope = 'station' "
                # Made to the post they hold now. One made to a post they have left opens
                # nothing, so it must not answer "already designated".
                "AND post_id = :p AND (valid_to IS NULL OR valid_to > now()) LIMIT 1"
            ),
            {"c": case_id, "u": user_id, "p": target["post_id"]},
        )
    ).scalar_one_or_none()
    if live is not None:
        return None

    assignment_id = (await conn.execute(
        sa.text(
            "INSERT INTO case_assignment (id, case_id, user_id, valid_from, assigned_by) "
            "VALUES (gen_random_uuid(), :c, :u, now(), :by) RETURNING id"
        ),
        {"c": case_id, "u": user_id, "by": by},
    )).scalar_one()

    # **Ask the read policy whether this designation opens the case**, inside the
    # transaction that wrote it, and refuse - rolling the row back - if it would not.
    # A prosecutor designated on a police case was accepted, announced as "that case is
    # now open to them", and listed under full document access, while `ordin.case_read`
    # admitted nothing: a designation holds only within the case's organization and
    # jurisdiction. The decision is the policy's (invariant 3), not a comparison here.
    #
    # Two facts are set aside so that it is the designation being judged. The seal:
    # a designated officer without sealed clearance is exactly who break-glass exists
    # for. Any grant: a grant that already admits them is not this designation.
    designee = await load_subject(conn, user_id)
    facts = await load_case_facts(conn, designee, case_id, datetime.now(timezone.utc)) if designee else None
    decision = (
        policy.evaluate(
            designee,
            dataclasses.replace(facts, is_sealed=False, grant_active=False,
                                grant_is_self_issued=False, grant_purpose=None),
            datetime.now(timezone.utc),
        )
        if designee and facts
        else None
    )
    if decision is None or decision.rule_id != DESIGNATION_RULE:
        raise HTTPException(status_code=400, detail="designation_would_not_open")
    await append_audit(
        conn,
        case_id=case_id,
        actor_id=by,
        action=AuditAction.ASSIGNMENT_CHANGED,
        object_type="app_user",
        object_id=user_id,
    )
    return str(assignment_id)


@router.post("/cases", status_code=201)
async def create_case(
    body: CreateCaseRequest,
    request: Request,
    subject: Subject = Depends(require_admin),
):
    """Register a case record in Ordin, and optionally designate an initial officer.

    Not a statutory registry: this inserts a row into Ordin's own `case_record`, and
    CLAUDE.md is explicit that Ordin replaces no official filing system.

    **No officer chosen means no officer designated.** This used to fall back to the
    administrator who submitted the form, so "— Assign Later —" opened the case's
    originals to its registrar.

    The station must be in the administrator's area, and an initial designation is an
    administrative act like any other: it cites its order and is never the administrator's
    own (ADR 0049).
    """
    reference = _reference(body.order_reference) if body.assigned_user_id else None
    ref = body.reference.strip().upper()
    access_class = "sealed" if body.access_class.lower() == "sealed" else "normal"
    case_id = str(uuid.uuid4())

    engine = request.app.state.engine
    async with engine.begin() as conn:
        await authorize_admin_act(
            conn, request, subject,
            AdminTarget(user_id=_canonical(body.assigned_user_id) if body.assigned_user_id else None,
                        jurisdiction_ids=frozenset({_canonical(body.jurisdiction_id)})),
            action="admin.case.register", resource_id=body.jurisdiction_id,
        )
        # Check uniqueness of reference
        existing = (
            await conn.execute(
                sa.text("SELECT 1 FROM case_record WHERE upper(reference) = :r"),
                {"r": ref},
            )
        ).scalar_one_or_none()
        if existing:
            raise HTTPException(status_code=400, detail="reference_already_registered")

        # Verify jurisdiction exists
        jur = (
            await conn.execute(
                sa.text("SELECT id, level FROM jurisdiction WHERE id = :j"),
                {"j": body.jurisdiction_id},
            )
        ).one_or_none()
        if not jur:
            raise HTTPException(status_code=400, detail="no_such_jurisdiction")
        # A case belongs to a station. One filed on a district would be in no SHO's
        # station, and no officer of one could be designated on it.
        if jur.level != "station":
            raise HTTPException(status_code=400, detail="case_needs_a_station")
        jur = jur.id

        # Determine organization
        org_id = body.organization_id
        if not org_id:
            org_id = (
                await conn.execute(
                    sa.text("SELECT id FROM organization WHERE kind = 'police' LIMIT 1")
                )
            ).scalar_one()

        # Insert case record
        await conn.execute(
            sa.text(
                "INSERT INTO case_record (id, reference, organization_id, jurisdiction_id, state, access_class) "
                "VALUES (:id, :ref, :org, :jur, 'registered', :acc)"
            ),
            {
                "id": case_id,
                "ref": ref,
                "org": str(org_id),
                "jur": str(jur),
                "acc": access_class,
            },
        )

        # Record audit log
        await append_audit(
            conn,
            case_id=case_id,
            actor_id=subject.user_id,
            action=AuditAction.CASE_CREATED,
            object_type="case_record",
            object_id=case_id,
        )

        # Optional initial designation, through the same checks as /admin/assignments.
        # A refusal raises inside this transaction, so the case is not created either:
        # registering a case and designating its officer succeed or fail together.
        assigned = False
        if body.assigned_user_id:
            assignment = await _designate(
                conn, case_id=case_id, user_id=body.assigned_user_id, by=subject.user_id,
                policy=request.app.state.policy,
            )
            assigned = assignment is not None
            if assignment is not None:
                await record_order(conn, kind="designation", reference=reference, object_type="case_assignment",
                                   object_id=assignment, issued_by=subject.user_id, jurisdiction_ids={str(jur)})

    log.info(
        "case created",
        extra={"actor": subject.user_id, "case_id": case_id, "reference": ref},
    )
    return {"created": True, "case_id": case_id, "reference": ref, "assigned": assigned}


@router.get("/audit-feed")
async def list_recent_audit(
    request: Request, subject: Subject = Depends(require_admin)
) -> AuditFeedOut:
    """The newest administrative audit rows, and the true count of them.

    Filtered to `FEED_ACTIONS` inside the query, so the count, the page and the order
    all see the same rows (invariant 1). Officer activity on cases is not here.
    """
    engine = request.app.state.engine
    actions = list(FEED_ACTIONS)
    async with engine.connect() as conn:
        total = (
            await conn.execute(
                sa.text("SELECT count(*) FROM audit_event a "
                        "LEFT JOIN case_record c ON c.id::text = a.case_id "
                        f"WHERE a.action = ANY(:actions) AND {_in_area('c.jurisdiction_id')}"),
                {"actions": actions, **_scope(subject)},
            )
        ).scalar_one()
        rows = (
            await conn.execute(
                sa.text(
                    # **This read `a.id ... FROM audit_log`, and neither exists.** The
                    # table is `audit_event` and its primary key is `seq`, so every
                    # request raised `relation "audit_log" does not exist` and answered
                    # 500. The screen showed an empty panel and a count of zero, which
                    # is indistinguishable from a system where nothing has happened -
                    # on the one screen whose purpose is to show that it has.
                    #
                    # `seq` is carried through as the entry id deliberately: it is the
                    # row's position in the chain, which is what lets a reader line an
                    # entry up against the chain itself. Ordering is by seq rather than
                    # utc_ts for the same reason - the chain's claim is order, not time
                    # (threat EVD-05), and two rows can share a timestamp.
                    #
                    # The ids are text columns here, joined to uuid columns elsewhere,
                    # so the joins cast rather than relying on an implicit coercion
                    # Postgres does not perform.
                    "SELECT a.seq, a.case_id, a.actor_id, a.action, a.object_type, "
                    "       a.object_id, a.utc_ts, "
                    "       u.display_name AS actor_name, c.reference AS case_reference "
                    "  FROM audit_event a "
                    "  LEFT JOIN app_user u ON u.id::text = a.actor_id "
                    "  LEFT JOIN case_record c ON c.id::text = a.case_id "
                    " WHERE a.action = ANY(:actions) "
                    # The area (ADR 0049): rows of cases beneath this post. A row that
                    # names no case is shown only to explore mode.
                    f"  AND {_in_area('c.jurisdiction_id')} "
                    " ORDER BY a.seq DESC LIMIT :limit"
                ),
                {"actions": actions, "limit": FEED_LIMIT, **_scope(subject)},
            )
        ).mappings().all()
    entries = [
        AuditEntryOut(
            id=str(r["seq"]),
            case_id=str(r["case_id"]) if r["case_id"] else None,
            actor_id=str(r["actor_id"]) if r["actor_id"] else None,
            actor_name=r["actor_name"],
            case_reference=r["case_reference"],
            action=str(r["action"]),
            object_type=r["object_type"],
            object_id=str(r["object_id"]) if r["object_id"] else None,
            timestamp=r["utc_ts"].isoformat() if r["utc_ts"] else "",
        )
        for r in rows
    ]
    return AuditFeedOut(total=int(total), entries=entries)


@router.post("/users/{user_id}/place")
async def place_account(
    user_id: str,
    body: PlaceRequest,
    request: Request,
    subject: Subject = Depends(require_admin),
):
    """Give an account a post, a clearance and a live status.

    This is the moment a signed-up account stops being able to do nothing, and what it
    can then do is the post's (policies/capabilities): an investigating officer opens no
    case until assigned one, a station house officer opens the station's.

    Decided by `ordin.admin` against both places it touches - where the account is now and
    where it is going - and never the administrator's own account (ADR 0049). It cites its
    order. **Placing somebody on an administrative post is a proposal** (202): it runs
    only when a second administrator approves it (`/admin/proposals/{id}/approve`).
    """
    reference = _reference(body.order_reference)
    user_id = _account_id(user_id)
    engine = request.app.state.engine
    async with engine.begin() as conn:
        destination, onto_administrative = await _destination(conn, body)
        present, holds_administrative = await _account_facts(conn, user_id)
        places = present | {destination}
        # Onto an administrative post, or off one: two people (policies/admin.v3). The
        # policy refuses the direct act on an administrator; the route proposes it instead.
        administrative = onto_administrative or holds_administrative
        await authorize_admin_act(conn, request, subject,
                                  AdminTarget(user_id=user_id, jurisdiction_ids=places,
                                              holds_administrative_post=administrative, proposing=administrative),
                                  action="admin.place", resource_id=user_id)
        if administrative:
            exists = (await conn.execute(sa.text(
                "SELECT 1 FROM app_user WHERE id = CAST(:u AS uuid) AND id <> :system"),
                {"u": user_id, "system": SYSTEM_ACTOR_ID})).scalar_one_or_none()
            if exists is None:
                raise HTTPException(status_code=404, detail="no_such_account")
            # The role is checked now, not first at approval: what is stored is a known
            # kind, a rank that post carries and a place it sits at - codes, never text.
            if body.role is not None:
                await _check_role(conn, body.role)
            if await pending_proposal_for(conn, kind="admin_placement", key="user_id", value=user_id):
                raise HTTPException(status_code=409, detail="proposal_pending")
            payload = {
                "user_id": user_id, "post_id": body.post_id,
                "role": body.role.model_dump(mode="json") if body.role else None,
                "clearance_level": body.clearance_level, "is_active": body.is_active,
                "jurisdiction_ids": sorted(places),
            }
            proposal = await create_proposal(conn, kind="admin_placement", payload=payload, reference=reference,
                                             proposed_by=subject.user_id)
            await append_audit(conn, case_id="-", actor_id=subject.user_id, action=AuditAction.PROPOSAL_MADE,
                               object_type="administrative_proposal", object_id=proposal)
        else:
            inherited = await _place(conn, user_id=user_id, body=body, by=subject.user_id)
            await record_order(conn, kind="placement", reference=reference, object_type="app_user",
                               object_id=user_id, issued_by=subject.user_id, jurisdiction_ids=places)

    if administrative:
        log.info("administrative placement proposed",
                 extra={"actor": subject.user_id, "user_id": user_id, "proposal_id": proposal})
        return JSONResponse(status_code=202, content={"proposal_id": proposal, "status": "pending"})
    # Not appended to the audit chain: invariant 4 fixes a row's shape as
    # (case_id, doc_id, version, sha256, actor_id, action, utc_ts), and placing an
    # account belongs to no case. The order register (administrative_order) records it.
    log.info(
        "account placed",
        extra={"actor": subject.user_id, "user_id": user_id,
               "clearance": body.clearance_level, "active": body.is_active},
    )
    return {"placed": True, "cases_inherited": inherited}


async def _destination(conn, body: PlaceRequest) -> tuple[str, bool]:
    """Where a placement puts somebody, and whether that post is administrative."""
    if body.post_id is not None:
        row = (await conn.execute(sa.text(
            "SELECT jurisdiction_id, is_administrative FROM post WHERE CAST(id AS text) = :p"),
            {"p": body.post_id})).one_or_none()
        if row is None:
            raise HTTPException(status_code=404, detail="no_such_post")
        return str(row.jurisdiction_id), bool(row.is_administrative)
    # The kind a role makes an administrative post of: `_post_for_role` sets the flag by
    # the same comparison.
    return str(body.role.jurisdiction_id), body.role.kind == ADMINISTRATIVE_KIND


ADMINISTRATIVE_KIND = "unit_admin"


async def _place(conn, *, user_id: str, body: PlaceRequest, by: str) -> int:
    """The placement itself, in the caller's transaction: the direct route and the approval
    of a proposal run exactly this. Returns how many cases the account inherited."""
    post_id = body.post_id or await _post_for_role(conn, body.role, for_user=user_id)
    post = (
        await conn.execute(
            # Locked, so two people placed at once cannot each be "the only holder".
            sa.text("SELECT id FROM post WHERE CAST(id AS text) = :p FOR NO KEY UPDATE"), {"p": str(post_id)}
        )
    ).scalar_one_or_none()
    if post is None:
        raise HTTPException(status_code=404, detail="no_such_post")

    updated = (
        await conn.execute(
            sa.text(
                "UPDATE app_user SET post_id = :p, clearance_level = :c, "
                "is_active = :a, failed_attempts = 0, locked_until = NULL "
                # **Never the pipeline account.** infra/system_actor.py rests on it
                # holding no post, so that it can never resolve as a subject;
                # placing it would make the actor every anchor names a principal.
                # Refused as if it did not exist, in the query itself.
                "WHERE id = CAST(:u AS uuid) AND id <> :system RETURNING id"
            ),
            {"p": post, "c": body.clearance_level, "a": body.is_active,
             "u": user_id, "system": SYSTEM_ACTOR_ID},
        )
    ).scalar_one_or_none()
    if updated is None:
        raise HTTPException(status_code=404, detail="no_such_account")
    return (
        await _hand_over(conn, post_id=str(post), to=user_id, by=by)
        if body.is_active else 0
    )


async def _check_role(conn, role: RoleRequest):
    """What a role must be before anything is made of it (policies/capabilities): a kind
    that exists, a rank that kind of post carries, at a level it sits at. Returns the spec."""
    spec = capability_policy().kinds.get(role.kind)
    if spec is None or not spec.title:
        raise HTTPException(status_code=400, detail="no_such_role")
    # The ranks this kind of post may carry, and the default (policies/capabilities v7).
    if role.rank is not None and role.rank not in spec.ranks:
        raise HTTPException(status_code=400, detail="rank_not_for_post")
    level = (await conn.execute(sa.text("SELECT level FROM jurisdiction WHERE id = :j"),
                                {"j": role.jurisdiction_id})).scalar_one_or_none()
    if level is None:
        raise HTTPException(status_code=400, detail="no_such_jurisdiction")
    if level not in spec.sits_at:
        raise HTTPException(status_code=400, detail="role_does_not_sit_there")
    return spec


async def _post_for_role(conn, role: RoleRequest, *, for_user: str) -> str:
    """The post this role means, made if there is none free.

    One post per person, not one per title: designations, grants and diary drafts belong
    to the post, so two officers sharing one would inherit each other's work. A vacant
    post of the same title is reused, because taking over an empty post - with the cases
    waiting on it - is what a transfer is.

    What a role needs (its title, organization and level) is policies/capabilities.
    """
    spec = capability_policy().kinds.get(role.kind)
    if spec is None or not spec.title:
        raise HTTPException(status_code=400, detail="no_such_role")
    # The ranks this kind of post may carry, and the default (policies/capabilities v7).
    if role.rank is not None and role.rank not in spec.ranks:
        raise HTTPException(status_code=400, detail="rank_not_for_post")
    # Held for the transaction: two placements at one station must not both take the
    # vacant post, or both make "Investigating Officer 2".
    level = (await conn.execute(sa.text("SELECT level FROM jurisdiction WHERE id = :j FOR NO KEY UPDATE"),
                                {"j": role.jurisdiction_id})).scalar_one_or_none()
    if level is None:
        raise HTTPException(status_code=400, detail="no_such_jurisdiction")
    if level not in spec.sits_at:
        raise HTTPException(status_code=400, detail="role_does_not_sit_there")
    if role.organization_id is not None:
        organizations = (await conn.execute(sa.text("SELECT id FROM organization WHERE id = :o AND kind = :k"),
                                            {"o": role.organization_id, "k": spec.organization})).scalars().all()
    else:
        organizations = (await conn.execute(sa.text("SELECT id FROM organization WHERE kind = :k"),
                                            {"k": spec.organization})).scalars().all()
    if len(organizations) != 1:
        raise HTTPException(status_code=400,
                            detail="no_organization_for_role" if not organizations else "choose_the_organization")
    code = role.rank or spec.default_rank
    at = {"o": organizations[0], "j": role.jurisdiction_id, "k": role.kind}
    # Giving somebody the role they already hold - to change a rank or a clearance - keeps
    # the post they hold, and with it their cases, grants and drafts.
    present = (await conn.execute(sa.text(
        "SELECT p.id FROM app_user me JOIN post p ON p.id = me.post_id "
        "WHERE me.id = CAST(:u AS uuid) AND p.organization_id = :o AND p.jurisdiction_id = :j AND p.kind = :k "
        "  AND NOT EXISTS (SELECT 1 FROM app_user o WHERE o.post_id = p.id AND o.is_active AND o.id <> me.id)"),
        {**at, "u": for_user})).scalar_one_or_none()
    if present is not None:
        if role.rank is not None:
            await _set_rank(conn, str(present), role.rank)
        elif code is not None and (await conn.execute(sa.text(
                "SELECT rank_code FROM post WHERE id = :p"), {"p": present})).scalar_one() is None:
            await _set_rank(conn, str(present), code)  # the post's default, where none was recorded
        return str(present)
    rows = (await conn.execute(sa.text(
        "SELECT p.id, p.title, p.rank_code, EXISTS (SELECT 1 FROM app_user u WHERE u.post_id = p.id "
        "  AND u.is_active AND u.id <> CAST(:u AS uuid)) AS held "
        "FROM post p WHERE p.organization_id = :o AND p.jurisdiction_id = :j AND p.kind = :k ORDER BY p.title"),
        {**at, "u": for_user})).mappings().all()
    # Any empty post of this kind here, whatever it is called: config/structure.yaml names
    # posts in the local way ("Senior Police Inspector" for an SHO), and matching the
    # policy's title alone made a second SHO post beside the empty one.
    for r in rows:
        # Any vacant post of the kind, unless a rank was chosen and it carries another.
        if not r["held"] and (role.rank is None or r["rank_code"] in (None, role.rank)):
            if r["rank_code"] is None and code is not None:
                await _set_rank(conn, str(r["id"]), code)
            elif role.rank is not None and r["rank_code"] != role.rank:
                await _set_rank(conn, str(r["id"]), role.rank)
            return str(r["id"])
    taken = set((await conn.execute(sa.text(
        "SELECT title FROM post WHERE organization_id = :o AND jurisdiction_id = :j"),
        {"o": at["o"], "j": at["j"]})).scalars())
    title, n = spec.title, 2
    while title in taken:
        title, n = f"{spec.title} {n}", n + 1
    return str((await conn.execute(sa.text(
        "INSERT INTO post (id, organization_id, jurisdiction_id, title, kind, rank, rank_code, is_administrative, "
        "is_reviewer) VALUES (gen_random_uuid(), :o, :j, :t, :k, :r, :code, :adm, :rev) RETURNING id"),
        {**at, "t": title, "r": RANKS.get(code) if code else None, "code": code,
         "adm": role.kind == ADMINISTRATIVE_KIND, "rev": role.kind == "reviewer"})).scalar_one())


async def _set_rank(conn, post_id: str, code: str) -> None:
    """Give a post this rank, unless it works a case whose rules the rank would not meet
    (policies/offence_rules: an IT Act case keeps an Inspector or above)."""
    from infra.offence_rules import post_rank_would_breach

    if await post_rank_would_breach(conn, post_id=post_id, rank=RANKS[code]):
        raise HTTPException(status_code=409, detail="rank_below_required")
    await conn.execute(sa.text("UPDATE post SET rank = :r, rank_code = :c WHERE id = :p"),
                       {"r": RANKS[code], "c": code, "p": post_id})


@router.get("/roles")
async def list_roles(request: Request, subject: Subject = Depends(require_admin)):
    """Every role an account can be given, what it may do, and where it can be held."""
    async with request.app.state.engine.connect() as conn:
        # Only the places this administrator may place people at (ADR 0049).
        places = (await conn.execute(sa.text(
            "SELECT j.id, j.name, j.code, j.level, p.name AS parent FROM jurisdiction j "
            f"LEFT JOIN jurisdiction p ON p.id = j.parent_id WHERE {_in_area('j.id')} ORDER BY "
            "array_position(ARRAY['station','subdivision','district','range','state'], j.level), p.name NULLS LAST, j.name"),
            _scope(subject))).mappings().all()
        organizations = (await conn.execute(sa.text(
            "SELECT id, name, kind FROM organization ORDER BY name"))).mappings().all()
    return [{
        "kind": kind, "title": spec.title, "about": spec.about,
        "can_upload": "document.upload" in spec.can, "administers": kind == "unit_admin",
        "ranked": bool(spec.ranks),
        # The ranks this post may carry, in order, and the one given if none is chosen (v7).
        "ranks": [{"code": r, "label": RANK_LABELS[r]} for r in spec.ranks],
        "default_rank": spec.default_rank,
        "places": [{"jurisdiction_id": str(p["id"]), "name": p["name"], "code": p["code"], "level": p["level"],
                    "parent": p["parent"]}
                   for p in places if p["level"] in spec.sits_at],
        "organizations": [{"organization_id": str(o["id"]), "name": o["name"]}
                          for o in organizations if o["kind"] == spec.organization],
    } for kind, spec in capability_policy().kinds.items() if spec.title]


async def _hand_over(conn, *, post_id: str, to: str, by: str) -> int:
    """Pass the post's live designations to the person now holding it. Returns how many.

    Access goes with the post (slice 14): a designation made to it stopped opening its
    case the moment the last holder left, and continues here under the new holder's name.
    Only when the post has exactly one holder. Several people can share a title at a
    station, and choosing which of them inherits a case is the station house officer's
    decision, not this function's - such a case stays on the "nobody assigned" list.

    Read grants are not passed on: each was made to a person for a stated purpose. The
    prosecution grant is (P7): the system made it to the prosecutor post, not a person.
    """
    from infra.prosecution import sync_prosecution_for_post

    holders = (
        await conn.execute(
            sa.text("SELECT count(*) FROM app_user WHERE post_id = :p AND is_active"),
            {"p": post_id},
        )
    ).scalar_one()
    # The prosecution grant is the system's, made to the post: every holder of a shared
    # post gets it, before the single-holder rule below for designations (ADR 0041).
    prosecuted = await sync_prosecution_for_post(conn, post_id=post_id, by=by)
    if holders != 1:
        return prosecuted
    orphaned = (
        await conn.execute(
            sa.text(
                "UPDATE case_assignment a SET valid_to = now() FROM app_user u "
                # Assistance was asked of a person, for a purpose: it does not pass on.
                "WHERE u.id = a.user_id AND a.post_id = :p AND a.user_id <> :to AND a.scope = 'station' "
                "  AND (u.post_id IS DISTINCT FROM a.post_id OR NOT u.is_active) "
                "  AND (a.valid_to IS NULL OR a.valid_to > now()) RETURNING a.case_id"
            ),
            {"p": post_id, "to": to},
        )
    ).scalars().all()
    from infra.offence_rules import investigator_refusal

    passed = 0
    for case_id in sorted({str(c) for c in orphaned}):
        # A successor below the rank the case requires does not inherit it: the case
        # shows as unassigned, and the SHO chooses who takes it (P8).
        if await investigator_refusal(conn, case_id=case_id, user_id=to) is not None:
            continue
        created = (
            await conn.execute(
                sa.text(
                    "INSERT INTO case_assignment (id, case_id, user_id, post_id, valid_from, assigned_by) "
                    "SELECT gen_random_uuid(), :c, :u, :p, now(), :by WHERE NOT EXISTS ("
                    "  SELECT 1 FROM case_assignment WHERE case_id = :c AND user_id = :u AND post_id = :p "
                    "  AND (valid_to IS NULL OR valid_to > now())) RETURNING id"
                ),
                {"c": case_id, "u": to, "p": post_id, "by": by},
            )
        ).scalar_one_or_none()
        if created is None:
            continue
        await append_audit(conn, case_id=case_id, actor_id=by,
                           action=AuditAction.ASSIGNMENT_CHANGED, object_type="app_user",
                           object_id=to)
        passed += 1
    return passed + prosecuted


# --- acts on an account: one person, or two for an administrator's (policies/admin.v3) -------

ACCOUNT_ACTS = ("temporary_password", "second_factor", "suspend", "restore")


async def _propose_account_act(conn, request: Request, subject: Subject, target: AdminTarget, *,
                               act: str, reference: str | None, extra: dict | None = None) -> str:
    """An act on an administrator's account, proposed: it runs when a different
    administrator in scope approves it. Ids and codes only in the payload."""
    await authorize_admin_act(conn, request, subject, dataclasses.replace(target, proposing=True),
                              action=f"admin.{act}.propose", resource_id=target.user_id or "-")
    reference = _reference(reference)
    if await pending_proposal_for(conn, kind="admin_account", key="user_id", value=target.user_id):
        raise HTTPException(status_code=409, detail="proposal_pending")
    payload = {"user_id": target.user_id, "act": act, **(extra or {}),
               "jurisdiction_ids": sorted(target.jurisdiction_ids)}
    proposal = await create_proposal(conn, kind="admin_account", payload=payload, reference=reference,
                                     proposed_by=subject.user_id)
    await append_audit(conn, case_id="-", actor_id=subject.user_id, action=AuditAction.PROPOSAL_MADE,
                       object_type="administrative_proposal", object_id=proposal)
    log.info("act on an administrator's account proposed",
             extra={"actor": subject.user_id, "user_id": target.user_id, "act": act, "proposal_id": proposal})
    return proposal


def _proposed(proposal: str) -> JSONResponse:
    return JSONResponse(status_code=202, content={"proposal_id": proposal, "status": "pending"})


async def _apply_second_factor(conn, user_id: str, required: bool) -> None:
    from api.passkeys import _set_required

    exists = (await conn.execute(sa.text(
        "SELECT 1 FROM app_user WHERE id = CAST(:u AS uuid) AND id <> :system"),
        {"u": user_id, "system": SYSTEM_ACTOR_ID})).scalar_one_or_none()
    if exists is None:
        raise HTTPException(status_code=404, detail="no_such_account")
    await _set_required(conn, user_id, required)


async def _apply_temporary_password(conn, user_id: str) -> str:
    from infra.recovery import set_password, temporary_password

    exists = (await conn.execute(sa.text(
        "SELECT 1 FROM app_user WHERE id = CAST(:u AS uuid) AND id <> :system AND email IS NOT NULL"),
        {"u": user_id, "system": SYSTEM_ACTOR_ID})).scalar_one_or_none()
    if exists is None:
        raise HTTPException(status_code=404, detail="no_such_account")
    password = temporary_password()
    await set_password(conn, user_id, password, at=datetime.now(timezone.utc), must_change=True)
    return password


async def _apply_suspend(conn, user_id: str) -> None:
    updated = (await conn.execute(sa.text(
        "UPDATE app_user SET is_active = false "
        "WHERE id = CAST(:u AS uuid) AND id <> :system RETURNING id"),
        {"u": user_id, "system": SYSTEM_ACTOR_ID})).scalar_one_or_none()
    if updated is None:
        raise HTTPException(status_code=404, detail="no_such_account")


async def _apply_restore(conn, user_id: str) -> bool:
    """Returns whether the account came back without its post, and needs a role."""
    # A suspended person's post is vacant and may have been given to somebody else,
    # with its cases. Two people on one post would share each other's work, so the one
    # coming back is restored without it and waits for a role.
    await conn.execute(sa.text(
        "SELECT 1 FROM post p JOIN app_user u ON u.post_id = p.id WHERE u.id = CAST(:u AS uuid) "
        "FOR NO KEY UPDATE OF p"),
        {"u": user_id})
    updated = (await conn.execute(sa.text(
        "UPDATE app_user u "
        "SET is_active = true, failed_attempts = 0, locked_until = NULL, "
        "    post_id = CASE WHEN NOT u.is_active AND EXISTS ("
        "      SELECT 1 FROM app_user o WHERE o.post_id = u.post_id AND o.is_active AND o.id <> u.id"
        "    ) THEN NULL ELSE u.post_id END "
        "WHERE u.id = CAST(:u AS uuid) AND u.id <> :system RETURNING u.id, u.post_id"),
        {"u": user_id, "system": SYSTEM_ACTOR_ID})).one_or_none()
    if updated is None:
        raise HTTPException(status_code=404, detail="no_such_account")
    return updated.post_id is None


class AccountActRequest(BaseModel):
    # Needed only for an administrator's account, whose acts are proposals on an order.
    order_reference: str | None = None


@router.post("/users/{user_id}/second-factor")
async def require_second_factor(
    user_id: str, body: SecondFactorRequest, request: Request, subject: Subject = Depends(require_admin)
):
    """Require (or stop requiring) the fingerprint step after the password for an account.

    Refused while the account has no passkey: requiring one it cannot present would lock
    it out. Never the pipeline account. Recorded in the log with the administrator. For an
    administrator's account, a proposal (202) on an order, approved by another.
    """
    user_id = _account_id(user_id)
    async with request.app.state.engine.begin() as conn:
        target = await _account_target(conn, user_id)
        if target.holds_administrative_post:
            return _proposed(await _propose_account_act(
                conn, request, subject, target, act="second_factor", reference=body.order_reference,
                extra={"required": body.required}))
        await authorize_admin_act(conn, request, subject, target,
                                  action="admin.second_factor", resource_id=user_id)
        await _apply_second_factor(conn, user_id, body.required)
    log.info("second factor set by administrator",
             extra={"actor": subject.user_id, "user_id": user_id, "required": body.required})
    return {"required": body.required}


@router.post("/users/{user_id}/temporary-password")
async def issue_temporary_password(user_id: str, request: Request, body: AccountActRequest | None = None,
                                   subject: Subject = Depends(require_admin)):
    """A one-time password for someone locked out of their account (slice 13).

    Returned once, to the administrator, to pass on in person. The account must replace
    it at its next sign-in before anything opens; every existing session of the account
    ends now. Never for your own account (change it in Settings), never the pipeline's.
    For an administrator's account, a proposal (202): the password is issued to the
    administrator who approves it.
    """
    user_id = _account_id(user_id)
    async with request.app.state.engine.begin() as conn:
        target = await _account_target(conn, user_id)
        if target.holds_administrative_post:
            return _proposed(await _propose_account_act(
                conn, request, subject, target, act="temporary_password",
                reference=body.order_reference if body else None))
        # Your own is changed in Settings: the policy refuses it here (self-administration).
        await authorize_admin_act(conn, request, subject, target,
                                  action="admin.temporary_password", resource_id=user_id)
        password = await _apply_temporary_password(conn, user_id)
    log.info("temporary password issued", extra={"actor": subject.user_id, "user_id": user_id})
    return {"temporary_password": password}


@router.post("/users/{user_id}/suspend")
async def suspend_account(
    user_id: str, request: Request, body: AccountActRequest | None = None,
    subject: Subject = Depends(require_admin),
):
    """Deactivate an account. Takes effect on the next request, not at session end.

    `require_subject` re-resolves `is_active` from the database every time, so there is
    no window in which a suspended account keeps working with a valid cookie. For an
    administrator's account, a proposal (202) approved by another administrator.
    """
    user_id = _account_id(user_id)
    async with request.app.state.engine.begin() as conn:
        target = await _account_target(conn, user_id)
        if target.holds_administrative_post:
            return _proposed(await _propose_account_act(
                conn, request, subject, target, act="suspend",
                reference=body.order_reference if body else None))
        # Never yourself (self-administration): an administrator who suspends themselves
        # may leave a system with no reachable administrator at all.
        await authorize_admin_act(conn, request, subject, target, action="admin.suspend", resource_id=user_id)
        await _apply_suspend(conn, user_id)
    log.info("account suspended", extra={"actor": subject.user_id, "user_id": user_id})
    return {"suspended": True}


@router.post("/users/{user_id}/restore")
async def restore_account(
    user_id: str, request: Request, body: AccountActRequest | None = None,
    subject: Subject = Depends(require_admin),
):
    """Undo a suspension and clear a lockout. The control that did not exist.

    **Suspension was irreversible through the product.** The accounts table renders a
    Suspend button and, for a suspended account, static text. The only statement
    anywhere that set `is_active` back to true lived inside `/users/{id}/place`, which
    the web tier offers solely in the "awaiting placement" list - and a suspended
    officer still holds a post, so they never appear in it. Recovery meant hand-crafting
    a POST with the right post and clearance, or a psql UPDATE.

    **It also answers the lockout.** Eight wrong passwords lock an account for fifteen
    minutes, and the rate limiter allows thirty login attempts a minute from one
    address - so roughly one request every two minutes holds a named officer out
    indefinitely. `locked_until` is a column, so restarting the api does not clear it.
    The administration screen showed a `locked` badge and offered nothing that cleared
    it. This does, without touching the post or the clearance: restoring access is not
    the same act as changing what somebody may reach, and conflating them is how an
    unlock quietly becomes a promotion. For an administrator's account, a proposal (202).
    """
    user_id = _account_id(user_id)
    async with request.app.state.engine.begin() as conn:
        target = await _account_target(conn, user_id)
        if target.holds_administrative_post:
            return _proposed(await _propose_account_act(
                conn, request, subject, target, act="restore",
                reference=body.order_reference if body else None))
        await authorize_admin_act(conn, request, subject, target, action="admin.restore", resource_id=user_id)
        needs_role = await _apply_restore(conn, user_id)
    log.info("account restored", extra={"actor": subject.user_id, "user_id": user_id})
    return {"restored": True, "needs_role": needs_role}


@router.post("/assignments")
async def assign_to_case(
    body: AssignmentRequest, request: Request, subject: Subject = Depends(require_admin)
):
    """Designate an account on a case. This is what actually opens a case to somebody.

    A case in the administrator's area, never the administrator itself, on an order."""
    reference = _reference(body.order_reference)
    engine = request.app.state.engine
    async with engine.begin() as conn:
        place = await _place_of_case(conn, body.case_id)
        if place is None:
            raise HTTPException(status_code=404, detail="no_such_case")
        await authorize_admin_act(
            conn, request, subject, AdminTarget(user_id=_canonical(body.user_id), jurisdiction_ids=frozenset({place})),
            action="admin.designate", resource_id=body.case_id)

        created = await _designate(
            conn, case_id=body.case_id, user_id=body.user_id, by=subject.user_id,
            policy=request.app.state.policy,
        )
        if created is None:
            return {"assigned": True, "already": True}
        await record_order(conn, kind="designation", reference=reference, object_type="case_assignment",
                           object_id=created, issued_by=subject.user_id, jurisdiction_ids={place})
    log.info(
        "assignment created",
        extra={"actor": subject.user_id, "user_id": body.user_id, "case_id": body.case_id},
    )
    return {"assigned": True}


@router.delete("/assignments")
async def end_assignment(
    body: AssignmentRequest, request: Request, subject: Subject = Depends(require_admin)
):
    """End a designation by closing its validity window.

    The row is **not deleted**. An assignment that once existed is part of the record of
    who could see what and when, and `valid_to` is what makes a past decision
    replayable. Deleting it would quietly rewrite that history.
    """
    reference = _reference(body.order_reference)
    engine = request.app.state.engine
    async with engine.begin() as conn:
        place = await _place_of_case(conn, body.case_id)
        if place is None:
            raise HTTPException(status_code=404, detail="no_live_assignment")
        await authorize_admin_act(
            conn, request, subject, AdminTarget(user_id=_canonical(body.user_id), jurisdiction_ids=frozenset({place})),
            action="admin.undesignate", resource_id=body.case_id)
        closed = (
            await conn.execute(
                sa.text(
                    "UPDATE case_assignment SET valid_to = now() "
                    "WHERE CAST(case_id AS text) = :c AND CAST(user_id AS text) = :u "
                    "AND (valid_to IS NULL OR valid_to > now()) RETURNING id"
                ),
                {"c": body.case_id, "u": body.user_id},
            )
        ).scalars().all()
        if not closed:
            raise HTTPException(status_code=404, detail="no_live_assignment")
        await append_audit(
            conn,
            case_id=body.case_id,
            actor_id=subject.user_id,
            action=AuditAction.ASSIGNMENT_CHANGED,
            object_type="app_user",
            object_id=body.user_id,
        )
        for assignment in closed:
            await record_order(conn, kind="undesignation", reference=reference, object_type="case_assignment",
                               object_id=str(assignment), issued_by=subject.user_id, jurisdiction_ids={place})
    log.info(
        "assignment ended",
        extra={"actor": subject.user_id, "user_id": body.user_id, "case_id": body.case_id},
    )
    return {"ended": True}


@router.post("/grants")
async def issue_grant(
    body: GrantRequest, request: Request, subject: Subject = Depends(require_admin)
):
    """Issue a purpose-limited, expiring, case-scoped grant.

    Purpose and expiry are not decoration: both are re-checked server-side on every
    request, and the grant dies by itself. A grant with no expiry is not expressible
    here, which is deliberate — AR-14 notes that expiry is doing most of the work that
    revocation administration would otherwise have to.

    For a case in the administrator's area, on an order. Never to the administrator: the
    policy refuses it (self-administration), and `grant_not_self_issued` refuses such a
    grant at read time as well.
    """
    reference = _reference(body.order_reference)
    engine = request.app.state.engine
    expires = datetime.now(timezone.utc) + timedelta(days=body.days)
    async with engine.begin() as conn:
        place = await _place_of_case(conn, body.case_id)
        if place is None:
            raise HTTPException(status_code=404, detail="no_such_case")
        await authorize_admin_act(
            conn, request, subject, AdminTarget(user_id=_canonical(body.grantee_id), jurisdiction_ids=frozenset({place})),
            action="admin.grant", resource_id=body.case_id)
        grantee = (
            await conn.execute(
                sa.text("SELECT id FROM app_user WHERE CAST(id AS text) = :u AND is_active"),
                {"u": body.grantee_id},
            )
        ).scalar_one_or_none()
        if grantee is None:
            raise HTTPException(status_code=404, detail="no_such_active_account")

        grant_id = (
            await conn.execute(
                sa.text(
                    "INSERT INTO access_grant "
                    "(id, grantee_id, case_id, purpose, expires_at, granted_by) "
                    "VALUES (gen_random_uuid(), :g, :c, :p, :e, :by) RETURNING id"
                ),
                {"g": body.grantee_id, "c": body.case_id, "p": body.purpose,
                 "e": expires, "by": subject.user_id},
            )
        ).scalar_one()
        # Ask the read policy, as a designation does, whether this grant opens the case by
        # the rule meant for grants - and undo it if not. A grant to an administrator, or
        # to someone who reads the case anyway, was accepted and listed as access while
        # opening nothing.
        holder = await load_subject(conn, body.grantee_id)
        facts = await load_case_facts(conn, holder, body.case_id, datetime.now(timezone.utc)) if holder else None
        opens = request.app.state.policy.evaluate(
            holder, dataclasses.replace(facts, is_sealed=False), datetime.now(timezone.utc)) if facts else None
        if opens is None or opens.rule_id != "purpose-limited-grant":
            raise HTTPException(status_code=400, detail="grant_would_not_open")
        await append_audit(
            conn,
            case_id=body.case_id,
            actor_id=subject.user_id,
            action=AuditAction.GRANT_ISSUED,
            object_type="access_grant",
            object_id=str(grant_id),
        )
        await record_order(conn, kind="grant", reference=reference, object_type="access_grant",
                           object_id=str(grant_id), issued_by=subject.user_id, jurisdiction_ids={place})
    # The purpose is a free-text string a person typed. It is not logged: invariant 12
    # restricts logs to ids and decisions, and a purpose can name a person.
    log.info(
        "grant issued",
        extra={"actor": subject.user_id, "grant_id": str(grant_id),
               "case_id": body.case_id, "days": body.days},
    )
    return {"issued": True, "grant_id": str(grant_id), "expires_at": expires.isoformat()}


@router.post("/grants/{grant_id}/revoke")
async def revoke_grant(
    grant_id: str, request: Request, body: OrderRequest | None = None,
    subject: Subject = Depends(require_admin),
):
    """Revoke a grant. Effective on the next request; delivered bytes are unreachable.

    AR-7 is exact about the limit: revocation reaches the system's answers immediately
    and reaches nothing already downloaded, ever. A grant of a case in the area, on an order.
    """
    reference = _reference(body.order_reference if body else None)
    engine = request.app.state.engine
    async with engine.begin() as conn:
        live = (await conn.execute(sa.text(
            "SELECT g.case_id, g.grantee_id, c.jurisdiction_id FROM access_grant g "
            "JOIN case_record c ON c.id = g.case_id "
            "WHERE CAST(g.id AS text) = :g AND g.revoked_at IS NULL"), {"g": grant_id})).one_or_none()
        if live is None:
            raise HTTPException(status_code=404, detail="no_live_grant")
        place = str(live.jurisdiction_id)
        await authorize_admin_act(
            conn, request, subject,
            AdminTarget(user_id=str(live.grantee_id), jurisdiction_ids=frozenset({place})),
            action="admin.revoke", resource_id=str(live.case_id))
        row = (
            await conn.execute(
                sa.text(
                    "UPDATE access_grant SET revoked_at = now() "
                    "WHERE CAST(id AS text) = :g AND revoked_at IS NULL RETURNING case_id"
                ),
                {"g": grant_id},
            )
        ).scalar_one_or_none()
        if row is None:
            raise HTTPException(status_code=404, detail="no_live_grant")
        await append_audit(
            conn,
            case_id=str(row),
            actor_id=subject.user_id,
            action=AuditAction.GRANT_REVOKED,
            object_type="access_grant",
            object_id=grant_id,
        )
        await record_order(conn, kind="revocation", reference=reference, object_type="access_grant",
                           object_id=grant_id, issued_by=subject.user_id, jurisdiction_ids={place})
    log.info("grant revoked", extra={"actor": subject.user_id, "grant_id": grant_id})
    return {"revoked": True}


# Thresholds for "needs attention". Operational judgement, not policy: none of these
# changes what anyone may read, they only decide what the administrator is shown.
DORMANT_AFTER_DAYS = 30
GRANT_WARNING_DAYS = 7
CLEARANCE_WARNING_DAYS = 14


@router.get("/oversight")
async def oversight(request: Request, subject: Subject = Depends(require_admin)):
    """What an administrator should act on, computed rather than left to be noticed.

    Every row here is something the administration screen already shows - names,
    posts, case references, dates (AR-19). No document, field or text is read, and the
    pipeline's own account is excluded throughout, as everywhere on this screen.
    """
    from infra.pipeline import MAX_STAGE_ATTEMPTS

    # Everything below is the administrator's area (ADR 0049): cases by their station,
    # people by their post's. Filtered inside each query, counts included.
    params = {"system": SYSTEM_ACTOR_ID, **_scope(subject)}
    in_area_post = f"EXISTS (SELECT 1 FROM post ap WHERE ap.id = u.post_id AND {_in_area('ap.jurisdiction_id')})"
    async with request.app.state.engine.connect() as conn:
        async def rows(sql: str, extra: dict | None = None):
            return (await conn.execute(sa.text(sql), {**params, **(extra or {})})).mappings().all()

        # A case with no in-force designation cannot be worked by anybody: a grant
        # reads redacted copies, and an administrator reads nothing.
        unassigned = await rows(
            "SELECT c.id, c.reference, c.state FROM case_record c "
            "WHERE NOT EXISTS (SELECT 1 FROM case_assignment a JOIN app_user u "
            "                  ON a.scope = 'station' AND u.id = a.user_id AND u.post_id = a.post_id WHERE a.case_id = c.id "
            "                  AND (a.valid_to IS NULL OR a.valid_to > now())) "
            f"  AND c.state <> 'closed' AND {_in_area('c.jurisdiction_id')} ORDER BY c.created_at"
        )
        # Live access held by an account nobody has used recently - the account most
        # worth asking about, because nobody would notice it being used.
        dormant = await rows(
            "SELECT u.id, u.display_name, u.last_login_at, "
            "  (SELECT count(*) FROM case_assignment a WHERE a.user_id = u.id AND a.post_id = u.post_id "
            "     AND (a.valid_to IS NULL OR a.valid_to > now())) AS designations, "
            "  (SELECT count(*) FROM access_grant g WHERE g.grantee_id = u.id AND g.post_id = u.post_id "
            "     AND g.revoked_at IS NULL AND g.expires_at > now()) AS grants "
            f"FROM app_user u WHERE u.id <> :system AND u.is_active AND {in_area_post} "
            "  AND NOT u.is_demo AND (u.last_login_at IS NULL OR u.last_login_at < now() - make_interval(days => :days)) "
            "ORDER BY u.last_login_at NULLS FIRST, u.display_name",
            {"days": DORMANT_AFTER_DAYS},
        )
        dormant = [r for r in dormant if r["designations"] or r["grants"]]
        expiring = await rows(
            "SELECT g.id, u.id AS user_id, u.display_name, c.reference, g.expires_at "
            "FROM access_grant g JOIN app_user u ON u.id = g.grantee_id "
            "JOIN case_record c ON c.id = g.case_id "
            "WHERE g.revoked_at IS NULL AND g.expires_at > now() "
            f"  AND {_in_area('c.jurisdiction_id')} "
            "  AND g.expires_at < now() + make_interval(days => :days) ORDER BY g.expires_at",
            {"days": GRANT_WARNING_DAYS},
        )
        suspended = await rows(
            "SELECT u.id, u.display_name, count(a.id) AS cases FROM app_user u "
            "JOIN case_assignment a ON a.user_id = u.id AND a.post_id = u.post_id AND (a.valid_to IS NULL OR a.valid_to > now()) "
            f"WHERE u.id <> :system AND NOT u.is_active AND {in_area_post} GROUP BY u.id, u.display_name "
            "ORDER BY u.display_name"
        )
        # A lapsed clearance closes every case its holder works at once (the
        # lapsed-clearance rule denies first), so warn while it can still be renewed.
        lapsing = await rows(
            "SELECT u.id, u.display_name, u.clearance_valid_to FROM app_user u "
            f"WHERE u.id <> :system AND u.is_active AND u.clearance_valid_to IS NOT NULL AND {in_area_post} "
            "  AND u.clearance_valid_to < now() + make_interval(days => :days) "
            "ORDER BY u.clearance_valid_to",
            {"days": CLEARANCE_WARNING_DAYS},
        )
        locked = await rows(
            "SELECT u.id, u.display_name, u.locked_until FROM app_user u "
            f"WHERE u.id <> :system AND u.locked_until > now() AND (u.post_id IS NULL OR {in_area_post}) "
            "ORDER BY u.locked_until"
        )
        stalled = (await conn.execute(
            sa.text(
                "SELECT count(DISTINCT j.document_version_id) FROM processing_job j "
                "JOIN document_version v ON v.id = j.document_version_id "
                "JOIN document d ON d.id = v.document_id JOIN case_record c ON c.id = d.case_id "
                f"WHERE j.status <> 'succeeded' AND j.attempts >= :cap AND {_in_area('c.jurisdiction_id')}"
            ),
            {"cap": MAX_STAGE_ATTEMPTS, **_scope(subject)},
        )).scalar_one()
        by_stage = await rows(
            "SELECT j.name AS jurisdiction, c.state, count(*) AS n FROM case_record c "
            "JOIN jurisdiction j ON j.id = c.jurisdiction_id "
            f"WHERE {_in_area('c.jurisdiction_id')} "
            "GROUP BY j.name, c.state ORDER BY j.name, c.state"
        )
        awaiting = (await conn.execute(
            sa.text("SELECT count(*) FROM app_user WHERE post_id IS NULL AND id <> :system"),
            params,
        )).scalar_one()

    def iso(value):
        return value.isoformat() if value else None

    return {
        "unassigned_cases": [{"case_id": str(r["id"]), "reference": r["reference"], "state": r["state"]}
                             for r in unassigned],
        "dormant_with_access": [{"user_id": str(r["id"]), "display_name": r["display_name"],
                                 "last_login_at": iso(r["last_login_at"]),
                                 "live_designations": r["designations"], "live_grants": r["grants"]}
                                for r in dormant],
        "grants_expiring": [{"grant_id": str(r["id"]), "user_id": str(r["user_id"]),
                             "display_name": r["display_name"], "reference": r["reference"],
                             "expires_at": iso(r["expires_at"])} for r in expiring],
        "suspended_with_designations": [{"user_id": str(r["id"]), "display_name": r["display_name"],
                                         "case_count": r["cases"]} for r in suspended],
        "clearance_lapsing": [{"user_id": str(r["id"]), "display_name": r["display_name"],
                               "clearance_valid_to": iso(r["clearance_valid_to"])} for r in lapsing],
        "locked_accounts": [{"user_id": str(r["id"]), "display_name": r["display_name"],
                             "locked_until": iso(r["locked_until"])} for r in locked],
        "stalled_documents": int(stalled),
        "cases_by_stage": [{"jurisdiction": r["jurisdiction"], "state": r["state"], "count": r["n"]}
                           for r in by_stage],
        "awaiting_placement": int(awaiting),
        "thresholds": {"dormant_days": DORMANT_AFTER_DAYS, "grant_days": GRANT_WARNING_DAYS,
                       "clearance_days": CLEARANCE_WARNING_DAYS},
    }


@router.get("/access")
async def current_access(
    request: Request, subject: Subject = Depends(require_admin)
):
    """Who currently holds access to what, and by which route.

    AR-14 named the absence of this as an accepted risk: "no way to answer *who
    currently has access to this case, and why*". This answers it for designations and
    grants, which are the only two routes that exist.
    """
    engine = request.app.state.engine
    async with engine.connect() as conn:
        assignments = (
            await conn.execute(
                sa.text(
                    "SELECT c.id AS case_id, c.reference, u.id AS user_id, u.display_name, "
                    "       a.valid_from, a.valid_to, a.scope, "
                    # The order the designation cites (ADR 0049), if one was recorded.
                    "       (SELECT o.reference FROM administrative_order o WHERE o.object_id = a.id::text "
                    "          AND o.kind = 'designation' ORDER BY o.at DESC LIMIT 1) AS order_reference "
                    "  FROM case_assignment a "
                    "  JOIN case_record c ON c.id = a.case_id "
                    # A row made to a post its holder has left opens nothing (slice 14).
                    "  JOIN app_user u ON u.id = a.user_id AND u.post_id = a.post_id "
                    " WHERE (a.valid_to IS NULL OR a.valid_to > now()) "
                    f"  AND {_in_area('c.jurisdiction_id')} "
                    " ORDER BY c.reference, u.display_name"
                ),
                _scope(subject),
            )
        ).mappings().all()
        grants = (
            await conn.execute(
                sa.text(
                    "SELECT g.id, c.reference, u.id AS user_id, u.display_name, g.purpose, g.expires_at, "
                    "       (SELECT o.reference FROM administrative_order o WHERE o.object_id = g.id::text "
                    "          AND o.kind = 'grant' ORDER BY o.at DESC LIMIT 1) AS order_reference "
                    "  FROM access_grant g "
                    "  JOIN case_record c ON c.id = g.case_id "
                    "  JOIN app_user u ON u.id = g.grantee_id AND u.post_id = g.post_id "
                    " WHERE g.revoked_at IS NULL AND g.expires_at > now() "
                    f"  AND {_in_area('c.jurisdiction_id')} "
                    " ORDER BY g.expires_at"
                ),
                _scope(subject),
            )
        ).mappings().all()
    return {
        "designations": [
            # `user_id` as well as the name: the administration screen counts rows
            # per account, and joining them on a DISPLAY NAME merges two officers who
            # share one - which reports each of them holding the other's access, on the
            # one screen whose job is to answer "who currently has access, and why".
            # `case_id` so the screen can end a designation: it could create one and
            # had no control that ended one.
            {"case_id": str(r["case_id"]), "reference": r["reference"],
             "user_id": str(r["user_id"]),
             "display_name": r["display_name"],
             "assisting": r["scope"] == "assist",
             "until": r["valid_to"].isoformat() if r["valid_to"] else None,
             "since": r["valid_from"].isoformat() if r["valid_from"] else None,
             "order_reference": r["order_reference"]}
            for r in assignments
        ],
        "grants": [
            {"grant_id": str(r["id"]), "reference": r["reference"],
             "user_id": str(r["user_id"]), "display_name": r["display_name"],
             "purpose": r["purpose"],
             "expires_at": r["expires_at"].isoformat(),
             "order_reference": r["order_reference"]}
            for r in grants
        ],
    }


# --- disposal by the administrator (slice 14 P8, ADR 0042) ------------------------------
#
# The administrator reads no evidence, so a version is chosen by what it is - its class,
# its number, its level, when it was filed - and never by its title, which is the
# uploaded file's name and can be a victim's. The disposal itself is the records
# officer's, shared (`api.documents.record_disposal`): anchored first, never a locked
# diary entry, derived text removed, bytes only when nothing else holds them.

# A case of the administrator's own organization: the scope is in the query.
_ADMIN_CASE = "c.organization_id = CAST(:o AS uuid) AND " + _in_area("c.jurisdiction_id")


@router.get("/cases/{case_id}/versions")
async def disposable_versions(case_id: uuid.UUID, request: Request, subject: Subject = Depends(require_admin)):
    async with request.app.state.engine.connect() as conn:
        case = (await conn.execute(sa.text(
            f"SELECT c.reference FROM case_record c WHERE c.id = :c AND {_ADMIN_CASE}"),
            {"c": case_id, "o": subject.organization_id, **_scope(subject)})).scalar_one_or_none()
        if case is None:
            raise HTTPException(status_code=404, detail="no_such_case")
        rows = (await conn.execute(sa.text(
            "SELECT v.id, v.version_no, v.lifecycle_state, v.created_at, d.doc_class, d.level, "
            "       v.derived_from_version_id IS NOT NULL AS redacted, "
            "       EXISTS (SELECT 1 FROM anchor_record a WHERE a.version_id = v.id) AS anchored, "
            "       EXISTS (SELECT 1 FROM diary_version x WHERE x.document_version_id = v.id) AS diary "
            "FROM document_version v JOIN document d ON d.id = v.document_id "
            "WHERE d.case_id = :c ORDER BY v.created_at, v.version_no"), {"c": case_id})).mappings().all()
    return {"case_reference": case, "versions": [{
        "version_id": str(r["id"]), "doc_class": r["doc_class"], "level": r["level"],
        "version_no": r["version_no"], "filed_at": r["created_at"].isoformat(),
        "lifecycle_state": r["lifecycle_state"], "redacted": r["redacted"], "anchored": r["anchored"],
        "locked_diary_entry": r["diary"]} for r in rows]}


class AdminDisposeRequest(BaseModel):
    basis: str

    @model_validator(mode="after")
    def _known(self) -> "AdminDisposeRequest":
        from api.documents import DISPOSAL_BASES

        if self.basis not in DISPOSAL_BASES:
            raise ValueError(f"basis must be one of {DISPOSAL_BASES}")
        return self


class AdminDisposeRequestWithOrder(AdminDisposeRequest):
    order_reference: str | None = None


async def _version_case(conn, subject: Subject, version_id) -> tuple[str, str] | None:
    """The case and station of a version of the administrator's organization."""
    row = (await conn.execute(sa.text(
        "SELECT c.id, c.jurisdiction_id FROM document_version v JOIN document d ON d.id = v.document_id "
        "JOIN case_record c ON c.id = d.case_id "
        "WHERE CAST(v.id AS text) = :v AND c.organization_id = CAST(:o AS uuid)"),
        {"v": str(version_id), "o": subject.organization_id})).one_or_none()
    return (str(row.id), str(row.jurisdiction_id)) if row else None


@router.post("/versions/{version_id}/dispose")
async def admin_dispose(version_id: uuid.UUID, body: AdminDisposeRequestWithOrder, request: Request,
                        subject: Subject = Depends(require_admin)):
    """Propose disposing of a version (202). Nothing is disposed until a second
    administrator in scope approves (ADR 0049); the disposal then runs exactly as the
    records officer's does (`api.documents.record_disposal`)."""
    from api.deps import require_capability

    reference = _reference(body.order_reference)
    async with request.app.state.engine.begin() as conn:
        found = await _version_case(conn, subject, version_id)
        if found is None:
            raise HTTPException(status_code=404, detail="not_found")
        case_id, place = found
        await authorize_admin_act(conn, request, subject, AdminTarget(jurisdiction_ids=frozenset({place})),
                                  action="admin.dispose.propose", resource_id=case_id)
        await require_capability(conn, subject, "document.dispose.by_order", resource_id=case_id)
        state = (await conn.execute(sa.text(
            "SELECT lifecycle_state FROM document_version WHERE id = :v"), {"v": version_id})).scalar_one()
        if state == "disposed":
            raise HTTPException(status_code=409, detail="already_disposed")
        if await pending_proposal_for(conn, kind="disposal", key="version_id", value=str(version_id)) or (
                await conn.execute(sa.text(
                    "SELECT 1 FROM disposal_proposal WHERE version_id = CAST(:v AS uuid) AND status = 'pending' "
                    "AND expires_at > now()"), {"v": str(version_id)})).first():
            # One proposal at a time, whichever route made it (ADR 0060).
            raise HTTPException(status_code=409, detail="proposal_pending")
        proposal = await create_proposal(
            conn, kind="disposal", reference=reference, proposed_by=subject.user_id,
            payload={"version_id": str(version_id), "case_id": case_id, "basis": body.basis,
                     "jurisdiction_ids": [place]})
        await append_audit(conn, case_id=case_id, actor_id=subject.user_id, action=AuditAction.PROPOSAL_MADE,
                           object_type="administrative_proposal", object_id=proposal)
    log.info("disposal proposed by an administrator",
             extra={"version_id": str(version_id), "case_id": case_id, "proposal_id": proposal})
    return JSONResponse(status_code=202, content={"proposal_id": proposal, "status": "pending"})


# --- proposals: the second administrator (ADR 0049) -------------------------------------------


def _payload(value) -> dict:
    """jsonb arrives as text through a raw statement; as a dict through a typed one."""
    import json

    return json.loads(value) if isinstance(value, str) else dict(value)


def _proposal_in_area() -> str:
    """Every jurisdiction the proposal names is in the area. Inside the query."""
    return ("(:all OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(x.payload -> 'jurisdiction_ids') pj(id) "
            "WHERE NOT (CAST(pj.id AS uuid) = ANY(CAST(:scope AS uuid[])))))")


@router.get("/proposals")
async def list_proposals(request: Request, subject: Subject = Depends(require_admin)):
    """Proposals in the administrator's area: pending first, then the newest."""
    async with request.app.state.engine.connect() as conn:
        rows = (await conn.execute(sa.text(
            "SELECT x.id, x.kind, x.payload, x.order_reference, x.proposed_at, x.expires_at, x.decided_at, "
            "       CASE WHEN x.status = 'pending' AND x.expires_at <= now() THEN 'expired' ELSE x.status END "
            "         AS status, "
            "       x.proposed_by, pu.display_name AS proposed_by_name, "
            "       x.decided_by, du.display_name AS decided_by_name, "
            "       tu.display_name AS target_name, tp.title AS target_post, tj.name AS target_place, "
            "       rj.name AS role_place, c.reference AS case_reference, d.doc_class, v.version_no "
            "FROM administrative_proposal x "
            "JOIN app_user pu ON pu.id = x.proposed_by "
            "LEFT JOIN app_user du ON du.id = x.decided_by "
            "LEFT JOIN app_user tu ON CAST(tu.id AS text) = x.payload ->> 'user_id' "
            "LEFT JOIN post tp ON CAST(tp.id AS text) = x.payload ->> 'post_id' "
            "LEFT JOIN jurisdiction tj ON tj.id = tp.jurisdiction_id "
            "LEFT JOIN jurisdiction rj ON CAST(rj.id AS text) = x.payload -> 'role' ->> 'jurisdiction_id' "
            "LEFT JOIN document_version v ON CAST(v.id AS text) = x.payload ->> 'version_id' "
            "LEFT JOIN document d ON d.id = v.document_id "
            "LEFT JOIN case_record c ON c.id = d.case_id "
            f"WHERE {_proposal_in_area()} "
            "ORDER BY (x.status = 'pending' AND x.expires_at > now()) DESC, x.proposed_at DESC LIMIT 200"),
            _scope(subject))).mappings().all()
    out = []
    for r in rows:
        payload = _payload(r["payload"])
        role = payload.get("role") or {}
        out.append({
            "proposal_id": str(r["id"]), "kind": r["kind"], "status": r["status"],
            "order_reference": r["order_reference"],
            "proposed_by": str(r["proposed_by"]), "proposed_by_name": r["proposed_by_name"],
            "proposed_at": r["proposed_at"].isoformat(), "expires_at": r["expires_at"].isoformat(),
            "decided_by": str(r["decided_by"]) if r["decided_by"] else None,
            "decided_by_name": r["decided_by_name"],
            "decided_at": r["decided_at"].isoformat() if r["decided_at"] else None,
            "mine": str(r["proposed_by"]) == subject.user_id,
            # What it would do, for the screen. Names are read now, never stored in it.
            "user_id": payload.get("user_id"), "user_name": r["target_name"],
            "post_id": payload.get("post_id"), "post_title": r["target_post"],
            "role_kind": role.get("kind"), "rank": role.get("rank"),
            "place": r["target_place"] or r["role_place"],
            "clearance_level": payload.get("clearance_level"),
            "version_id": payload.get("version_id"), "case_id": payload.get("case_id"),
            "case_reference": r["case_reference"], "doc_class": r["doc_class"], "version_no": r["version_no"],
            "basis": payload.get("basis"),
            # admin_account: which act on the administrator's account, and for the second
            # factor, whether it is being required or released.
            "act": payload.get("act"), "required": payload.get("required"),
        })
    return out


async def _proposal_target(conn, kind: str, payload: dict, proposed_by: str) -> AdminTarget:
    """What approving this proposal touches, read now rather than trusted from when it was made."""
    if kind == "admin_placement":
        body = _placement_body(payload)
        destination, _ = await _destination(conn, body)
        return AdminTarget(user_id=payload["user_id"],
                           jurisdiction_ids=await _places_of_user(conn, payload["user_id"]) | {destination},
                           proposed_by=proposed_by, holds_administrative_post=True)
    if kind == "admin_account":
        return await _account_target(conn, payload["user_id"], proposed_by=proposed_by)
    place = await _place_of_case(conn, payload["case_id"])
    return AdminTarget(jurisdiction_ids=frozenset({place}) if place else frozenset({"-"}),
                       proposed_by=proposed_by)


async def _proposal_places(conn, kind: str, payload: dict) -> frozenset[str]:
    """Every place a proposal touches, read now and joined with those it named when made.
    Fails closed: a proposal that names none is nowhere."""
    places = set(payload.get("jurisdiction_ids") or ())
    if payload.get("user_id"):
        places |= await _places_of_user(conn, payload["user_id"])
    if payload.get("case_id"):
        place = await _place_of_case(conn, payload["case_id"])
        places.add(place or "-")
    return frozenset(places) or _NOWHERE


def _placement_body(payload: dict) -> PlaceRequest:
    return PlaceRequest(post_id=payload.get("post_id"),
                        role=RoleRequest(**payload["role"]) if payload.get("role") else None,
                        clearance_level=payload["clearance_level"], is_active=payload["is_active"])


async def _carry_out_account_act(conn, payload: dict) -> dict:
    """An approved act on an administrator's account, run exactly as the direct route runs it."""
    user_id, act = payload["user_id"], payload.get("act")
    if act == "temporary_password":
        # Issued to the approving administrator, to pass on in person, as the direct route does.
        return {"temporary_password": await _apply_temporary_password(conn, user_id), "user_id": user_id}
    if act == "second_factor":
        await _apply_second_factor(conn, user_id, bool(payload["required"]))
        return {"required": bool(payload["required"])}
    if act == "suspend":
        await _apply_suspend(conn, user_id)
        return {"suspended": True}
    if act == "restore":
        return {"restored": True, "needs_role": await _apply_restore(conn, user_id)}
    # A payload this build did not write: nothing runs (fail closed).
    raise HTTPException(status_code=409, detail="proposal_not_pending")


@router.post("/proposals/{proposal_id}/approve")
async def approve_proposal(proposal_id: uuid.UUID, request: Request, subject: Subject = Depends(require_admin)):
    """A second administrator, in scope, approves; the act runs now, exactly as the direct
    route would have run it. The proposer cannot approve (policy rule `second-person`, and
    a check constraint beneath it); an expired proposal cannot be approved."""
    from api.deps import require_capability
    from api.documents import record_disposal, vault_of
    from infra.vault import destroy_unshared

    sha256 = vault_sha256 = None
    async with request.app.state.engine.begin() as conn:
        row = (await conn.execute(sa.text(
            "SELECT kind, payload, order_reference, proposed_by, status, expires_at <= now() AS expired "
            "FROM administrative_proposal WHERE id = :p FOR UPDATE"), {"p": proposal_id})).mappings().one_or_none()
        if row is None:
            raise HTTPException(status_code=404, detail="no_such_proposal")
        if row["status"] != "pending":
            raise HTTPException(status_code=409, detail="proposal_not_pending")
        kind, payload, proposer = row["kind"], _payload(row["payload"]), str(row["proposed_by"])
        await authorize_admin_act(conn, request, subject, await _proposal_target(conn, kind, payload, proposer),
                                  action="admin.proposal.approve", resource_id=str(proposal_id))
        if row["expired"]:
            await conn.execute(sa.text(
                "UPDATE administrative_proposal SET status = 'expired', decided_at = now() WHERE id = :p"),
                {"p": proposal_id})
            await conn.commit()
            raise HTTPException(status_code=409, detail="proposal_expired")

        if kind == "admin_placement":
            places = await _places_of_user(conn, payload["user_id"])
            body = _placement_body(payload)
            destination, _ = await _destination(conn, body)
            result = {"placed": True,
                      "cases_inherited": await _place(conn, user_id=payload["user_id"], body=body,
                                                      by=subject.user_id)}
            await record_order(conn, kind="admin_placement", reference=row["order_reference"],
                               object_type="app_user", object_id=payload["user_id"], issued_by=subject.user_id,
                               jurisdiction_ids=places | {destination})
            audit_case = "-"
        elif kind == "admin_account":
            result = await _carry_out_account_act(conn, payload)
            await record_order(conn, kind="admin_account", reference=row["order_reference"],
                               object_type="app_user", object_id=payload["user_id"], issued_by=subject.user_id,
                               jurisdiction_ids=await _places_of_user(conn, payload["user_id"]) - _NOWHERE)
            audit_case = "-"
        else:
            found = await _version_case(conn, subject, payload["version_id"])
            if found is None:
                raise HTTPException(status_code=404, detail="not_found")
            case_id, place = found
            await require_capability(conn, subject, "document.dispose.by_order", resource_id=case_id)
            sha256, vault_sha256, _ = await record_disposal(
                conn, actor_id=subject.user_id, case_id=case_id, version_id=payload["version_id"],
                basis=payload["basis"], now=datetime.now(timezone.utc),
                disposed_by=proposer, approved_by=subject.user_id)
            await record_order(conn, kind="disposal", reference=row["order_reference"],
                               object_type="document_version", object_id=payload["version_id"],
                               issued_by=subject.user_id, jurisdiction_ids={place})
            result = {"disposed": True}
            audit_case = case_id
        await conn.execute(sa.text(
            "UPDATE administrative_proposal SET status = 'approved', decided_by = :by, decided_at = now() "
            "WHERE id = :p"), {"by": subject.user_id, "p": proposal_id})
        await append_audit(conn, case_id=audit_case, actor_id=subject.user_id,
                           action=AuditAction.PROPOSAL_APPROVED, object_type="administrative_proposal",
                           object_id=str(proposal_id))
    if sha256 is not None:
        # Absent when another live version still needs the bytes, as before.
        if await destroy_unshared(request.app.state.engine, request.app.state.blobs, vault_of(request),
                                  sha256=sha256, vault_sha256=vault_sha256):
            result["bytes_destroyed"] = True
    log.info("proposal approved", extra={"actor": subject.user_id, "proposal_id": str(proposal_id),
                                         "kind": kind})
    return {"approved": True, "proposal_id": str(proposal_id), **result}


@router.post("/proposals/{proposal_id}/withdraw")
async def withdraw_proposal(proposal_id: uuid.UUID, request: Request, subject: Subject = Depends(require_admin)):
    """The proposer takes it back. Nobody else may: approving is the other person's part."""
    async with request.app.state.engine.begin() as conn:
        row = (await conn.execute(sa.text(
            "SELECT kind, payload, proposed_by, status FROM administrative_proposal WHERE id = :p FOR UPDATE"),
            {"p": proposal_id})).mappings().one_or_none()
        if row is None:
            raise HTTPException(status_code=404, detail="no_such_proposal")
        payload = _payload(row["payload"])
        # Decided by ordin.admin like every other act here, and recorded with its policy
        # id: only the proposer withdraws (`withdrawal-by-proposer`), and only while what
        # the proposal touches - read now - is still within the proposer's area.
        await authorize_admin_act(
            conn, request, subject,
            AdminTarget(jurisdiction_ids=await _proposal_places(conn, row["kind"], payload),
                        proposed_by=str(row["proposed_by"]), withdrawing=True),
            action="admin.proposal.withdraw", resource_id=str(proposal_id))
        if row["status"] != "pending":
            raise HTTPException(status_code=409, detail="proposal_not_pending")
        await conn.execute(sa.text(
            "UPDATE administrative_proposal SET status = 'withdrawn', decided_at = now() WHERE id = :p"),
            {"p": proposal_id})
        await append_audit(conn, case_id=payload.get("case_id") or "-", actor_id=subject.user_id,
                           action=AuditAction.PROPOSAL_WITHDRAWN, object_type="administrative_proposal",
                           object_id=str(proposal_id))
    return {"withdrawn": True, "proposal_id": str(proposal_id)}


# --- the order register (ADR 0049) --------------------------------------------------------------


@router.get("/orders")
async def list_orders(request: Request, object_id: str | None = None, limit: int = 50,
                      subject: Subject = Depends(require_admin)):
    """The orders behind administrative acts in this administrator's area, newest first."""
    limit = max(1, min(limit, 200))
    async with request.app.state.engine.connect() as conn:
        rows = (await conn.execute(sa.text(
            "SELECT o.id, o.kind, o.reference, o.object_type, o.object_id, o.issued_by, o.at, "
            "       u.display_name AS issued_by_name FROM administrative_order o "
            "JOIN app_user u ON u.id = o.issued_by "
            "WHERE (o.jurisdiction_ids && CAST(:scope AS uuid[]) OR :all) "
            "  AND (CAST(:object AS text) IS NULL OR o.object_id = :object) "
            "ORDER BY o.at DESC, o.id LIMIT :limit"),
            {**_scope(subject), "object": object_id, "limit": limit})).mappings().all()
    return [{"order_id": str(r["id"]), "kind": r["kind"], "reference": r["reference"],
             "object_type": r["object_type"], "object_id": r["object_id"],
             "issued_by": str(r["issued_by"]), "issued_by_name": r["issued_by_name"],
             "at": r["at"].isoformat()} for r in rows]


# --- officers and their ranks (ADR 0043) --------------------------------------------------


class RankRequest(BaseModel):
    rank: str = Field(max_length=40)
    order_reference: str | None = None


@router.get("/officers")
async def list_officers(request: Request, subject: Subject = Depends(require_admin)):
    """Every placed person whose post carries a rank: their post, place and rank, and the
    ranks that post may carry. For the Administration screen's rank table."""
    async with request.app.state.engine.connect() as conn:
        rows = (await conn.execute(sa.text(
            "SELECT u.id, u.display_name, u.is_active, p.title, p.kind, p.rank_code, j.name AS place, "
            "       pj.name AS parent FROM app_user u JOIN post p ON p.id = u.post_id "
            "JOIN jurisdiction j ON j.id = p.jurisdiction_id LEFT JOIN jurisdiction pj ON pj.id = j.parent_id "
            f"WHERE u.is_active AND NOT p.is_administrative AND {_in_area('p.jurisdiction_id')} "
            "ORDER BY j.name, p.title, u.display_name"), _scope(subject))).mappings().all()
    policy = capability_policy()
    return [{
        "user_id": str(r["id"]), "display_name": r["display_name"], "active": r["is_active"],
        "post": r["title"], "place": r["place"], "parent": r["parent"],
        "rank": r["rank_code"], "rank_label": RANK_LABELS.get(r["rank_code"] or "", None),
        "ranks": list(policy.for_kind(r["kind"]).ranks),
        "rank_labels": {c: RANK_LABELS[c] for c in policy.for_kind(r["kind"]).ranks},
    } for r in rows if policy.for_kind(r["kind"]).ranks]


@router.post("/users/{user_id}/rank")
async def set_officer_rank(user_id: uuid.UUID, body: RankRequest, request: Request,
                           subject: Subject = Depends(require_admin)):
    """Change one officer's rank, within the ranks their post may carry. In the
    administrator's area, never its own, on an order (ADR 0049)."""
    reference = _reference(body.order_reference)
    async with request.app.state.engine.begin() as conn:
        places = await _places_of_user(conn, user_id)
        await authorize_admin_act(conn, request, subject,
                                  AdminTarget(user_id=str(user_id), jurisdiction_ids=places),
                                  action="admin.rank", resource_id=str(user_id))
        post = (await conn.execute(sa.text(
            "SELECT p.id, p.kind, p.rank_code FROM app_user u JOIN post p ON p.id = u.post_id "
            "WHERE u.id = :u AND u.is_active AND NOT p.is_administrative FOR NO KEY UPDATE OF p"),
            {"u": user_id})).mappings().one_or_none()
        if post is None:
            raise HTTPException(status_code=404, detail="no_such_account")
        if body.rank not in capability_policy().for_kind(post["kind"]).ranks:
            raise HTTPException(status_code=400, detail="rank_not_for_post")
        # Several people can share a post; a rank belongs to the post, and changes for all.
        await _set_rank(conn, str(post["id"]), body.rank)
        await record_order(conn, kind="rank", reference=reference, object_type="app_user",
                           object_id=str(user_id), issued_by=subject.user_id, jurisdiction_ids=places)
    log.info("rank changed", extra={"actor": subject.user_id, "user_id": str(user_id), "rank": body.rank})
    return {"rank": body.rank, "previous": post["rank_code"]}
