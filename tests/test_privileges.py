"""The application's database permissions are data, and a start puts them back (ADR 0060).

A restored dump once left `ordin_app` able to rewrite the audit chain, the anchors and the
disposition. These tests keep `db/privileges.json` equal to what the migrations make, and show
that `apply` undoes a widened grant.
"""
import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from infra import privileges

pytestmark = pytest.mark.requires_db
APPEND_ONLY = ("audit_event", "anchor_record", "disposition", "administrative_order", "version_signature")


def test_the_append_only_tables_are_append_only_in_the_file():
    wanted = privileges.expected()
    for table in APPEND_ONLY:
        assert wanted[table]["grant"] == ["SELECT", "INSERT"] and not wanted[table]["columns"], table
    assert "DELETE" not in wanted["document_version"]["grant"]


async def test_the_file_is_what_the_migrations_make(live_settings):
    """If this fails after a migration changed a grant: regenerate the file from a database
    migrated from nothing (`python -m infra.privileges snapshot`) and read the difference."""
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.connect() as conn:
        assert await privileges.snapshot(conn) == privileges.expected()
    await owner.dispose()


async def test_apply_takes_back_what_a_restore_widened(live_settings):
    owner = create_async_engine(live_settings.owner_dsn)
    try:
        async with owner.begin() as conn:
            await conn.execute(sa.text("GRANT UPDATE, DELETE ON audit_event, anchor_record TO ordin_app"))
            await conn.execute(sa.text("GRANT UPDATE (vault_sha256) ON document_version TO ordin_app"))
        async with owner.begin() as conn:
            assert (await privileges.snapshot(conn))["audit_event"]["grant"] != ["SELECT", "INSERT"]
            assert await privileges.apply(conn) == []
        async with owner.connect() as conn:
            assert await privileges.snapshot(conn) == privileges.expected()
    finally:
        async with owner.begin() as conn:
            await privileges.apply(conn)
        await owner.dispose()
