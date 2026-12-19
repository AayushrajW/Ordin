"""The law library through the API: signed in, the same for everyone, always dated."""
import pytest

from tests.test_postings import world  # noqa: F401 - the fixture

pytestmark = pytest.mark.requires_db


async def test_anyone_signed_in_reads_the_law_and_is_told_which_text_it_is(world):  # noqa: F811
    for who in ("io", "sho", "admin"):
        client = await world.as_(who)
        acts = (await client.get("/law")).json()
        assert [(a["code"], a["section_count"]) for a in acts][:3] == [("BNS", 358), ("BNSS", 531), ("BSA", 170)]
        section = (await client.get("/law/bns/103")).json()
        assert section["title"] == "Punishment for murder" and section["paragraphs"]
        assert section["act"]["includes_amendments"] is False and section["act"]["text_as_of"] == "2023-12-25"


async def test_contents_hold_every_section_once(world):  # noqa: F811
    body = (await (await world.as_("io")).get("/law/BSA")).json()
    assert [s["number"] for c in body["chapters"] for s in c["sections"]] == [str(n) for n in range(1, 171)]


async def test_what_does_not_exist_is_not_found(world):  # noqa: F811
    client = await world.as_("io")
    for path in ("/law/ipc", "/law/bns/359", "/law/bns/0", "/law/ipc/302", "/law/it/66Z", "/law/it/x"):
        assert (await client.get(path)).status_code == 404, path


async def test_search_over_the_api(world):  # noqa: F811
    client = await world.as_("io")
    assert (await client.get("/law/search", params={"q": "BNSS 173"})).json()[0]["number"] == "173"
    hits = (await client.get("/law/search", params={"q": "electronic", "code": "BSA"})).json()
    assert hits and {h["code"] for h in hits} == {"BSA"}


async def test_a_section_says_what_is_beside_it_and_whether_its_two_copies_agree(world):  # noqa: F811
    client = await world.as_("io")
    body = (await client.get("/law/it/66c")).json()
    assert (body["number"], body["previous"], body["next"]) == ("66C", "66B", "66D")
    assert body["pdf_match"] is True and body["act"]["includes_amendments"] is True and body["act"]["level"] == "central"
    assert (await client.get("/law/mml/39")).json()["pdf_match"] is False
    assert (await client.get("/law/it/66A")).json()["footnotes"]


async def test_signed_out_gets_nothing(world):  # noqa: F811
    client = await world.as_("io")
    await client.delete("/session")
    assert (await client.get("/law")).status_code == 401
