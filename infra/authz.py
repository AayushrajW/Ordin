"""Loading a subject, loading case facts, and the authorized query.

The two paths that must agree:

  `load_case_facts` + `Policy.evaluate`  — a point decision about one case, used
      when something must be explained: which rule fired, under which policy id.

  `authorized_cases`                     — the same policy compiled into a WHERE
      clause, used for every *set* operation: list, COUNT, export, autocomplete,
      search, and single-object fetch.

Invariant 1 requires the second for anything that returns or counts rows, because
post-filtering leaks through counts, page behaviour and suggestion lists. Invariant 3
requires the first to log a policy id. Having both means they can disagree, which is
why `tests/test_policy_sql_agreement.py` asserts they never do over the seeded data.
"""
from dataclasses import replace
from datetime import datetime
from functools import lru_cache
from pathlib import Path

import sqlalchemy as sa
from sqlalchemy.sql import Select

from domain.capabilities import (
    CAPABILITIES,
    EXPLORE_WITHHELD,
    MAX_LEVEL,
    CapabilityPolicy,
    ClassificationPolicy,
    load_capabilities,
    load_classification,
)
from domain.policy import Decision, Policy, latest_policy_path
from domain.subject import CLEARANCE_SEALED, CaseFacts, Subject
from infra.authz_sql import case_read_filter
from infra.tables import (
    AUTHZ_TABLES,
    access_grant,
    app_user,
    break_glass_access,
    case_assignment,
    case_record,
    post,
)


POLICIES = Path(__file__).resolve().parents[1] / "policies"


@lru_cache(maxsize=1)
def capability_policy() -> CapabilityPolicy:
    return load_capabilities(latest_policy_path(POLICIES, "capabilities"))


@lru_cache(maxsize=1)
def classification_policy() -> ClassificationPolicy:
    return load_classification(latest_policy_path(POLICIES, "classification"))


async def load_subject(conn, user_id: str) -> Subject | None:
    """Resolve the seven dimensions from the database, server-side.

    Organization and jurisdiction come from the post held *now*, not from anything
    the caller supplied. A request header that looks like identity is never an input
    to this (threat EXT-02).
    """
    row = (
        await conn.execute(
            sa.select(
                app_user.c.id,
                app_user.c.post_id,
                app_user.c.clearance_level,
                app_user.c.clearance_valid_to,
                app_user.c.is_active,
                app_user.c.may_explore,
                post.c.organization_id,
                post.c.jurisdiction_id,
                post.c.is_administrative,
                post.c.is_reviewer,
                post.c.kind,
            )
            .select_from(app_user.join(post, post.c.id == app_user.c.post_id))
            .where(app_user.c.id == user_id)
        )
    ).one_or_none()
    if row is None:
        return None
    # An administrative or reviewing office is that, whatever kind the row carries: the
    # two flags predate `kind` and must not be widened by it.
    kind = "unit_admin" if row.is_administrative else "reviewer" if row.is_reviewer else row.kind
    held = capability_policy().for_kind(kind)
    # Posts whose capability covers the places beneath them: supervisors, counts, and the
    # auditor, whose logs cover its area (P8).
    # And an administrative post, whose area is what it administers (ADR 0049): read only
    # by ordin.admin and the administration queries, never by a case read, because no
    # case_read rule an administrative post satisfies names `case_beneath_jurisdiction`.
    reaches_beneath = (held.can & {"case.read.jurisdiction", "supervision.counts", "audit.read"}
                       or row.is_administrative)
    return Subject(
        user_id=str(row.id),
        post_id=str(row.post_id),
        organization_id=str(row.organization_id),
        jurisdiction_id=str(row.jurisdiction_id),
        clearance_level=row.clearance_level,
        clearance_valid_to=row.clearance_valid_to,
        is_active=row.is_active,
        may_explore=bool(row.may_explore),
        post_is_administrative=bool(row.is_administrative),
        post_is_reviewer=bool(row.is_reviewer),
        post_kind=kind,
        capabilities=held.can,
        max_level=held.max_level,
        jurisdiction_scope=(
            await jurisdiction_scope(conn, row.jurisdiction_id)
            if reaches_beneath
            else frozenset({str(row.jurisdiction_id)})
        ),
    )


async def jurisdiction_scope(conn, jurisdiction_id) -> frozenset[str]:
    """A jurisdiction and everything beneath it. UNION, not UNION ALL: a cycle in the
    parent links ends the walk instead of running for ever."""
    rows = await conn.execute(
        sa.text(
            "WITH RECURSIVE beneath AS ("
            "  SELECT id FROM jurisdiction WHERE id = :j"
            "  UNION SELECT c.id FROM jurisdiction c JOIN beneath b ON c.parent_id = b.id"
            ") SELECT id FROM beneath"
        ),
        {"j": jurisdiction_id},
    )
    return frozenset(str(r[0]) for r in rows)


def exploring(subject: Subject) -> Subject:
    """The administrator with every capability - development only (ADR 0037).

    Applied by `require_subject` when ORDIN_ADMIN_EXPLORE is set; the production guard
    refuses to start with it. Nothing else calls this, and it is inert for any other post and
    for an administrator whose account was not given it (ADR 0056).
    """
    if not (subject.post_is_administrative and subject.may_explore):
        return subject
    # Every capability but those the two-person rule guards (plan decision 5): disposal
    # stays a proposal on /admin/versions/{id}/dispose, explore mode or not.
    return replace(subject, exploring=True, capabilities=CAPABILITIES - EXPLORE_WITHHELD, max_level=MAX_LEVEL,
                   clearance_level=max(subject.clearance_level, CLEARANCE_SEALED))


async def load_case_facts(conn, subject: Subject, case_id: str, at: datetime) -> CaseFacts | None:
    """Everything the policy may see about one case, for this subject.

    Computed with the same definitions the SQL predicates use - `valid_to IS NULL`
    counts as in force, an expired or revoked grant does not, and a self-issued grant
    is identified by issuer equal to grantee.
    """
    case_row = (
        await conn.execute(
            sa.select(
                case_record.c.id,
                case_record.c.organization_id,
                case_record.c.jurisdiction_id,
                case_record.c.access_class,
            ).where(case_record.c.id == case_id)
        )
    ).one_or_none()
    if case_row is None:
        return None

    assignment_active = bool(
        (
            await conn.execute(
                sa.select(sa.literal(1)).where(
                    case_assignment.c.case_id == case_id,
                    case_assignment.c.user_id == subject.user_id,
                    case_assignment.c.post_id == subject.post_id,
                    case_assignment.c.scope == "station",
                    case_assignment.c.valid_from <= at,
                    sa.or_(
                        case_assignment.c.valid_to.is_(None),
                        case_assignment.c.valid_to > at,
                    ),
                )
            )
        ).first()
    )
    assist_active = bool(
        (
            await conn.execute(
                sa.select(sa.literal(1)).where(
                    case_assignment.c.case_id == case_id,
                    case_assignment.c.user_id == subject.user_id,
                    case_assignment.c.post_id == subject.post_id,
                    case_assignment.c.scope == "assist",
                    case_assignment.c.valid_from <= at,
                    case_assignment.c.valid_to > at,
                )
            )
        ).first()
    )

    # Break-glass (migration 0013). Same shape as the assignment check and for the
    # same reason: the SQL predicate and this one must answer identically, or the
    # agreement test is the only thing standing between a seal and a silent bypass.
    break_glass_active = bool(
        (
            await conn.execute(
                sa.select(sa.literal(1)).where(
                    break_glass_access.c.case_id == case_id,
                    break_glass_access.c.actor_id == subject.user_id,
                    break_glass_access.c.declared_at <= at,
                    break_glass_access.c.expires_at > at,
                )
            )
        ).first()
    )

    grants = (
        await conn.execute(
            sa.select(access_grant.c.granted_by, access_grant.c.grantee_id, access_grant.c.purpose,
                      access_grant.c.kind)
            .where(
                access_grant.c.case_id == case_id,
                access_grant.c.grantee_id == subject.user_id,
                access_grant.c.post_id == subject.post_id,
                access_grant.c.expires_at > at,
                access_grant.c.revoked_at.is_(None),
            )
        )
    ).all()

    # "Active" means at least one live grant exists. "Not self-issued" means at least
    # one live grant was issued by somebody else - holding a lawful grant and a
    # self-issued one must not deny the lawful one.
    usable = [g for g in grants if str(g.granted_by) != str(g.grantee_id)]

    return CaseFacts(
        case_id=str(case_row.id),
        organization_id=str(case_row.organization_id),
        jurisdiction_id=str(case_row.jurisdiction_id),
        is_sealed=case_row.access_class == "sealed",
        assignment_active=assignment_active,
        assist_active=assist_active,
        grant_active=bool(grants),
        grant_is_self_issued=bool(grants) and not usable,
        grant_purpose=usable[0].purpose if usable else None,
        prosecution_grant_active=any(g.kind == "prosecution" for g in usable),
        break_glass_active=break_glass_active,
    )


async def decide(
    conn, policy: Policy, subject: Subject, case_id: str, at: datetime
) -> Decision:
    """A point decision, carrying the policy and rule id that produced it."""
    facts = await load_case_facts(conn, subject, case_id, at)
    if facts is None:
        # A case that does not exist and a case you cannot see are indistinguishable
        # on purpose: the alternative is an existence oracle (threat INS-04).
        return Decision(
            effect=policy.rules[-1].effect,
            policy_id=policy.policy_id,
            policy_version=policy.version,
            rule_id="no-such-case",
            reason="not_found_or_not_permitted",
        )
    return policy.evaluate(subject, facts, at)


def authorized_cases(policy: Policy, subject: Subject, at: datetime) -> Select:
    """A SELECT over case_record with the policy already in its WHERE clause.

    Every set operation starts here. Building a query that touches case_record
    without going through this function is the bug invariant 1 exists to prevent -
    and because this returns a Select rather than a string to interpolate, the
    mistake looks like a mistake instead of like a working query.
    """
    return sa.select(case_record).where(
        case_read_filter(policy, subject, case_record, AUTHZ_TABLES, at)
    )


def authorized_case_ids(policy: Policy, subject: Subject, at: datetime) -> Select:
    return sa.select(case_record.c.id).where(
        case_read_filter(policy, subject, case_record, AUTHZ_TABLES, at)
    )


def original_case_ids(policy: Policy, subject: Subject, at: datetime) -> Select:
    """The cases whose ORIGINALS this subject receives - the only ones whose content may
    be searched or suggested from. The same policy, keeping only its original grounds."""
    return sa.select(case_record.c.id).where(
        case_read_filter(policy, subject, case_record, AUTHZ_TABLES, at, originals_only=True)
    )
