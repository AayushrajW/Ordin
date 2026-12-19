"""Where a seized object is: its room, rack and shelf (phase E2).

Read from the register's own entries, so it can be wrong only where somebody wrote it wrong,
and it is never assumed: an item that came back from the laboratory is not on its old shelf
until someone says so.
"""
import pytest
import sqlalchemy as sa

from domain.custody import CustodyState, MovementRefused, Place, next_state, place_of
from tests.test_custody import move, seize
from tests.test_postings import world  # noqa: F401 - the fixture

db = pytest.mark.requires_db
A, B = Place("Strong room", "R2", "S4"), Place("Strong room", "R3")
RECEIVE = {"kind": "received", "register_no": "M-9/2026", "seal_intact": True}


def test_the_place_is_the_last_one_written_since_the_item_came_in():
    assert place_of([]) is None
    assert place_of([("received", A)]) == A
    assert place_of([("received", None), ("placed", A), ("placed", B)]) == B
    # Out, it is on no shelf. Back, nobody has said where, so nothing is claimed.
    assert place_of([("received", A), ("sent_out", None)]) is None
    assert place_of([("received", A), ("sent_out", None), ("returned", None)]) is None
    assert place_of([("received", A), ("sent_out", None), ("returned", B)]) == B
    assert place_of([("received", A), ("released", None)]) is None


def test_only_what_is_in_the_malkhana_can_be_placed():
    assert next_state(CustodyState.IN_CUSTODY, "placed") is CustodyState.IN_CUSTODY
    for state in (CustodyState.AWAITING, CustodyState.OUT, CustodyState.RELEASED, CustodyState.DESTROYED):
        with pytest.raises(MovementRefused):
            next_state(state, "placed")


async def on_case(w, item, who="io"):
    rows = (await (await w.as_(who)).get(f"/cases/{w.ids['case']}/custody")).json()
    return next(i for i in rows if i["item_id"] == item)


@db
async def test_an_item_is_shelved_moved_and_every_shelf_stays_on_the_register(world):  # noqa: F811
    w = world
    item = (await seize(w)).json()["item_id"]
    assert (await move(w, item, **RECEIVE, room="Strong room", rack="R2", shelf="S4")).status_code == 201
    assert (await on_case(w, item))["place"] == {"room": "Strong room", "rack": "R2", "shelf": "S4"}
    moved = await move(w, item, kind="placed", room="Strong room", rack="R3")
    assert moved.status_code == 201 and moved.json()["state"] == "in_custody", moved.text
    seen = await on_case(w, item)
    assert seen["place"] == {"room": "Strong room", "rack": "R3", "shelf": None}
    assert [m["place"] and m["place"]["rack"] for m in seen["movements"]] == ["R2", "R3"]
    kept = (await (await w.as_("malkhana")).get("/malkhana")).json()["items"]
    assert next(i for i in kept if i["item_id"] == item)["place"]["rack"] == "R3"


@db
async def test_an_item_back_from_outside_has_no_place_until_someone_gives_it_one(world):  # noqa: F811
    w = world
    item = (await seize(w)).json()["item_id"]
    await move(w, item, **RECEIVE, room="Strong room", rack="R2")
    await move(w, item, kind="sent_out", party="Regional FSL, Kalina")
    assert (await on_case(w, item))["place"] is None
    await move(w, item, kind="returned", seal_intact=True)
    assert (await on_case(w, item))["place"] is None


@db
@pytest.mark.parametrize("body", [
    {"kind": "placed"}, {"kind": "placed", "rack": "R1"}, {"kind": "placed", "room": "  "},
    {"kind": "sent_out", "party": "Regional FSL", "room": "Strong room"},
    {"kind": "placed", "room": "x" * 41}, {"kind": "placed", "room": "Strong room", "shelf": "S1"},
])
async def test_a_place_is_whole_and_only_given_to_what_is_being_shelved(world, body):  # noqa: F811
    w = world
    item = (await seize(w)).json()["item_id"]
    await move(w, item, **RECEIVE)
    assert (await move(w, item, **body)).status_code == 422, body


@db
async def test_only_the_malkhana_places_and_only_its_own(world):  # noqa: F811
    w = world
    item = (await seize(w)).json()["item_id"]
    await move(w, item, **RECEIVE)
    assert (await move(w, item, who="io", kind="placed", room="Strong room")).status_code == 403


@db
async def test_nobody_outside_the_police_learns_which_shelf(world, live_settings):  # noqa: F811
    """The laboratory is told what it was sent, and a prosecutor what was seized. Where the
    evidence sits inside a police station is neither's to know."""
    from sqlalchemy.ext.asyncio import create_async_engine

    from api.custody import _items

    w = world
    item = (await seize(w)).json()["item_id"]
    await move(w, item, **RECEIVE, room="Strong room", rack="R2")
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.connect() as conn:
        own = (await conn.execute(sa.text("SELECT organization_id FROM case_record WHERE id = :c"),
                                  {"c": w.ids["case"]})).scalar_one()
        for reader, expected in ((own, "Strong room"), ("00000000-0000-0000-0000-000000000009", None)):
            [got] = await _items(conn, "i.id = CAST(:i AS uuid)", {"i": item}, reader_organization=str(reader))
            assert (got["place"] or {}).get("room") == expected
            assert (got["movements"][0]["place"] or {}).get("room") == expected
    await owner.dispose()


@db
async def test_the_register_cannot_be_rewritten(world):  # noqa: F811
    w = world
    item = (await seize(w)).json()["item_id"]
    await move(w, item, **RECEIVE, room="Strong room")
    async with w.engine.connect() as conn:
        with pytest.raises(Exception):
            await conn.execute(sa.text("UPDATE custody_movement SET room = 'elsewhere'"))
