"""Telling the right post that something happened (slice 14, P4-P5).

In-app only. A notice carries ids: who did what, on which case, and which record holds
the written reason. Whether its reader sees the case's reference or that reason is asked
of the read policy when they open it, not decided here.
"""
from __future__ import annotations

import sqlalchemy as sa

from domain.subject import Subject
from infra.authz import capability_policy


async def supervisors_of(conn, subject: Subject) -> list[str]:
    """The posts to tell: the nearest one above, of the first kind somebody holds.

    "Somebody" is an active person other than the actor. An office standing empty is
    passed over for the next one up rather than written to and never read.
    """
    for kind in capability_policy().for_kind(subject.post_kind).supervised_by:
        rows = (await conn.execute(sa.text(
            "WITH RECURSIVE up AS ("
            "  SELECT id, parent_id, 0 AS steps FROM jurisdiction WHERE id = CAST(:j AS uuid)"
            "  UNION ALL SELECT p.id, p.parent_id, up.steps + 1 FROM jurisdiction p "
            "    JOIN up ON p.id = up.parent_id WHERE up.steps < 8"
            ") SELECT p.id, up.steps FROM post p JOIN up ON up.id = p.jurisdiction_id "
            "WHERE p.organization_id = CAST(:o AS uuid) AND p.kind = :k "
            "  AND EXISTS (SELECT 1 FROM app_user u WHERE u.post_id = p.id AND u.is_active "
            "              AND u.id <> CAST(:me AS uuid)) ORDER BY up.steps"),
            {"j": subject.jurisdiction_id, "o": subject.organization_id, "k": kind,
             "me": subject.user_id})).all()
        if rows:
            return sorted({str(r[0]) for r in rows if r[1] == rows[0][1]})
    return []


async def notify(conn, *, kind: str, case_id: str, actor_id: str, object_id: str,
                 post_ids: list[str], user_id: str | None = None) -> int:
    """One notice per post; one addressed to nobody when there is no post to tell, which
    the administrator sees. Returns how many posts were told."""
    for post_id in post_ids or [None]:
        await conn.execute(sa.text(
            "INSERT INTO notice (id, kind, recipient_post_id, recipient_user_id, case_id, actor_id, object_id) "
            "VALUES (gen_random_uuid(), :k, :p, :u, :c, :a, :o)"),
            {"k": kind, "p": post_id, "u": user_id, "c": case_id, "a": actor_id, "o": object_id})
    return len(post_ids)
