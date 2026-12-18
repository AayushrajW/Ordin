"""The administrator as a demonstration tool (builder, 2026-12-17; ADR 0043).

  - each kind of post has its allowed ranks and a default, in Mumbai Commissionerate
    names (policies/capabilities); the administrator ranks officers within them;
  - in explore mode (development only) the post-scoped pages - Malkhana, laboratory,
    court, audit - show the whole system;
  - in explore mode the administrator can "view as" any placed person: exactly their
    screens, read-only, and every row written meanwhile names the administrator.
"""
import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from tests.test_custody import move, seize
from tests.test_postings import world  # noqa: F401 - the fixture

db = pytest.mark.requires_db


# --- ranks follow the post ---------------------------------------------------------------


def test_each_police_post_has_its_ranks_and_a_default():
    from domain.capabilities import RANK_LABELS, RANKS, load_capabilities
    from domain.policy import latest_policy_path

    policy = load_capabilities(latest_policy_path("policies", "capabilities"))
    io = policy.for_kind("io")
    assert io.ranks == ("sub_inspector", "api", "inspector") and io.default_rank == "sub_inspector"
    assert policy.for_kind("sho").default_rank == "senior_inspector"
    assert policy.for_kind("sdpo").ranks == ("acp",)
    assert policy.for_kind("prosecutor").ranks == ()
    # API sits below Inspector for the IT Act rule.
    assert RANKS["api"] < RANKS["inspector"] == RANKS["senior_inspector"]
    assert RANK_LABELS["acp"].startswith("Assistant Commissioner")


def test_a_rank_outside_the_list_or_a_stray_default_stops_the_loader(tmp_path):
    from domain.capabilities import load_capabilities
    from domain.policy import PolicyError, latest_policy_path

    body = (latest_policy_path("policies", "capabilities")).read_text(encoding="utf-8")
    for broken in (body.replace("ranks: [sub_inspector, api, inspector]", "ranks: [sub_inspector, captain]"),
                   body.replace("default_rank: sub_inspector", "default_rank: acp")):
        assert broken != body
        bad = tmp_path / "capabilities.v99.yaml"
        bad.write_text(broken, encoding="utf-8")
        with pytest.raises(PolicyError):
            load_capabilities(bad)


async def station_of(w, who):
    async with w.engine.connect() as conn:
        return str((await conn.execute(sa.text(
            "SELECT p.jurisdiction_id FROM app_user u JOIN post p ON p.id = u.post_id WHERE u.id = :u"),
            {"u": w.ids[who]})).scalar_one())


@db
async def test_the_administrator_ranks_within_the_post_and_the_default_applies(world):  # noqa: F811
    w = world
    admin = await w.as_("admin")
    station = await station_of(w, "spare")
    wrong = await admin.post(f"/admin/users/{w.ids['spare']}/place", json={
        "order_reference": "TEST/ORD/1",
        "role": {"kind": "io", "jurisdiction_id": station, "rank": "acp"}, "clearance_level": 1})
    assert wrong.status_code == 400 and wrong.json()["detail"] == "rank_not_for_post"
    placed = await admin.post(f"/admin/users/{w.ids['spare']}/place", json={
        "order_reference": "TEST/ORD/1",
        "role": {"kind": "io", "jurisdiction_id": station}, "clearance_level": 1})
    assert placed.status_code == 200, placed.text
    async with w.engine.connect() as conn:
        code, level = (await conn.execute(sa.text(
            "SELECT p.rank_code, p.rank FROM app_user u JOIN post p ON p.id = u.post_id WHERE u.id = :u"),
            {"u": w.ids["spare"]})).one()
    assert (code, level) == ("sub_inspector", 4)

    changed = await admin.post(f"/admin/users/{w.ids['spare']}/rank", json={"order_reference": "TEST/ORD/1", "rank": "inspector"})
    assert changed.status_code == 200, changed.text
    officers = (await admin.get("/admin/officers")).json()
    row = next(o for o in officers if o["user_id"] == w.ids["spare"])
    assert row["rank"] == "inspector" and "inspector" in row["ranks"]
    assert (await admin.post(f"/admin/users/{w.ids['spare']}/rank", json={"order_reference": "TEST/ORD/1", "rank": "dcp"})).status_code == 400


@db
async def test_a_rank_change_that_breaks_an_it_act_case_is_refused(world):  # noqa: F811
    w = world
    admin = await w.as_("admin")
    await admin.post(f"/admin/users/{w.ids['spare']}/rank", json={"order_reference": "TEST/ORD/1", "rank": "inspector"})
    async with w.engine.begin() as conn:
        await conn.execute(sa.text("UPDATE case_record SET offence_tags = ARRAY['it_act'] WHERE id = :c"),
                           {"c": w.ids["unassigned"]})
    sho = await w.as_("sho")
    assert (await sho.post(f"/cases/{w.ids['unassigned']}/officers",
                           json={"user_id": w.ids["spare"]})).status_code == 201
    admin = await w.as_("admin")
    refused = await admin.post(f"/admin/users/{w.ids['spare']}/rank", json={"order_reference": "TEST/ORD/1", "rank": "sub_inspector"})
    assert refused.status_code == 409 and refused.json()["detail"] == "rank_below_required"


# --- explore mode shows the whole system ------------------------------------------------------


@db
@pytest.mark.exploring
async def test_explore_mode_shows_every_station_on_the_post_pages(world, live_settings):  # noqa: F811
    w = world
    # An item at the south station's Malkhana, and one sent to a laboratory.
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        south = (await conn.execute(sa.text("SELECT id FROM jurisdiction WHERE code = 'MUM-CFP'"))).scalar_one()
        lab = (await conn.execute(sa.text(
            "INSERT INTO organization (id, name, kind) VALUES (gen_random_uuid(), 'Test Lab', 'forensic') RETURNING id"
        ))).scalar_one()
        lab_post = str((await conn.execute(sa.text(
            "INSERT INTO post (id, organization_id, jurisdiction_id, title, kind) VALUES (gen_random_uuid(), :o, :j, "
            "'Test examiner', 'fsl') RETURNING id"), {"o": lab, "j": south})).scalar_one())
    await owner.dispose()
    item = (await seize(w)).json()["item_id"]
    await move(w, item, kind="received", register_no="M-EXP-1", seal_intact=True)
    await move(w, item, kind="sent_out", to_post_id=lab_post)

    admin = await w.as_("admin")
    assert item in {i["item_id"] for i in (await admin.get("/lab")).json()["items"]}, "explore mode hid the lab"
    station = await station_of(w, "south_sho")
    register = (await admin.get(f"/malkhana?station={station}")).json()
    assert register["station"] and register["items"] == []
    north = (await admin.get("/malkhana")).json()
    assert item in {i["item_id"] for i in north["items"]}
    references = {e["case_reference"] for e in (await admin.get("/audit?limit=500")).json()["events"]}
    assert "MUM-COL/2026/0001" in references

    # And nobody else's scope widened: the Malkhana in-charge still sees its own station only.
    keeper = await w.as_("malkhana")
    assert (await keeper.get(f"/malkhana?station={station}")).json()["station"] != register["station"]


# --- view as ---------------------------------------------------------------------------------


@db
@pytest.mark.exploring
async def test_viewing_as_someone_shows_exactly_their_screens_and_writes_nothing_as_them(world):  # noqa: F811
    w = world
    filed = (await w.upload("io", name="viewed.pdf")).json()
    admin = await w.as_("admin")
    async with w.engine.connect() as conn:
        before = (await conn.execute(sa.text("SELECT coalesce(max(seq), 0) FROM policy_decision"))).scalar_one()
    started = await admin.post("/session/view-as", json={"user_id": w.ids["io"]})
    assert started.status_code == 200, started.text
    session = (await admin.get("/session")).json()
    assert session["viewing_as"]["user_id"] == w.ids["io"] and session["exploring"] is False
    seen = {c["reference"] for c in (await admin.get("/cases?limit=50")).json()}
    async with w.engine.connect() as conn:
        theirs = set((await conn.execute(sa.text(
            "SELECT c.reference FROM case_assignment a JOIN case_record c ON c.id = a.case_id "
            "WHERE a.user_id = :u AND (a.valid_to IS NULL OR a.valid_to > now())"), {"u": w.ids["io"]})).scalars())
    assert seen == theirs, "the view was not exactly theirs"

    # Read-only: any write is refused.
    refused = await admin.post(f"/cases/{w.ids['case']}/state", json={"state": "filed"})
    assert refused.status_code == 403 and refused.json()["detail"] == "viewing_as_read_only"

    # A page viewed is recorded against the administrator, not the person being shown.
    assert (await admin.get(f"/versions/{filed['version_id']}/page.png")).status_code == 200
    async with w.engine.connect() as conn:
        actor = (await conn.execute(sa.text(
            "SELECT actor_id FROM audit_event WHERE action = 'document_viewed' AND object_id = :v "
            "ORDER BY seq DESC LIMIT 1"), {"v": filed["version_id"]})).scalar_one()
        decided_for = set((await conn.execute(sa.text(
            "SELECT DISTINCT CAST(subject_user_id AS text) FROM policy_decision WHERE seq > :b"),
            {"b": before})).scalars())
    assert actor == w.ids["admin"], "the viewed person was recorded as reading the page"
    assert decided_for == {w.ids["admin"]}, "a decision was recorded in the viewed person's name"

    assert (await admin.delete("/session/view-as")).status_code == 200
    assert (await admin.get("/session")).json()["viewing_as"] is None
    async with w.engine.connect() as conn:
        rows = (await conn.execute(sa.text(
            "SELECT action FROM audit_event WHERE action IN ('view_as_started', 'view_as_ended') "
            "AND actor_id = :a"), {"a": w.ids["admin"]})).scalars().all()
    assert set(rows) == {"view_as_started", "view_as_ended"}


@db
async def test_view_as_is_refused_outside_explore_mode_and_to_everyone_else(world, live_settings):  # noqa: F811
    w = world
    admin = await w.as_("admin")
    assert (await admin.post("/session/view-as", json={"user_id": w.ids["io"]})).status_code in (403, 404)
    sho = await w.as_("sho")
    assert (await sho.post("/session/view-as", json={"user_id": w.ids["io"]})).status_code in (403, 404)
    # A token carrying the claim, forged with the real signing key, opens nothing here.
    from infra.subject_provider import COOKIE_NAME, SimulatedSubjectProvider

    token = SimulatedSubjectProvider(live_settings.ordin_session_secret).issue(w.ids["admin"], view_as=w.ids["io"])
    w.client.cookies.set(COOKIE_NAME, token)
    assert (await w.client.get("/cases")).status_code == 401


# --- found in review, 2026-12-17 ------------------------------------------------------


@db
@pytest.mark.exploring
async def test_nothing_is_exported_while_viewing_as_someone(world):  # noqa: F811
    w = world
    filed = (await w.upload("io", name="exp.pdf")).json()
    admin = await w.as_("admin")
    assert (await admin.post("/session/view-as", json={"user_id": w.ids["io"]})).status_code == 200
    for path in (f"/versions/{filed['version_id']}/export", f"/cases/{w.ids['case']}/export"):
        answer = await admin.get(path)
        assert answer.status_code == 403 and answer.json()["detail"] == "viewing_as_read_only", path
    async with w.engine.connect() as conn:
        assert (await conn.execute(sa.text("SELECT count(*) FROM export_record WHERE actor_id = :u "
                                           "AND exported_at > now() - interval '1 minute'"),
                                   {"u": w.ids["io"]})).scalar_one() == 0


@db
async def test_stop_viewing_cannot_renew_an_ordinary_session(world):  # noqa: F811
    sho = await world.as_("sho")
    assert (await sho.delete("/session/view-as")).status_code == 404


@db
@pytest.mark.exploring
async def test_stop_viewing_needs_a_view_as_session_even_in_explore_mode(world):  # noqa: F811
    admin = await world.as_("admin")
    assert (await admin.delete("/session/view-as")).status_code == 404


@db
async def test_re_giving_a_role_keeps_the_rank_and_a_vacant_post_is_reused(world):  # noqa: F811
    w = world
    admin = await w.as_("admin")
    station = await station_of(w, "spare")
    await admin.post(f"/admin/users/{w.ids['spare']}/rank", json={"order_reference": "TEST/ORD/1", "rank": "inspector"})
    kept = await admin.post(f"/admin/users/{w.ids['spare']}/place", json={
        "order_reference": "TEST/ORD/1",
        "role": {"kind": "io", "jurisdiction_id": station}, "clearance_level": 2})
    assert kept.status_code == 200, kept.text
    async with w.engine.connect() as conn:
        code = (await conn.execute(sa.text(
            "SELECT p.rank_code FROM app_user u JOIN post p ON p.id = u.post_id WHERE u.id = :u"),
            {"u": w.ids["spare"]})).scalar_one()
    assert code == "inspector", "changing the clearance reset the rank"

    # A vacant SHO post carrying another rank name is still the one reused.
    async with w.engine.begin() as conn:
        sho_post = (await conn.execute(sa.text("SELECT post_id FROM app_user WHERE id = :u"),
                                       {"u": w.ids["sho"]})).scalar_one()
        await conn.execute(sa.text("UPDATE post SET rank_code = 'inspector', rank = 5 WHERE id = :p"), {"p": sho_post})
        await conn.execute(sa.text("UPDATE app_user SET is_active = false WHERE id = :u"), {"u": w.ids["sho"]})
        before = (await conn.execute(sa.text("SELECT count(*) FROM post WHERE kind = 'sho' AND jurisdiction_id = :j"),
                                     {"j": station})).scalar_one()
    placed = await admin.post(f"/admin/users/{w.ids['writer']}/place", json={
        "order_reference": "TEST/ORD/1",
        "role": {"kind": "sho", "jurisdiction_id": station}, "clearance_level": 2})
    assert placed.status_code == 200, placed.text
    async with w.engine.connect() as conn:
        after = (await conn.execute(sa.text("SELECT count(*) FROM post WHERE kind = 'sho' AND jurisdiction_id = :j"),
                                    {"j": station})).scalar_one()
        took = (await conn.execute(sa.text("SELECT post_id FROM app_user WHERE id = :u"),
                                   {"u": w.ids["writer"]})).scalar_one()
    assert after == before and str(took) == str(sho_post), "a duplicate SHO post was made beside the vacant one"


@db
async def test_a_suspended_officers_rank_is_not_changed(world):  # noqa: F811
    w = world
    async with w.engine.begin() as conn:
        await conn.execute(sa.text("UPDATE app_user SET is_active = false WHERE id = :u"), {"u": w.ids["spare"]})
    admin = await w.as_("admin")
    assert (await admin.post(f"/admin/users/{w.ids['spare']}/rank", json={"order_reference": "TEST/ORD/1", "rank": "inspector"})).status_code == 404
    assert w.ids["spare"] not in {o["user_id"] for o in (await admin.get("/admin/officers")).json()}
