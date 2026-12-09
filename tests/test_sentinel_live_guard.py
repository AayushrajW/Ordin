"""In-app Sentinel refuses, writing nothing, on a system without the specimen seed.

`/sentinel` runs every scenario against the live database each time the page loads,
and several scenarios register cases and documents of their own (SEAL-02 registers a
sealed case per run). On the specimen case file that is the point. On a system holding
real records it is fake evidence written into them by opening a page - and without the
specimen identities the run crashed with a 500 anyway, after which the page said only
"The request was refused."

Now it answers 409 `sentinel_needs_specimen_seed` before a scenario runs.
`python tasks.py sentinel` runs the same scenarios in the test database.
"""
import uuid

import httpx
import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from api.main import create_app

pytestmark = pytest.mark.requires_db

GOOD = "a-sufficiently-long-password"


@pytest.fixture
async def api(live_settings):
    import seed as seed_module

    await seed_module.seed()
    app = create_app(live_settings)
    engine = create_async_engine(live_settings.app_dsn)
    owner = create_async_engine(live_settings.owner_dsn)
    app.state.engine = engine
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://t") as client:
        yield client, owner
    await engine.dispose()
    await owner.dispose()


async def _sign_in_placed(client, owner) -> None:
    address = f"sentinel-guard-{uuid.uuid4().hex[:8]}@specimen.invalid"
    created = await client.post(
        "/auth/signup", json={"email": address, "password": GOOD, "display_name": "Guard"}
    )
    assert created.status_code == 201
    async with owner.begin() as conn:
        await conn.execute(
            sa.text(
                "UPDATE app_user SET post_id = (SELECT id FROM post LIMIT 1), "
                "clearance_level = 2 WHERE lower(email) = lower(:e)"
            ),
            {"e": address},
        )
    signed_in = await client.post("/auth/login", json={"email": address, "password": GOOD})
    assert signed_in.status_code == 200


async def test_without_the_specimen_seed_sentinel_refuses_and_writes_nothing(api):
    client, owner = api
    await _sign_in_placed(client, owner)
    async with owner.begin() as conn:
        # A system with real people in it: the specimen officer is not there.
        await conn.execute(
            sa.text(
                "UPDATE app_user SET display_name = 'Somebody Real' "
                "WHERE display_name LIKE 'SI Kavya%'"
            )
        )
        before = (await conn.execute(sa.text("SELECT count(*) FROM case_record"))).scalar_one()

    response = await client.post("/sentinel/run")

    assert response.status_code == 409, response.text[:300]
    assert response.json()["detail"] == "sentinel_needs_specimen_seed"
    async with owner.connect() as conn:
        after = (await conn.execute(sa.text("SELECT count(*) FROM case_record"))).scalar_one()
    assert after == before, "a refused Sentinel run still registered cases"


async def test_the_claims_can_be_read_without_running_anything(api):
    """Where Sentinel may not run, the page still says what it checks.

    On a system holding real records the run is refused, and the page was left with a
    single notice: every claim the system makes disappeared from view. The catalogue -
    claim, setup and expectation, never an outcome - is read-only and writes nothing.
    """
    client, owner = api
    await _sign_in_placed(client, owner)
    async with owner.connect() as conn:
        before = (await conn.execute(sa.text("SELECT count(*) FROM case_record"))).scalar_one()

    response = await client.get("/sentinel/claims")

    assert response.status_code == 200, response.text[:300]
    claims = response.json()["claims"]
    assert len(claims) >= 28
    assert {"id", "invariant", "setup", "expected", "severity"} <= set(claims[0])
    assert all("outcome" not in c and "actual" not in c for c in claims), (
        "the catalogue must not look like a result"
    )
    async with owner.connect() as conn:
        after = (await conn.execute(sa.text("SELECT count(*) FROM case_record"))).scalar_one()
    assert after == before


async def test_the_claims_need_a_session(api):
    client, _ = api
    assert (await client.get("/sentinel/claims")).status_code == 401
