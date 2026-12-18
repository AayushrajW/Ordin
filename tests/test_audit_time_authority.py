"""The database clock is the audit chain's only time authority (ADR 0048).

Rows used to take their time from whichever process wrote them, or from the caller,
so a process with a skewed clock could stamp a later row with an earlier time. Now the
time is read from Postgres under the chain lock, and never runs backwards along it.
"""
import inspect
from datetime import timedelta

import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from domain.audit import AuditPayload, compute_row_hash
from domain.enums import AuditAction
from infra.audit_log import append_audit

pytestmark = pytest.mark.requires_db


def test_no_caller_can_choose_an_audit_rows_time():
    assert "at" not in inspect.signature(append_audit).parameters


async def _append(engine, n: int = 1) -> list[dict]:
    rows = []
    async with engine.connect() as conn:
        for _ in range(n):
            await append_audit(conn, case_id="-", actor_id="00000000-0000-0000-0000-000000000001",
                               action=AuditAction.CASE_CREATED, object_type="test", object_id="t")
        await conn.commit()
        rows = (await conn.execute(sa.text(
            f"SELECT seq, utc_ts, clock_timestamp() AS db_now FROM audit_event ORDER BY seq DESC LIMIT {n}"
        ))).mappings().all()
    return [dict(r) for r in reversed(rows)]


async def test_a_row_is_stamped_by_the_database_clock_in_chain_order(live_settings):
    import seed as seed_module

    await seed_module.seed()
    engine = create_async_engine(live_settings.app_dsn)
    try:
        rows = await _append(engine, 3)
    finally:
        await engine.dispose()
    times = [r["utc_ts"] for r in rows]
    assert times == sorted(times), "chain order and time order disagree"
    assert abs(rows[-1]["db_now"] - times[-1]) < timedelta(seconds=5), "not the database's clock"


async def test_a_clock_that_steps_back_never_stamps_a_row_before_its_predecessor(live_settings):
    """A head stamped in the future (a clock that has since stepped back) bounds the next row."""
    import seed as seed_module

    await seed_module.seed()
    owner = create_async_engine(live_settings.owner_dsn)
    app = create_async_engine(live_settings.app_dsn)
    try:
        async with owner.begin() as conn:
            prev = (await conn.execute(sa.text(
                "SELECT row_hash FROM audit_event ORDER BY seq DESC LIMIT 1"))).scalar_one_or_none()
            future = (await conn.execute(sa.text("SELECT clock_timestamp() + interval '1 day'"))).scalar_one()
            from domain.audit import GENESIS_HASH

            payload = AuditPayload(case_id="-", actor_id="00000000-0000-0000-0000-000000000001",
                                   action=AuditAction.CASE_CREATED, object_type="test", object_id="ahead",
                                   utc_ts=future.isoformat())
            await conn.execute(sa.text(
                "INSERT INTO audit_event (case_id, actor_id, action, object_type, object_id, utc_ts, "
                "prev_row_hash, row_hash) VALUES ('-', :a, 'case_created', 'test', 'ahead', :ts, :p, :h)"),
                {"a": payload.actor_id, "ts": future, "p": prev or GENESIS_HASH,
                 "h": compute_row_hash(prev or GENESIS_HASH, payload)})
        rows = await _append(app, 1)
    finally:
        await owner.dispose()
        await app.dispose()
    assert rows[0]["utc_ts"] >= future
