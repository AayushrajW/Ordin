"""Two holes that made every other control in this system decorative.

**`/auth/firebase` issued a session for an email address in the request body.** No
token, no signature, no check — the `uid` field was declared and never read. Verified
against the running app: an address alone returned 200 and a valid `ordin_session`
cookie. Every control here begins with *who is asking*; that endpoint let the caller
answer. The route, its client and the dependency behind it have since been removed
entirely — nothing offline could verify such a token, and a route that can only refuse
is one somebody later "fixes" into working.

**`/auth/signup` auto-promoted the first account** to the administrative post with
clearance 3 whenever no placed user existed, "so the system can be configured from
scratch". On a fresh deployment, whoever reached the form first owned the system.

They composed. Knowing one email address got you an administrator session, and an
administrator places accounts, designates officers and issues grants — so the attacker
grants themselves every case. Both are a few lines; neither was caught by 633 tests,
because nothing asserted the absence of a route that should not authenticate.
"""
import uuid

import httpx
import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from api.main import create_app

pytestmark = pytest.mark.requires_db

GOOD = "a-sufficiently-long-password"


def _address() -> str:
    return f"bypass-{uuid.uuid4().hex[:10]}@specimen.invalid"


@pytest.fixture
async def api(live_settings):
    import seed as seed_module

    await seed_module.seed()
    app = create_app(live_settings)
    engine = create_async_engine(live_settings.app_dsn)
    app.state.engine = engine
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://t") as client:
        yield client, engine
    await engine.dispose()


# --- the bypass, closed by removal ------------------------------------------------


async def test_there_is_no_sso_endpoint_to_bypass(api):
    """The hole is gone because the route is.

    `/auth/firebase` accepted an email address in the request body and issued a session
    for it — no token, no signature, `uid` declared and never read. Proven against the
    running app before it was fixed: an address alone returned 200 and a valid
    `ordin_session` cookie, and because signup was simultaneously promoting the first
    account to administrator, knowing one address was full administrative control.

    It was first repaired to demand a verified token and refuse (503) because nothing
    offline can verify one — real verification means an RS256 check against the
    provider's rotating keys over the network, which invariant 11 forbids on the demo
    path, plus a cloud account and an SDK that CLAUDE.md rules out. A route that can
    only ever refuse is not a feature; it is a thing somebody later "fixes" by making it
    work. So it was removed, along with the client, the action route and the dependency.

    Asserted against the **route table**, not with a request. A 404 proves nothing here:
    Starlette answers 404 for any unknown path, so a request-based test would pass
    whether the route was removed or merely renamed.
    """
    client, _ = api
    app = client._transport.app
    sso = [
        getattr(r, "path", "")
        for r in app.routes
        if "firebase" in getattr(r, "path", "") or "/sso" in getattr(r, "path", "")
    ]
    assert not sso, f"an SSO route is registered again: {sso}"


async def test_no_route_authenticates_an_identity_taken_from_the_body(api):
    """The general form of the bug, so it cannot come back under another name.

    Any POST that accepts an email and opens a session is the same hole. These are the
    plausible paths somebody would reach for.
    """
    client, _ = api
    address = _address()
    await client.post(
        "/auth/signup",
        json={"email": address, "password": GOOD, "display_name": "Target"},
    )

    for path in ("/auth/firebase", "/auth/sso", "/auth/google", "/auth/exchange"):
        response = await client.post(
            path, json={"email": address, "display_name": "attacker", "uid": "x"}
        )
        assert response.status_code != 200, f"{path} opened a session from an email"
        assert "ordin_session" not in response.cookies, f"{path} set a cookie"


async def test_the_password_path_is_the_only_way_in(api):
    """And it still works, so the removal did not take the login with it."""
    client, _ = api
    address = _address()
    await client.post(
        "/auth/signup",
        json={"email": address, "password": GOOD, "display_name": "Officer"},
    )
    assert (
        await client.post("/auth/login", json={"email": address, "password": GOOD})
    ).status_code == 200
    assert (
        await client.post("/auth/login", json={"email": address, "password": "wrong-one"})
    ).status_code == 401


# --- the auto-promotion ---------------------------------------------------------


async def test_the_first_account_is_not_made_an_administrator(api):
    """The claim this product is built on: signing up grants nothing.

    Reached by emptying the placed-user set first, which is the exact precondition the
    removed code tested for — `count(*) WHERE post_id IS NOT NULL` being zero.
    """
    client, engine = api
    async with engine.begin() as conn:
        await conn.execute(sa.text("UPDATE app_user SET post_id = NULL"))

    address = _address()
    created = await client.post(
        "/auth/signup",
        json={"email": address, "password": GOOD, "display_name": "First"},
    )
    assert created.status_code == 201, created.text
    assert created.json()["awaiting_placement"] is True
    assert created.json().get("is_admin") is not True

    async with engine.connect() as conn:
        row = (
            await conn.execute(
                sa.text(
                    "SELECT post_id, clearance_level FROM app_user "
                    "WHERE lower(email) = lower(:e)"
                ),
                {"e": address},
            )
        ).mappings().one()
    assert row["post_id"] is None, (
        "the first account was given a post by signing up, so whoever reaches the form "
        "first on a fresh deployment owns the system"
    )
    assert row["clearance_level"] < 3


async def test_the_first_account_reaches_no_administration(api):
    """The consequence, not just the column. A post is only interesting for what it
    opens, and an administrative one opens every other account."""
    client, engine = api
    async with engine.begin() as conn:
        await conn.execute(sa.text("UPDATE app_user SET post_id = NULL"))

    address = _address()
    await client.post(
        "/auth/signup",
        json={"email": address, "password": GOOD, "display_name": "First"},
    )
    assert (
        await client.post("/auth/login", json={"email": address, "password": GOOD})
    ).status_code == 200

    # Administration AND case content. An unplaced account is not even a resolvable
    # subject - `load_subject` joins app_user to post - so these answer 401 rather than
    # an empty list, which is a stronger refusal than the one being tested for.
    for path in ("/admin/users", "/admin/posts", "/admin/cases", "/cases"):
        response = await client.get(path)
        assert response.status_code in (401, 403, 404), (
            f"a freshly signed-up account reached {path} ({response.status_code})"
        )
