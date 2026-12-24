"""E4 rows 5 and 8, closed (ADR 0060): a digest edit and a lost anchor read MISMATCH, and the
application's own database role cannot make either change.

The owner role is a superuser and can switch the guard off. These tests use that to build
the tampered state E4 built, and they say so: the claim is about what the application's role
can do, and about what verification reports once the damage is done.
"""
import pytest
from sqlalchemy.exc import DBAPIError

from tests.test_resumable_uploads import PDF, answer, sha, world  # noqa: F401 - the fixture

pytestmark = pytest.mark.requires_db


async def filed_and_anchored(world) -> str:
    version = (await world.file(PDF))["version_id"]
    await world.work()
    assert (await world.get(f"/versions/{version}/integrity")).json()["state"] == "VERIFIED"
    return version


async def refused(world, statement: str) -> None:
    with pytest.raises(DBAPIError):
        await world.sql(statement)


async def test_a_version_records_both_of_its_anchor_rows(world):
    version = await filed_and_anchored(world)
    row = (await world.sql(
        "SELECT v.anchored_seq, v.original_anchored_seq, "
        " (SELECT seq FROM anchor_record a WHERE a.version_id = v.id AND a.action = 'anchor') AS a, "
        " (SELECT seq FROM anchor_record a WHERE a.version_id = v.id AND a.action = 'anchor_original') AS o "
        "FROM document_version v WHERE v.id = :v", v=version))[0]
    assert row["anchored_seq"] == row["a"] and row["original_anchored_seq"] == row["o"]


async def test_the_applications_role_cannot_rewrite_a_version(world):
    version = await filed_and_anchored(world)
    for statement in (
        f"UPDATE document_version SET sha256 = '{'b' * 64}' WHERE id = '{version}'",
        f"UPDATE document_version SET vault_sha256 = '{'b' * 64}' WHERE id = '{version}'",
        f"UPDATE document_version SET working_copy = 'pending' WHERE id = '{version}'",
        f"UPDATE document_version SET anchored_seq = anchored_seq + 1000 WHERE id = '{version}'",
        f"UPDATE document_version SET anchored_seq = NULL WHERE id = '{version}'",
        f"DELETE FROM document_version WHERE id = '{version}'",
    ):
        await refused(world, statement)
    assert (await world.get(f"/versions/{version}/integrity")).json()["state"] == "VERIFIED"


async def test_a_digest_edited_on_the_row_reads_mismatch_not_unavailable(world):
    """E4 row 5. Built by the owner with the guard off, since the application can no longer."""
    version = await filed_and_anchored(world)
    await world.as_owner(f"UPDATE document_version SET sha256 = '{'b' * 64}' WHERE id = '{version}'", guard=False)
    assert (await world.get(f"/versions/{version}/integrity")).json()["state"] == "MISMATCH"


async def test_deleting_the_newest_anchors_reads_mismatch_not_pending(world):
    """E4 row 8: the newest anchor is the original's, so it goes first; then the working copy's."""
    version = await filed_and_anchored(world)
    url = f"/versions/{version}"
    await world.as_owner("DELETE FROM anchor_record WHERE seq = (SELECT max(seq) FROM anchor_record)")
    assert (await world.get(f"{url}/integrity")).json()["state"] == "MISMATCH"
    assert answer(await world.get(f"{url}/original"))[0] == 409
    await world.as_owner("DELETE FROM anchor_record WHERE seq = (SELECT max(seq) FROM anchor_record)")
    verdict = (await world.get(f"{url}/integrity")).json()
    assert verdict["state"] == "MISMATCH" and "missing" in verdict["detail"]


async def test_a_redacted_copys_lost_anchor_is_a_mismatch_too(world):
    """Derivatives are anchored by the redaction service, outside the pipeline."""
    version = await filed_and_anchored(world)
    made = await world.client.post(f"/versions/{version}/redact", json={})
    assert made.status_code == 201, made.text
    copy = made.json()["version_id"]
    assert (await world.sql("SELECT anchored_seq FROM document_version WHERE id = :v", v=copy))[0]["anchored_seq"]
    await world.as_owner(f"DELETE FROM anchor_record WHERE version_id = '{copy}'")
    assert (await world.get(f"/versions/{copy}/integrity")).json()["state"] == "MISMATCH"

