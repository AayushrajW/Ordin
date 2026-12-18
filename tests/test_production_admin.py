"""The production administrator (docs/PLAN-PRODUCTION-ADMIN.md, ADR 0049).

One compromised administrator account must not be able to own the system:

  1. scope follows the post - an administrator administers at or beneath its own
     jurisdiction, lists are filtered inside the query, acts are decided by policy;
  2. no administrator administers its own account (policy rule `self-administration`);
  3. every administrative act cites the office order behind it (`order_reference`),
     kept in the append-only `administrative_order`;
  4. placing anyone on an administrative post, and disposing of a version, need two
     administrators: one proposes, a different one in scope approves;
  5. explore mode reads everything, and acts under the same rules.
"""
import importlib.util
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from domain.policy import latest_policy_path, load_policy
from domain.subject import AdminTarget, CaseFacts, Subject
from tests.test_postings import world  # noqa: F401 - the fixture

ROOT = Path(__file__).resolve().parents[1]
db = pytest.mark.requires_db
ORDER = "CP/Estt/1234/2026"

A, B, C = ("00000000-0000-0000-0000-00000000000a", "00000000-0000-0000-0000-00000000000b",
           "00000000-0000-0000-0000-00000000000c")


# --- the policy, with nothing running ------------------------------------------------------


def _admin(**kw) -> Subject:
    base = dict(user_id="admin", post_id="p", organization_id="o", jurisdiction_id=A,
                clearance_level=1, clearance_valid_to=None, post_is_administrative=True,
                post_kind="unit_admin", jurisdiction_scope=frozenset({A, B}))
    return Subject(**{**base, **kw})


def _act(target: AdminTarget | None) -> CaseFacts:
    return CaseFacts(case_id="-", organization_id="-", jurisdiction_id="-", is_sealed=False,
                     admin_target=target)


def _decide(subject: Subject, target: AdminTarget | None):
    policy = load_policy(latest_policy_path(ROOT / "policies", "admin"))
    return policy.evaluate(subject, _act(target), datetime.now(timezone.utc))


def test_the_latest_admin_policy_is_v3_and_v1_v2_stay_on_disk():
    assert latest_policy_path(ROOT / "policies", "admin").stem == "admin.v3"
    assert [p.stem for p in (ROOT / "policies").glob("admin.v2.*")] == ["admin.v2"]
    assert [p.stem for p in (ROOT / "policies").glob("admin.v1.*")] == ["admin.v1"]
    policy = load_policy(latest_policy_path(ROOT / "policies", "admin"))
    ids = [r.id for r in policy.rules]
    assert ids[:2] == ["inactive-subject", "lapsed-clearance"]
    assert ids.index("self-administration") < ids.index("administrative-post")
    assert ids.index("out-of-scope") < ids.index("administrative-post")
    assert ids[-1] == "default-deny"


def test_an_act_within_scope_is_allowed():
    decision = _decide(_admin(), AdminTarget(user_id="someone", jurisdiction_ids=frozenset({B})))
    assert decision.allowed and decision.rule_id == "administrative-post"
    assert decision.policy_id == "ordin.admin" and decision.policy_version == 3


def test_an_act_beyond_scope_is_refused_even_exploring():
    target = AdminTarget(user_id="someone", jurisdiction_ids=frozenset({B, C}))
    assert _decide(_admin(), target).rule_id == "out-of-scope"
    assert _decide(_admin(exploring=True), target).rule_id == "out-of-scope"


def test_an_administrator_never_administers_itself():
    decision = _decide(_admin(), AdminTarget(user_id="admin", jurisdiction_ids=frozenset({A})))
    assert not decision.allowed and decision.rule_id == "self-administration"


def test_a_proposer_never_approves_its_own_proposal():
    target = AdminTarget(user_id="someone", jurisdiction_ids=frozenset({A}), proposed_by="admin")
    decision = _decide(_admin(), target)
    assert not decision.allowed and decision.rule_id == "second-person"
    assert _decide(_admin(user_id="other"), target).allowed


def test_no_target_fails_closed_and_ordinary_posts_are_refused():
    assert not _decide(_admin(), None).allowed
    ordinary = _admin(post_is_administrative=False, post_kind="sho")
    assert _decide(ordinary, AdminTarget(jurisdiction_ids=frozenset({A}))).rule_id == "default-deny"
    lapsed = _admin(clearance_valid_to=datetime.now(timezone.utc) - timedelta(days=1))
    assert _decide(lapsed, AdminTarget(jurisdiction_ids=frozenset({A}))).rule_id == "lapsed-clearance"


def test_the_case_read_policy_never_sees_an_administrative_target():
    """The target predicates are false for any case: they cannot open one."""
    from domain.predicates import REGISTRY

    facts = CaseFacts(case_id="c", organization_id="o", jurisdiction_id=A, is_sealed=False)
    now = datetime.now(timezone.utc)
    assert REGISTRY["target_is_self"](_admin(), facts, now) is False
    assert REGISTRY["target_within_admin_scope"](_admin(), facts, now) is False
    case_read = load_policy(latest_policy_path(ROOT / "policies", "case_read"))
    named = {c.predicate for r in case_read.rules for c in r.conditions}
    assert not named & {"target_is_self", "target_within_admin_scope", "proposal_is_own"}


# --- a second and a third administrator ------------------------------------------------------


@pytest.fixture
async def admins(world, live_settings):  # noqa: F811
    """`admin` sits at the north station (the fixture's). `upper` sits at the subdivision
    above it; `south_admin` at the south station."""
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        north, subdivision = (await conn.execute(sa.text(
            "SELECT j.id, j.parent_id FROM jurisdiction j WHERE j.code = 'MUM-COL'"))).one()
        south = (await conn.execute(sa.text("SELECT id FROM jurisdiction WHERE code = 'MUM-CFP'"))).scalar_one()
        police = (await conn.execute(sa.text("SELECT id FROM organization WHERE kind = 'police'"))).scalar_one()
        for name, at in (("upper", subdivision), ("south_admin", south)):
            post = str((await conn.execute(sa.text(
                "INSERT INTO post (id, organization_id, jurisdiction_id, title, kind, is_administrative) "
                "VALUES (gen_random_uuid(), :o, :j, :t, 'unit_admin', true) RETURNING id"),
                {"o": police, "j": at, "t": f"Administrator {name}"})).scalar_one())
            world.ids[name] = str((await conn.execute(sa.text(
                "INSERT INTO app_user (id, post_id, display_name, clearance_level, is_active) "
                "VALUES (gen_random_uuid(), :p, :n, 1, true) RETURNING id"),
                {"p": post, "n": f"Test {name}"})).scalar_one())
        world.ids.update(north=str(north), subdivision=str(subdivision), south=str(south))
    await owner.dispose()
    return world


async def _orders(w, object_id: str) -> list[dict]:
    async with w.engine.connect() as conn:
        return [dict(r) for r in (await conn.execute(sa.text(
            "SELECT kind, reference, object_type, CAST(issued_by AS text) AS issued_by "
            "FROM administrative_order WHERE object_id = :o ORDER BY at"), {"o": object_id})).mappings()]


# --- 1. scope ------------------------------------------------------------------------------


@db
async def test_lists_show_only_the_administrators_area(admins):
    w = admins
    admin = await w.as_("admin")
    users = {u["user_id"] for u in (await admin.get("/admin/users")).json()}
    assert w.ids["spare"] in users and w.ids["south_io"] not in users
    assert w.ids["south_sho"] not in users
    cases = {c["case_id"] for c in (await admin.get("/admin/cases")).json()}
    assert w.ids["case"] in cases and w.ids["south_case"] not in cases
    posts = {p["jurisdiction"] for p in (await admin.get("/admin/posts")).json()}
    assert posts == {"Colaba"}, posts
    places = {j["jurisdiction_id"] for j in (await admin.get("/admin/jurisdictions")).json()}
    assert places == {w.ids["north"]}
    officers = {o["user_id"] for o in (await admin.get("/admin/officers")).json()}
    assert w.ids["spare"] in officers and w.ids["south_io"] not in officers
    access = (await admin.get("/admin/access")).json()
    assert all(d["reference"].startswith("MUM-COL") for d in access["designations"] + access["grants"])
    oversight = (await admin.get("/admin/oversight")).json()
    assert all(c["reference"].startswith("MUM-COL") for c in oversight["unassigned_cases"])
    for role in (await admin.get("/admin/roles")).json():
        assert {p["jurisdiction_id"] for p in role["places"]} <= {w.ids["north"]}

    # The subdivision's administrator sees the station beneath it.
    upper = await w.as_("upper")
    assert w.ids["spare"] in {u["user_id"] for u in (await upper.get("/admin/users")).json()}
    assert w.ids["south_io"] not in {u["user_id"] for u in (await upper.get("/admin/users")).json()}


@db
@pytest.mark.exploring
async def test_explore_mode_lists_everything(admins):
    w = admins
    admin = await w.as_("admin")
    users = {u["user_id"] for u in (await admin.get("/admin/users")).json()}
    assert w.ids["south_io"] in users
    assert w.ids["south_case"] in {c["case_id"] for c in (await admin.get("/admin/cases")).json()}
    # ...and acts by the same rules: south is still beyond this post.
    refused = await admin.post(f"/admin/users/{w.ids['south_io']}/rank",
                               json={"rank": "inspector", "order_reference": ORDER})
    assert refused.status_code == 403 and refused.json()["detail"] == "out_of_scope"


@db
async def test_acts_beyond_the_area_are_refused_and_the_decision_recorded(admins):
    w = admins
    admin = await w.as_("admin")
    attempts = [
        ("post", f"/admin/users/{w.ids['south_io']}/rank", {"rank": "inspector"}),
        ("post", f"/admin/users/{w.ids['spare']}/place",
         {"role": {"kind": "io", "jurisdiction_id": w.ids["south"]}, "clearance_level": 1}),
        ("post", "/admin/grants", {"grantee_id": w.ids["grantee"], "case_id": w.ids["south_case"],
                                   "purpose": "review", "days": 5}),
        ("post", "/admin/assignments", {"user_id": w.ids["south_io"], "case_id": w.ids["south_case"]}),
        ("post", f"/admin/users/{w.ids['south_io']}/suspend", {}),
        ("post", f"/admin/users/{w.ids['south_io']}/temporary-password", {}),
        ("post", f"/admin/users/{w.ids['south_io']}/second-factor", {"required": False}),
    ]
    for method, path, body in attempts:
        response = await admin.request(method, path, json={**body, "order_reference": ORDER})
        assert response.status_code == 403, (path, response.text)
        assert response.json()["detail"] == "out_of_scope", path
    async with w.engine.connect() as conn:
        rules = set((await conn.execute(sa.text(
            "SELECT rule_id FROM policy_decision WHERE subject_user_id = :u AND policy_id = 'ordin.admin'"),
            {"u": w.ids["admin"]})).scalars())
        active = (await conn.execute(sa.text("SELECT is_active FROM app_user WHERE id = :u"),
                                     {"u": w.ids["south_io"]})).scalar_one()
    assert "out-of-scope" in rules and active


# --- 2. self-administration ------------------------------------------------------------------


@db
async def test_no_administrator_administers_itself(admins):
    w = admins
    admin = await w.as_("admin")
    me = w.ids["admin"]
    attempts = [
        f"/admin/users/{me}/suspend", f"/admin/users/{me}/restore",
        f"/admin/users/{me}/temporary-password",
    ]
    for path in attempts:
        response = await admin.post(path, json={"order_reference": ORDER})
        assert response.status_code == 403 and response.json()["detail"] == "self_administration", path
    for path, body in (
        (f"/admin/users/{me}/second-factor", {"required": True}),
        # The same account spelt in capitals is still the same account.
        (f"/admin/users/{me.upper()}/second-factor", {"required": True}),
        ("/admin/assignments", {"user_id": me.upper(), "case_id": w.ids["case"]}),
        (f"/admin/users/{me}/place", {"role": {"kind": "io", "jurisdiction_id": w.ids["north"]},
                                      "clearance_level": 3}),
        ("/admin/assignments", {"user_id": me, "case_id": w.ids["case"]}),
        ("/admin/grants", {"grantee_id": me, "case_id": w.ids["case"], "purpose": "a look", "days": 1}),
    ):
        response = await admin.post(path, json={**body, "order_reference": ORDER})
        assert response.status_code == 403 and response.json()["detail"] == "self_administration", path


# --- 3. the order behind every act -----------------------------------------------------------


@db
async def test_an_act_without_its_order_is_refused(admins):
    w = admins
    admin = await w.as_("admin")
    for reference in (None, "", "  ab  ", "x" * 81):
        body = {"rank": "inspector"} | ({} if reference is None else {"order_reference": reference})
        response = await admin.post(f"/admin/users/{w.ids['spare']}/rank", json=body)
        assert response.status_code == 400 and response.json()["detail"] == "order_reference_required"
    assert await _orders(w, w.ids["spare"]) == []


@db
async def test_every_act_records_its_order(admins):
    w = admins
    admin = await w.as_("admin")
    ranked = await admin.post(f"/admin/users/{w.ids['spare']}/rank",
                              json={"rank": "inspector", "order_reference": f"  {ORDER}  "})
    assert ranked.status_code == 200, ranked.text
    assert await _orders(w, w.ids["spare"]) == [
        {"kind": "rank", "reference": ORDER, "object_type": "app_user", "issued_by": w.ids["admin"]}]

    placed = await admin.post(f"/admin/users/{w.ids['writer']}/place", json={
        "role": {"kind": "io", "jurisdiction_id": w.ids["north"]}, "clearance_level": 1,
        "order_reference": "CP/Estt/7/2026"})
    assert placed.status_code == 200, placed.text
    assert [o["kind"] for o in await _orders(w, w.ids["writer"])] == ["placement"]

    designated = await admin.post("/admin/assignments", json={
        "user_id": w.ids["spare"], "case_id": w.ids["unassigned"], "order_reference": "SHO/1/2026"})
    assert designated.status_code == 200, designated.text
    access = (await admin.get("/admin/access")).json()
    row = next(d for d in access["designations"]
               if d["case_id"] == w.ids["unassigned"] and d["user_id"] == w.ids["spare"])
    assert row["order_reference"] == "SHO/1/2026"
    ended = await admin.request("DELETE", "/admin/assignments", json={
        "user_id": w.ids["spare"], "case_id": w.ids["unassigned"], "order_reference": "SHO/2/2026"})
    assert ended.status_code == 200, ended.text
    granted = await admin.post("/admin/grants", json={
        "grantee_id": w.ids["grantee"], "case_id": w.ids["case"], "purpose": "charge-sheet review",
        "days": 5, "order_reference": "CP/G/1/2026"})
    assert granted.status_code == 200, granted.text
    grant_id = granted.json()["grant_id"]
    revoked = await admin.post(f"/admin/grants/{grant_id}/revoke", json={"order_reference": "CP/G/2/2026"})
    assert revoked.status_code == 200, revoked.text
    assert [o["kind"] for o in await _orders(w, grant_id)] == ["grant", "revocation"]

    async with w.engine.connect() as conn:
        kinds = set((await conn.execute(sa.text(
            "SELECT kind FROM administrative_order WHERE issued_by = :u"), {"u": w.ids["admin"]})).scalars())
    assert kinds == {"rank", "placement", "designation", "undesignation", "grant", "revocation"}

    listed = (await admin.get("/admin/orders")).json()
    assert {o["reference"] for o in listed} >= {ORDER, "CP/G/1/2026", "SHO/1/2026"}
    # Another area's administrator is not shown these orders.
    south = await w.as_("south_admin")
    assert not {o["reference"] for o in (await south.get("/admin/orders")).json()} & {ORDER, "CP/G/1/2026"}


@db
async def test_the_order_register_is_append_only_for_the_application(admins):
    w = admins
    admin = await w.as_("admin")
    await admin.post(f"/admin/users/{w.ids['spare']}/rank", json={"rank": "inspector", "order_reference": ORDER})
    for statement in ("UPDATE administrative_order SET reference = 'forged'",
                      "DELETE FROM administrative_order"):
        with pytest.raises(Exception, match="permission denied"):
            async with w.engine.begin() as conn:
                await conn.execute(sa.text(statement))


# --- 4. two administrators -----------------------------------------------------------------


async def _propose_admin_placement(w, who="admin", target="spare"):
    client = await w.as_(who)
    return await client.post(f"/admin/users/{w.ids[target]}/place", json={
        "role": {"kind": "unit_admin", "jurisdiction_id": w.ids["north"]}, "clearance_level": 1,
        "order_reference": ORDER})


async def _post_of(w, who) -> str | None:
    async with w.engine.connect() as conn:
        return (await conn.execute(sa.text(
            "SELECT CAST(p.id AS text) FROM app_user u JOIN post p ON p.id = u.post_id "
            "WHERE u.id = :u AND p.is_administrative"), {"u": w.ids[who]})).scalar_one_or_none()


@db
async def test_an_administrative_placement_waits_for_a_second_administrator(admins):
    w = admins
    proposed = await _propose_admin_placement(w)
    assert proposed.status_code == 202, proposed.text
    body = proposed.json()
    assert body["status"] == "pending" and body["proposal_id"]
    assert await _post_of(w, "spare") is None, "the placement ran before anyone approved it"

    admin = await w.as_("admin")
    listed = (await admin.get("/admin/proposals")).json()
    mine = next(p for p in listed if p["proposal_id"] == body["proposal_id"])
    assert mine["kind"] == "admin_placement" and mine["status"] == "pending"
    assert mine["order_reference"] == ORDER

    refused = await admin.post(f"/admin/proposals/{body['proposal_id']}/approve")
    assert refused.status_code == 403 and refused.json()["detail"] == "second_person_required"
    assert await _post_of(w, "spare") is None

    upper = await w.as_("upper")
    approved = await upper.post(f"/admin/proposals/{body['proposal_id']}/approve")
    assert approved.status_code == 200, approved.text
    assert await _post_of(w, "spare") is not None

    orders = await _orders(w, w.ids["spare"])
    assert [o["kind"] for o in orders] == ["admin_placement"] and orders[0]["reference"] == ORDER
    async with w.engine.connect() as conn:
        rows = (await conn.execute(sa.text(
            "SELECT action, actor_id FROM audit_event WHERE object_id = :p ORDER BY seq"),
            {"p": body["proposal_id"]})).all()
        payload, status, decided = (await conn.execute(sa.text(
            "SELECT payload, status, CAST(decided_by AS text) FROM administrative_proposal WHERE id = :p"),
            {"p": body["proposal_id"]})).one()
    assert [(a, u) for a, u in rows] == [("proposal_made", w.ids["admin"]),
                                         ("proposal_approved", w.ids["upper"])]
    assert (status, decided) == ("approved", w.ids["upper"])
    # Ids and codes only: no name, no free text.
    assert "Test" not in str(payload)

    again = await upper.post(f"/admin/proposals/{body['proposal_id']}/approve")
    assert again.status_code == 409 and again.json()["detail"] == "proposal_not_pending"


@db
async def test_an_approver_beyond_the_area_cannot_approve(admins):
    w = admins
    proposal = (await _propose_admin_placement(w)).json()["proposal_id"]
    south = await w.as_("south_admin")
    assert proposal not in {p["proposal_id"] for p in (await south.get("/admin/proposals")).json()}
    refused = await south.post(f"/admin/proposals/{proposal}/approve")
    assert refused.status_code == 403 and refused.json()["detail"] == "out_of_scope"
    assert await _post_of(w, "spare") is None


@db
async def test_an_expired_proposal_cannot_be_approved(admins, live_settings):
    w = admins
    proposal = (await _propose_admin_placement(w)).json()["proposal_id"]
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        await conn.execute(sa.text(
            "UPDATE administrative_proposal SET proposed_at = now() - interval '8 days', "
            "expires_at = now() - interval '1 day' WHERE id = :p"), {"p": proposal})
    await owner.dispose()
    upper = await w.as_("upper")
    refused = await upper.post(f"/admin/proposals/{proposal}/approve")
    assert refused.status_code == 409 and refused.json()["detail"] == "proposal_expired"
    assert await _post_of(w, "spare") is None
    listed = next(p for p in (await upper.get("/admin/proposals")).json() if p["proposal_id"] == proposal)
    assert listed["status"] == "expired"


@db
async def test_only_the_proposer_withdraws(admins):
    w = admins
    proposal = (await _propose_admin_placement(w)).json()["proposal_id"]
    upper = await w.as_("upper")
    refused = await upper.post(f"/admin/proposals/{proposal}/withdraw")
    assert refused.status_code == 403 and refused.json()["detail"] == "not_your_proposal"
    admin = await w.as_("admin")
    assert (await admin.post(f"/admin/proposals/{proposal}/withdraw")).status_code == 200
    upper = await w.as_("upper")
    late = await upper.post(f"/admin/proposals/{proposal}/approve")
    assert late.status_code == 409 and late.json()["detail"] == "proposal_not_pending"
    assert await _post_of(w, "spare") is None


@db
async def test_the_proposal_register_cannot_be_rewritten(admins):
    w = admins
    proposal = (await _propose_admin_placement(w)).json()["proposal_id"]
    for statement in ("UPDATE administrative_proposal SET order_reference = 'forged'",
                      "UPDATE administrative_proposal SET payload = '{}'::jsonb",
                      "DELETE FROM administrative_proposal"):
        with pytest.raises(Exception, match="permission denied"):
            async with w.engine.begin() as conn:
                await conn.execute(sa.text(statement))
    # And not approved by the proposer, even straight in the table.
    with pytest.raises(Exception, match="check"):
        async with w.engine.begin() as conn:
            await conn.execute(sa.text(
                "UPDATE administrative_proposal SET status = 'approved', decided_by = proposed_by, "
                "decided_at = now() WHERE id = :p"), {"p": proposal})


# --- disposal by two administrators ------------------------------------------------------------


from tests.test_offence_and_audit import admin_api  # noqa: E402,F401 - an anchored version
from tests.test_export_and_disposal import api  # noqa: E402,F401 - admin_api's own fixture


@pytest.fixture
async def two_admins(admin_api):  # noqa: F811 - admin_api makes `admin` and `admin2` at one station
    return admin_api


async def _as(client, user_id):
    assert (await client.post("/session", json={"user_id": user_id})).status_code == 200
    return client


async def _state(engine, version_id) -> str:
    async with engine.connect() as conn:
        return (await conn.execute(sa.text("SELECT lifecycle_state FROM document_version WHERE id = :v"),
                                   {"v": version_id})).scalar_one()


@db
async def test_a_disposal_waits_for_a_second_administrator(two_admins):
    client, ids, engine, store = two_admins
    admin = await _as(client, ids["admin"])
    missing = await admin.post(f"/admin/versions/{ids['version']}/dispose", json={"basis": "retention_expiry"})
    assert missing.status_code == 400 and missing.json()["detail"] == "order_reference_required"
    proposed = await admin.post(f"/admin/versions/{ids['version']}/dispose",
                                json={"basis": "retention_expiry", "order_reference": "CP/Rec/9/2026"})
    assert proposed.status_code == 202, proposed.text
    proposal = proposed.json()["proposal_id"]
    assert await _state(engine, ids["version"]) != "disposed"
    twice = await admin.post(f"/admin/versions/{ids['version']}/dispose",
                             json={"basis": "retention_expiry", "order_reference": "CP/Rec/9/2026"})
    assert twice.status_code == 409 and twice.json()["detail"] == "proposal_pending"

    refused = await admin.post(f"/admin/proposals/{proposal}/approve")
    assert refused.status_code == 403 and refused.json()["detail"] == "second_person_required"
    assert await _state(engine, ids["version"]) != "disposed"

    second = await _as(client, ids["admin2"])
    approved = await second.post(f"/admin/proposals/{proposal}/approve")
    assert approved.status_code == 200, approved.text
    assert await _state(engine, ids["version"]) == "disposed"
    async with engine.connect() as conn:
        kinds = (await conn.execute(sa.text(
            "SELECT kind, reference FROM administrative_order WHERE object_id = :v"), {"v": ids["version"]})).all()
        disposals = (await conn.execute(sa.text(
            "SELECT count(*) FROM audit_event WHERE action = 'disposal_recorded' AND object_id = :v"),
            {"v": ids["version"]})).scalar_one()
    assert [tuple(k) for k in kinds] == [("disposal", "CP/Rec/9/2026")] and disposals == 1


# --- the migration keeps today's administrators' reach -----------------------------------------


def _migration():
    path = ROOT / "alembic" / "versions" / "0030_production_admin.py"
    spec = importlib.util.spec_from_file_location("m0030", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@db
async def test_the_migration_moves_administrative_posts_to_the_root_of_their_tree(admins, live_settings):
    w = admins
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        await conn.execute(sa.text(_migration().MOVE_ADMINISTRATIVE_POSTS_TO_ROOT))
        moved = (await conn.execute(sa.text(
            "SELECT CAST(p.jurisdiction_id AS text) FROM app_user u JOIN post p ON p.id = u.post_id "
            "WHERE u.id = :u"), {"u": w.ids["admin"]})).scalar_one()
        ordinary = (await conn.execute(sa.text(
            "SELECT CAST(p.jurisdiction_id AS text) FROM app_user u JOIN post p ON p.id = u.post_id "
            "WHERE u.id = :u"), {"u": w.ids["spare"]})).scalar_one()
    await owner.dispose()
    assert moved == w.ids["subdivision"], "the north administrator did not move to the top of its tree"
    assert ordinary == w.ids["north"], "an ordinary post moved"


# --- the adversarial review of 2026-12-19 --------------------------------------------------------
#
# Each test below is one confirmed finding. None of them is met by loosening a rule.


def test_an_act_on_an_administrators_account_is_never_one_persons():
    """policies/admin.v3: every administrative post sits at the root, so every administrator
    is in every other's scope; scope alone let one reset another's password."""
    target = AdminTarget(user_id="other-admin", jurisdiction_ids=frozenset({A}), holds_administrative_post=True)
    alone = _decide(_admin(), target)
    assert not alone.allowed and alone.rule_id == "administrator-account-alone"
    # Proposing it is allowed; approving it is allowed to somebody else; never to oneself.
    import dataclasses
    assert _decide(_admin(), dataclasses.replace(target, proposing=True)).allowed
    approval = dataclasses.replace(target, proposed_by="proposer")
    assert _decide(_admin(), approval).allowed
    assert _decide(_admin(user_id="proposer"), approval).rule_id == "second-person"
    # Scope still applies to a proposal: out of the area is out of the area.
    beyond = dataclasses.replace(target, jurisdiction_ids=frozenset({C}), proposing=True)
    assert _decide(_admin(), beyond).rule_id == "out-of-scope"


def test_only_the_proposer_withdraws_and_the_policy_says_so():
    mine = AdminTarget(jurisdiction_ids=frozenset({A}), proposed_by="admin", withdrawing=True)
    assert _decide(_admin(), mine).allowed
    theirs = AdminTarget(jurisdiction_ids=frozenset({A}), proposed_by="other", withdrawing=True)
    assert _decide(_admin(), theirs).rule_id == "withdrawal-by-proposer"
    moved_away = AdminTarget(jurisdiction_ids=frozenset({C}), proposed_by="admin", withdrawing=True)
    assert _decide(_admin(), moved_away).rule_id == "out-of-scope"


@db
async def test_an_account_id_spelt_another_way_is_still_out_of_scope(admins):
    """The places of an account were matched as text; an uppercase or unhyphenated id found
    no post, so nothing was out of scope, while the act itself still found the account."""
    w = admins
    admin = await w.as_("admin")
    victim = w.ids["south_io"]
    async with w.engine.connect() as conn:
        before = (await conn.execute(sa.text("SELECT password_hash FROM app_user WHERE id = :u"),
                                     {"u": victim})).scalar_one()
    for spelt in (victim.upper(), victim.replace("-", ""), victim.replace("-", "").upper()):
        for path, body in ((f"/admin/users/{spelt}/temporary-password", {}),
                           (f"/admin/users/{spelt}/second-factor", {"required": False}),
                           (f"/admin/users/{spelt}/suspend", {}),
                           (f"/admin/users/{spelt}/restore", {}),
                           (f"/admin/users/{spelt}/place",
                            {"role": {"kind": "io", "jurisdiction_id": w.ids["north"]}, "clearance_level": 1})):
            response = await admin.post(path, json={**body, "order_reference": ORDER})
            assert response.status_code == 403, (path, response.text)
            assert response.json()["detail"] == "out_of_scope", path
    async with w.engine.connect() as conn:
        after, active = (await conn.execute(sa.text(
            "SELECT password_hash, is_active FROM app_user WHERE id = :u"), {"u": victim})).one()
    assert after == before and active
    # Not a uuid at all: no such account. An account that does not exist: nobody's area.
    assert (await admin.post("/admin/users/not-a-uuid/suspend")).status_code == 404
    nobody = await admin.post("/admin/users/00000000-0000-4000-8000-0000000000ff/temporary-password")
    assert nobody.status_code == 403 and nobody.json()["detail"] == "out_of_scope"


async def _third_admin(w, live_settings) -> None:
    """`upper2`: a second administrator at the subdivision, beside `upper`."""
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        police = (await conn.execute(sa.text("SELECT id FROM organization WHERE kind = 'police'"))).scalar_one()
        post = str((await conn.execute(sa.text(
            "INSERT INTO post (id, organization_id, jurisdiction_id, title, kind, is_administrative) "
            "VALUES (gen_random_uuid(), :o, :j, 'Administrator upper2', 'unit_admin', true) RETURNING id"),
            {"o": police, "j": w.ids["subdivision"]})).scalar_one())
        w.ids["upper2"] = str((await conn.execute(sa.text(
            "INSERT INTO app_user (id, post_id, display_name, clearance_level, is_active) "
            "VALUES (gen_random_uuid(), :p, 'Test upper2', 1, true) RETURNING id"), {"p": post})).scalar_one())
        # A temporary password is issued only to an account that signs in with one.
        await conn.execute(sa.text("UPDATE app_user SET email = 'admin.north@specimen.test' WHERE id = :u"),
                           {"u": w.ids["admin"]})
    await owner.dispose()


@db
async def test_one_administrator_cannot_take_over_another(admins, live_settings):
    """`upper` has `admin`'s station in its area. Resetting admin's password, lifting its
    second factor, suspending it or moving it off its post is a proposal, never the act."""
    w = admins
    await _third_admin(w, live_settings)
    target = w.ids["admin"]
    async with w.engine.connect() as conn:
        before = (await conn.execute(sa.text("SELECT password_hash FROM app_user WHERE id = :u"),
                                     {"u": target})).scalar_one()
    upper = await w.as_("upper")
    # An administrator's account: the act cites its order, like the other two-person acts.
    missing = await upper.post(f"/admin/users/{target}/temporary-password")
    assert missing.status_code == 400 and missing.json()["detail"] == "order_reference_required"
    proposed = await upper.post(f"/admin/users/{target}/temporary-password", json={"order_reference": ORDER})
    assert proposed.status_code == 202, proposed.text
    assert "temporary_password" not in proposed.json()
    proposal = proposed.json()["proposal_id"]
    for path, body in ((f"/admin/users/{target}/second-factor", {"required": False}),
                       (f"/admin/users/{target}/suspend", {})):
        again = await upper.post(path, json={**body, "order_reference": ORDER})
        assert again.status_code == 409 and again.json()["detail"] == "proposal_pending", path
    async with w.engine.connect() as conn:
        unchanged = (await conn.execute(sa.text("SELECT password_hash FROM app_user WHERE id = :u"),
                                        {"u": target})).scalar_one()
    assert unchanged == before, "the password changed before anybody approved it"

    listed = next(p for p in (await upper.get("/admin/proposals")).json() if p["proposal_id"] == proposal)
    assert (listed["kind"], listed["act"], listed["user_id"]) == ("admin_account", "temporary_password", target)

    # The proposer cannot approve; nor can the administrator it is about.
    refused = await upper.post(f"/admin/proposals/{proposal}/approve")
    assert refused.status_code == 403 and refused.json()["detail"] == "second_person_required"
    victim = await w.as_("admin")
    refused = await victim.post(f"/admin/proposals/{proposal}/approve")
    assert refused.status_code == 403 and refused.json()["detail"] == "self_administration"

    second = await w.as_("upper2")
    approved = await second.post(f"/admin/proposals/{proposal}/approve")
    assert approved.status_code == 200, approved.text
    assert approved.json()["temporary_password"]
    async with w.engine.connect() as conn:
        after = (await conn.execute(sa.text("SELECT password_hash FROM app_user WHERE id = :u"),
                                    {"u": target})).scalar_one()
    assert after != before
    assert [(o["kind"], o["issued_by"]) for o in await _orders(w, target)] == [("admin_account", w.ids["upper2"])]

    # Moving an administrator OFF an administrative post is two people's act as well.
    upper = await w.as_("upper")
    demoted = await upper.post(f"/admin/users/{target}/place", json={
        "role": {"kind": "io", "jurisdiction_id": w.ids["north"]}, "clearance_level": 1, "order_reference": ORDER})
    assert demoted.status_code == 202, demoted.text
    assert await _post_of(w, "admin") is not None, "the administrator was moved before anybody approved it"


@db
async def test_a_proposal_stores_codes_and_never_free_text(admins):
    w = admins
    admin = await w.as_("admin")
    base = {"clearance_level": 1, "order_reference": ORDER}
    named = await admin.post(f"/admin/users/{w.ids['spare']}/place", json={
        **base, "role": {"kind": "unit_admin", "jurisdiction_id": w.ids["north"], "rank": "Asha Witness"}})
    assert named.status_code == 422, named.text
    for role, detail in (({"kind": "unit_admin", "jurisdiction_id": w.ids["north"], "rank": "inspector"},
                          "rank_not_for_post"),
                         ({"kind": "no_such_kind", "jurisdiction_id": w.ids["north"]}, "no_such_role")):
        refused = await admin.post(f"/admin/users/{w.ids['spare']}/place", json={**base, "role": role})
        assert refused.status_code == 400 and refused.json()["detail"] == detail, refused.text
    async with w.engine.connect() as conn:
        stored = (await conn.execute(sa.text("SELECT count(*) FROM administrative_proposal"))).scalar_one()
    assert stored == 0


@db
async def test_withdrawal_is_decided_by_the_policy_and_rechecks_scope(admins, live_settings):
    w = admins
    proposal = (await _propose_admin_placement(w)).json()["proposal_id"]
    # The proposer is moved to the south station: the proposal is no longer in its area.
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        await conn.execute(sa.text(
            "UPDATE post SET jurisdiction_id = :s WHERE id = (SELECT post_id FROM app_user WHERE id = :u)"),
            {"s": w.ids["south"], "u": w.ids["admin"]})
    admin = await w.as_("admin")
    refused = await admin.post(f"/admin/proposals/{proposal}/withdraw")
    assert refused.status_code == 403 and refused.json()["detail"] == "out_of_scope"
    async with owner.begin() as conn:
        await conn.execute(sa.text(
            "UPDATE post SET jurisdiction_id = :n WHERE id = (SELECT post_id FROM app_user WHERE id = :u)"),
            {"n": w.ids["north"], "u": w.ids["admin"]})
    await owner.dispose()
    admin = await w.as_("admin")
    assert (await admin.post(f"/admin/proposals/{proposal}/withdraw")).status_code == 200
    async with w.engine.connect() as conn:
        decided = (await conn.execute(sa.text(
            "SELECT rule_id, policy_version FROM policy_decision WHERE policy_id = 'ordin.admin' "
            "AND action = 'admin.proposal.withdraw' AND resource_id = :p ORDER BY 1"), {"p": proposal})).all()
    assert [tuple(d) for d in decided] == [("administrative-post", 3), ("out-of-scope", 3)]


@db
@pytest.mark.exploring
async def test_explore_mode_does_not_let_an_administrator_dispose_alone(world):  # noqa: F811
    """Explore mode opens every case to the administrator; the records officer's disposal
    route must still refuse it, so disposal stays a proposal (plan decision 5)."""
    filed = await world.upload("admin", doc_class="statement")
    assert filed.status_code == 202, filed.text
    client = await world.as_("admin")
    refused = await client.post(f"/versions/{filed.json()['version_id']}/dispose",
                                json={"basis": "erroneous_upload"})
    assert refused.status_code == 403, refused.text
    assert refused.json()["detail"] == "post_may_not:document.dispose"
    async with world.engine.connect() as conn:
        state = (await conn.execute(sa.text("SELECT lifecycle_state FROM document_version WHERE id = :v"),
                                    {"v": filed.json()["version_id"]})).scalar_one()
    assert state != "disposed"
