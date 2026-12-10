"""What an administrator should act on, without reading any case.

The Administration screen listed accounts and live access, and left the administrator
to notice problems by reading every row: a case nobody was designated on (so nobody
could work it), an account unused for months that still held access, a grant about to
lapse in the middle of a prosecution, a suspended officer still designated, a clearance
about to expire and silently close every case its holder works. `GET /admin/oversight`
answers those directly.

It is built only from what this screen already shows an administrator - names, posts,
case references and dates (AR-19) - and never from document content or fields.
"""
import uuid

import httpx
import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from api.main import create_app
from infra.tables import app_user

pytestmark = pytest.mark.requires_db

ADMIN = "administrator password here"


@pytest.fixture
async def api(live_settings):
    import admin as admin_module
    import seed as seed_module

    await seed_module.seed()
    await admin_module.ensure_admin(
        email="oversight.admin@specimen.invalid", password=ADMIN,
        display_name="Oversight Administrator", settings=live_settings,
    )
    app = create_app(live_settings)
    engine = create_async_engine(live_settings.app_dsn)
    owner = create_async_engine(live_settings.owner_dsn)
    app.state.engine = engine
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://t") as client:
        yield client, engine, owner
    await engine.dispose()
    await owner.dispose()


async def _sign_in_admin(client) -> None:
    r = await client.post("/auth/login", json={"email": "oversight.admin@specimen.invalid", "password": ADMIN})
    assert r.status_code == 200, r.text


async def _user(engine, fragment: str) -> str:
    async with engine.connect() as conn:
        return str((await conn.execute(
            sa.select(app_user.c.id).where(app_user.c.display_name.like(f"{fragment}%"))
        )).scalar_one())


async def test_a_case_nobody_is_designated_on_is_reported(api):
    client, engine, _ = api
    await _sign_in_admin(client)
    jurisdiction = (await client.get("/admin/jurisdictions")).json()[0]["jurisdiction_id"]
    reference = f"ORPHAN-{uuid.uuid4().hex[:6].upper()}"
    created = await client.post("/admin/cases", json={"reference": reference, "jurisdiction_id": jurisdiction})
    assert created.status_code in (200, 201), created.text

    body = (await client.get("/admin/oversight")).json()
    assert reference in {c["reference"] for c in body["unassigned_cases"]}


async def test_a_grant_about_to_lapse_is_reported(api):
    client, engine, owner = api
    await _sign_in_admin(client)
    grantee = await _user(engine, "PP Arjun")
    officer = await _user(engine, "SI Kavya")
    async with owner.begin() as conn:
        case_id = (await conn.execute(sa.text("SELECT id FROM case_record LIMIT 1"))).scalar_one()
        await conn.execute(
            sa.text(
                "INSERT INTO access_grant (id, grantee_id, case_id, purpose, expires_at, granted_by) "
                "VALUES (gen_random_uuid(), :g, :c, 'review', now() + interval '2 days', :by)"
            ),
            {"g": grantee, "c": case_id, "by": officer},
        )
    body = (await client.get("/admin/oversight")).json()
    assert any(g["user_id"] == grantee for g in body["grants_expiring"])


async def test_an_account_never_seen_that_holds_access_is_reported(api):
    """Seeded officers hold designations and have never signed in."""
    client, engine, _ = api
    await _sign_in_admin(client)
    officer = await _user(engine, "SI Kavya")
    body = (await client.get("/admin/oversight")).json()
    dormant = {d["user_id"]: d for d in body["dormant_with_access"]}
    assert officer in dormant
    assert dormant[officer]["live_designations"] >= 1


async def test_a_suspended_officer_still_designated_is_reported(api):
    client, engine, owner = api
    await _sign_in_admin(client)
    officer = await _user(engine, "SI Kavya")
    assert (await client.post(f"/admin/users/{officer}/suspend")).status_code == 200
    body = (await client.get("/admin/oversight")).json()
    assert officer in {s["user_id"] for s in body["suspended_with_designations"]}


async def test_the_shape_holds_no_content_and_counts_are_numbers(api):
    client, _, _ = api
    await _sign_in_admin(client)
    body = (await client.get("/admin/oversight")).json()
    for key in ("unassigned_cases", "dormant_with_access", "grants_expiring",
                "suspended_with_designations", "clearance_lapsing", "locked_accounts",
                "cases_by_stage"):
        assert isinstance(body[key], list), key
    assert isinstance(body["stalled_documents"], int)
    assert isinstance(body["awaiting_placement"], int)
    assert all({"jurisdiction", "state", "count"} <= set(r) for r in body["cases_by_stage"])


async def test_only_an_administrator_may_read_it(api):
    client, engine, _ = api
    officer = await _user(engine, "SI Kavya")
    assert (await client.post("/session", json={"user_id": officer})).status_code == 200
    assert (await client.get("/admin/oversight")).status_code in (403, 404)
