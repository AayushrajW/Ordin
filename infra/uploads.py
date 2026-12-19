"""Ending an upload that nobody finished (E1, ADR 0050). Run by the worker every tick."""
import logging
import time
import uuid

import sqlalchemy as sa

from domain.enums import AuditAction
from infra.audit_log import append_audit
from infra.vault import destroy_unshared

log = logging.getLogger("ordin.uploads")

# A staging directory no session of this database knows. Two databases can share one blob
# root (the test database and a developer's own), so it goes only once it is older than any
# session could be.
UNKNOWN_AFTER_SECONDS = 3 * 24 * 3600


async def close_session(conn, session_id, status: str, **columns) -> None:
    """End a session: its file's name is cleared and its chunk rows go with it."""
    extra = "".join(f", {name} = :{name}" for name in columns)
    await conn.execute(sa.text(
        f"UPDATE upload_session SET status = :status, filename = NULL, finished_at = clock_timestamp(){extra} "
        "WHERE id = :s"), {"s": session_id, "status": status, **columns})
    await conn.execute(sa.text("DELETE FROM upload_chunk WHERE session_id = :s"), {"s": session_id})


async def clean_up(engine, blobs, vault, *, actor_id: str) -> int:
    """Expire abandoned uploads and remove their chunks. Returns how many expired."""
    async with engine.begin() as conn:
        expired = (await conn.execute(sa.text(
            "SELECT id, case_id, content_sha256 FROM upload_session WHERE status = 'open' AND expires_at <= now() "
            "ORDER BY expires_at LIMIT 20 FOR UPDATE SKIP LOCKED"))).mappings().all()
        for row in expired:
            await close_session(conn, row["id"], "expired")
            await append_audit(conn, case_id=str(row["case_id"]), actor_id=actor_id,
                               action=AuditAction.UPLOAD_EXPIRED, object_type="upload_session",
                               object_id=str(row["id"]))
    for row in expired:
        if row["content_sha256"]:
            # Checked in full, and possibly moved into the vault, by a completion that never
            # committed. Nothing refers to it unless another version does.
            await destroy_unshared(engine, blobs, vault, sha256=None, vault_sha256=row["content_sha256"])
    await _sweep(engine, vault)
    if expired:
        log.info("uploads expired", extra={"count": len(expired)})
    return len(expired)


async def _sweep(engine, vault) -> None:
    """Chunks on disk whose session is over: left by an ending that died half-way."""
    found = vault.staged()
    if not found:
        return
    known: dict[str, str] = {}
    ids = []
    for name, _ in found:
        try:
            ids.append(uuid.UUID(name))
        except ValueError:
            continue
    async with engine.connect() as conn:
        for session_id, status in await conn.execute(
                sa.text("SELECT id, status FROM upload_session WHERE id = ANY(:ids)"), {"ids": ids}):
            known[str(session_id)] = status
    now = time.time()
    for session_id in map(str, ids):
        status = known.get(session_id)
        age = now - next(at for name, at in found if name == session_id)
        if status is None and age < UNKNOWN_AFTER_SECONDS:
            continue
        if status != "open":
            vault.discard(session_id)
