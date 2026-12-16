"""The offence rules, asked against the database (slice 14 P8, ADR 0042).

Who is checked is the person *now* holding a post: the rank is read off their post at
the moment they would become an investigator of the case, not cached.
"""
from __future__ import annotations

from functools import lru_cache

import sqlalchemy as sa

from domain.offence_rules import OffenceRule, OffenceRules, load_offence_rules
from domain.policy import latest_policy_path
from infra.authz import POLICIES


@lru_cache(maxsize=1)
def offence_rules() -> OffenceRules:
    return load_offence_rules(latest_policy_path(POLICIES, "offence_rules"))


async def post_rank(conn, user_id: str) -> int | None:
    return (await conn.execute(sa.text(
        "SELECT p.rank FROM app_user u JOIN post p ON p.id = u.post_id WHERE u.id = CAST(:u AS uuid)"),
        {"u": str(user_id)})).scalar_one_or_none()


async def investigator_refusal(conn, *, case_id: str, user_id: str) -> OffenceRule | None:
    """The rule this case imposes that this person's post does not meet, if any."""
    # FOR SHARE: a concurrent tagging (which takes FOR UPDATE) waits for this designation
    # to commit, or this waits for the tag - never both unseen (P8 review).
    tags = (await conn.execute(sa.text(
        "SELECT offence_tags FROM case_record WHERE id = CAST(:c AS uuid) FOR SHARE"),
        {"c": str(case_id)})).scalar_one_or_none() or []
    if not tags:
        return None
    return offence_rules().refusal(tags, await post_rank(conn, user_id))


async def post_rank_would_breach(conn, *, post_id: str, rank: int | None) -> bool:
    """Would giving this post this rank leave it working a case whose rules it no longer
    meets? Asked before a post's rank is changed in place (P8)."""
    rows = (await conn.execute(sa.text(
        "SELECT DISTINCT c.offence_tags FROM case_assignment a JOIN case_record c ON c.id = a.case_id "
        "WHERE a.post_id = CAST(:p AS uuid) AND (a.valid_to IS NULL OR a.valid_to > now()) "
        "AND cardinality(c.offence_tags) > 0"), {"p": str(post_id)})).scalars().all()
    rules = offence_rules()
    return any(rules.refusal(tags, rank) is not None for tags in rows)


async def investigators_below(conn, *, case_id: str, tags: list[str]) -> list[str]:
    """Display names of people working this case - designated at the station or
    assisting - whose posts would not meet the rules these tags impose."""
    rows = (await conn.execute(sa.text(
        "SELECT DISTINCT u.display_name, p.rank FROM case_assignment a JOIN app_user u ON u.id = a.user_id "
        "JOIN post p ON p.id = a.post_id WHERE a.case_id = CAST(:c AS uuid) AND u.post_id = a.post_id "
        "AND u.is_active AND (a.valid_to IS NULL OR a.valid_to > now())"), {"c": str(case_id)})).all()
    rules = offence_rules()
    return sorted(name for name, rank in rows if rules.refusal(tags, rank) is not None)
