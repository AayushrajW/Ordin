"""Slice 14, P6: the Malkhana custody register.

Acceptance, from docs/slices/14-postings-roles-and-classification.md:

  physical items, seals, movements (in, out to FSL, out to court, returned); the Malkhana
  in-charge writes custody entries and reads no case content - **the in-charge sees item
  and movement metadata only**.

And from the register's nature: a movement is never changed or removed, an item's state
is read from its movements, and an impossible movement (returning what never went out)
is refused.
"""
from datetime import date

import pytest
import sqlalchemy as sa

from domain.custody import CustodyState, MovementRefused, next_state, state_of
from tests.test_postings import world  # noqa: F401 - the fixture

db = pytest.mark.requires_db
KNIFE = {"description": "Kitchen knife, black handle, 22 cm", "quantity": "1", "seal_no": "S-COL-0042",
         "seized_on": date(2026, 12, 10).isoformat()}


# --- the rules, with no database ------------------------------------------------------


def test_an_item_moves_only_the_ways_the_register_allows():
    assert state_of([]) is CustodyState.AWAITING
    assert state_of(["received", "sent_out", "returned"]) is CustodyState.IN_CUSTODY
    assert state_of(["received", "sent_out"]) is CustodyState.OUT
    assert state_of(["received", "destroyed"]) is CustodyState.DESTROYED
    for state, kind in ((CustodyState.AWAITING, "sent_out"), (CustodyState.IN_CUSTODY, "returned"),
                        (CustodyState.OUT, "destroyed"), (CustodyState.RELEASED, "received"),
                        (CustodyState.DESTROYED, "returned")):
        with pytest.raises(MovementRefused):
            next_state(state, kind)


# --- the register --------------------------------------------------------------------


async def seize(world, who="io", case="case", **over):  # noqa: F811
    client = await world.as_(who)
    return await client.post(f"/cases/{world.ids[case]}/custody", json={**KNIFE, **over})


async def move(world, item, who="malkhana", **body):  # noqa: F811
    client = await world.as_(who)
    return await client.post(f"/custody/{item}/movements", json=body)


@db
async def test_an_item_is_seized_received_sent_out_and_returned(world):  # noqa: F811
    seized = await seize(world)
    assert seized.status_code == 201, seized.text
    item = seized.json()["item_id"]
    assert seized.json()["state"] == "awaiting"
    # The station's in-charge is told something is coming.
    assert (await (await world.as_("malkhana")).get("/notices")).json()[0]["kind"] == "custody_awaited"

    received = await move(world, item, kind="received", register_no="M-117/2026", seal_intact=True)
    assert received.status_code == 201, received.text
    assert received.json()["state"] == "in_custody"
    out = await move(world, item, kind="sent_out", party="Regional FSL, Kalina", reference="FSL/2026/881")
    assert out.json()["state"] == "out"
    back = await move(world, item, kind="returned", party="Regional FSL, Kalina", seal_intact=False,
                      remark="Returned with the laboratory's seal over the original")
    assert back.json()["state"] == "in_custody"

    # The case's officers read the whole chain on the case.
    listed = (await (await world.as_("io")).get(f"/cases/{world.ids['case']}/custody")).json()
    assert [(i["register_no"], i["state"]) for i in listed] == [("M-117/2026", "in_custody")]
    assert [m["kind"] for m in listed[0]["movements"]] == ["received", "sent_out", "returned"]
    assert listed[0]["movements"][2]["seal_intact"] is False
    async with world.engine.connect() as conn:
        assert (await conn.execute(sa.text(
            "SELECT count(*) FROM audit_event WHERE action = 'custody_recorded' AND case_id = :c"),
            {"c": world.ids["case"]})).scalar_one() == 4


@db
async def test_the_in_charge_sees_item_and_movement_metadata_only(world):  # noqa: F811
    item = (await seize(world)).json()["item_id"]
    keeper = await world.as_("malkhana")
    register = (await keeper.get("/malkhana")).json()
    assert [r["item_id"] for r in register["items"]] == [item]
    row = register["items"][0]
    assert row["case_reference"] == "MUM-COL/2026/0001"
    # Nothing of the case beyond its number: no documents, no people, no state.
    assert set(row) <= {"item_id", "case_reference", "register_no", "description", "quantity", "seal_no",
                        "seized_on", "recorded_by", "recorded_at", "state", "movements", "place"}
    # And the case itself stays closed to the in-charge, on every path.
    assert "MUM-COL/2026/0001" not in await world.references("malkhana")
    assert (await keeper.get(f"/cases/{world.ids['case']}")).status_code == 404
    assert (await keeper.get(f"/cases/{world.ids['case']}/custody")).status_code == 404
    assert (await keeper.get(f"/cases/{world.ids['case']}/documents")).status_code == 404


@db
async def test_only_the_cases_officers_seize_and_only_its_stations_malkhana_keeps(world):  # noqa: F811
    assert (await seize(world, who="malkhana")).status_code == 404, "the in-charge opened a case"
    assert (await seize(world, who="sdpo")).json()["detail"] == "post_may_not:custody.seize"
    assert (await seize(world, who="south_io")).status_code == 404, "another station's officer seized"
    item = (await seize(world, who="writer")).json()["item_id"]

    # Only Colaba's Malkhana receives what Colaba seized - not its officers, not another station.
    assert (await move(world, item, who="io", kind="received", register_no="M-1", seal_intact=True)
            ).json()["detail"] == "post_may_not:custody.keep"
    assert (await move(world, item, who="south_sho", kind="received", register_no="M-1", seal_intact=True)
            ).json()["detail"] == "post_may_not:custody.keep"
    assert (await (await world.as_("south_sho")).get("/malkhana")).status_code == 403


@db
async def test_an_impossible_or_incomplete_movement_is_refused(world):  # noqa: F811
    item = (await seize(world)).json()["item_id"]
    refused = await move(world, item, kind="sent_out", party="Court")
    assert refused.status_code == 409 and refused.json()["detail"] == "sent_out_from_awaiting"
    assert (await move(world, item, kind="received", seal_intact=True)).status_code == 422, "no register number"
    assert (await move(world, item, kind="received", register_no="M-9", seal_intact=True)).status_code == 201
    assert (await move(world, item, kind="sent_out")).status_code == 422, "sent out to nobody"
    assert (await move(world, item, kind="destroyed")).status_code == 422, "destroyed on no order"
    assert (await move(world, item, kind="destroyed", reference="Order of the court, CC 12/2026")).status_code == 201
    assert (await move(world, item, kind="returned", party="x", seal_intact=True)).status_code == 409

    # Another item cannot take a register number already given.
    second = (await seize(world, description="Mobile phone, blue")).json()["item_id"]
    assert (await move(world, second, kind="received", register_no="M-9", seal_intact=True)
            ).json()["detail"] == "register_no_taken"


@db
async def test_recording_the_same_seizure_twice_records_one_object(world):  # noqa: F811
    """A double click, or a retried request, must not leave a phantom item the register
    can never remove (reliability invariant: a retry produces no second record)."""
    # Fresh each run: the audit chain is append-only and keeps every earlier run's rows.
    key = str(__import__("uuid").uuid4())
    first = await seize(world, item_id=key)
    again = await seize(world, item_id=key)
    assert first.status_code == again.status_code == 201
    assert first.json()["item_id"] == again.json()["item_id"] == key
    async with world.engine.connect() as conn:
        for sql in ("SELECT count(*) FROM custody_item WHERE id = :k",
                    "SELECT count(*) FROM audit_event WHERE action = 'custody_recorded' AND object_id = :k",
                    "SELECT count(*) FROM notice WHERE kind = 'custody_awaited' AND object_id = :k"):
            assert (await conn.execute(sa.text(sql), {"k": key})).scalar_one() == 1, sql
    # The key cannot be borrowed by another case.
    assert (await seize(world, case="south_case", who="south_io", item_id=key)).status_code in (404, 409)


@db
async def test_the_register_cannot_be_rewritten(world):  # noqa: F811
    item = (await seize(world)).json()["item_id"]
    await move(world, item, kind="received", register_no="M-5", seal_intact=True)
    async with world.engine.connect() as conn:
        for sql in ("UPDATE custody_movement SET kind = 'destroyed'", "DELETE FROM custody_movement",
                    "DELETE FROM custody_item", "UPDATE custody_item SET description = 'nothing'",
                    "UPDATE custody_item SET register_no = 'M-6'"):
            with pytest.raises(Exception):
                async with conn.begin():
                    await conn.execute(sa.text(sql))


@db
async def test_an_item_stays_with_its_malkhana_when_the_case_moves(world):  # noqa: F811
    item = (await seize(world)).json()["item_id"]
    async with world.engine.begin() as conn:
        south = (await conn.execute(sa.text("SELECT id FROM jurisdiction WHERE code = 'MUM-CFP'"))).scalar_one()
    sho = await world.as_("sho")
    transfer = (await sho.post(f"/cases/{world.ids['case']}/transfer", json={
        "to_jurisdiction_id": str(south), "reason": "The accused and all witnesses live there"})).json()["transfer_id"]
    assert (await (await world.as_("south_sho")).post(f"/transfers/{transfer}/accept")).status_code == 200
    register = (await (await world.as_("malkhana")).get("/malkhana")).json()
    assert [r["item_id"] for r in register["items"]] == [item], "the object left the shelf with the file"
