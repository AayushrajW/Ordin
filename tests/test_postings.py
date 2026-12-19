"""Slice 14, P1-P3: access follows the posting, and levels sit on the document.

Acceptance, from the builder's role specification of 2026-12-14:

  - a station house officer reaches every case in the station and assigns officers;
  - an investigating officer reaches the cases assigned to them and nothing else;
  - a writer files documents for the station, and cannot confirm a value or read L2;
  - an SDPO or SP reads the cases beneath their office, and writes nothing;
  - a DIG sees counts, and no case;
  - access ends with a transfer, and passes to the next holder of the post;
  - an administrator reads nothing, unless a development machine is set to explore.
"""
import uuid
from pathlib import Path

import httpx
import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from api.main import create_app
from domain.capabilities import load_capabilities, load_classification
from domain.policy import PolicyError, latest_policy_path
from infra.blobstore import LocalBlobStore

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "fixtures" / "corpus" / "complaint-0001.pdf"
POLICIES = ROOT / "policies"

# --- the policy files, with nothing running -------------------------------------------


def test_every_post_that_works_a_case_may_upload_and_no_other():
    """The builder: every account can upload, except some posts. These are the posts."""
    policy = load_capabilities(latest_policy_path(POLICIES, "capabilities"))
    assert policy.kinds_with("document.upload") == ["io", "sho", "writer"]
    # P8 (builder, 2026-12-17): the administrator may dispose too, through the
    # administration route that shows class, number and date and never a title.
    # v9 (ADR 0049): the administrator's disposal is its own capability, used only by the
    # administration route, where it is a proposal a second administrator approves. The
    # case route's `document.dispose` is the records officer's alone.
    assert policy.kinds_with("document.dispose") == ["records_officer"]
    assert policy.kinds_with("document.dispose.by_order") == ["unit_admin"]
    assert policy.for_kind("unit_admin").can == frozenset({"document.dispose.by_order"})
    assert policy.for_kind("no such kind").can == frozenset()


def test_a_misspelt_capability_stops_the_process(tmp_path):
    body = latest_policy_path(POLICIES, "capabilities").read_text(encoding="utf-8")
    bad = tmp_path / "c.yaml"
    bad.write_text(body.replace("[case.read.station, document.dispose", "[case.read.station, document.dispos"), encoding="utf-8")
    with pytest.raises(PolicyError, match="unknown capabilities"):
        load_capabilities(bad)


def test_a_document_is_never_filed_below_its_floor():
    policy = load_classification(latest_policy_path(POLICIES, "classification"))
    assert policy.resolve("fir", [], None) == 1, "L0 is chosen, never assumed"
    assert policy.resolve("fir", [], 0) == 0
    assert policy.resolve("other", [], 0) == 1
    assert policy.resolve("statement", [], 0) == 2
    assert policy.resolve("fir", ["pocso"], 0) == 3
    assert policy.resolve("fir", ["it_act"], 0) == 0, "an IT Act case protects no identity"
    assert policy.resolve("case_diary", [], 3) == 3


def test_a_deployment_refuses_to_start_with_the_administrator_exploring(settings):
    on = settings.model_copy(update={"ordin_env": "production", "ordin_admin_explore": True})
    with pytest.raises(RuntimeError, match="ORDIN_ADMIN_EXPLORE"):
        on.refuse_unsafe_production()


# --- a small district ------------------------------------------------------------------


PEOPLE = {
    # name -> (post title, kind, jurisdiction key)
    "writer": ("Station Writer", "writer", "north"),
    "sdpo": ("Sub-Divisional Police Officer", "sdpo", "subdivision"),
    "dig": ("Deputy Inspector General", "dig", "subdivision"),
    "malkhana": ("Malkhana In-charge", "malkhana", "north"),
    "spare": ("Sub-Inspector", "io", "north"),
    "south_sho": ("Station House Officer", "sho", "south"),
    "south_io": ("Sub-Inspector", "io", "south"),
    "admin": ("Administrator", "unit_admin", "north"),
}


@pytest.fixture
async def world(live_settings, tmp_path, request):
    """The seed, under a subdivision, with one person on each new kind of post."""
    import seed as seed_module

    await seed_module.seed()
    owner = create_async_engine(live_settings.owner_dsn)
    ids: dict[str, str] = {}
    async with owner.begin() as conn:
        async def one(sql, **p):
            return str((await conn.execute(sa.text(sql), p)).scalar_one())

        police = await one("SELECT id FROM organization WHERE kind = 'police'")
        where = {
            "north": await one("SELECT id FROM jurisdiction WHERE code = 'MUM-COL'"),
            "south": await one("SELECT id FROM jurisdiction WHERE code = 'MUM-CFP'"),
            "subdivision": await one(
                "INSERT INTO jurisdiction (id, name, code, level) "
                "VALUES (gen_random_uuid(), 'City Subdivision', 'MUM-DIV', 'subdivision') RETURNING id"),
        }
        await conn.execute(sa.text("UPDATE jurisdiction SET parent_id = :p WHERE id = :n"),
                           {"p": where["subdivision"], "n": where["north"]})
        for name, (title, kind, at) in PEOPLE.items():
            post = await one(
                "INSERT INTO post (id, organization_id, jurisdiction_id, title, kind, is_administrative) "
                "VALUES (gen_random_uuid(), :o, :j, :t, :k, :adm) RETURNING id",
                o=police, j=where[at], t=title, k=kind, adm=kind == "unit_admin")
            ids[f"{name}_post"] = post
            ids[name] = await one(
                "INSERT INTO app_user (id, post_id, display_name, clearance_level, is_active) "
                "VALUES (gen_random_uuid(), :p, :n, 1, true) RETURNING id", p=post, n=f"Test {name}")
        for name, like in (("io", "SI Kavya%"), ("sho", "SHO Rahul%"), ("records", "RO Nisha%"),
                           ("grantee", "PP Arjun%")):
            ids[name] = await one("SELECT id FROM app_user WHERE display_name LIKE :l", l=like)
        # Exploring belongs to the account, not to its post (ADR 0056); the owner gives it.
        await conn.execute(sa.text("UPDATE app_user SET may_explore = true WHERE id = :u"), {"u": ids["admin"]})
        ids["io_post"] = await one("SELECT post_id FROM app_user WHERE id = :u", u=ids["io"])
        for key, ref in (("case", "MUM-COL/2026/0001"), ("south_case", "MUM-CFP/2026/0002"),
                         ("sealed", "MUM-COL/2026/0003")):
            ids[key] = await one("SELECT id FROM case_record WHERE reference = :r", r=ref)
        # A station case nobody is on: the IO must not see it, the SHO must.
        ids["unassigned"] = await one(
            "INSERT INTO case_record (id, reference, organization_id, jurisdiction_id, state, access_class) "
            "VALUES (gen_random_uuid(), 'MUM-COL/2026/0009', :o, :j, 'registered', 'normal') RETURNING id",
            o=police, j=where["north"])
    await owner.dispose()

    explore = request.node.get_closest_marker("exploring") is not None
    app = create_app(live_settings.model_copy(update={"ordin_admin_explore": explore}))
    engine = create_async_engine(live_settings.app_dsn)
    app.state.engine = engine
    app.state.blobs = LocalBlobStore(tmp_path / "blobs")
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as client:
        yield World(client, engine, ids)
    await engine.dispose()


class World:
    def __init__(self, client, engine, ids):
        self.client, self.engine, self.ids = client, engine, ids

    async def as_(self, who: str):
        assert (await self.client.post("/session", json={"user_id": self.ids[who]})).status_code == 200
        return self.client

    async def references(self, who: str) -> set[str]:
        client = await self.as_(who)
        listed = {c["reference"] for c in (await client.get("/cases?limit=50")).json()}
        counted = (await client.get("/cases/count")).json()["count"]
        assert counted == len(listed), "the count and the list disagree"
        return listed

    async def upload(self, who: str, *, case: str = "case", name="a.pdf", **params):
        client = await self.as_(who)
        data = FIXTURE.read_bytes() + b"\n%" + uuid.uuid4().hex.encode()
        return await client.post(f"/cases/{self.ids[case]}/documents",
                                 params={"filename": name, **params}, content=data)


db = pytest.mark.requires_db


# --- who reaches which case ----------------------------------------------------------


@db
async def test_each_post_reaches_the_cases_its_posting_gives_it(world):
    north = {"MUM-COL/2026/0001", "MUM-COL/2026/0009"}
    assert await world.references("io") == {"MUM-COL/2026/0001"}, "assigned cases and nothing else"
    assert await world.references("sho") == north | {"MUM-COL/2026/0003"}, "station, and the seal by clearance"
    assert await world.references("writer") == north, "station, never a sealed case on clearance 1"
    assert await world.references("records") == north
    assert await world.references("sdpo") == north, "beneath the subdivision, and not the station outside it"
    assert await world.references("south_sho") == {"MUM-CFP/2026/0002"}
    for nobody in ("dig", "malkhana", "admin"):
        assert await world.references(nobody) == set(), nobody


@db
async def test_the_evaluator_and_the_sql_agree_for_every_kind_of_post(world):
    from datetime import datetime, timezone

    from domain.policy import load_policy
    from infra.authz import authorized_case_ids, load_case_facts, load_subject, original_case_ids

    policy, at = load_policy(latest_policy_path(POLICIES, "case_read")), datetime.now(timezone.utc)
    async with world.engine.connect() as conn:
        cases = [str(c) for c in (await conn.execute(sa.text("SELECT id FROM case_record"))).scalars()]
        for who in (await conn.execute(sa.text("SELECT id FROM app_user WHERE post_id IS NOT NULL"))).scalars().all():
            subject = await load_subject(conn, who)
            visible = {str(c) for c in (await conn.execute(authorized_case_ids(policy, subject, at))).scalars()}
            originals = {str(c) for c in (await conn.execute(original_case_ids(policy, subject, at))).scalars()}
            for case in cases:
                decision = policy.evaluate(subject, await load_case_facts(conn, subject, case, at), at)
                assert decision.allowed == (case in visible), (subject.post_kind, decision.rule_id)
                assert (decision.disclosure == "original") == (case in originals), (subject.post_kind, decision.rule_id)


@db
async def test_a_supervisor_reads_and_changes_nothing(world):
    client = await world.as_("sdpo")
    summary = (await client.get(f"/cases/{world.ids['case']}/summary")).json()
    assert (summary["route"], summary["disclosure"]) == ("supervision", "original")
    assert (await world.upload("sdpo")).json()["detail"] == "post_may_not:document.upload"
    moved = await client.post(f"/cases/{world.ids['case']}/state", json={"state": "closed"})
    assert moved.status_code == 403
    created = await client.post("/cases", json={"reference": "MUM-COL/2026/0100"})
    assert created.status_code == 403


@db
async def test_a_dig_sees_counts_and_no_case(world):
    client = await world.as_("dig")
    body = (await client.get("/supervision/overview")).json()
    assert body["totals"]["cases"] == 3, "the two northern cases and the sealed one, as a number"
    assert body["totals"]["unassigned"] == 2
    assert "MUM-COL/2026" not in str(body), "a reference reached a counts-only screen"
    assert (await client.get(f"/cases/{world.ids['case']}")).status_code == 404
    assert (await (await world.as_("io")).get("/supervision/overview")).status_code == 403


# --- the station house officer assigns --------------------------------------------------


@db
async def test_an_sho_puts_an_officer_on_a_case_and_takes_them_off(world):
    url = f"/cases/{world.ids['unassigned']}/officers"
    assert await world.references("spare") == set()

    client = await world.as_("sho")
    offered = (await client.get(url)).json()
    assert {"Test spare", "SI Kavya Raut"} <= {o["display_name"] for o in offered["available"]}
    assert "Test writer" not in {o["display_name"] for o in offered["available"]}
    assert (await client.post(url, json={"user_id": world.ids["spare"]})).status_code == 201

    assert await world.references("spare") == {"MUM-COL/2026/0009"}
    client = await world.as_("sho")
    assert (await client.delete(f"{url}/{world.ids['spare']}")).status_code == 200
    assert await world.references("spare") == set()


@db
async def test_only_the_sho_assigns_and_never_to_another_station(world):
    url = f"/cases/{world.ids['case']}/officers"
    refused = await (await world.as_("io")).post(url, json={"user_id": world.ids["spare"]})
    assert refused.json()["detail"] == "post_may_not:case.assign"
    other = await (await world.as_("south_sho")).post(url, json={"user_id": world.ids["south_sho"]})
    assert other.status_code == 404
    outsider = await (await world.as_("sho")).post(url, json={"user_id": world.ids["south_sho"]})
    assert outsider.json()["detail"] == "designation_would_not_open"


# --- the posting, not the person ------------------------------------------------------


@db
async def test_access_ends_with_a_transfer_and_passes_to_the_next_holder(world, live_settings):
    assert await world.references("io") == {"MUM-COL/2026/0001"}
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        await conn.execute(sa.text("UPDATE app_user SET post_id = :p WHERE id = :u"),
                           {"p": world.ids["spare_post"], "u": world.ids["io"]})
    await owner.dispose()
    assert await world.references("io") == set(), "the person kept the post's case after leaving it"

    client = await world.as_("admin")
    placed = await client.post(f"/admin/users/{world.ids['spare']}/place", json={
        "order_reference": "TEST/ORD/1",
        "post_id": world.ids["io_post"], "clearance_level": 1, "is_active": True})
    assert placed.status_code == 200, placed.text
    assert placed.json()["cases_inherited"] == 1
    assert await world.references("spare") == {"MUM-COL/2026/0001"}
    assert await world.references("io") == set()


# --- uploading, and the new case that was a dead end ------------------------------------


@db
async def test_a_fresh_sho_with_no_designation_can_register_and_file(world):
    """What went wrong for the builder's own account: high clearance, on no case, and
    nowhere offered to start. Clearance was never the reason."""
    client = await world.as_("south_sho")
    made = await client.post("/cases", json={"reference": "MUM-CFP/2026/0050"})
    assert made.status_code == 201, made.text
    assert made.json()["designated"] is False, "an SHO reaches the station without a row"
    world.ids["new"] = made.json()["case_id"]
    assert (await world.upload("south_sho", case="new")).status_code == 202
    # The administrator of the station it is in is told; the fixture's, at the other
    # station, is not (ADR 0049: an administrator's area is its post's).
    overview = (await (await world.as_("admin")).get("/admin/oversight")).json()
    assert "MUM-CFP/2026/0050" not in {c["reference"] for c in overview["unassigned_cases"]}
    async with world.engine.begin() as conn:
        await conn.execute(sa.text("UPDATE post SET jurisdiction_id = (SELECT jurisdiction_id FROM post "
                                   "WHERE id = :south) WHERE id = :admin"),
                           {"south": world.ids["south_sho_post"], "admin": world.ids["admin_post"]})
    overview = (await (await world.as_("admin")).get("/admin/oversight")).json()
    assert "MUM-CFP/2026/0050" in {c["reference"] for c in overview["unassigned_cases"]}


@db
async def test_an_io_registering_a_case_is_designated_on_it(world):
    made = await (await world.as_("io")).post("/cases", json={"reference": "MUM-COL/2026/0051"})
    assert made.json()["designated"] is True
    assert "MUM-COL/2026/0051" in await world.references("io")


# --- document levels ----------------------------------------------------------------------


@db
async def test_a_writer_files_a_statement_and_cannot_open_it_again(world):
    filed = await world.upload("writer", name="statement.pdf", doc_class="statement", level=0)
    assert filed.status_code == 202, filed.text
    body = filed.json()
    assert (body["level"], body["readable_by_you"]) == (2, False), "filed below its floor"

    client, case = world.client, world.ids["case"]
    assert (await client.get(f"/cases/{case}/documents")).json() == []
    assert (await client.get(f"/cases/{case}/summary")).json()["documents"] == 0, "the count disclosed it"
    for path in (f"/documents/{body['document_id']}", f"/versions/{body['version_id']}/fields",
                 f"/versions/{body['version_id']}/page.png", f"/versions/{body['version_id']}/integrity",
                 f"/versions/{body['version_id']}/export", f"/documents/{body['document_id']}/activity",
                 f"/cases/{case}/completeness"):
        assert (await client.get(path)).status_code == 404, path
    assert (await client.get("/search/all?q=statement")).json()["documents"] == []
    assert "document_uploaded" not in {a["action"] for a in (await client.get(f"/cases/{case}/activity")).json()}

    client = await world.as_("io")
    assert (await client.get(f"/documents/{body['document_id']}")).json()["level"] == 2
    assert (await client.get("/search/all?q=statement")).json()["documents"]


@db
async def test_a_writer_cannot_enter_or_confirm_a_value(world):
    filed = (await world.upload("writer", doc_class="fir")).json()
    assert filed["readable_by_you"] is True
    entered = await world.client.post(f"/versions/{filed['version_id']}/fields",
                                      json={"field_key": "police_station", "value": "North"})
    assert entered.json()["detail"] == "post_may_not:field.write"


@db
async def test_changing_a_level_needs_a_reason_and_respects_the_floor(world):
    filed = (await world.upload("io", doc_class="fir")).json()
    url = f"/documents/{filed['document_id']}/level"
    client = await world.as_("io")
    assert (await client.post(url, json={"level": 2, "reason": "short"})).status_code == 422
    assert (await client.post(url, json={"level": 2, "reason": "names an undercover source"})).status_code == 200
    lowered = await client.post(url, json={"level": 1, "reason": "no longer necessary here"})
    assert lowered.json()["detail"] == "post_may_not:document.level.lower"
    client = await world.as_("sho")
    assert (await client.post(url, json={"level": 1, "reason": "no longer necessary here"})).status_code == 200

    statement = (await world.upload("io", doc_class="statement", name="s.pdf")).json()
    client = await world.as_("sho")
    floor = await client.post(f"/documents/{statement['document_id']}/level",
                              json={"level": 1, "reason": "trying to lower a statement"})
    assert floor.json()["detail"] == "below_floor:2"
    async with world.engine.connect() as conn:
        kept = (await conn.execute(sa.text(
            "SELECT from_level, to_level FROM document_level_change ORDER BY changed_at"))).all()
        assert [tuple(r) for r in kept] == [(1, 2), (2, 1)]
        with pytest.raises(sa.exc.DBAPIError):
            await conn.execute(sa.text("DELETE FROM document_level_change"))


@db
async def test_tagging_a_case_protects_what_it_already_holds_and_its_names(world):
    filed = (await world.upload("io", doc_class="fir")).json()
    client = await world.as_("sdpo")
    assert (await client.get(f"/documents/{filed['document_id']}")).status_code == 200
    assert (await client.get("/parties/suggest?q=Anj")).json()

    tagged = await (await world.as_("io")).post(
        f"/cases/{world.ids['case']}/offence-tags", json={"offence_tags": ["pocso"]})
    assert tagged.json() == {"offence_tags": ["pocso"], "documents_raised": 1}

    # Masked for everyone, and the names suggested to nobody (P4 has the rest).
    for who in ("sdpo", "io"):
        client = await world.as_(who)
        assert (await client.get(f"/documents/{filed['document_id']}")).json()["masked"] is True
        assert (await client.get("/parties/suggest?q=Anj")).json() == [], "a protected name was suggested"


# --- the administrator --------------------------------------------------------------------


@db
async def test_an_administrator_reads_nothing_by_default(world):
    client = await world.as_("admin")
    session = (await client.get("/session")).json()
    # Disposal through the administration route only (P8, builder 2026-12-17); still no read.
    assert (session["exploring"], session["capabilities"]) == (False, ["document.dispose.by_order"])
    assert (await world.upload("admin")).status_code == 404
    assert world.references and "MUM-COL/2026/0001" not in await world.references("admin")


@db
@pytest.mark.exploring
async def test_an_exploring_administrator_has_every_access_and_nobody_else_gains_any(world):
    assert len(await world.references("admin")) == 4, "every case, the sealed one included"
    client = world.client
    session = (await client.get("/session")).json()
    assert session["exploring"] is True
    assert {"document.upload", "case.assign", "supervision.counts"} <= set(session["capabilities"])
    # ...except what the two-person rule guards: disposal stays a proposal (plan decision 5).
    assert "document.dispose" not in session["capabilities"]
    filed = await world.upload("admin", doc_class="statement")
    assert filed.status_code == 202, filed.text
    assert filed.json()["readable_by_you"] is True
    assert (await client.get(f"/cases/{world.ids['case']}/summary")).json()["route"] == "exploring"
    assert (await client.get("/supervision/overview")).status_code == 200
    assert (await client.get("/reviews/queue")).status_code == 200
    assert (await client.get("/admin/users")).status_code == 200

    assert await world.references("io") == {"MUM-COL/2026/0001"}
    assert await world.references("dig") == set()
