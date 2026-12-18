"""Slice 14, P8: the IT Act rank rule, the auditor, the administrator's disposal, and
optional e-mail alerts. The builder's decisions of 2026-12-17 (ADR 0042):

  - an IT Act case is never investigated by an officer below Inspector - IT Act 2000
    s.78, as amended in 2008 - and one whose rank is not recorded is refused too;
  - the auditor reads the access logs for cases at or beneath their jurisdiction: who,
    what, when, which case number, which rule. Never a document or a typed reason;
  - the administrator may dispose of a version, choosing it by class, number and date,
    never by title or content;
  - alerts are e-mailed only when a mail server is configured, and say nothing of the case.
"""
import uuid
from datetime import datetime, timezone

import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from tests.test_postings import world  # noqa: F401 - the fixture

db = pytest.mark.requires_db


# --- the rule, with no database ----------------------------------------------------------


def test_the_it_act_rule_is_data_and_cites_its_source():
    from domain.capabilities import RANKS
    from domain.offence_rules import load_offence_rules
    from domain.policy import latest_policy_path

    rules = load_offence_rules(latest_policy_path("policies", "offence_rules"))
    rule = rules.for_tag("it_act")
    assert rule.min_rank == RANKS["inspector"]
    assert "Information Technology Act" in rule.source and "78" in rule.source
    assert rules.refusal(["it_act"], RANKS["sub_inspector"]) is not None
    assert rules.refusal(["it_act"], None) is not None, "an unrecorded rank was let through"
    assert rules.refusal(["it_act"], RANKS["inspector"]) is None
    assert rules.refusal(["pocso"], RANKS["constable"]) is None, "a tag with no rank rule refused"


# --- the IT Act rule in the running system -------------------------------------------------


@pytest.fixture
async def ranked(world, live_settings):  # noqa: F811
    """An Inspector at the station, and the seeded case tagged as an IT Act case with
    nobody below Inspector on it."""
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        police, north = (await conn.execute(sa.text(
            "SELECT organization_id, jurisdiction_id FROM case_record WHERE id = :c"),
            {"c": world.ids["case"]})).one()
        post = str((await conn.execute(sa.text(
            "INSERT INTO post (id, organization_id, jurisdiction_id, title, kind, rank) "
            "VALUES (gen_random_uuid(), :o, :j, 'Inspector', 'io', 5) RETURNING id"),
            {"o": police, "j": north})).scalar_one())
        world.ids["inspector"] = str((await conn.execute(sa.text(
            "INSERT INTO app_user (id, post_id, display_name, clearance_level, is_active) "
            "VALUES (gen_random_uuid(), :p, 'Test Inspector', 2, true) RETURNING id"), {"p": post})).scalar_one())
        it_case = str((await conn.execute(sa.text(
            "INSERT INTO case_record (id, reference, organization_id, jurisdiction_id, state, access_class, "
            "offence_tags) VALUES (gen_random_uuid(), 'MUM-COL/2026/0077', :o, :j, 'registered', 'normal', "
            "ARRAY['it_act']) RETURNING id"), {"o": police, "j": north})).scalar_one())
        world.ids["it_case"] = it_case
    await owner.dispose()
    return world


async def put_on(w, who, case="it_case"):
    sho = await w.as_("sho")
    return await sho.post(f"/cases/{w.ids[case]}/officers", json={"user_id": w.ids[who]})


@db
async def test_a_sub_inspector_cannot_be_put_on_an_it_act_case(ranked):
    w = ranked
    refused = await put_on(w, "io")
    assert refused.status_code == 409 and refused.json()["detail"] == "rank_below_required"
    # No rank recorded at all is refused the same way.
    assert (await put_on(w, "spare")).json()["detail"] == "rank_below_required"
    assert (await put_on(w, "inspector")).status_code == 201


@db
async def test_tagging_a_case_it_act_is_refused_while_a_sub_inspector_is_on_it(ranked):
    w = ranked
    sho = await w.as_("sho")
    refused = await sho.post(f"/cases/{w.ids['case']}/offence-tags", json={"offence_tags": ["it_act"]})
    assert refused.status_code == 409 and refused.json()["detail"] == "rank_below_required"
    assert (await sho.delete(f"/cases/{w.ids['case']}/officers/{w.ids['io']}")).status_code == 200
    tagged = await sho.post(f"/cases/{w.ids['case']}/offence-tags", json={"offence_tags": ["it_act"]})
    assert tagged.status_code == 200, tagged.text


@db
async def test_a_sub_inspector_cannot_register_an_it_act_case_an_inspector_can(ranked):
    w = ranked
    si = await w.as_("io")
    refused = await si.post("/cases", json={"reference": "MUM-COL/2026/0078", "offence_tags": ["it_act"]})
    assert refused.status_code == 409 and refused.json()["detail"] == "rank_below_required"
    made = await (await w.as_("inspector")).post("/cases", json={"reference": "MUM-COL/2026/0079",
                                                                 "offence_tags": ["it_act"]})
    assert made.status_code == 201 and made.json()["designated"] is True


@db
async def test_help_from_another_station_follows_the_same_rule(ranked):
    w = ranked
    sho = await w.as_("sho")
    given = await sho.post(f"/cases/{w.ids['it_case']}/access", json={
        "user_id": w.ids["south_io"], "mode": "assist", "purpose": "Tracing the mobile number in Cuffe Parade",
        "days": 10})
    assert given.status_code == 409 and given.json()["detail"] == "rank_below_required"


@db
async def test_a_successor_below_inspector_does_not_inherit_an_it_act_case(ranked):
    w = ranked
    assert (await put_on(w, "inspector")).status_code == 201
    async with w.engine.begin() as conn:
        post = (await conn.execute(sa.text("SELECT post_id FROM app_user WHERE id = :u"),
                                   {"u": w.ids["inspector"]})).scalar_one()
        await conn.execute(sa.text("UPDATE app_user SET is_active = false WHERE id = :u"), {"u": w.ids["inspector"]})
        # The post itself is now held by someone of no recorded rank.
        await conn.execute(sa.text("UPDATE post SET rank = NULL WHERE id = :p"), {"p": post})
        successor = str((await conn.execute(sa.text(
            "INSERT INTO app_user (id, post_id, display_name, clearance_level, is_active) "
            "VALUES (gen_random_uuid(), :p, 'Test successor', 2, true) RETURNING id"), {"p": post})).scalar_one())
        from api.admin import _hand_over

        await _hand_over(conn, post_id=str(post), to=successor, by=w.ids["admin"])
        live = (await conn.execute(sa.text(
            "SELECT count(*) FROM case_assignment WHERE case_id = :c AND user_id = :u "
            "AND (valid_to IS NULL OR valid_to > now())"), {"c": w.ids["it_case"], "u": successor})).scalar_one()
    assert live == 0, "an unranked successor inherited an IT Act case"


# --- the auditor ---------------------------------------------------------------------------


@pytest.fixture
async def auditors(world, live_settings):  # noqa: F811
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        police = (await conn.execute(sa.text("SELECT id FROM organization WHERE kind = 'police'"))).scalar_one()
        for name, code in (("auditor", "MUM-DIV"), ("south_auditor", "MUM-CFP")):
            post = str((await conn.execute(sa.text(
                "INSERT INTO post (id, organization_id, jurisdiction_id, title, kind) "
                "SELECT gen_random_uuid(), :o, id, 'Auditor', 'auditor' FROM jurisdiction WHERE code = :c "
                "RETURNING id"), {"o": police, "c": code})).scalar_one())
            world.ids[name] = str((await conn.execute(sa.text(
                "INSERT INTO app_user (id, post_id, display_name, clearance_level, is_active) "
                "VALUES (gen_random_uuid(), :p, :n, 1, true) RETURNING id"), {"p": post, "n": f"Test {name}"})).scalar_one())
    await owner.dispose()
    return world


@db
async def test_the_auditor_reads_the_logs_of_their_area_and_nothing_else(auditors):
    w = auditors
    assert (await w.upload("io", name="north.pdf")).status_code == 202
    assert (await w.upload("south_sho", case="south_case", name="south.pdf")).status_code == 202
    await (await w.as_("south_io")).get(f"/cases/{w.ids['case']}")  # a refusal, logged

    auditor = await w.as_("auditor")
    log = (await auditor.get("/audit?limit=200")).json()
    references = {e["case_reference"] for e in log["events"]}
    assert "MUM-COL/2026/0001" in references
    assert "MUM-CFP/2026/0002" not in references, "the auditor saw another area's case"
    assert log["total_events"] == len(log["events"]) or log["total_events"] > 200
    assert all("object_id" not in e and "purpose" not in e and "reason" not in e for e in log["events"])
    assert any(d["effect"] == "deny" and d["case_reference"] == "MUM-COL/2026/0001" for d in log["decisions"])
    assert all("subject_post_id" not in d for d in log["decisions"])
    assert log["chain"] in ("intact", "unsigned")

    south = (await (await w.as_("south_auditor")).get("/audit?limit=200")).json()
    assert {e["case_reference"] for e in south["events"]} <= {"MUM-CFP/2026/0002"}

    auditor = await w.as_("auditor")
    for path in (f"/cases/{w.ids['case']}", f"/cases/{w.ids['case']}/documents", "/cases/count"):
        answer = await auditor.get(path)
        assert answer.status_code == 404 or answer.json().get("count") == 0, path


@db
async def test_only_the_auditor_reads_the_logs(auditors):
    assert (await (await auditors.as_("sho")).get("/audit")).json()["detail"] == "post_may_not:audit.read"


# --- the administrator's disposal ------------------------------------------------------------


from tests.test_export_and_disposal import api  # noqa: E402,F401 - the fixture with an anchored version


@pytest.fixture
async def admin_api(api, live_settings):  # noqa: F811
    client, ids, engine, store = api
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        police, north = (await conn.execute(sa.text(
            "SELECT organization_id, jurisdiction_id FROM case_record WHERE id = :c"), {"c": ids["case"]})).one()
        post = str((await conn.execute(sa.text(
            "INSERT INTO post (id, organization_id, jurisdiction_id, title, kind, is_administrative) "
            "VALUES (gen_random_uuid(), :o, :j, 'Administrator', 'unit_admin', true) RETURNING id"),
            {"o": police, "j": north})).scalar_one())
        ids["admin"] = str((await conn.execute(sa.text(
            "INSERT INTO app_user (id, post_id, display_name, clearance_level, is_active) "
            "VALUES (gen_random_uuid(), :p, 'Test Administrator', 1, true) RETURNING id"), {"p": post})).scalar_one())
        # A second administrator of the same place: a disposal needs two (ADR 0049).
        post_b = str((await conn.execute(sa.text(
            "INSERT INTO post (id, organization_id, jurisdiction_id, title, kind, is_administrative) "
            "VALUES (gen_random_uuid(), :o, :j, 'Administrator 2', 'unit_admin', true) RETURNING id"),
            {"o": police, "j": north})).scalar_one())
        ids["admin2"] = str((await conn.execute(sa.text(
            "INSERT INTO app_user (id, post_id, display_name, clearance_level, is_active) "
            "VALUES (gen_random_uuid(), :p, 'Test Administrator 2', 1, true) RETURNING id"), {"p": post_b})).scalar_one())
        other = str((await conn.execute(sa.text(
            "INSERT INTO organization (id, name, kind) VALUES (gen_random_uuid(), 'Test Other Police', 'police') "
            "RETURNING id"))).scalar_one())
        post2 = str((await conn.execute(sa.text(
            "INSERT INTO post (id, organization_id, jurisdiction_id, title, kind, is_administrative) "
            "VALUES (gen_random_uuid(), :o, :j, 'Administrator', 'unit_admin', true) RETURNING id"),
            {"o": other, "j": north})).scalar_one())
        ids["other_admin"] = str((await conn.execute(sa.text(
            "INSERT INTO app_user (id, post_id, display_name, clearance_level, is_active) "
            "VALUES (gen_random_uuid(), :p, 'Test Other Administrator', 1, true) RETURNING id"),
            {"p": post2})).scalar_one())
    await owner.dispose()
    return client, ids, engine, store


async def as_(client, user_id):
    assert (await client.post("/session", json={"user_id": user_id})).status_code == 200
    return client


@db
async def test_the_administrator_disposes_without_reading_a_title(admin_api):
    client, ids, engine, store = admin_api
    admin = await as_(client, ids["admin"])
    listed = (await admin.get(f"/admin/cases/{ids['case']}/versions")).json()
    assert "complaint" not in str(listed).lower(), "the administrator was shown a file name"
    row = next(v for v in listed["versions"] if v["version_id"] == ids["version"])
    assert row["anchored"] is True and row["doc_class"]
    # Another organization's administrator does not reach it.
    other = await as_(client, ids["other_admin"])
    assert (await other.post(f"/admin/versions/{ids['version']}/dispose",
                             json={"order_reference": "TEST/ORD/1", "basis": "retention_expiry"})).status_code == 404
    admin = await as_(client, ids["admin"])
    proposed = await admin.post(f"/admin/versions/{ids['version']}/dispose", json={"order_reference": "TEST/ORD/1", "basis": "retention_expiry"})
    assert proposed.status_code == 202, proposed.text
    # Two administrators (ADR 0049): the second approves, and the disposal runs then.
    second = await as_(client, ids["admin2"])
    done = await second.post(f"/admin/proposals/{proposed.json()['proposal_id']}/approve")
    assert done.status_code == 200, done.text
    again = await admin.post(f"/admin/versions/{ids['version']}/dispose", json={"order_reference": "TEST/ORD/1", "basis": "retention_expiry"})
    assert again.status_code == 409 and again.json()["detail"] == "already_disposed"
    # The records officer sees it lawfully disposed, not tampered.
    records = await as_(client, ids["records"])
    verdict = (await records.get(f"/versions/{ids['version']}/integrity")).json()
    assert verdict["state"] == "DISPOSED_ANCHOR_ONLY"
    async with engine.connect() as conn:
        assert (await conn.execute(sa.text(
            "SELECT count(*) FROM audit_event WHERE action = 'disposal_recorded' AND object_id = :v"),
            {"v": ids["version"]})).scalar_one() == 1


@db
async def test_an_officer_cannot_use_the_administrators_disposal(admin_api):
    client, ids, engine, store = admin_api
    officer = await as_(client, ids["officer"])
    # 404, as for every administration route: the surface is not shown to an officer.
    assert (await officer.post(f"/admin/versions/{ids['version']}/dispose",
                               json={"order_reference": "TEST/ORD/1", "basis": "retention_expiry"})).status_code == 404


# --- optional e-mail -------------------------------------------------------------------------


class FakeMail:
    maturity = "mvp"

    def __init__(self):
        self.sent = []

    def send(self, to: str, subject: str, body: str) -> None:
        self.sent.append((to, subject, body))


@db
async def test_alerts_are_mailed_once_and_say_nothing_of_the_case(world):  # noqa: F811
    from infra.mail import NoMail, send_pending_notices

    async with world.engine.begin() as conn:
        await conn.execute(sa.text("UPDATE app_user SET email = 'sho@example.invalid' WHERE id = :u"),
                           {"u": world.ids["sho"]})
        post = (await conn.execute(sa.text("SELECT post_id FROM app_user WHERE id = :u"),
                                   {"u": world.ids["sho"]})).scalar_one()
        from infra.notices import notify

        await notify(conn, kind="transfer_requested", case_id=world.ids["case"], actor_id=world.ids["io"],
                     object_id=str(uuid.uuid4()), post_ids=[str(post)])
    async with world.engine.connect() as conn:
        assert await send_pending_notices(conn, NoMail()) == 0
        assert (await conn.execute(sa.text("SELECT count(*) FROM notice WHERE emailed_at IS NOT NULL"))).scalar_one() == 0
    mail = FakeMail()
    async with world.engine.connect() as conn:
        assert await send_pending_notices(conn, mail) == 1
    async with world.engine.connect() as conn:
        assert await send_pending_notices(conn, mail) == 0, "a retry mailed again"
    to, subject, body = mail.sent[0]
    assert to == "sho@example.invalid"
    assert "MUM-COL" not in subject + body and "Rahul" not in body and "Kavya" not in body


# --- found in review, 2026-12-17 ------------------------------------------------------


@db
async def test_lowering_a_rank_is_refused_while_the_post_works_an_it_act_case(ranked):
    w = ranked
    assert (await put_on(w, "inspector")).status_code == 201
    async with w.engine.connect() as conn:
        station = str((await conn.execute(sa.text(
            "SELECT p.jurisdiction_id FROM app_user u JOIN post p ON p.id = u.post_id WHERE u.id = :u"),
            {"u": w.ids["inspector"]})).scalar_one())
    admin = await w.as_("admin")
    lowered = await admin.post(f"/admin/users/{w.ids['inspector']}/place", json={
        "order_reference": "TEST/ORD/1",
        "role": {"kind": "io", "jurisdiction_id": station, "rank": "sub_inspector"}, "clearance_level": 2})
    assert lowered.status_code == 409 and lowered.json()["detail"] == "rank_below_required", lowered.text


@db
async def test_assistance_candidates_on_an_it_act_case_meet_the_rank(ranked):
    w = ranked
    sho = await w.as_("sho")
    offered = (await sho.get(f"/cases/{w.ids['it_case']}/access/candidates?mode=assist&q=")).json()
    assert w.ids["south_io"] not in {c["user_id"] for c in offered}, "an unranked officer was offered"


@db
async def test_the_auditor_pages_decisions_with_their_own_count(auditors):
    w = auditors
    for _ in range(3):
        await (await w.as_("south_io")).get(f"/cases/{w.ids['case']}")
    auditor = await w.as_("auditor")
    first = (await auditor.get("/audit?limit=1")).json()
    second = (await auditor.get("/audit?limit=1&offset=1")).json()
    assert first["total_decisions"] >= 3
    assert first["decisions"][0]["seq"] != second["decisions"][0]["seq"], "paging repeated the same decision"


class FlakyMail(FakeMail):
    def __init__(self, fail_for: str):
        super().__init__()
        self.fail_for = fail_for

    def send(self, to, subject, body):
        if to == self.fail_for:
            raise OSError("refused")
        super().send(to, subject, body)


@db
async def test_mail_goes_where_the_alert_page_shows_it_and_never_twice(world):  # noqa: F811
    from infra.mail import send_pending_notices
    from infra.notices import notify

    async with world.engine.begin() as conn:
        for who, address in (("sho", "sho@example.invalid"), ("io", "io@example.invalid"),
                             ("admin", "admin@example.invalid"), ("south_sho", "bad@example.invalid")):
            await conn.execute(sa.text("UPDATE app_user SET email = :e WHERE id = :u"),
                               {"e": address, "u": world.ids[who]})
        posts = {who: str((await conn.execute(sa.text("SELECT post_id FROM app_user WHERE id = :u"),
                                              {"u": world.ids[who]})).scalar_one()) for who in ("sho", "south_sho")}
        # To the refusing address first, then to the SHO, then to nobody (the administrator),
        # and one the SHO raised themselves, which must not be mailed back to them.
        await notify(conn, kind="transfer_requested", case_id=world.ids["case"], actor_id=world.ids["io"],
                     object_id=str(uuid.uuid4()), post_ids=[posts["south_sho"]])
        await notify(conn, kind="transfer_requested", case_id=world.ids["case"], actor_id=world.ids["io"],
                     object_id=str(uuid.uuid4()), post_ids=[posts["sho"]])
        await notify(conn, kind="seal_broken", case_id=world.ids["case"], actor_id=world.ids["io"],
                     object_id=str(uuid.uuid4()), post_ids=[])
        await notify(conn, kind="transfer_requested", case_id=world.ids["case"], actor_id=world.ids["sho"],
                     object_id=str(uuid.uuid4()), post_ids=[posts["sho"]])
    mail = FlakyMail("bad@example.invalid")
    async with world.engine.connect() as conn:
        await send_pending_notices(conn, mail)
    async with world.engine.connect() as conn:
        await send_pending_notices(conn, mail)
    to = [t for t, _, _ in mail.sent]
    assert to.count("sho@example.invalid") == 1, to
    assert "admin@example.invalid" in to, "the administrator was not mailed a notice addressed to nobody"
    assert "io@example.invalid" not in to


@db
async def test_a_read_alert_is_not_mailed(world):  # noqa: F811
    from infra.mail import send_pending_notices
    from infra.notices import notify

    async with world.engine.begin() as conn:
        await conn.execute(sa.text("UPDATE app_user SET email = 'sho@example.invalid' WHERE id = :u"),
                           {"u": world.ids["sho"]})
        post = str((await conn.execute(sa.text("SELECT post_id FROM app_user WHERE id = :u"),
                                       {"u": world.ids["sho"]})).scalar_one())
        await notify(conn, kind="transfer_requested", case_id=world.ids["case"], actor_id=world.ids["io"],
                     object_id=str(uuid.uuid4()), post_ids=[post])
        await conn.execute(sa.text("UPDATE notice SET seen_at = now()"))
    mail = FakeMail()
    async with world.engine.connect() as conn:
        assert await send_pending_notices(conn, mail) == 0
    assert mail.sent == []
