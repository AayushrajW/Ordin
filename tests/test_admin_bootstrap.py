"""The deployment bootstrap: the api creates the first administrator at start, once.

A production deployment publishes no database port, so `tasks.py admin` on the host could
never reach it (found by deploying). `admin.py --if-absent` runs inside the api container
on every start: it creates the configured administrator only when none exists, and never
resets an existing one - a restart must not undo a password changed since.
"""
import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

pytestmark = pytest.mark.requires_db


async def _admins(live_settings) -> list[tuple]:
    engine = create_async_engine(live_settings.owner_dsn)
    try:
        async with engine.connect() as conn:
            return (await conn.execute(sa.text(
                "SELECT u.email, u.password_hash FROM app_user u JOIN post p ON p.id = u.post_id "
                "WHERE p.is_administrative ORDER BY u.email"))).all()
    finally:
        await engine.dispose()


async def test_it_creates_one_when_none_exists_and_then_leaves_it_alone(live_settings, monkeypatch):
    import asyncio

    import admin as admin_module
    import seed as seed_module

    await seed_module.seed()
    engine = create_async_engine(live_settings.owner_dsn)
    async with engine.begin() as conn:
        await conn.execute(sa.text(
            "DELETE FROM app_user WHERE post_id IN (SELECT id FROM post WHERE is_administrative)"))
    await engine.dispose()

    first = ["--if-absent", "--email", "boot.admin@specimen.invalid", "--password", "first strong password"]
    assert await asyncio.to_thread(admin_module.main, first) == 0
    created = await _admins(live_settings)
    assert [r[0] for r in created] == ["boot.admin@specimen.invalid"]

    again = ["--if-absent", "--email", "boot.admin@specimen.invalid", "--password", "a different password"]
    assert await asyncio.to_thread(admin_module.main, again) == 0
    assert await _admins(live_settings) == created, "a restart reset the administrator's password"


def test_with_nothing_configured_it_is_a_quiet_no_op():
    import admin as admin_module

    assert admin_module.main(["--if-absent", "--email", "", "--password", ""]) == 0
