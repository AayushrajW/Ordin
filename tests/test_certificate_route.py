"""The certificate draft over the API (E5): for readers of originals, from a verified original only."""
import pytest

from tests.test_resumable_uploads import PDF, answer, sha, world  # noqa: F401 - the fixture

pytestmark = pytest.mark.requires_db


async def test_a_verified_original_gets_a_draft_with_its_own_digest_and_the_drafting_is_recorded(world):
    filed = await world.file(PDF)
    url = f"/versions/{filed['version_id']}/certificate"
    assert answer(await world.get(url))[0] == 409  # not yet anchored
    await world.work()
    got = await world.get(url)
    assert got.status_code == 200, got.text
    body = got.json()
    assert body["signed"] is False and body["part"] == "A" and body["algorithm"] == "SHA-256"
    assert any(sha(PDF) in line for line in body["lines"]) and "SHA256: [X]" in body["lines"]
    assert [r["original_sha256"] for r in body["hash_report"]] == [sha(PDF)]
    actions = [r["action"] for r in await world.sql(
        "SELECT action FROM audit_event WHERE object_id = :v", v=filed["version_id"])]
    assert actions.count("certificate_drafted") == 1


async def test_no_draft_for_an_original_that_no_longer_matches(world):
    filed = await world.file(PDF)
    await world.work()
    chunk = world.home(sha(PDF)) / "00000000.chunk"
    chunk.write_bytes(chunk.read_bytes()[:-1] + b"x")
    assert answer(await world.get(f"/versions/{filed['version_id']}/certificate")) == (409, "cannot_certify:not_verified")


async def test_no_draft_without_the_original(world):
    filed = await world.file(PDF)
    await world.work()
    await world.as_owner("UPDATE document_version SET vault_sha256 = NULL, original_size = NULL, original_kind = NULL, "
                         "original_anchored_seq = NULL", guard=False)
    assert answer(await world.get(f"/versions/{filed['version_id']}/certificate")) == (409, "cannot_certify:original_not_held")


async def test_only_a_reader_of_originals_may_ask(world):
    filed = await world.file(level=3)
    await world.work()
    assert answer(await world.get(f"/versions/{filed['version_id']}/certificate")) == (403, "identity_masked")
    await world.sign_in("grantee")
    assert (await world.get(f"/versions/{filed['version_id']}/certificate")).status_code == 404
