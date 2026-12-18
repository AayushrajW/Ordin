"""The order behind an administrative act, and the proposal that waits for a second
administrator (ADR 0049, migration 0030).

Ids, codes and the order reference only. The reference is the number of an office order
("CP/Estt/1234/2026"): this build does not know any department's numbering scheme, so it
checks only that one was given (3-80 characters, trimmed), and keeps it beside the act.
Nothing here writes a name or a sentence; the audit chain is not touched (invariant 4).
"""
import json
from datetime import timedelta

import sqlalchemy as sa

ORDER_KINDS = ("placement", "rank", "designation", "undesignation", "grant", "revocation",
               "disposal", "admin_placement", "admin_account")
# admin_account (migration 0031, policies/admin.v3): an act on an administrator's account.
PROPOSAL_KINDS = ("admin_placement", "disposal", "admin_account")
# How long a proposal waits for its second administrator.
PROPOSAL_LIFETIME = timedelta(days=7)
REFERENCE_MIN, REFERENCE_MAX = 3, 80


def clean_reference(value: str | None) -> str | None:
    """The reference, trimmed, or None if it is missing or the wrong length."""
    text = (value or "").strip()
    return text if REFERENCE_MIN <= len(text) <= REFERENCE_MAX else None


async def record_order(conn, *, kind: str, reference: str, object_type: str, object_id: str,
                       issued_by: str, jurisdiction_ids) -> str:
    """One row, in the caller's transaction: the act and its order succeed or fail together."""
    if kind not in ORDER_KINDS:
        raise ValueError(f"unknown order kind {kind!r}")
    return str((await conn.execute(sa.text(
        "INSERT INTO administrative_order (kind, reference, object_type, object_id, jurisdiction_ids, issued_by) "
        "VALUES (:k, :r, :t, :o, CAST(:j AS uuid[]), :by) RETURNING id"),
        {"k": kind, "r": reference, "t": object_type, "o": str(object_id),
         "j": sorted(str(j) for j in jurisdiction_ids), "by": issued_by})).scalar_one())


async def create_proposal(conn, *, kind: str, payload: dict, reference: str, proposed_by: str) -> str:
    """A pending proposal. `payload` holds ids and codes only - never a name or free text."""
    if kind not in PROPOSAL_KINDS:
        raise ValueError(f"unknown proposal kind {kind!r}")
    return str((await conn.execute(sa.text(
        "INSERT INTO administrative_proposal (kind, payload, order_reference, proposed_by, expires_at) "
        "VALUES (:k, CAST(:p AS jsonb), :r, :by, now() + make_interval(days => :days)) RETURNING id"),
        {"k": kind, "p": json.dumps(payload, sort_keys=True), "r": reference, "by": proposed_by,
         "days": PROPOSAL_LIFETIME.days})).scalar_one())


async def pending_proposal_for(conn, *, kind: str, key: str, value: str) -> str | None:
    """A live pending proposal of this kind about the same object, if there is one."""
    found = (await conn.execute(sa.text(
        "SELECT id FROM administrative_proposal WHERE kind = :k AND status = 'pending' "
        "AND expires_at > now() AND payload ->> :key = :v LIMIT 1"),
        {"k": kind, "key": key, "v": str(value)})).scalar_one_or_none()
    return str(found) if found else None
