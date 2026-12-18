"""Administration (docs/PLAN-PRODUCT.md P3).

The claim that matters is not "an administrator can place people". It is that **an
administrator cannot read a case**. An administration surface is the natural place for
the rule the whole authorization model exists to refuse — seniority as a route to
evidence — and it would arrive looking like a convenience.

Second: administrative capability is decided by `ordin.admin`, a versioned policy file,
and not by a conditional in a route. `tests/test_policy_evaluator.py` already tests
policy files with no app running; this file tests that the routes actually consult one.
"""
import uuid
from datetime import datetime, timezone

import httpx
import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from api.main import create_app
from domain.policy import latest_policy_path, load_policy
from domain.subject import CaseFacts, Subject
from infra.tables import app_user, case_record

pytestmark = pytest.mark.requires_db

GOOD = "correct horse battery staple"
ADMIN = "administrator password here"


def _address() -> str:
    return f"{uuid.uuid4().hex[:12]}@specimen.invalid"


@pytest.fixture
async def api(live_settings):
    import admin as admin_module
    import seed as seed_module

    await seed_module.seed()
    await admin_module.ensure_admin(
        email="test.admin@specimen.invalid",
        password=ADMIN,
        display_name="Test Administrator",
        settings=live_settings,
    )

    app = create_app(live_settings)
    engine = create_async_engine(live_settings.app_dsn)
    app.state.engine = engine

    ids = {}
    async with engine.connect() as conn:
        ids["officer"] = str(
            (
                await conn.execute(
                    sa.select(app_user.c.id).where(app_user.c.display_name.like("SI Kavya%"))
                )
            ).scalar_one()
        )
        ids["case"] = str(
            (
                await conn.execute(
                    sa.select(case_record.c.id).where(case_record.c.access_class != "sealed")
                    .limit(1)
                )
            ).scalar_one()
        )

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://t") as client:
        yield client, engine, ids
    await engine.dispose()


async def _sign_in_admin(client) -> None:
    response = await client.post(
        "/auth/login", json={"email": "test.admin@specimen.invalid", "password": ADMIN}
    )
    assert response.status_code == 200, response.text


# --- the claim that matters -----------------------------------------------------


async def test_an_administrator_can_read_no_case(api):
    """Administrative capability routes to no case record, ever.

    `ordin.admin` allowing does not put a single case in reach, because every case route
    runs `ordin.case_read` against the same subject and an administrative post satisfies
    no rule in it.
    """
    client, _, _ = api
    await _sign_in_admin(client)

    cases = await client.get("/cases")
    assert cases.status_code == 200
    assert cases.json() == [], "an administrator was handed case records"

    count = await client.get("/cases/count")
    assert count.status_code == 200
    assert count.json()["count"] == 0, "the count disclosed cases to an administrator"


async def test_the_admin_policy_names_no_predicate_that_reads_the_case(live_settings):
    """A structural guarantee, checked rather than asserted in a comment.

    If someone adds `same_organization` to ordin.admin, administration silently becomes
    organization-scoped case access. The evaluator is handed a neutral CaseFacts, so a
    rule reading the case would be deciding on a placeholder.
    """
    from pathlib import Path

    policy = load_policy(latest_policy_path(Path("policies"), "admin"))
    case_reading = {
        "assignment_active",
        "same_organization",
        "same_jurisdiction",
        "grant_active",
        "grant_not_self_issued",
        "case_is_sealed",
    }
    named = {c.predicate for rule in policy.rules for c in rule.conditions}
    assert not (named & case_reading), (
        f"ordin.admin names case-reading predicates {sorted(named & case_reading)}; "
        "it is evaluated against a placeholder case, so these decide on nothing real"
    )


async def test_an_ordinary_account_cannot_reach_administration(api):
    """And is not told that administration exists."""
    client, engine, ids = api
    address = _address()
    await client.post(
        "/auth/signup", json={"email": address, "password": GOOD, "display_name": "Ordinary"}
    )
    async with engine.begin() as conn:
        await conn.execute(
            sa.text(
                "UPDATE app_user SET is_active = true, "
                "post_id = (SELECT id FROM post WHERE NOT is_administrative LIMIT 1) "
                "WHERE lower(email) = :e"
            ),
            {"e": address},
        )
    await client.post("/auth/login", json={"email": address, "password": GOOD})

    for path in ("/admin/users", "/admin/posts", "/admin/cases", "/admin/access"):
        response = await client.get(path)
        assert response.status_code == 404, (
            f"{path} answered {response.status_code} to a non-administrator; 403 would "
            "confirm the surface exists"
        )


async def test_an_administrator_whose_clearance_lapsed_stops_being_one(api):
    """The three clocks intersect for administration exactly as for case access."""
    client, engine, _ = api
    await _sign_in_admin(client)
    assert (await client.get("/admin/users")).status_code == 200

    async with engine.begin() as conn:
        await conn.execute(
            sa.text(
                "UPDATE app_user SET clearance_valid_to = '2020-01-01T00:00:00+00' "
                "WHERE lower(email) = 'test.admin@specimen.invalid'"
            )
        )
    assert (await client.get("/admin/users")).status_code == 404, (
        "a lapsed clearance left administrative capability intact"
    )


# --- placing accounts -----------------------------------------------------------


async def test_placing_an_account_makes_it_usable_but_still_opens_no_case(api):
    client, engine, ids = api
    address = _address()
    await client.post(
        "/auth/signup", json={"email": address, "password": GOOD, "display_name": "Newcomer"}
    )
    await _sign_in_admin(client)

    posts = (await client.get("/admin/posts")).json()
    ordinary = next(p for p in posts if p["kind"] == "io")

    users = (await client.get("/admin/users")).json()
    newcomer = next(u for u in users if u["email"] == address)
    assert newcomer["placed"] is False

    placed = await client.post(
        f"/admin/users/{newcomer['user_id']}/place",
        json={"order_reference": "TEST/ORD/1", "post_id": ordinary["post_id"], "clearance_level": 1, "is_active": True},
    )
    assert placed.status_code == 200, placed.text

    # Now sign in as them: they have a post, and still no case.
    await client.post("/auth/logout")
    await client.post("/auth/login", json={"email": address, "password": GOOD})
    assert (await client.get("/cases")).json() == [], (
        "placing an account handed it cases; a post is not a designation"
    )


async def test_an_administrator_cannot_place_themselves(api):
    """A station house officer's post opens a whole station. Taking one for yourself is
    the self-designation that is already refused, by another door."""
    client, engine, _ = api
    await _sign_in_admin(client)
    me = (await client.get("/session")).json()["user_id"]
    sho = next(p for p in (await client.get("/admin/posts")).json() if p["kind"] == "sho")
    response = await client.post(
        f"/admin/users/{me}/place",
        json={"order_reference": "TEST/ORD/1", "post_id": sho["post_id"], "clearance_level": 3, "is_active": True},
    )
    # Policy rule `self-administration` in ordin.admin (ADR 0049), not a route conditional.
    assert response.status_code == 403, response.text
    assert response.json()["detail"] == "self_administration"


async def test_assigning_to_a_case_is_what_opens_it(api):
    """The whole point of the administration surface, end to end."""
    client, engine, ids = api
    address = _address()
    await client.post(
        "/auth/signup", json={"email": address, "password": GOOD, "display_name": "Assignee"}
    )
    await _sign_in_admin(client)

    posts = (await client.get("/admin/posts")).json()
    users = (await client.get("/admin/users")).json()
    assignee = next(u for u in users if u["email"] == address)

    # Place them in the organization that owns the case, or designation will not hold:
    # the rule requires assignment AND same organization AND same jurisdiction.
    async with engine.connect() as conn:
        org = (
            await conn.execute(
                sa.text(
                    "SELECT o.name FROM case_record c JOIN organization o "
                    "ON o.id = c.organization_id WHERE c.id = :c"
                ),
                {"c": ids["case"]},
            )
        ).scalar_one()
    post = next(p for p in posts if p["organization"] == org and not p["is_administrative"])

    await client.post(
        f"/admin/users/{assignee['user_id']}/place",
        json={"order_reference": "TEST/ORD/1", "post_id": post["post_id"], "clearance_level": 1, "is_active": True},
    )
    assigned = await client.post(
        "/admin/assignments", json={"order_reference": "TEST/ORD/1", "user_id": assignee["user_id"], "case_id": ids["case"]}
    )
    assert assigned.status_code == 200, assigned.text

    await client.post("/auth/logout")
    await client.post("/auth/login", json={"email": address, "password": GOOD})
    cases = (await client.get("/cases")).json()
    assert len(cases) == 1, f"designation did not open the case: {cases}"


async def test_an_unplaced_account_cannot_be_designated(api):
    """A designation held by an account with no organization grants nothing.

    It would be a row that looks like access and confers none — the worst kind of
    administrative action, because the screen would report success.
    """
    client, _, ids = api
    address = _address()
    await client.post(
        "/auth/signup", json={"email": address, "password": GOOD, "display_name": "Unplaced"}
    )
    await _sign_in_admin(client)
    users = (await client.get("/admin/users")).json()
    unplaced = next(u for u in users if u["email"] == address)

    response = await client.post(
        "/admin/assignments", json={"order_reference": "TEST/ORD/1", "user_id": unplaced["user_id"], "case_id": ids["case"]}
    )
    assert response.status_code in (400, 404), response.text


# --- registering a case designates nobody it was not told to ------------------


async def _admin_id(engine) -> str:
    async with engine.connect() as conn:
        return str(
            (
                await conn.execute(
                    sa.text(
                        "SELECT id FROM app_user WHERE lower(email) = "
                        "'test.admin@specimen.invalid'"
                    )
                )
            ).scalar_one()
        )


async def _a_jurisdiction(engine) -> str:
    async with engine.connect() as conn:
        return str(
            (await conn.execute(sa.text("SELECT id FROM jurisdiction LIMIT 1"))).scalar_one()
        )


async def test_assign_later_designates_nobody(api):
    """"— Assign Later —" used to designate the administrator who pressed it.

    The route fell back to `subject.user_id` when no officer was chosen, and an
    administrative post sits in an organization and jurisdiction like any other - so
    the creator matched `designated-officer` and got ORIGINAL disclosure on a case they
    had just said they would assign later. That is the administration surface becoming
    a route to evidence, which is the one thing it exists not to be.
    """
    client, engine, _ = api
    await _sign_in_admin(client)
    created = await client.post(
        "/admin/cases",
        json={"reference": f"TST/{uuid.uuid4().hex[:8]}", "jurisdiction_id": await _a_jurisdiction(engine)},
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["assigned"] is False

    async with engine.connect() as conn:
        designations = (
            await conn.execute(
                sa.text("SELECT count(*) FROM case_assignment WHERE case_id = :c"),
                {"c": body["case_id"]},
            )
        ).scalar_one()
    assert designations == 0, "registering a case designated somebody nobody chose"

    opened = await client.get(f"/cases/{body['case_id']}")
    assert opened.status_code == 404, "the administrator can read the case they registered"


async def test_an_administrator_cannot_designate_themselves_on_a_new_case(api):
    """Mirrors the grant rule: the person deciding who may look does not look."""
    client, engine, _ = api
    await _sign_in_admin(client)
    reference = f"TST/{uuid.uuid4().hex[:8]}"
    response = await client.post(
        "/admin/cases",
        json={
            "order_reference": "TEST/ORD/1",
            "reference": reference,
            "jurisdiction_id": await _a_jurisdiction(engine),
            "assigned_user_id": await _admin_id(engine),
        },
    )
    # Policy rule `self-administration` in ordin.admin (ADR 0049), not a route conditional.
    assert response.status_code == 403, response.text
    assert response.json()["detail"] == "self_administration"

    async with engine.connect() as conn:
        left_behind = (
            await conn.execute(
                sa.text("SELECT count(*) FROM case_record WHERE reference = :r"),
                {"r": reference.upper()},
            )
        ).scalar_one()
    assert left_behind == 0, "a refused registration still created the case"


async def test_an_administrator_cannot_designate_themselves_on_an_existing_case(api):
    client, engine, ids = api
    await _sign_in_admin(client)
    response = await client.post(
        "/admin/assignments", json={"order_reference": "TEST/ORD/1", "user_id": await _admin_id(engine), "case_id": ids["case"]}
    )
    # Policy rule `self-administration` in ordin.admin (ADR 0049), not a route conditional.
    assert response.status_code == 403, response.text
    assert response.json()["detail"] == "self_administration"


async def test_a_new_case_refuses_an_unplaced_officer_like_assignment_does(api):
    """Registration used to designate any active account, post or none - a row that
    looks like access and grants none, which `/admin/assignments` already refused."""
    client, engine, _ = api
    address = _address()
    await client.post(
        "/auth/signup", json={"email": address, "password": GOOD, "display_name": "Unplaced"}
    )
    await _sign_in_admin(client)
    users = (await client.get("/admin/users")).json()
    unplaced = next(u for u in users if u["email"] == address)

    response = await client.post(
        "/admin/cases",
        json={
            "order_reference": "TEST/ORD/1",
            "reference": f"TST/{uuid.uuid4().hex[:8]}",
            "jurisdiction_id": await _a_jurisdiction(engine),
            "assigned_user_id": unplaced["user_id"],
        },
    )
    assert response.status_code == 400, response.text
    assert response.json()["detail"] == "account_holds_no_post"


# --- grants ---------------------------------------------------------------------


async def test_an_administrator_cannot_grant_access_to_themselves(api):
    """Refused at write time as well as at read time.

    `grant_not_self_issued` already refuses it when the policy runs. Refusing the write
    too means the row never exists to be reasoned about, and AR-15 is one case smaller.
    """
    client, engine, ids = api
    await _sign_in_admin(client)
    async with engine.connect() as conn:
        admin_id = str(
            (
                await conn.execute(
                    sa.text(
                        "SELECT id FROM app_user WHERE lower(email) = "
                        "'test.admin@specimen.invalid'"
                    )
                )
            ).scalar_one()
        )
    response = await client.post(
        "/admin/grants",
        json={"order_reference": "TEST/ORD/1", "grantee_id": admin_id, "case_id": ids["case"], "purpose": "reading it",
              "days": 30},
    )
    assert response.status_code == 403, response.text
    assert response.json()["detail"] == "self_administration"


async def test_a_grant_opens_a_case_and_revoking_closes_it_immediately(api):
    client, engine, ids = api
    address = _address()
    await client.post(
        "/auth/signup", json={"email": address, "password": GOOD, "display_name": "Grantee"}
    )
    await _sign_in_admin(client)

    posts = (await client.get("/admin/posts")).json()
    users = (await client.get("/admin/users")).json()
    grantee = next(u for u in users if u["email"] == address)
    post = next(p for p in posts if p["kind"] == "io")
    await client.post(
        f"/admin/users/{grantee['user_id']}/place",
        json={"order_reference": "TEST/ORD/1", "post_id": post["post_id"], "clearance_level": 1, "is_active": True},
    )

    issued = await client.post(
        "/admin/grants",
        json={"order_reference": "TEST/ORD/1", "grantee_id": grantee["user_id"], "case_id": ids["case"],
              "purpose": "charge-sheet preparation", "days": 30},
    )
    assert issued.status_code == 200, issued.text
    grant_id = issued.json()["grant_id"]

    await client.post("/auth/logout")
    await client.post("/auth/login", json={"email": address, "password": GOOD})
    assert len((await client.get("/cases")).json()) == 1, "the grant opened no case"

    # Revoke, and the same session loses it on the very next request.
    await client.post("/auth/logout")
    await _sign_in_admin(client)
    revoked = await client.post(f"/admin/grants/{grant_id}/revoke", json={"order_reference": "TEST/ORD/1"})
    assert revoked.status_code == 200, revoked.text

    await client.post("/auth/logout")
    await client.post("/auth/login", json={"email": address, "password": GOOD})
    assert (await client.get("/cases")).json() == [], (
        "revocation did not take effect on the next request"
    )


async def test_current_access_answers_who_can_see_what(api):
    """AR-14 named the absence of this. It is answerable now."""
    client, _, _ = api
    await _sign_in_admin(client)
    response = await client.get("/admin/access")
    assert response.status_code == 200
    body = response.json()
    assert "designations" in body and "grants" in body
    assert any(d["reference"] for d in body["designations"]), body
    # The screen ends a designation by (user, case); without the id it could not.
    assert all(d["case_id"] for d in body["designations"]), body


# --- undoing things ---------------------------------------------------------------


async def test_a_suspension_can_be_undone(api):
    """Suspension used to be irreversible through the product.

    The accounts table offered Suspend and, for a suspended row, static text. The only
    statement that set `is_active` back lived inside `/users/{id}/place`, which the web
    tier shows only in the awaiting-placement list - and a suspended officer still holds
    a post, so they never appear in it. A misclick on a dense table with no confirmation
    needed a psql UPDATE to undo.
    """
    client, _, ids = api
    address = _address()
    await client.post(
        "/auth/signup", json={"email": address, "password": GOOD, "display_name": "Oops"}
    )
    await _sign_in_admin(client)
    users = (await client.get("/admin/users")).json()
    target = next(u for u in users if u["email"] == address)

    assert (
        await client.post(f"/admin/users/{target['user_id']}/suspend")
    ).status_code == 200
    await client.post("/auth/logout")
    assert (
        await client.post("/auth/login", json={"email": address, "password": GOOD})
    ).status_code == 401, "a suspended account still logged in"

    await _sign_in_admin(client)
    restored = await client.post(f"/admin/users/{target['user_id']}/restore")
    assert restored.status_code == 200, restored.text

    await client.post("/auth/logout")
    assert (
        await client.post("/auth/login", json={"email": address, "password": GOOD})
    ).status_code == 200, "restore did not make the account usable again"


async def test_restoring_clears_a_lockout(api):
    """The other thing that had no control.

    Eight wrong passwords lock an account for fifteen minutes, and the limiter allows
    thirty login attempts a minute from one address - so roughly one request every two
    minutes holds a named officer out indefinitely, and `locked_until` is a column, so
    restarting the api does not clear it. The screen showed a `locked` badge and offered
    nothing that cleared it.
    """
    from infra.accounts import MAX_FAILED_ATTEMPTS

    client, _, ids = api
    address = _address()
    await client.post(
        "/auth/signup", json={"email": address, "password": GOOD, "display_name": "Target"}
    )
    for _ in range(MAX_FAILED_ATTEMPTS):
        await client.post("/auth/login", json={"email": address, "password": "wrong-one!!"})

    assert (
        await client.post("/auth/login", json={"email": address, "password": GOOD})
    ).status_code == 401, "the lockout did not engage, so this proves nothing"

    await _sign_in_admin(client)
    users = (await client.get("/admin/users")).json()
    target = next(u for u in users if u["email"] == address)
    assert target["locked"] is True, "the administration screen does not show the lockout"

    assert (
        await client.post(f"/admin/users/{target['user_id']}/restore")
    ).status_code == 200

    await client.post("/auth/logout")
    assert (
        await client.post("/auth/login", json={"email": address, "password": GOOD})
    ).status_code == 200, "the lockout survived a restore"


async def test_restoring_leaves_the_post_and_clearance_alone(api):
    """Restoring access is not the same act as changing what somebody may reach.

    Conflating them is how an unlock quietly becomes a promotion - which is what
    reusing `/place` to reactivate would have done, since it takes a post and a
    clearance level and always writes both.
    """
    client, engine, ids = api
    address = _address()
    await client.post(
        "/auth/signup", json={"email": address, "password": GOOD, "display_name": "Placed"}
    )
    await _sign_in_admin(client)
    station = next(r for r in (await client.get("/admin/roles")).json() if r["kind"] == "io")["places"][0]
    users = (await client.get("/admin/users")).json()
    target = next(u for u in users if u["email"] == address)
    await client.post(
        f"/admin/users/{target['user_id']}/place",
        json={"order_reference": "TEST/ORD/1", "role": {"kind": "io", "jurisdiction_id": station["jurisdiction_id"]}, "clearance_level": 2},
    )
    async with engine.connect() as conn:
        post = (await conn.execute(sa.text("SELECT post_id::text FROM app_user WHERE id = :i"),
                                   {"i": target["user_id"]})).scalar_one()
    assert post

    await client.post(f"/admin/users/{target['user_id']}/suspend")
    await client.post(f"/admin/users/{target['user_id']}/restore")

    async with engine.connect() as conn:
        row = (
            await conn.execute(
                sa.text(
                    "SELECT post_id::text, clearance_level, is_active "
                    "FROM app_user WHERE id = :i"
                ),
                {"i": target["user_id"]},
            )
        ).mappings().one()
    assert row["post_id"] == post
    assert row["clearance_level"] == 2, "restore changed the clearance level"
    assert row["is_active"] is True


async def test_only_an_administrator_can_restore(api):
    """A placed ordinary officer, not an unplaced account.

    An unplaced account is refused with 401 by `require_subject` before administration
    is reached at all - true, but it tests the wrong thing. The question is whether a
    real officer, fully resolvable as a subject, can reactivate accounts. A restore that
    any officer could call would let a suspended colleague be brought back by whoever
    suspended them, which is the opposite of an administrative control.
    """
    client, engine, ids = api
    address = _address()
    await client.post(
        "/auth/signup", json={"email": address, "password": GOOD, "display_name": "Ordinary"}
    )
    async with engine.begin() as conn:
        await conn.execute(
            sa.text(
                "UPDATE app_user SET is_active = true, "
                "post_id = (SELECT id FROM post WHERE NOT is_administrative LIMIT 1) "
                "WHERE lower(email) = :e"
            ),
            {"e": address},
        )
    await client.post("/auth/login", json={"email": address, "password": GOOD})

    refused = await client.post(f"/admin/users/{ids['officer']}/restore")
    assert refused.status_code in (403, 404), refused.text


# --- the pipeline's own account ---------------------------------------------------


async def test_the_pipeline_account_is_not_offered_and_cannot_be_placed(api):
    """The machine that anchors and signs must never become a principal.

    `infra/system_actor.py` rests on the pipeline account holding no post, so that it
    "can never be a subject". It was listed under "awaiting placement" beside a Place
    button, and placing it would have given the account every anchor is attributed to
    an organization, a jurisdiction and a clearance. It is now absent from the list, and
    every account action refuses it exactly as it refuses an account that does not
    exist.
    """
    from infra.system_actor import SYSTEM_ACTOR_ID, ensure_system_actor

    client, engine, _ = api
    async with engine.begin() as conn:
        await ensure_system_actor(conn)
    await _sign_in_admin(client)

    users = (await client.get("/admin/users")).json()
    assert str(SYSTEM_ACTOR_ID) not in {u["user_id"] for u in users}

    posts = (await client.get("/admin/posts")).json()
    ordinary = next(p for p in posts if not p["is_administrative"])
    placed = await client.post(
        f"/admin/users/{SYSTEM_ACTOR_ID}/place",
        json={"order_reference": "TEST/ORD/1", "post_id": ordinary["post_id"], "clearance_level": 3, "is_active": True},
    )
    assert placed.status_code == 404
    assert placed.json()["detail"] == "no_such_account"
    for action in ("suspend", "restore"):
        response = await client.post(f"/admin/users/{SYSTEM_ACTOR_ID}/{action}")
        assert response.status_code == 404, action

    async with engine.connect() as conn:
        post_id = (
            await conn.execute(
                sa.select(app_user.c.post_id).where(app_user.c.id == SYSTEM_ACTOR_ID)
            )
        ).scalar_one()
    assert post_id is None, "the pipeline account was given a post"


# --- a designation that would open nothing ------------------------------------------


async def test_a_designation_the_read_policy_would_not_honour_is_refused(api):
    """A row that looks like access and grants none is the thing to refuse.

    Designating a prosecutor on a police case was accepted: the row was written, the
    screen said "Designated. That case is now open to them", and "Who holds access now"
    listed them under full document access - while `ordin.case_read` admitted nothing,
    because a designation holds only within the case's organization and jurisdiction.

    The check asks the read policy itself, not a hand-written comparison (invariant 3),
    with the seal set aside: a designated officer without sealed clearance is exactly
    who break-glass exists for, so that designation must still be allowed.
    """
    client, engine, ids = api
    await _sign_in_admin(client)
    async with engine.connect() as conn:
        prosecutor = str(
            (
                await conn.execute(
                    sa.select(app_user.c.id).where(app_user.c.display_name == "PP Arjun Nair")
                )
            ).scalar_one()
        )
        before = (
            await conn.execute(sa.text("SELECT count(*) FROM case_assignment"))
        ).scalar_one()

    response = await client.post(
        "/admin/assignments", json={"order_reference": "TEST/ORD/1", "user_id": prosecutor, "case_id": ids["case"]}
    )
    assert response.status_code == 400, response.text
    assert response.json()["detail"] == "designation_would_not_open"
    async with engine.connect() as conn:
        after = (await conn.execute(sa.text("SELECT count(*) FROM case_assignment"))).scalar_one()
    assert after == before, "a refused designation still wrote a row"


async def test_designating_an_officer_without_sealed_clearance_is_still_allowed(api):
    """The seal is break-glass's obstacle, not a reason to refuse the designation."""
    client, engine, ids = api
    await _sign_in_admin(client)
    async with engine.connect() as conn:
        sealed = str(
            (
                await conn.execute(
                    sa.select(case_record.c.id).where(case_record.c.access_class == "sealed").limit(1)
                )
            ).scalar_one()
        )
        same_place = (
            await conn.execute(
                sa.text(
                    "SELECT 1 FROM app_user u JOIN post p ON p.id = u.post_id "
                    "JOIN case_record c ON c.id = :c "
                    "WHERE u.id = :u AND p.organization_id = c.organization_id "
                    "AND p.jurisdiction_id = c.jurisdiction_id"
                ),
                {"c": sealed, "u": ids["officer"]},
            )
        ).first()
    if same_place is None:
        pytest.skip("the specimen officer is not in the sealed case's station")

    response = await client.post(
        "/admin/assignments", json={"order_reference": "TEST/ORD/1", "user_id": ids["officer"], "case_id": sealed}
    )
    assert response.status_code == 200, response.text


async def test_an_administrator_cannot_open_a_case_by_creating_one(api):
    """Creating a case designates its creator - which must never make an admin a reader.

    `ordin.case_read` names no administrative rule; it relies on an administrator never
    being designated. Self-designation is refused on both admin routes, but the
    officer's own `POST /cases` designated whoever called it, administrators included:
    register a case, be designated on it, read every document filed into it.
    """
    client, engine, _ = api
    await _sign_in_admin(client)
    created = await client.post("/cases", json={"reference": f"ADM-{uuid.uuid4().hex[:6].upper()}"})
    assert created.status_code in (403, 404, 409), created.text
    assert (await client.get("/cases")).json() == [], "an administrator was handed a case"
