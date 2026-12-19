"""Case routes.

**Every query in this file starts from `infra.authz.authorized_cases()`.** That is not
a convention to remember, it is the only way to get a `case_record` row into a
response: the filter is a SQLAlchemy expression, so a route that forgot it would have
to build its own `select(case_record)` — which is visible in review in a way that a
forgotten string template is not.

Two response choices that look like ordinary REST and are actually invariants:

  A case the caller may not read returns **404, not 403**. A 403 confirms the case
  exists, which is an existence oracle over guessable ids (threat INS-04). Denied and
  nonexistent are deliberately indistinguishable, and there is a test asserting the
  two responses are byte-identical.

  Search and autocomplete **join** the authorized set rather than filtering results
  afterwards. Invariant 1 names autocomplete as the worst offender: three letters must
  never surface a name from an unauthorised case, and post-filtering leaks through the
  suggestion list and its length.
"""
import logging
import uuid
from dataclasses import replace
from datetime import datetime, timedelta, timezone

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field, field_validator

from api.deps import break_glass_policy as get_break_glass_policy
from api.deps import policy as get_policy
from api.deps import require_capability, require_subject
from api.written import Prose
from domain.case import InvalidTransition, transition
from domain.completeness import assess
from domain.capabilities import MAX_LEVEL, OFFENCE_TAGS
from domain.enums import AuditAction, CaseState
from domain.policy import Policy
from domain.subject import CaseFacts, Subject
from infra.audit_log import append_audit
from infra.authz import (
    authorized_case_ids,
    authorized_cases,
    classification_policy,
    decide,
    load_case_facts,
    original_case_ids,
)
from infra.decisions import record_decision
from infra.disclosure import Disclosure
from infra.logging_context import current_correlation_id
from infra.notices import notify, supervisors_of
from infra.tables import case_record, party

# Mirrors migration 0013's CHECK. One number, named once, so the edge and the
# database cannot drift apart again.
BREAK_GLASS_MINIMUM_JUSTIFICATION = 40

log = logging.getLogger("ordin.api.cases")
router = APIRouter(tags=["cases"])

MAX_PAGE = 50


class CaseOut(BaseModel):
    id: str
    reference: str
    state: str
    access_class: str


class PartySuggestion(BaseModel):
    display_name: str
    role: str


@router.get("/cases")
async def list_cases(
    request: Request,
    limit: int = Query(default=20, le=MAX_PAGE, ge=1),
    offset: int = Query(default=0, ge=0),
    subject: Subject = Depends(require_subject),
    policy: Policy = Depends(get_policy),
) -> list[CaseOut]:
    now = datetime.now(timezone.utc)
    engine = request.app.state.engine
    async with engine.connect() as conn:
        rows = (
            await conn.execute(
                authorized_cases(policy, subject, now)
                .order_by(case_record.c.reference)
                .limit(limit)
                .offset(offset)
            )
        ).all()
    return [
        CaseOut(
            id=str(r.id), reference=r.reference, state=r.state, access_class=r.access_class
        )
        for r in rows
    ]


@router.get("/cases/count")
async def count_cases(
    request: Request,
    subject: Subject = Depends(require_subject),
    policy: Policy = Depends(get_policy),
):
    """A separate endpoint precisely because a count is its own leak.

    The predicate is inside the aggregate, so this returns what the caller may see
    rather than a total they may not (threat INS-03).
    """
    engine = request.app.state.engine
    async with engine.connect() as conn:
        inner = authorized_case_ids(policy, subject, datetime.now(timezone.utc)).subquery()
        total = (
            await conn.execute(sa.select(sa.func.count()).select_from(inner))
        ).scalar_one()
    return {"count": total}


@router.get("/cases/{case_id}")
async def get_case(
    case_id: str,
    request: Request,
    subject: Subject = Depends(require_subject),
    policy: Policy = Depends(get_policy),
) -> CaseOut:
    try:
        uuid.UUID(case_id)
    except ValueError:
        raise HTTPException(status_code=404, detail="not_found")
    
    now = datetime.now(timezone.utc)
    engine = request.app.state.engine

    async with engine.connect() as conn:
        # The point decision, so the reason is attributable and logged.
        decision = await decide(conn, policy, subject, case_id, now)
        await record_decision(
            conn,
            decision,
            subject=subject,
            resource_type="case",
            resource_id=case_id,
            correlation_id=current_correlation_id(),
        )
        await conn.commit()

        if not decision.allowed:
            # 404, not 403. See the module docstring.
            raise HTTPException(status_code=404, detail="not_found")

        row = (
            await conn.execute(
                authorized_cases(policy, subject, now).where(case_record.c.id == case_id)
            )
        ).one_or_none()

    if row is None:
        raise HTTPException(status_code=404, detail="not_found")
    return CaseOut(
        id=str(row.id), reference=row.reference, state=row.state, access_class=row.access_class
    )


@router.get("/parties/suggest")
async def suggest_parties(
    request: Request,
    q: str = Query(min_length=1, max_length=64),
    limit: int = Query(default=10, le=MAX_PAGE, ge=1),
    subject: Subject = Depends(require_subject),
    policy: Policy = Depends(get_policy),
) -> list[PartySuggestion]:
    """Autocomplete, joined to the authorized case set **and to designation**.

    Invariant 1 calls this the worst offender: "three letters must never surface a name
    from an unauthorised case". The join is what makes it safe; querying `party` and
    filtering the rows afterwards is the bug.

    **Two joins, not one, and the second one is the point.** Joining only to
    `authorized_case_ids` answers "may this subject reach the case", which a
    purpose-limited grantee can - and a grantee receives the REDACTED derivative
    precisely because they may not read the original's identifying content. Party names
    are that content: `Ms Anjali Bhosle` is the string redaction burns out of the copy
    they are handed. Typing two letters into a suggestion box returned it whole.

    So the set is `original_case_ids`: the same compiled read policy, keeping only the
    grounds that give originals. Every deny in it still applies - a lapsed clearance or a
    sealed record is refused here exactly as it is on the case itself.

    In a case tagged with a protected identity (POCSO, a sexual offence, a juvenile, an
    informant) the names themselves are what is protected, so none is suggested to
    anybody: typing three letters states no reason (P4).
    """
    engine = request.app.state.engine
    async with engine.connect() as conn:
        allowed = original_case_ids(policy, subject, datetime.now(timezone.utc)).where(
            sa.not_(case_record.c.offence_tags.overlap(
                sa.cast(sorted(classification_policy().protected_tags), ARRAY(sa.Text()))
            )),
            # A person can protect a document in a case nobody tagged.
            sa.text("NOT EXISTS (SELECT 1 FROM document d WHERE d.case_id = case_record.id AND d.level >= 3)"),
        ).subquery()
        rows = (
            await conn.execute(
                sa.select(party.c.display_name, party.c.role)
                .join(allowed, allowed.c.id == party.c.case_id)
                .where(party.c.display_name.ilike(f"%{q}%"), party.c.withdrawn_at.is_(None))
                .order_by(party.c.display_name)
                .limit(limit)
            )
        ).all()
    return [PartySuggestion(display_name=r.display_name, role=r.role) for r in rows]


@router.get("/search")
async def search_cases(
    request: Request,
    q: str = Query(min_length=1, max_length=128),
    limit: int = Query(default=20, le=MAX_PAGE, ge=1),
    subject: Subject = Depends(require_subject),
    policy: Policy = Depends(get_policy),
) -> list[CaseOut]:
    engine = request.app.state.engine
    async with engine.connect() as conn:
        rows = (
            await conn.execute(
                authorized_cases(policy, subject, datetime.now(timezone.utc))
                .where(case_record.c.reference.ilike(f"%{q}%"))
                .order_by(case_record.c.reference)
                .limit(limit)
            )
        ).all()
    return [
        CaseOut(
            id=str(r.id), reference=r.reference, state=r.state, access_class=r.access_class
        )
        for r in rows
    ]


# How a screen words the ground that opened a case. The rule ids are the policy's.
ROUTE_OF_RULE = {
    "designated-officer": "designation",
    "station-post": "station",
    "supervisory-post": "supervision",
    "purpose-limited-grant": "grant",
    "assisting-officer": "assist",
    "prosecution-grant": "prosecution",
    "exploring-administrator": "exploring",
}


@router.get("/cases/{case_id}/summary")
async def case_summary(
    case_id: str,
    request: Request,
    subject: Subject = Depends(require_subject),
    policy: Policy = Depends(get_policy),
):
    """How *this subject* reaches the case, and what is waiting for them in it.

    The access route is the part worth showing on a screen. "You see this because you
    are designated on it" and "you see a redacted copy because you hold a grant for
    charge-sheet preparation that expires in 29 days" are the seven dimensions made
    legible, and a person who can read why they have access is a person who notices
    when they should not.

    Denied and nonexistent are the same 404 as everywhere else (threat INS-04).
    """
    from infra.disclosure import disclosure_of

    now = datetime.now(timezone.utc)
    async with request.app.state.engine.connect() as conn:
        decision = await decide(conn, policy, subject, case_id, now)
        await record_decision(
            conn, decision, subject=subject, resource_type="case", resource_id=case_id,
            correlation_id=current_correlation_id(),
        )
        await conn.commit()
        if not decision.allowed:
            raise HTTPException(status_code=404, detail="not_found")

        facts = await load_case_facts(conn, subject, case_id, now)
        if facts is None:
            raise HTTPException(status_code=404, detail="not_found")
        disclosure = disclosure_of(decision)
        grant = (
            await conn.execute(
                sa.text(
                    "SELECT purpose, expires_at FROM access_grant "
                    "WHERE case_id = :c AND grantee_id = :u AND revoked_at IS NULL "
                    "  AND expires_at > :now AND granted_by <> grantee_id "
                    "  AND post_id = :p ORDER BY expires_at DESC LIMIT 1"
                ),
                {"c": case_id, "u": subject.user_id, "now": now, "p": subject.post_id},
            )
        ).mappings().one_or_none()
        if decision.rule_id == "assisting-officer":
            # Help from another station has a purpose and an end, like a grant; it is
            # shown the same way, from its own row.
            grant = (await conn.execute(sa.text(
                "SELECT purpose, valid_to AS expires_at FROM case_assignment WHERE case_id = :c AND user_id = :u "
                "AND post_id = :p AND scope = 'assist' AND valid_to > :now ORDER BY valid_to DESC LIMIT 1"),
                {"c": case_id, "u": subject.user_id, "p": subject.post_id, "now": now})).mappings().one_or_none()
        place = (await conn.execute(sa.text(
            "SELECT j.name AS station, d.name AS division FROM case_record c JOIN jurisdiction j ON j.id = c.jurisdiction_id "
            "LEFT JOIN jurisdiction d ON d.id = j.parent_id WHERE c.id = :c"), {"c": case_id})).mappings().one()
        derivative_only = disclosure is not Disclosure.ORIGINAL
        documents = (
            await conn.execute(
                sa.text(
                    "SELECT count(DISTINCT d.id) FROM document d "
                    "JOIN document_version v ON v.document_id = d.id "
                    "WHERE d.case_id = :c AND d.level <= :lvl "
                    "  AND (NOT :derivative_only OR d.level < 3) "
                    "  AND (NOT :derivative_only OR v.derived_from_version_id IS NOT NULL)"
                ),
                {"c": case_id, "derivative_only": derivative_only, "lvl": subject.max_level},
            )
        ).scalar_one()
        drafts = None
        if not derivative_only:
            # Counted only for an original reader: how many fields await a human is
            # a fact about the original's contents.
            drafts = (
                await conn.execute(
                    sa.text(
                        "SELECT count(*) FROM extracted_field f "
                        "JOIN document_version dv ON dv.id = f.version_id "
                        "JOIN document d ON d.id = dv.document_id AND d.level <= :lvl "
                        "WHERE f.case_id = :c AND f.status = 'draft' "
                        # A draft a person has already answered with their own value
                        # is not awaiting anyone.
                        "  AND NOT EXISTS (SELECT 1 FROM extracted_field h "
                        "    WHERE h.version_id = f.version_id "
                        "      AND h.field_key = f.field_key AND h.source = 'human')"
                    ),
                    {"c": case_id, "lvl": subject.max_level},
                )
            ).scalar_one()
        tags = (
            await conn.execute(
                sa.text("SELECT offence_tags FROM case_record WHERE id = :c"), {"c": case_id}
            )
        ).scalar_one()

    return {
        "route": ROUTE_OF_RULE.get(decision.rule_id, "grant"),
        "disclosure": disclosure.value,
        "purpose": grant["purpose"] if grant else None,
        "grant_expires_at": grant["expires_at"] if grant else None,
        "clearance_valid_to": subject.clearance_valid_to,
        "sealed": facts.is_sealed,
        "station": place["station"],
        "division": place["division"],
        "offence_tags": list(tags),
        # What this post may do here, so a screen offers only what will be accepted.
        # Reading a derivative gives no power over the case, whatever the post holds.
        "may": [] if derivative_only else sorted(subject.capabilities),
        "max_level": subject.max_level,
        "documents": documents,
        "drafts_awaiting": drafts,
        "policy": f"{decision.policy_id} v{decision.policy_version}",
        "rule": decision.rule_id,
    }


# --- creating a case, and moving it -------------------------------------------
#
# Until this existed, `domain/case.py`'s state machine was tested and unreachable: ten
# tests over ALLOWED_TRANSITIONS, and no caller anywhere. The only INSERT INTO
# case_record in the repository was in seed.py, which meant an investigator could not
# register a case and a case could not move from registered to filed. A vault somebody
# else has to stock.


class CreateCaseRequest(BaseModel):
    reference: str = Field(min_length=3, max_length=64)
    sealed: bool = False
    # What the case involves. A protected tag files every document in it at L3.
    offence_tags: list[str] = Field(default_factory=list, max_length=len(OFFENCE_TAGS))

    @field_validator("offence_tags")
    @classmethod
    def _known_tags(cls, value: list[str]) -> list[str]:
        if set(value) - set(OFFENCE_TAGS):
            raise ValueError(f"offence_tags must be among {OFFENCE_TAGS}")
        return sorted(set(value))


class TransitionRequest(BaseModel):
    state: CaseState


@router.post("/cases", status_code=201)
async def create_case(
    body: CreateCaseRequest,
    request: Request,
    subject: Subject = Depends(require_subject),
    policy: Policy = Depends(get_policy),
):
    """Register a case, in the organization and jurisdiction of the post you hold.

    **Neither is a parameter**, deliberately. Both come from the subject the server
    resolved, so a caller cannot file a case into somebody else's station: accepting
    them from the body would let anybody who may create a case create one anywhere,
    which is the organization dimension defeated at the point of creation.

    The creator is designated on it in the same transaction, **unless their post already
    reaches it**. An investigating officer needs the row: a case nobody can open is not a
    safer case, it is a lost one. A station house officer or writer reads the station
    anyway, and a row for them would make the case look assigned when nobody is yet
    investigating it. Which of the two applies is asked of `ordin.case_read`, so there is
    no second route to a case that the policy never sees.
    """
    engine = request.app.state.engine
    reference = body.reference.strip()
    now = datetime.now(timezone.utc)

    # **You may not register a case you could not then open.** Sealing is the case
    # that matters: an officer with ordinary clearance could otherwise create a sealed
    # case, be designated on it by the same statement, and be refused by the next
    # request - a resource made unreadable to its own author, with no unseal route.
    #
    # Asked of the policy rather than answered with a clearance comparison here. A
    # hand-rolled authorization condition in a controller is what invariant 3 forbids,
    # and this way the rule tracks the policy file instead of drifting from it.
    prospective = CaseFacts(
        case_id="prospective",
        organization_id=subject.organization_id,
        jurisdiction_id=subject.jurisdiction_id,
        is_sealed=body.sealed,
        assignment_active=True,
    )
    readable = policy.evaluate(subject, prospective, now)

    async with engine.begin() as conn:
        await require_capability(conn, subject, "case.create", resource_id="new")
        if not readable.allowed:
            raise HTTPException(status_code=409, detail="would_not_be_readable")
        designate = not policy.evaluate(
            subject, replace(prospective, assignment_active=False), now
        ).allowed
        if designate and body.offence_tags:
            # Registering it would make them its investigator, and what the case is may
            # require a rank they do not hold (policies/offence_rules, P8). A writer or
            # the SHO, who reach it through their post, register it instead.
            from infra.offence_rules import offence_rules, post_rank

            if offence_rules().refusal(body.offence_tags, await post_rank(conn, subject.user_id)) is not None:
                raise HTTPException(status_code=409, detail="rank_below_required")
        clash = (
            await conn.execute(
                sa.text("SELECT 1 FROM case_record WHERE reference = :r"), {"r": reference}
            )
        ).scalar_one_or_none()
        if clash:
            # Not an existence oracle: the caller is authenticated, and a duplicate
            # reference within a station is something they must be told about.
            raise HTTPException(status_code=409, detail="reference_already_used")

        case_id = str(
            (
                await conn.execute(
                    sa.text(
                        "INSERT INTO case_record "
                        "  (id, reference, organization_id, jurisdiction_id, state, access_class, "
                        "   offence_tags) "
                        "VALUES (gen_random_uuid(), :r, :o, :j, :s, :a, :tags) RETURNING id"
                    ),
                    {
                        "r": reference,
                        "o": subject.organization_id,
                        "j": subject.jurisdiction_id,
                        "s": CaseState.REGISTERED.value,
                        "a": "sealed" if body.sealed else "normal",
                        "tags": body.offence_tags,
                    },
                )
            ).scalar_one()
        )

        if designate:
            await conn.execute(
                sa.text(
                    "INSERT INTO case_assignment (id, case_id, user_id, valid_from, assigned_by) "
                    "VALUES (gen_random_uuid(), :c, :u, now(), :u)"
                ),
                {"c": case_id, "u": subject.user_id},
            )

        await append_audit(
            conn,
            case_id=case_id,
            actor_id=subject.user_id,
            action=AuditAction.CASE_CREATED,
            object_type="case_record",
            object_id=case_id,
        )

    # Reference only in the log - it is a case number, not a party (invariant 12).
    log.info(
        "case created",
        extra={"case_id": case_id, "actor": subject.user_id, "sealed": body.sealed},
    )
    return {
        "case_id": case_id,
        "reference": reference,
        "state": CaseState.REGISTERED.value,
        "designated": designate,
    }


@router.post("/cases/{case_id}/state")
async def change_case_state(
    case_id: str,
    body: TransitionRequest,
    request: Request,
    subject: Subject = Depends(require_subject),
    policy: Policy = Depends(get_policy),
):
    """Move a case along its lifecycle, or refuse.

    The move is decided by `domain.case.transition`, which is pure and already tested;
    this route supplies the rows and the audit. Two separate refusals, and they are not
    the same refusal:

      404 - you cannot reach this case. Indistinguishable from it not existing, because
            the read filter is what answers first and a 403 would confirm the case is
            real (threat INS-04).
      409 - you can reach it, and the move is not permitted from where it stands.
    """
    from api.documents import _case_disclosure

    engine = request.app.state.engine
    at = datetime.now(timezone.utc)

    async with engine.begin() as conn:
        # **Designation, not merely reach.** A grant is purpose-limited *read* access;
        # it is not custody of the case. Gating on `authorized_cases` alone let a
        # prosecutor holding a charge-sheet-preparation grant close the investigating
        # officer's case — reaching a case and directing it are different powers, and
        # only designation carries the second. Disclosure class is where that
        # distinction already lives (ADR 0013), so it is reused rather than reinvented.
        disclosure = await _case_disclosure(conn, policy, subject, case_id, at)
        if disclosure is not Disclosure.ORIGINAL:
            raise HTTPException(status_code=404, detail="not_found")
        await require_capability(conn, subject, "case.move", resource_id=case_id)

        current = (
            await conn.execute(
                sa.text("SELECT state FROM case_record WHERE id = :c"), {"c": case_id}
            )
        ).scalar_one_or_none()
        if current is None:
            raise HTTPException(status_code=404, detail="not_found")

        try:
            target = transition(CaseState(current), body.state)
        except (InvalidTransition, ValueError) as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from None

        # Completeness gate. Reports everything, refuses only what the policy marks
        # blocking — a checklist that cannot be satisfied is ignored within a week, and
        # an ignored checklist is worse than none because it still looks like a control.
        report = assess(
            request.app.state.completeness,
            target_state=target.value,
            counts=await _class_counts(conn, case_id),
        )
        # **`is False`, not falsy.** `may_proceed` is None when the target state has no
        # configured checklist, and "nobody wrote down what this state requires" must not
        # block a transition - it is not a shortfall, there is nothing to satisfy, and
        # treating it as one refused the move with `missing: []`, which tells the officer
        # to fix an empty list. Only an actual blocking shortfall stops anybody.
        if report.may_proceed is False:
            raise HTTPException(
                status_code=409,
                detail={
                    "reason": "incomplete",
                    "policy": report.policy_id,
                    "missing": [
                        {"class": s.doc_class, "label": s.label,
                         "required": s.required, "present": s.present}
                        for s in report.blocking
                    ],
                },
            )

        await conn.execute(
            sa.text("UPDATE case_record SET state = :s WHERE id = :c"),
            {"s": target.value, "c": case_id},
        )
        # P7 (ADR 0041): filing gives the zone's prosecutor the case through a grant the
        # system issues now, in this transaction; closing takes it back.
        from infra.prosecution import close_to_prosecution, open_to_prosecution

        if target is CaseState.FILED:
            await open_to_prosecution(conn, case_id=case_id, by=subject.user_id, at=at)
        elif target is CaseState.CLOSED:
            await close_to_prosecution(conn, case_id=case_id, by=subject.user_id)
        await append_audit(
            conn,
            case_id=case_id,
            actor_id=subject.user_id,
            action=AuditAction.CASE_STATE_CHANGED,
            object_type="case_record",
            object_id=case_id,
        )

    log.info(
        "case state changed",
        extra={"case_id": case_id, "actor": subject.user_id,
               "from": current, "to": target.value},
    )
    return {"case_id": case_id, "from": current, "to": target.value}


class MoveOut(BaseModel):
    state: str
    # None when the policy has no checklist for that state: nothing to satisfy.
    may_proceed: bool | None
    missing: list[dict]


class MovesOut(BaseModel):
    current: str
    policy: str
    moves: list[MoveOut]


@router.get("/cases/{case_id}/transitions")
async def list_case_moves(
    case_id: str,
    request: Request,
    subject: Subject = Depends(require_subject),
    policy: Policy = Depends(get_policy),
) -> MovesOut:
    """Every move this case may make next, and what the checklist says about each.

    **The state change had no screen.** `POST /cases/{id}/state` was built, gated and
    tested, and nothing in the interface called it, so no case could leave
    "registered" and the completeness gate was never met by anyone using the product.
    This answers the question the screen asks first, with the same two components the
    move itself uses - `ALLOWED_TRANSITIONS` and `assess` - so the two cannot disagree.

    Same gate as the move: only a designated reader of originals, and 404 for everyone
    else, indistinguishable from a case that does not exist (INS-04). Writes nothing.
    """
    from api.documents import _case_disclosure
    from domain.case import ALLOWED_TRANSITIONS

    engine = request.app.state.engine
    at = datetime.now(timezone.utc)
    async with engine.connect() as conn:
        disclosure = await _case_disclosure(conn, policy, subject, case_id, at)
        if disclosure is not Disclosure.ORIGINAL:
            raise HTTPException(status_code=404, detail="not_found")
        await require_capability(conn, subject, "case.move", resource_id=case_id)
        await conn.commit()
        current = (
            await conn.execute(
                sa.text("SELECT state FROM case_record WHERE id = :c"), {"c": case_id}
            )
        ).scalar_one_or_none()
        if current is None:
            raise HTTPException(status_code=404, detail="not_found")
        counts = await _class_counts(conn, case_id)

    # Listed in lifecycle order, closing last, so the screen need not sort.
    order = list(CaseState)
    moves = []
    for target in sorted(ALLOWED_TRANSITIONS.get(CaseState(current), frozenset()),
                         key=lambda s: (s is CaseState.CLOSED, order.index(s))):
        report = assess(request.app.state.completeness, target_state=target.value, counts=counts)
        moves.append(MoveOut(
            state=target.value,
            may_proceed=report.may_proceed,
            missing=[
                {"class": s.doc_class, "label": s.label,
                 "required": s.required, "present": s.present}
                for s in report.blocking
            ],
        ))
    return MovesOut(current=current, policy=request.app.state.completeness.policy_id, moves=moves)


async def _class_counts(conn, case_id: str) -> dict[str, int]:
    """How many documents of each class this case holds.

    Counts `document`, not `document_version`: a redacted derivative is another version
    of the same document, and counting versions would let redacting an FIR twice satisfy
    a requirement for three FIRs.
    """
    rows = (
        await conn.execute(
            sa.text(
                "SELECT doc_class, count(*) AS n FROM document "
                "WHERE case_id = :c GROUP BY doc_class"
            ),
            {"c": case_id},
        )
    ).mappings().all()
    return {r["doc_class"]: int(r["n"]) for r in rows}


class ShortfallOut(BaseModel):
    doc_class: str
    label: str
    required: int
    present: int
    blocking: bool


class CompletenessOut(BaseModel):
    target_state: str
    policy: str
    # Optional because 'no checklist exists for this state' is not 100% and not
    # 'clear to proceed'. The route refuses that case outright, so these should
    # never be null in practice - the types say so anyway, because a schema that
    # cannot express 'unknown' is what made 100% the default answer.
    percent: int | None
    may_proceed: bool | None
    satisfied: list[str]
    shortfalls: list[ShortfallOut]
    # Always empty in this build, and the field exists so the absence is visible rather
    # than looking like a feature nobody built.
    deadlines: list[dict]
    note: str


@router.get("/cases/{case_id}/completeness")
async def case_completeness(
    case_id: str,
    request: Request,
    target: str | None = Query(default=None),
    subject: Subject = Depends(require_subject),
    policy: Policy = Depends(get_policy),
) -> CompletenessOut:
    """What this case holds, against what the policy expects for a target state.

    Reports. Does not decide. "This case has no forensic report" is an observation
    anybody can check; "this case is ready to file" is a judgement with consequences,
    and CLAUDE.md is explicit that the system does not make it.
    """
    from api.documents import _case_disclosure

    engine = request.app.state.engine
    at = datetime.now(timezone.utc)

    async with engine.connect() as conn:
        # **Disclosure class, not just case access.** Passing the case filter is what a
        # grant is for, and it is not enough here: these counts describe originals. A
        # case holding three FIRs and one redacted derivative would otherwise tell a
        # grantee "fir: 3" while showing them one document, confirming two originals
        # whose existence the document routes deliberately refuse to confirm
        # (threats VIC-01, INS-08). Raises the shared 404.
        disclosure = await _case_disclosure(conn, policy, subject, case_id, at)
        if disclosure is not Disclosure.ORIGINAL:
            raise HTTPException(status_code=404, detail="not_found")
        # These counts cover every level. Leaving out what a post may not read would
        # report a document as missing when it is held; including it would disclose that
        # it exists. So a post that cannot read every level is not answered at all.
        if subject.max_level < MAX_LEVEL:
            raise HTTPException(status_code=404, detail="not_found")

        state = (
            await conn.execute(
                sa.text("SELECT state FROM case_record WHERE id = :c"), {"c": case_id}
            )
        ).scalar_one_or_none()
        if state is None:
            raise HTTPException(status_code=404, detail="not_found")
        counts = await _class_counts(conn, case_id)

    # Default to the next state a case would plausibly be checked against.
    target_state = target or CaseState.FILED.value

    # **An unknown target is refused, not answered with 100%.** `target` used to be an
    # unvalidated free string handed straight to `assess()`, and `for_state` returns an
    # empty tuple for anything it does not recognise - so zero satisfied, zero
    # shortfalls, `percent` 100 and `may_proceed` true. `?target=fied` reported an empty
    # case as complete and clear to proceed, and so did `?target=under_investigation`,
    # which is a real case state the policy simply says nothing about.
    #
    # Two checks, because they are two different wrongnesses: a value that is not a case
    # state at all is a bad request, and a real state with no configured checklist is a
    # question this policy cannot answer. Neither is a green light. `percent` and
    # `may_proceed` are now None rather than 100/true for the second, so a caller that
    # ignores this still cannot render a full green bar.
    if target_state not in {s.value for s in CaseState}:
        raise HTTPException(status_code=400, detail="unknown_target_state")

    completeness_policy = request.app.state.completeness
    if not completeness_policy.knows(target_state):
        raise HTTPException(
            status_code=400,
            detail=f"no_checklist_for:{target_state}",
        )

    report = assess(completeness_policy, target_state=target_state, counts=counts)

    return CompletenessOut(
        target_state=target_state,
        policy=report.policy_id,
        percent=report.percent,
        may_proceed=report.may_proceed,
        satisfied=[r.label for r in report.satisfied],
        shortfalls=[
            ShortfallOut(
                doc_class=s.doc_class, label=s.label, required=s.required,
                present=s.present, blocking=s.blocking,
            )
            for s in report.shortfalls
        ],
        deadlines=[],
        note=(
            "Procedural configuration, not statute. This build carries no statutory "
            "deadlines because none of them has a citation behind it, and the policy "
            "loader refuses a deadline with no source."
        ),
    )


@router.get("/cases/{case_id}/activity")
async def case_activity(
    case_id: str,
    request: Request,
    subject: Subject = Depends(require_subject),
    policy: Policy = Depends(get_policy),
):
    """Hash-chained audit rows for this case. Originals only — same gate as completeness.

    A purpose-limited grant learning who verified which original is metadata about a
    document they may not read. Empty would confirm the trail exists; 404 does not.
    """
    from api.diary import diary_level
    from api.documents import _case_disclosure

    now = datetime.now(timezone.utc)
    try:
        uuid.UUID(case_id)
    except ValueError:
        raise HTTPException(status_code=404, detail="not_found")

    async with request.app.state.engine.connect() as conn:
        disclosure = await _case_disclosure(conn, policy, subject, case_id, now)
        await conn.commit()
        if disclosure is not Disclosure.ORIGINAL:
            raise HTTPException(status_code=404, detail="not_found")
        rows = (
            await conn.execute(
                sa.text(
                    "SELECT a.seq, a.action, a.object_type, a.utc_ts, "
                    "       u.display_name AS actor, p.title AS post "
                    "FROM audit_event a "
                    "LEFT JOIN app_user u ON u.id::text = a.actor_id "
                    "LEFT JOIN post p ON p.id = u.post_id "
                    "WHERE a.case_id = :c "
                    # An entry about a document above this post's level would say it exists.
                    "  AND coalesce(a.object_id, '') NOT IN ("
                    "    SELECT d.id::text FROM document d WHERE d.case_id = CAST(:c AS uuid) AND d.level > :lvl "
                    "    UNION SELECT v.id::text FROM document_version v JOIN document d ON d.id = v.document_id "
                    "      WHERE d.case_id = CAST(:c AS uuid) AND d.level > :lvl "
                    "    UNION SELECT f.id::text FROM extracted_field f JOIN document_version v ON v.id = f.version_id "
                    "      JOIN document d ON d.id = v.document_id WHERE d.case_id = CAST(:c AS uuid) AND d.level > :lvl "
                    "    UNION SELECT r.id::text FROM document_review r JOIN document_version v ON v.id = r.version_id "
                    "      JOIN document d ON d.id = v.document_id WHERE d.case_id = CAST(:c AS uuid) AND d.level > :lvl) "
                    "  AND (a.object_type <> 'diary_version' OR :lvl >= :diary) "
                    "ORDER BY a.seq DESC LIMIT 40"
                ),
                {"c": case_id, "lvl": subject.max_level, "diary": await diary_level(conn, case_id)},
            )
        ).mappings().all()
    return [
        {
            "seq": r["seq"],
            "action": r["action"],
            "object_type": r["object_type"],
            "at": r["utc_ts"],
            "actor": r["actor"],
            "post": r["post"],
        }
        for r in rows
    ]


# --- break-glass ------------------------------------------------------------------


class BreakGlassRequest(BaseModel):
    """A written reason and a window. Both are required; neither has a default that
    lets somebody click through it.

    40 characters is a low bar that "urgent" and "need access" still fail. The same
    minimum is a CHECK constraint in migration 0013, because a value the application
    never writes can still arrive from a fixture loader, and an empty justification
    makes the record worthless exactly when somebody is reading it to decide whether
    the access was proper.
    """

    justification: Prose = Field(max_length=2000)
    # Hours, not days. The window is the control - there is no revocation, because
    # a revoke button on a sixty-minute exception is theatre (ADR 0029).
    minutes: int = Field(default=60, ge=5, le=480)

    @field_validator("justification")
    @classmethod
    def _substantial(cls, value: str) -> str:
        """Measure the string the DATABASE will measure, and store what was measured.

        `min_length=40` on the field would count the raw value, while migration 0013's
        CHECK counts `btrim(justification)` - so `"Urgent." + forty spaces` passed the
        edge and failed the constraint, arriving as an unhandled CheckViolation. A 500
        where a 422 belongs, and the rollback discarded the request's own
        policy_decision rows, so a refused break-glass left no trace of being refused.

        Stripping here rather than at the insert means one string is validated, stored
        and constrained. `DisposeRequest` below repeats migration 0005's enumerated
        values for the same reason.
        """
        trimmed = value.strip()
        if len(trimmed) < BREAK_GLASS_MINIMUM_JUSTIFICATION:
            raise ValueError(
                f"a justification must be at least {BREAK_GLASS_MINIMUM_JUSTIFICATION} "
                "characters once trimmed"
            )
        return trimmed


@router.post("/cases/{case_id}/break-glass", status_code=201)
async def declare_break_glass(
    case_id: str,
    body: BreakGlassRequest,
    request: Request,
    subject: Subject = Depends(require_subject),
    policy: Policy = Depends(get_policy),
    glass: Policy = Depends(get_break_glass_policy),
):
    """Declare a bounded, justified exception to a case's seal (ADR 0029).

    **Why this exists at all.** "Sealed records require authorization beyond ordinary
    clearance" is a deny, and a deny with no exception is a design that gets worked
    around: the officer who needs the file at 2am rings somebody with clearance and
    uses their session, and the system records the wrong person reading the wrong file
    for a reason nobody wrote down. The exception is the cheaper trade, because taking
    it costs a written justification and a row on the audit chain.

    **Two policies decide this, not one.** `ordin.case_read` answers "does an existing
    exception count", in a deny rule, so break-glass can only subtract an obstacle from
    a path the subject already had. `ordin.break_glass` answers "may you declare one",
    and refuses a grantee: an external party must never be able to self-authorize past
    a seal, because there is nobody upstream of them to answer for it. One merged
    policy would have let `purpose-limited-grant` do both jobs.

    **The order of the checks is the leak control.** Read access is evaluated first.
    A subject who can already read the case is told plainly why they do not need this
    (409), which is safe precisely because they can already see the case. Everybody
    else gets one answer - 404 - whether the case does not exist, is not theirs, or is
    not sealed. A 409 "this case is not sealed" for a stranger is an existence oracle
    (threat INS-04).
    """
    try:
        uuid.UUID(case_id)
    except ValueError:
        # The same guard the sibling routes carry. Without it a non-uuid path segment
        # reaches `load_case_facts` and fails in the driver as a 500, which is both a
        # worse answer and a different answer from the 404 everything else gives.
        raise HTTPException(status_code=404, detail="not_found")

    now = datetime.now(timezone.utc)
    engine = request.app.state.engine

    # **Decisions are committed before any refusal is raised**, which is why this is
    # `connect()` with explicit commits rather than one `begin()` block.
    #
    # Wrapping the whole handler in a transaction meant every refused attempt rolled
    # its own `policy_decision` rows back on the way out. A log that keeps only the
    # successes cannot answer "was this refused, and why" - which is the question a
    # break-glass audit is *for*, since somebody who tries to break a seal they may not
    # break is exactly who you want a record of. Invariant 3 says every decision logs
    # the policy that decided it, and a deny is a decision.
    async with engine.connect() as conn:
        facts = await load_case_facts(conn, subject, case_id, now)
        if facts is None:
            raise HTTPException(status_code=404, detail="not_found")

        # Can they already read it? If so there is nothing to break, and saying so
        # reveals nothing they cannot already see.
        readable = policy.evaluate(subject, facts, now)
        await record_decision(
            conn, readable, subject=subject, resource_type="case",
            resource_id=case_id, correlation_id=current_correlation_id(),
        )
        if readable.allowed:
            await conn.commit()
            raise HTTPException(
                status_code=409,
                detail="case_not_sealed" if not facts.is_sealed else "clearance_sufficient",
            )

        eligible = glass.evaluate(subject, facts, now)
        decision_seq = await record_decision(
            conn, eligible, subject=subject, resource_type="case",
            resource_id=case_id, action="break_glass",
            correlation_id=current_correlation_id(),
        )
        if not eligible.allowed:
            await conn.commit()
            raise HTTPException(status_code=404, detail="not_found")

        expires_at = now + timedelta(minutes=body.minutes)
        record_id = str(uuid.uuid4())
        await conn.execute(
            sa.text(
                "INSERT INTO break_glass_access "
                "(id, case_id, actor_id, justification, declared_at, expires_at, "
                " policy_decision_seq) "
                "VALUES (:i, :c, :a, :j, :d, :e, :s)"
            ),
            {
                "i": record_id, "c": case_id, "a": subject.user_id,
                "j": body.justification, "d": now, "e": expires_at,
                "s": decision_seq,
            },
        )
        # The chain carries the id of the record, never its text (invariant 4).
        await append_audit(
            conn,
            case_id=case_id,
            actor_id=subject.user_id,
            action=AuditAction.SEAL_BREAK_GLASS,
            object_type="break_glass",
            object_id=record_id,
        )
        # The builder's rule: a broken seal is told to the supervisor at once, in the
        # same transaction, so there is no declaration nobody was told about.
        told = await notify(conn, kind="seal_broken", case_id=case_id, actor_id=subject.user_id,
                            object_id=record_id, post_ids=await supervisors_of(conn, subject))
        # The declaration and its chain row commit together. The decision that
        # permitted it is already durable, which is the correct asymmetry: a decision
        # without a declaration is a refusal, a declaration without a decision would be
        # an access nobody authorised.
        await conn.commit()

    log.info(
        "break-glass declared",
        extra={"case_id": case_id, "minutes": body.minutes, "rule_id": eligible.rule_id},
    )
    return {
        "id": record_id,
        "expires_at": expires_at,
        "minutes": body.minutes,
        "policy": f"{eligible.policy_id} v{eligible.policy_version}",
        "rule_id": eligible.rule_id,
        "supervisors_told": told,
        "note": (
            "This access is recorded against your name, with your justification, until "
            "it expires. It is not revocable and it does not extend."
        ),
    }
