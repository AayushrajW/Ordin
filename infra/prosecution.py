"""The prosecution grant (slice 14 P7, ADR 0041).

When a case is moved to Chargesheet filed, the system issues a grant of kind `prosecution`
to each prosecutor post over the case's station that somebody holds - the post's
jurisdiction being the station or one of the places above it. It is still a grant:
case-scoped, purpose-limited, expiring, recorded, never self-issued (the officer who moved
the case is its issuer). Cross-organization access is never a role (CLAUDE.md).

`policies/case_read` turns the grant into originals, through the `prosecution-grant` rule;
the prosecutor post's level ceiling and L3 masking still apply per document. Closing the
case revokes it. Who counts as a prosecutor is `case.prosecute` in policies/capabilities.
"""
from __future__ import annotations

from datetime import datetime, timedelta

import sqlalchemy as sa

from domain.enums import AuditAction
from infra.audit_log import append_audit
from infra.authz import capability_policy
from infra.notices import notify

PURPOSE = "Prosecution after the chargesheet was filed"
# Long enough to outlast a trial; closing the case ends it sooner. Expiry is mandatory on
# every grant, so "until the case closes" is a revocation plus a backstop.
LASTS = timedelta(days=5 * 365)

# The station of the case and every place above it.
_ABOVE_THE_CASE = (
    "WITH RECURSIVE up(id, parent_id) AS ("
    "  SELECT j.id, j.parent_id FROM jurisdiction j JOIN case_record c ON c.jurisdiction_id = j.id "
    "  WHERE c.id = :c "
    "  UNION SELECT j.id, j.parent_id FROM jurisdiction j JOIN up ON j.id = up.parent_id) ")


async def posts_over_case(conn, case_id: str, *, kinds: list[str], organization_kind: str) -> list[dict]:
    """Posts of these kinds, in an organization of this kind, at the case's station or above."""
    rows = await conn.execute(sa.text(
        _ABOVE_THE_CASE +
        "SELECT p.id, p.title, o.name AS organization, j.name AS place FROM post p "
        "JOIN organization o ON o.id = p.organization_id JOIN jurisdiction j ON j.id = p.jurisdiction_id "
        "WHERE p.jurisdiction_id IN (SELECT id FROM up) AND p.kind = ANY(:k) AND o.kind = :ok "
        "ORDER BY j.name, p.title"),
        {"c": case_id, "k": kinds, "ok": organization_kind})
    return [{"post_id": str(r.id), "title": r.title, "organization": r.organization, "place": r.place}
            for r in rows]


async def open_to_prosecution(conn, *, case_id: str, by: str, at: datetime) -> int:
    """Issue the prosecution grant to every held prosecutor post over the case. Idempotent:
    a post whose holder already has a live one is skipped. Returns how many were issued."""
    posts = await posts_over_case(conn, case_id, kinds=capability_policy().kinds_with("case.prosecute"),
                                  organization_kind="prosecution")
    issued, told = 0, []
    for post in posts:
        holders = (await conn.execute(sa.text(
            "SELECT id FROM app_user WHERE post_id = :p AND is_active AND id <> :by"),
            {"p": post["post_id"], "by": by})).scalars().all()
        for holder in holders:
            grant = (await conn.execute(sa.text(
                "INSERT INTO access_grant (id, grantee_id, post_id, case_id, purpose, expires_at, granted_by, kind) "
                "SELECT gen_random_uuid(), :u, :p, :c, :why, :until, :by, 'prosecution' WHERE NOT EXISTS ("
                "  SELECT 1 FROM access_grant WHERE case_id = :c AND grantee_id = :u AND post_id = :p "
                "  AND kind = 'prosecution' AND revoked_at IS NULL AND expires_at > now()) RETURNING id"),
                {"u": holder, "p": post["post_id"], "c": case_id, "why": PURPOSE, "until": at + LASTS,
                 "by": by})).scalar_one_or_none()
            if grant is None:
                continue
            issued += 1
            await append_audit(conn, case_id=case_id, actor_id=by, action=AuditAction.GRANT_ISSUED,
                               object_type="access_grant", object_id=str(grant))
            told.append((post["post_id"], str(grant)))
    for post_id, grant in told:
        await notify(conn, kind="prosecution_opened", case_id=case_id, actor_id=by, object_id=grant,
                     post_ids=[post_id])
    if issued == 0 and not await _already_open(conn, case_id):
        # Nobody to give it to: the administrator is told, so the case does not wait unseen.
        await notify(conn, kind="prosecution_opened", case_id=case_id, actor_id=by, object_id=case_id,
                     post_ids=[])
    return issued


async def _already_open(conn, case_id: str) -> bool:
    return bool((await conn.execute(sa.text(
        "SELECT 1 FROM access_grant WHERE case_id = :c AND kind = 'prosecution' AND revoked_at IS NULL "
        "AND expires_at > now() LIMIT 1"), {"c": case_id})).first())


async def close_to_prosecution(conn, *, case_id: str, by: str) -> int:
    """Revoke the case's live prosecution grants. Returns how many."""
    ended = (await conn.execute(sa.text(
        "UPDATE access_grant SET revoked_at = now() WHERE case_id = :c AND kind = 'prosecution' "
        "AND revoked_at IS NULL AND expires_at > now() RETURNING id"), {"c": case_id})).scalars().all()
    for grant in ended:
        await append_audit(conn, case_id=case_id, actor_id=by, action=AuditAction.GRANT_REVOKED,
                           object_type="access_grant", object_id=str(grant))
    return len(ended)


async def sync_prosecution_for_post(conn, *, post_id: str, by: str) -> int:
    """Bring one prosecutor post's prosecution grants up to date, after someone is placed in
    it or leaves it. Returns how many grants were issued.

    - A holder who has left the post, or been deactivated, loses theirs.
    - Every active holder - a post may be shared - gets one for each filed or in-trial case
      at or beneath the post's jurisdiction, and for each case the post already holds one on
      (a case may have moved station since). This also reaches a case filed while nobody
      held the post, which would otherwise never be opened to it.
    """
    kinds = capability_policy().kinds_with("case.prosecute")
    post = (await conn.execute(sa.text(
        "SELECT p.jurisdiction_id FROM post p JOIN organization o ON o.id = p.organization_id "
        "WHERE p.id = :p AND p.kind = ANY(:k) AND o.kind = 'prosecution'"),
        {"p": post_id, "k": kinds})).scalar_one_or_none()
    left = (await conn.execute(sa.text(
        "UPDATE access_grant g SET revoked_at = now() FROM app_user u "
        "WHERE u.id = g.grantee_id AND g.post_id = :p AND g.kind = 'prosecution' "
        "  AND (u.post_id IS DISTINCT FROM g.post_id OR NOT u.is_active) "
        "  AND g.revoked_at IS NULL AND g.expires_at > now() RETURNING g.id, g.case_id"),
        {"p": post_id})).mappings().all()
    for row in left:
        await append_audit(conn, case_id=str(row["case_id"]), actor_id=by, action=AuditAction.GRANT_REVOKED,
                           object_type="access_grant", object_id=str(row["id"]))
    if post is None:
        return 0
    cases = (await conn.execute(sa.text(
        "WITH RECURSIVE down(id) AS (SELECT CAST(:j AS uuid) UNION "
        "  SELECT j.id FROM jurisdiction j JOIN down ON j.parent_id = down.id) "
        "SELECT c.id FROM case_record c WHERE c.state IN ('filed', 'in_trial') AND c.jurisdiction_id IN "
        "  (SELECT id FROM down) "
        "UNION SELECT g.case_id FROM access_grant g JOIN case_record c ON c.id = g.case_id "
        "  WHERE g.post_id = :p AND g.kind = 'prosecution' AND c.state IN ('filed', 'in_trial') "
        "  AND g.expires_at > now() AND (g.revoked_at IS NULL OR g.id = ANY(CAST(:left AS uuid[])))"),
        {"j": post, "p": post_id, "left": [str(r["id"]) for r in left]})).scalars().all()
    holders = (await conn.execute(sa.text(
        "SELECT id FROM app_user WHERE post_id = :p AND is_active"), {"p": post_id})).scalars().all()
    issued = 0
    for case_id in cases:
        for holder in holders:
            if str(holder) == str(by):
                continue  # never self-issued
            grant = (await conn.execute(sa.text(
                "INSERT INTO access_grant (id, grantee_id, post_id, case_id, purpose, expires_at, granted_by, kind) "
                "SELECT gen_random_uuid(), :u, :p, :c, :why, now() + make_interval(days => :days), :by, 'prosecution' "
                "WHERE NOT EXISTS (SELECT 1 FROM access_grant WHERE case_id = :c AND grantee_id = :u AND post_id = :p "
                "  AND kind = 'prosecution' AND revoked_at IS NULL AND expires_at > now()) RETURNING id"),
                {"u": holder, "p": post_id, "c": case_id, "why": PURPOSE, "days": LASTS.days,
                 "by": by})).scalar_one_or_none()
            if grant is not None:
                issued += 1
                await append_audit(conn, case_id=str(case_id), actor_id=by, action=AuditAction.GRANT_ISSUED,
                                   object_type="access_grant", object_id=str(grant))
                await notify(conn, kind="prosecution_opened", case_id=str(case_id), actor_id=by,
                             object_id=str(grant), post_ids=[post_id])
    return issued


async def pass_on_prosecution(conn, *, post_id: str, to: str, by: str) -> int:
    """Kept for callers of the slice-14 name: the whole post is synchronised."""
    return await sync_prosecution_for_post(conn, post_id=post_id, by=by)
