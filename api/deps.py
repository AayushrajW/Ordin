"""Request dependencies: the subject, and the policy.

The subject comes from the signed session cookie and from **nothing else**.

That is the whole security property, and it is worth being blunt about why the file
looks paranoid. Slice 7's demo is "one document, three roles, one URL". The cheapest
way to build a role switch is a dropdown that sends `?role=full` or an `X-Role`
header, and an API that reads it. Doing that would invalidate slices 3, 7 and 8
simultaneously: every authorization test would still pass, and every one of them would
be testing a forgeable identity (threat EXT-02). Sentinel's "unauthorized access"
scenario would go green against an attacker who simply typed a different value.

So there is no code path here that reads identity from a header, a query parameter or
a body. `tests/test_api_authorization.py` asserts that by sending those headers and
watching them be ignored.
"""
import logging
from datetime import datetime, timezone

import sqlalchemy as sa
from fastapi import HTTPException, Request

from domain.policy import Policy
from domain.subject import AdminTarget, CaseFacts, Subject
from infra.authz import capability_policy, exploring, load_subject
from infra.decisions import record_decision
from infra.logging_context import current_correlation_id
from infra.subject_provider import COOKIE_NAME, SimulatedSubjectProvider

log = logging.getLogger("ordin.api.deps")


def provider(request: Request) -> SimulatedSubjectProvider:
    return SimulatedSubjectProvider(request.app.state.settings.ordin_session_secret)


def policy(request: Request) -> Policy:
    return request.app.state.policy


def break_glass_policy(request: Request) -> Policy:
    """Who may declare an exception to a seal. A different question from reading."""
    return request.app.state.break_glass_policy


async def require_current_session(conn, request: Request, user_id: str, token: str | None,
                                  *, allow_pending_change: bool = False) -> None:
    """Refuse a session issued before the last password change, and - unless this is
    the change-password step itself - any session while a temporary password stands.

    The first is what makes changing a password throw out whoever else had it; the
    second is what makes an administrator's temporary password good for one thing only.
    """
    import sqlalchemy as sa

    row = (await conn.execute(sa.text(
        "SELECT password_changed_at, must_change_password FROM app_user WHERE id = :u"),
        {"u": user_id})).one_or_none()
    if row is None:
        raise HTTPException(status_code=401, detail="session_required")
    changed_at, must_change = row
    if changed_at is not None:
        issued = provider(request).issued_at(token) or 0
        if issued < changed_at.timestamp():
            raise HTTPException(status_code=401, detail="session_required")
    if must_change and not allow_pending_change:
        raise HTTPException(status_code=403, detail="password_change_required")


async def require_subject(request: Request) -> Subject:
    """Resolve the subject server-side, or refuse.

    Re-resolved from the database on every request rather than trusted from the
    token. The token says only *who*; organization, jurisdiction, clearance and
    active status are read fresh, so a lapsed clearance or a transfer takes effect
    immediately instead of at the end of an eight-hour session (threats INS-13,
    SESS-02, AZM-06).
    """
    token = request.cookies.get(COOKIE_NAME)
    user_id = provider(request).parse(token)
    if not user_id:
        raise HTTPException(status_code=401, detail="session_required")

    engine = request.app.state.engine
    viewed = provider(request).viewing_as(token)
    async with engine.connect() as conn:
        await require_current_session(conn, request, user_id, token)
        subject = await load_subject(conn, user_id)
        target = await load_subject(conn, viewed) if viewed else None
        # A demonstration account (ADR 0055), flagged when it was made and never since.
        demo = bool(viewed) and bool((await conn.execute(
            sa.text("SELECT is_demo FROM app_user WHERE id = CAST(:u AS uuid)"), {"u": viewed})).scalar())

    if subject is None or not subject.is_active:
        # A deleted or suspended account presents a valid signature and no subject.
        raise HTTPException(status_code=401, detail="session_required")
    if viewed:
        # **View as** (ADR 0043). Only in explore mode, only for an administrator, only as
        # an active person who is not one. Anything else fails closed: the session itself
        # is refused, never quietly downgraded to the administrator's own view.
        if not (request.app.state.settings.ordin_admin_explore and subject.post_is_administrative
                and subject.may_explore
                and target is not None and target.is_active and not target.post_is_administrative):
            raise HTTPException(status_code=401, detail="session_required")
        # Read-only: showing what someone sees changes nothing in their name or anyone's.
        # A demonstration account is nobody, and showing how a post works means doing its
        # work: there, everything its post may do is allowed but its sign-in settings. The
        # audit chain and every decision still name the administrator (infra/acting).
        writes = request.method not in ("GET", "HEAD")
        if writes and request.url.path != "/session/view-as" and (
                not demo or request.url.path.startswith(("/auth", "/admin"))):
            raise HTTPException(status_code=403, detail="viewing_as_read_only")
        # Exports are GETs that hand over bytes and write an export record in the reader's
        # name: not a thing to do as somebody else.
        if not demo and request.url.path.endswith(("/export", "/original")):
            raise HTTPException(status_code=403, detail="viewing_as_read_only")
        from infra.acting import acting_viewer

        acting_viewer.set(subject.user_id)
        return target
    # Development only; `refuse_unsafe_production` stops a deployment that sets it.
    if request.app.state.settings.ordin_admin_explore:
        subject = exploring(subject)
    return subject


async def require_capability(
    conn, subject: Subject, capability: str, *, resource_type: str = "case", resource_id: str = "-"
) -> None:
    """Refuse unless the post holds this capability (policies/capabilities), and log it.

    Asked only after the read policy has already opened the case to the caller, so a 403
    naming the capability tells them nothing they cannot see. Call it before the first
    write: a refusal commits its decision row, then raises.
    """
    decision = capability_policy().decide(subject, capability)
    await record_decision(
        conn, decision, subject=subject, resource_type=resource_type,
        resource_id=resource_id, action=capability, correlation_id=current_correlation_id(),
    )
    if not decision.allowed:
        await conn.commit()
        raise HTTPException(status_code=403, detail=f"post_may_not:{capability}")


# The administrative policy decides acts, not cases (ADR 0049). The evaluator is
# case-scoped by construction, so an act is presented as a CaseFacts whose case fields are
# neutral and whose `admin_target` names what the act touches. `ordin.admin` names no
# predicate that reads the case fields, and a test asserts that.
_NEUTRAL = "00000000-0000-0000-0000-000000000000"


def admin_facts(target: AdminTarget) -> CaseFacts:
    return CaseFacts(case_id=_NEUTRAL, organization_id=_NEUTRAL, jurisdiction_id=_NEUTRAL,
                     is_sealed=False, admin_target=target)


async def require_admin(request: Request) -> Subject:
    """Administrative capability, decided by `ordin.admin`: the gate on every route here.

    Deliberately not a conditional in this file. CLAUDE.md forbids hand-rolled role
    conditionals anywhere, and an administration surface is where one would otherwise be
    written — so the same evaluator that decides case access decides this, from a
    versioned file that is unit-tested with no app running.

    The gate asks about the administrator's own place, which is always in its scope; each
    act then asks again with its real target (`authorize_admin_act`), and each list filters
    by scope inside its query.

    **It grants no case access.** `ordin.admin` allowing does not put a single case in
    reach: every case route still runs the `ordin.case_read` filter against the same
    subject, and an administrative post satisfies no rule in it.
    """
    subject = await require_subject(request)
    policy = request.app.state.admin_policy
    gate = AdminTarget(jurisdiction_ids=frozenset({subject.jurisdiction_id}))
    decision = policy.evaluate(subject, admin_facts(gate), datetime.now(timezone.utc))
    if not decision.allowed:
        log.info(
            "administration refused",
            extra={
                "user_id": subject.user_id,
                "policy_id": decision.policy_id,
                "rule_id": decision.rule_id,
            },
        )
        # 404, not 403: whether this system has an administration surface, and whether
        # you are close to reaching it, are not facts an ordinary account needs.
        raise HTTPException(status_code=404, detail="not_found")
    return subject


# What a refusing rule of ordin.admin is called to the caller. A rule not named here is
# still a refusal (fail closed); it is only reported less specifically.
_REFUSALS = {
    "self-administration": "self_administration",
    "second-person": "second_person_required",
    "out-of-scope": "out_of_scope",
    "withdrawal-by-proposer": "not_your_proposal",
    "administrator-account-alone": "second_administrator_required",
}


async def authorize_admin_act(
    conn, request: Request, subject: Subject, target: AdminTarget, *, action: str,
    resource_id: str = "-",
) -> None:
    """Decide one administrative act against what it touches, and record the decision.

    The decision row carries the policy id, version and rule (invariant 3). A refusal
    commits its row and raises 403 naming the rule; an allowance is written in the act's
    own transaction, so it stands or falls with the act.
    """
    decision = request.app.state.admin_policy.evaluate(
        subject, admin_facts(target), datetime.now(timezone.utc))
    await record_decision(
        conn, decision, subject=subject, resource_type="administration",
        resource_id=resource_id, action=action, correlation_id=current_correlation_id(),
    )
    if not decision.allowed:
        await conn.commit()
        raise HTTPException(status_code=403, detail=_REFUSALS.get(decision.rule_id, "not_permitted"))
