"""Slice 15: work across stations.

Acceptance, from the builder's request of 2026-12-16 and their two decisions:

  - a case moves to another station only when that station's SHO accepts; until then it
    stays, and either side can stop it;
  - once moved, the new station reads and works it and the old one does not;
  - an SHO or investigating officer brings in an officer of another station to work a
    case (assist: originals, purpose, at most 90 days), and they or a supervisor give
    anyone in the police a read-only view (redacted, at most 30 days);
  - another organization is still reached only through an administrator's grant.
"""
import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from tests.test_postings import world  # noqa: F401 - the fixture

db = pytest.mark.requires_db
REASON = "The accused lives in that station's area and the witnesses are there"


async def ask(world, who="sho", case="case", to="south"):  # noqa: F811
    client = await world.as_(who)
    async with world.engine.connect() as conn:
        station = (await conn.execute(sa.text("SELECT jurisdiction_id FROM app_user u JOIN post p ON p.id = u.post_id "
                                              "WHERE u.id = :u"), {"u": world.ids[f"{to}_sho"]})).scalar_one()
    return await client.post(f"/cases/{world.ids[case]}/transfer",
                             json={"to_jurisdiction_id": str(station), "reason": REASON})


@db
async def test_a_case_moves_only_when_the_other_station_accepts(world):  # noqa: F811
    asked = await ask(world)
    assert asked.status_code == 201, asked.text
    transfer = asked.json()["transfer_id"]
    assert asked.json()["told"] == 1
    # Nothing has moved yet.
    assert "MUM-COL/2026/0001" not in await world.references("south_sho")
    assert "MUM-COL/2026/0001" in await world.references("io")

    client = await world.as_("south_sho")
    incoming = (await client.get("/transfers/incoming")).json()
    assert [(t["reference"], t["reason"]) for t in incoming] == [("MUM-COL/2026/0001", REASON)]
    assert (await client.get("/notices")).json()[0]["kind"] == "transfer_requested"
    accepted = await client.post(f"/transfers/{transfer}/accept")
    assert accepted.status_code == 200, accepted.text

    assert "MUM-COL/2026/0001" in await world.references("south_sho")
    assert "MUM-COL/2026/0001" not in await world.references("sho"), "the old station kept it"
    assert "MUM-COL/2026/0001" not in await world.references("io"), "the old designation still opened it"
    assert (await (await world.as_("sho")).get("/notices")).json()[0]["kind"] == "transfer_accepted"
    async with world.engine.connect() as conn:
        live = (await conn.execute(sa.text(
            "SELECT count(*) FROM case_assignment WHERE case_id = :c AND (valid_to IS NULL OR valid_to > now())"),
            {"c": world.ids["case"]})).scalar_one()
        assert live == 0
        assert (await conn.execute(sa.text(
            "SELECT count(*) FROM audit_event WHERE action = 'case_transferred' AND case_id = :c"),
            {"c": world.ids["case"]})).scalar_one() == 1


@db
async def test_a_request_can_be_declined_or_cancelled_and_nothing_moves(world):  # noqa: F811
    first = (await ask(world)).json()["transfer_id"]
    assert (await ask(world)).json()["detail"] == "transfer_pending", "two requests at once"
    declined = await (await world.as_("south_sho")).post(f"/transfers/{first}/decline", json={"remark": "Not ours"})
    assert declined.status_code == 200
    assert (await (await world.as_("south_sho")).post(f"/transfers/{first}/accept")).json()["detail"] == "transfer_declined"
    second = (await ask(world)).json()["transfer_id"]
    assert (await (await world.as_("sho")).post(f"/transfers/{second}/cancel")).status_code == 200
    assert (await (await world.as_("south_sho")).get("/transfers/incoming")).json() == []
    assert "MUM-COL/2026/0001" not in await world.references("south_sho")


@db
async def test_only_the_stations_shos_send_and_receive(world):  # noqa: F811
    assert (await ask(world, who="io")).json()["detail"] == "post_may_not:case.transfer"
    assert (await ask(world, who="south_sho")).status_code == 404, "a stranger sent another station's case"
    transfer = (await ask(world)).json()["transfer_id"]
    for who in ("sho", "io", "south_io", "sdpo", "dig", "admin"):
        refused = await (await world.as_(who)).post(f"/transfers/{transfer}/accept")
        assert refused.status_code in (403, 404), who
    assert (await (await world.as_("io")).get("/transfers/incoming")).status_code == 403


@db
async def test_an_officer_of_another_station_is_brought_in_to_work_it(world):  # noqa: F811
    client = await world.as_("io")
    case = world.ids["case"]
    candidates = (await client.get(f"/cases/{case}/access/candidates", params={"mode": "assist"})).json()
    assert world.ids["south_io"] in {c["user_id"] for c in candidates}
    assert world.ids["spare"] not in {c["user_id"] for c in candidates}, "a colleague of the same station"
    given = await client.post(f"/cases/{case}/access", json={
        "user_id": world.ids["south_io"], "mode": "assist", "purpose": "Tracing the accused in Cuffe Parade", "days": 14})
    assert given.status_code == 201, given.text
    assert "MUM-COL/2026/0001" in await world.references("south_io")
    helper = await world.as_("south_io")
    summary = (await helper.get(f"/cases/{case}/summary")).json()
    assert (summary["rule"], summary["disclosure"]) == ("assisting-officer", "original")
    assert (await helper.get("/notices")).json()[0]["kind"] == "access_given"
    # Ended early: gone at the next request.
    client = await world.as_("io")
    assert (await client.delete(f"/cases/{case}/access/assist/{given.json()['id']}")).status_code == 200
    assert "MUM-COL/2026/0001" not in await world.references("south_io")


@db
async def test_a_read_only_view_goes_to_a_senior_officer_as_redacted_copies(world):  # noqa: F811
    client = await world.as_("sho")
    case = world.ids["case"]
    given = await client.post(f"/cases/{case}/access", json={
        "user_id": world.ids["dig"], "mode": "read", "purpose": "Range review of pending cases", "days": 7})
    assert given.status_code == 201, given.text
    summary = (await (await world.as_("dig")).get(f"/cases/{case}/summary")).json()
    assert (summary["route"], summary["disclosure"]) == ("grant", "redacted")
    too_long = await client.post(f"/cases/{case}/access", json={
        "user_id": world.ids["south_sho"], "mode": "read", "purpose": "Range review of pending cases", "days": 60})
    assert too_long.status_code == 422


@db
async def test_what_cannot_be_given(world):  # noqa: F811
    case = world.ids["case"]
    body = {"mode": "assist", "purpose": "Tracing the accused elsewhere", "days": 10}
    client = await world.as_("io")
    cases = (
        ({"user_id": world.ids["io"]}, "not_yourself"),
        ({"user_id": world.ids["spare"]}, "same_station"),
        ({"user_id": world.ids["grantee"]}, "other_organization"),
        ({"user_id": world.ids["dig"]}, "would_not_open"),  # a DIG's post is not designated on cases
        ({"user_id": world.ids["south_io"], "days": 91}, None),
    )
    for change, detail in cases:
        refused = await client.post(f"/cases/{case}/access", json={**body, **change})
        assert refused.status_code in (400, 422), (change, refused.text)
        if detail:
            assert refused.json()["detail"] == detail
    for who, mode in (("writer", "read"), ("sdpo", "assist"), ("south_sho", "read")):
        refused = await (await world.as_(who)).post(f"/cases/{case}/access", json={
            **body, "mode": mode, "user_id": world.ids["south_io"]})
        assert refused.status_code in (403, 404), who


@db
async def test_assistance_never_counts_as_the_stations_own_designation(world, live_settings):  # noqa: F811
    """Oversight's 'nobody is investigating' must not be silenced by outside help."""
    client = await world.as_("sho")
    await client.post(f"/cases/{world.ids['unassigned']}/access", json={
        "user_id": world.ids["south_io"], "mode": "assist", "purpose": "Help with house-to-house enquiries", "days": 5})
    overview = (await (await world.as_("admin")).get("/admin/oversight")).json()
    assert "MUM-COL/2026/0009" in {c["reference"] for c in overview["unassigned_cases"]}
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.connect() as conn:
        with pytest.raises(sa.exc.DBAPIError, match="ck_assist_bounded"):
            await conn.execute(sa.text(
                "INSERT INTO case_assignment (id, case_id, user_id, valid_from, scope) "
                "VALUES (gen_random_uuid(), :c, :u, now(), 'assist')"),
                {"c": world.ids["case"], "u": world.ids["south_io"]})
    await owner.dispose()


# --- found while exploring the Mumbai copy, 2026-12-16 -----------------------------------------


@db
async def test_an_assisting_officer_is_told_what_kind_of_access_they_hold(world):  # noqa: F811
    client = await world.as_("io")
    await client.post(f"/cases/{world.ids['case']}/access", json={
        "user_id": world.ids["south_io"], "mode": "assist", "purpose": "Tracing the accused across stations", "days": 14})
    helper = await world.as_("south_io")
    summary = (await helper.get(f"/cases/{world.ids['case']}/summary")).json()
    assert (summary["route"], summary["purpose"]) == ("assist", "Tracing the accused across stations")
    assert summary["grant_expires_at"] and summary["station"]
    notice = (await helper.get("/notices")).json()[0]
    assert (notice["reason"], bool(notice["until"])) == ("Tracing the accused across stations", True)


@db
async def test_an_officer_put_on_a_case_is_told(world):  # noqa: F811
    await (await world.as_("sho")).post(f"/cases/{world.ids['unassigned']}/officers", json={"user_id": world.ids["spare"]})
    notices = (await (await world.as_("spare")).get("/notices")).json()
    assert [n["kind"] for n in notices] == ["access_given"]


@db
async def test_answering_a_transfer_answers_its_alert(world):  # noqa: F811
    transfer = (await ask(world)).json()["transfer_id"]
    client = await world.as_("south_sho")
    assert (await client.get("/notices/count")).json() == {"unseen": 1}
    await client.post(f"/transfers/{transfer}/accept")
    assert (await client.get("/notices/count")).json() == {"unseen": 0}


@db
async def test_the_administrator_cannot_issue_a_grant_that_opens_nothing(world, live_settings):  # noqa: F811
    # An administrator over both stations, so every account below is in its area (ADR 0049).
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        root = (await conn.execute(sa.text("SELECT id FROM jurisdiction WHERE code = 'MUM-CP'"))).scalar_one()
        await conn.execute(sa.text("UPDATE jurisdiction SET parent_id = :r WHERE parent_id IS NULL AND id <> :r"),
                           {"r": root})
        await conn.execute(sa.text("UPDATE post SET jurisdiction_id = :r WHERE id = :p"),
                           {"r": root, "p": world.ids["admin_post"]})
    await owner.dispose()
    client = await world.as_("admin")
    for who in ("admin", "sho"):  # an administrator holds no grant; the SHO reads the case already
        refused = await client.post("/admin/grants", json={
            "order_reference": "TEST/ORD/1",
            "grantee_id": world.ids[who], "case_id": world.ids["case"], "purpose": "review", "days": 5})
        # Never to the administrator itself (policy rule `self-administration`, ADR 0049).
        assert (refused.status_code, refused.json()["detail"]) in (
            (400, "grant_would_not_open"), (403, "self_administration")), who
    accounts = {a["user_id"]: a for a in (await client.get("/admin/users")).json()}
    assert accounts[world.ids["io"]]["may_be_designated"] and not accounts[world.ids["dig"]]["may_be_designated"]
    assert accounts[world.ids["grantee"]]["may_hold_grant"] and not accounts[world.ids["admin"]]["may_hold_grant"]
