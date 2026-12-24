"""Disposal by two people (ADR 0060): the records officer proposes, the SHO of the case's own
station decides. E4 found that one records officer could destroy a document alone.

The SHO of another station, an SHO who only assists, an exploring administrator, the proposer,
and the same human behind a second account all fail to approve. A case that has moved since
takes its proposal nowhere. The order behind a disposal is recorded only when it happens.
"""
import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from infra.anchor import LocalAnchorStore
from infra.esign import SimulatedESignProvider
from infra.pipeline import Pipeline
from infra.system_actor import ensure_system_actor
from infra.textsource import EmbeddedTextLayer
from tests.test_postings import world  # noqa: F401 - the fixture
from worker.intake_queue import process_pending

db = pytest.mark.requires_db
ORDER = "CMM/Court/ORD/77/2026"


async def anchored(world, case: str = "case") -> str:  # noqa: F811
    """A version filed by the station's SHO and carried through the pipeline to its anchor."""
    filed = await world.upload("sho", case=case)
    assert filed.status_code in (201, 202), filed.text
    version = filed.json()["version_id"]
    app = world.client._transport.app
    pipeline = Pipeline(blobs=app.state.blobs, text_source=EmbeddedTextLayer(),
                        signer=SimulatedESignProvider("test"), anchors=LocalAnchorStore())
    async with world.engine.begin() as conn:
        actor = await ensure_system_actor(conn)
    for _ in range(10):
        async with world.engine.connect() as conn:
            done = await process_pending(conn, pipeline, actor_id=actor)
            await conn.commit()
        if not done:
            break
    return version


async def propose(world, version: str, **body):  # noqa: F811
    client = await world.as_("records")
    return await client.post(f"/versions/{version}/dispose",
                             json={"basis": "court_order", "order_reference": ORDER, **body})


async def state(world, version: str) -> str:  # noqa: F811
    async with world.engine.connect() as conn:
        return (await conn.execute(sa.text("SELECT lifecycle_state FROM document_version WHERE id = :v"),
                                   {"v": version})).scalar_one()


@db
async def test_a_records_officer_alone_destroys_nothing_and_the_sho_approves(world):  # noqa: F811
    version = await anchored(world)
    assert (await propose(world, version, order_reference="")).json()["detail"] == "order_reference_required"
    proposed = await propose(world, version)
    assert proposed.status_code == 202, proposed.text
    proposal = proposed.json()["proposal_id"]
    assert await state(world, version) == "active", "a proposal destroyed the document"
    assert (await propose(world, version)).json()["detail"] == "proposal_pending"

    own = await (await world.as_("records")).post(f"/disposals/{proposal}/approve")
    assert own.status_code == 403, own.text
    sho = await world.as_("sho")
    assert (await sho.get("/notices")).json()[0]["kind"] == "disposal_proposed"
    listed = (await sho.get("/disposals/pending")).json()
    assert [(p["proposal_id"], p["may_decide"]) for p in listed] == [(proposal, True)]
    assert (await (await world.as_("south_sho")).get("/disposals/pending")).json() == []
    assert [p["own"] for p in (await (await world.as_("records")).get("/disposals/pending")).json()] == [True]
    sho = await world.as_("sho")
    pending = (await sho.get(f"/versions/{version}/disposal-proposal")).json()
    assert pending["may_decide"] is True and pending["order_reference"] == ORDER
    approved = await sho.post(f"/disposals/{proposal}/approve")
    assert approved.status_code == 200, approved.text
    assert await state(world, version) == "disposed"
    assert (await sho.get(f"/versions/{version}/integrity")).json()["state"] == "DISPOSED_ANCHOR_ONLY"

    async with world.engine.connect() as conn:
        record = (await conn.execute(sa.text(
            "SELECT disposed_by, approved_by, proposal_id FROM disposition WHERE version_id = :v"),
            {"v": version})).mappings().one()
        orders = (await conn.execute(sa.text(
            "SELECT kind, reference FROM administrative_order WHERE object_id = :v"), {"v": version})).all()
    assert (str(record["disposed_by"]), str(record["approved_by"]), str(record["proposal_id"])) == (
        world.ids["records"], world.ids["sho"], proposal)
    assert orders == [("disposal", ORDER)]
    assert (await sho.post(f"/disposals/{proposal}/approve")).json()["detail"] == "proposal_not_pending"


@db
async def test_only_the_sho_of_the_cases_own_station_decides(world):  # noqa: F811
    version = await anchored(world)
    proposal = (await propose(world, version)).json()["proposal_id"]
    # Another station's SHO does not even reach the case.
    assert (await (await world.as_("south_sho")).post(f"/disposals/{proposal}/approve")).status_code == 404
    # Brought in to assist, they reach it with originals, and still may not decide.
    helping = await (await world.as_("sho")).post(f"/cases/{world.ids['case']}/access", json={
        "user_id": world.ids["south_sho"], "mode": "assist", "purpose": "Help with the property register", "days": 5})
    assert helping.status_code in (200, 201), helping.text
    refused = await (await world.as_("south_sho")).post(f"/disposals/{proposal}/approve")
    assert (refused.status_code, refused.json()["detail"]) == (403, "post_may_not:document.dispose.approve")
    # Nor does the investigating officer, or the SDPO above the station.
    for who in ("io", "sdpo"):
        assert (await (await world.as_(who)).post(f"/disposals/{proposal}/approve")).status_code == 403, who
    assert await state(world, version) == "active"


@db
async def test_declining_and_withdrawing_destroy_nothing(world):  # noqa: F811
    version = await anchored(world)
    first = (await propose(world, version)).json()["proposal_id"]
    assert (await (await world.as_("sho")).post(f"/disposals/{first}/withdraw")).json()["detail"] == "not_your_proposal"
    assert (await (await world.as_("records")).post(f"/disposals/{first}/withdraw")).status_code == 200
    second = (await propose(world, version)).json()["proposal_id"]
    assert (await (await world.as_("sho")).post(f"/disposals/{second}/decline")).status_code == 200
    assert (await (await world.as_("records")).get("/notices")).json()[0]["kind"] == "disposal_decided"
    assert await state(world, version) == "active"
    async with world.engine.connect() as conn:
        assert (await conn.execute(sa.text(
            "SELECT count(*) FROM administrative_order WHERE object_id = :v"), {"v": version})).scalar_one() == 0


@db
async def test_a_case_that_moved_takes_its_proposal_nowhere(world):  # noqa: F811
    version = await anchored(world)
    proposal = (await propose(world, version)).json()["proposal_id"]
    async with world.engine.connect() as conn:
        south = (await conn.execute(sa.text("SELECT jurisdiction_id FROM case_record WHERE id = :c"),
                                    {"c": world.ids["south_case"]})).scalar_one()
    asked = await (await world.as_("sho")).post(f"/cases/{world.ids['case']}/transfer", json={
        "to_jurisdiction_id": str(south), "reason": "The accused lives in that station's area and stays there"})
    assert asked.status_code == 201, asked.text
    accepted = await (await world.as_("south_sho")).post(f"/transfers/{asked.json()['transfer_id']}/accept")
    assert accepted.status_code == 200, accepted.text
    lapsed = await (await world.as_("south_sho")).post(f"/disposals/{proposal}/approve")
    assert (lapsed.status_code, lapsed.json()["detail"]) == (409, "proposal_lapsed")
    assert await state(world, version) == "active"


@db
async def test_an_expired_proposal_cannot_be_approved(world, live_settings):  # noqa: F811
    version = await anchored(world)
    proposal = (await propose(world, version)).json()["proposal_id"]
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        await conn.execute(sa.text("UPDATE disposal_proposal SET proposed_at = now() - interval '9 days', "
                                   "expires_at = now() - interval '2 days' WHERE id = :p"), {"p": proposal})
    await owner.dispose()
    expired = await (await world.as_("sho")).post(f"/disposals/{proposal}/approve")
    assert (expired.status_code, expired.json()["detail"]) == (409, "proposal_expired")
    assert (await propose(world, version)).status_code == 202, "an expired proposal blocked a new one"


@db
async def test_the_database_refuses_one_human_in_both_seats(world):  # noqa: F811
    """Behind the API's check: an administrator acting as two accounts is still one person."""
    version = await anchored(world)
    proposal = (await propose(world, version)).json()["proposal_id"]
    async with world.engine.connect() as conn:
        with pytest.raises(sa.exc.DBAPIError, match="ck_disposal_proposal_two_people"):
            await conn.execute(sa.text(
                "UPDATE disposal_proposal SET status = 'approved', decided_by = :sho, "
                "decided_by_actor = proposed_by_actor, decided_at = now() WHERE id = :p"),
                {"sho": world.ids["sho"], "p": proposal})
        await conn.rollback()
        with pytest.raises(sa.exc.DBAPIError):
            await conn.execute(sa.text("DELETE FROM disposition"))


@db
async def test_one_proposal_at_a_time_across_both_routes(world):  # noqa: F811
    version = await anchored(world)
    assert (await propose(world, version)).status_code == 202
    admin = await world.as_("admin")
    refused = await admin.post(f"/admin/versions/{version}/dispose",
                               json={"basis": "court_order", "order_reference": ORDER})
    assert refused.json()["detail"] == "proposal_pending", refused.text


@db
@pytest.mark.exploring
async def test_an_exploring_administrator_is_never_the_second_person(world):  # noqa: F811
    version = await anchored(world)
    proposal = (await propose(world, version)).json()["proposal_id"]
    refused = await (await world.as_("admin")).post(f"/disposals/{proposal}/approve")
    assert refused.status_code == 403, refused.text
    assert await state(world, version) == "active"
