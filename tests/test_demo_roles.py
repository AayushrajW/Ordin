"""Stepping into a demonstration account (ADR 0055).

What has to hold: only an administrator in explore mode, only into an account made as a
demonstration one; the work is done by that post's own rules; the audit chain names the
administrator; a real officer is still only ever looked at; and the application can make no
account of this kind.
"""
import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from tests.test_postings import world  # noqa: F401 - the fixture

pytestmark = pytest.mark.requires_db


async def demo(w, live_settings, kind="sho", like="sho"):
    """A demonstration account at the first station, on a post of this kind."""
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        user = str((await conn.execute(sa.text(
            "WITH p AS (INSERT INTO post (id, organization_id, jurisdiction_id, title, kind) "
            "  SELECT gen_random_uuid(), p.organization_id, p.jurisdiction_id, 'Demo ' || :k, :k FROM app_user u "
            "  JOIN post p ON p.id = u.post_id WHERE u.id = :like RETURNING id) "
            "INSERT INTO app_user (id, post_id, display_name, clearance_level, is_active, is_demo) "
            "SELECT gen_random_uuid(), id, 'Demo ' || :k, 2, true, true FROM p RETURNING id"),
            {"k": kind, "like": w.ids[like]})).scalar_one())
    await owner.dispose()
    return user


async def step_into(client, user):
    return await client.post("/session/view-as", json={"user_id": user})


@pytest.mark.exploring
async def test_a_demo_role_does_its_posts_work_and_the_chain_names_the_administrator(world, live_settings):  # noqa: F811
    w = world
    sho, keeper = await demo(w, live_settings), await demo(w, live_settings, "malkhana")
    admin = await w.as_("admin")
    assert (await step_into(admin, sho)).status_code == 200
    assert (await admin.get("/session")).json()["viewing_as"]["demo"] is True
    made = await admin.post("/cases", json={"reference": "DEMO/T/1"})
    assert made.status_code == 201, made.text
    async with w.engine.connect() as conn:
        actor = (await conn.execute(sa.text("SELECT actor_id FROM audit_event WHERE action = 'case_created' "
                                            "AND case_id = :c"), {"c": made.json()["case_id"]})).scalar_one()
    assert actor == w.ids["admin"]
    # Straight from one role to the next, and held to what that post may do.
    assert (await step_into(admin, keeper)).status_code == 200
    assert (await admin.post("/cases", json={"reference": "DEMO/T/2"})).status_code == 403
    assert (await admin.get(f"/cases/{made.json()['case_id']}")).status_code == 404
    listed = (await admin.get("/demo/roles")).json()
    assert listed["acting_as"] == keeper and {r["user_id"] for r in listed["roles"]} == {sho, keeper}
    assert (await admin.delete("/session/view-as")).status_code == 200
    assert (await admin.get("/session")).json()["user_id"] == w.ids["admin"]


@pytest.mark.exploring
async def test_a_real_officer_is_still_only_looked_at(world, live_settings):  # noqa: F811
    w = world
    sho = await demo(w, live_settings)
    admin = await w.as_("admin")
    await step_into(admin, sho)
    assert (await step_into(admin, w.ids["io"])).status_code == 200, "a switch from a demo role"
    assert (await admin.get("/session")).json()["viewing_as"]["demo"] is False
    refused = await admin.post(f"/cases/{w.ids['case']}/people", json={"role": "witness", "display_name": "A Person"})
    assert (refused.status_code, refused.json()["detail"]) == (403, "viewing_as_read_only")


async def test_none_of_it_exists_outside_explore_mode_or_for_anybody_else(world, live_settings):  # noqa: F811
    w = world
    sho = await demo(w, live_settings)
    for who in ("admin", "sho"):
        client = await w.as_(who)
        assert (await client.get("/demo/roles")).status_code == 404, who
        assert (await step_into(client, sho)).status_code in (403, 404), who


@pytest.mark.exploring
async def test_an_officer_gets_nothing_from_it_even_in_explore_mode(world, live_settings):  # noqa: F811
    sho = await demo(world, live_settings)
    client = await world.as_("io")
    assert (await client.get("/demo/roles")).status_code == 404
    assert (await step_into(client, sho)).status_code == 404


async def test_the_application_can_make_no_demo_account_and_give_one_no_password(world, live_settings):  # noqa: F811
    w = world
    user = await demo(w, live_settings)
    for sql in ("UPDATE app_user SET is_demo = true WHERE id = :real",
                "UPDATE app_user SET is_demo = false WHERE id = :demo",
                "UPDATE app_user SET password_hash = 'x' WHERE id = :demo",
                "INSERT INTO app_user (id, post_id, display_name, clearance_level, is_active, is_demo) "
                "SELECT gen_random_uuid(), post_id, 'x', 1, true, true FROM app_user WHERE id = :real"):
        async with w.engine.connect() as conn:
            with pytest.raises(sa.exc.DBAPIError):
                params = {k: v for k, v in {"real": w.ids["io"], "demo": user}.items() if f":{k}" in sql}
                await conn.execute(sa.text(sql), params)


@pytest.mark.exploring
async def test_a_new_administrator_is_only_an_administrator(world, live_settings):  # noqa: F811
    """Exploring and stepping into other posts do not come with the post (ADR 0056)."""
    w = world
    sho = await demo(w, live_settings)
    async with w.engine.begin() as conn:
        # As the application would: an ordinary account placed on the administrative post.
        w.ids["second"] = str((await conn.execute(sa.text(
            "INSERT INTO app_user (id, post_id, display_name, clearance_level, is_active) "
            "SELECT gen_random_uuid(), post_id, 'Second Administrator', 1, true FROM app_user WHERE id = :a RETURNING id"),
            {"a": w.ids["admin"]})).scalar_one())
    first, second = await w.as_("admin"), None
    assert (await first.get("/session")).json()["exploring"] is True
    assert (await first.get("/cases")).json() != []
    second = await w.as_("second")
    session = (await second.get("/session")).json()
    assert session["is_administrative"] is True and session["exploring"] is False
    assert (await second.get("/admin/users")).status_code == 200, "still an administrator"
    assert (await second.get("/cases")).json() == []
    assert (await second.get(f"/cases/{w.ids['case']}")).status_code == 404
    assert (await second.get("/demo/roles")).status_code == 404
    for target in (sho, w.ids["io"]):
        assert (await step_into(second, target)).status_code == 404
    for sql in ("UPDATE app_user SET may_explore = true WHERE id = :u",
                "INSERT INTO app_user (id, post_id, display_name, clearance_level, is_active, may_explore) "
                "SELECT gen_random_uuid(), post_id, 'x', 1, true, true FROM app_user WHERE id = :u"):
        async with w.engine.connect() as conn:
            with pytest.raises(sa.exc.DBAPIError):
                await conn.execute(sa.text(sql), {"u": w.ids["second"]})
