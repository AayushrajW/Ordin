"""Two holes that made every other control in this system decorative.

**`/auth/firebase` issued a session for an email address in the request body.** No
token, no signature, no check — the `uid` field was declared and never read. Verified
against the running app: an address alone returned 200 and a valid `ordin_session`
cookie. Every control here begins with *who is asking*; that endpoint let the caller
answer.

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


# --- the bypass -----------------------------------------------------------------


async def test_an_email_address_does_not_open_a_session(api):
    """The bypass itself. An address is a username, not a credential."""
    client, _ = api
    address = _address()
    await client.post(
        "/auth/signup",
        json={"email": address, "password": GOOD, "display_name": "Target"},
    )

    refused = await client.post(
        "/auth/firebase", json={"email": address, "display_name": "attacker"}
    )
    assert refused.status_code != 200, (
        "an email address in the request body opened a session: anyone who knows an "
        "officer's address can become them"
    )
    assert "ordin_session" not in refused.cookies


async def test_no_session_cookie_is_issued_without_a_verified_token(api):
    """Belt and braces: whatever the status, nothing may hand out a session."""
    client, _ = api
    for payload in (
        {"email": "anyone@specimen.invalid", "display_name": "x"},
        {"email": "anyone@specimen.invalid", "display_name": "x", "uid": "whatever"},
        {"id_token": "not-a-real-token-but-long-enough"},
        {},
    ):
        response = await client.post("/auth/firebase", json=payload)
        assert response.status_code != 200, f"{payload} opened a session"
        assert "ordin_session" not in response.cookies, f"{payload} set a cookie"


async def test_an_unverifiable_token_is_a_503_not_a_401(api):
    """An absent verifier is the deployment's problem, not the caller's.

    Collapsing the two would have an operator reading 401s and concluding their users
    were typing the wrong thing, while nothing was wrong with any credential.
    """
    client, _ = api
    response = await client.post(
        "/auth/firebase", json={"id_token": "a" * 64}
    )
    assert response.status_code == 503
    assert response.json()["detail"] == "sso_not_configured"


async def test_the_endpoint_will_not_accept_an_identity_from_the_caller(api):
    """The shape of the request is the control.

    A body carrying `email` is now rejected by the schema before any handler runs, so
    the hole cannot be reopened by someone restoring 'just the email field'.
    """
    client, _ = api
    response = await client.post(
        "/auth/firebase", json={"email": "x@specimen.invalid", "display_name": "x"}
    )
    assert response.status_code == 422, (
        "the endpoint still accepts a caller-supplied identity"
    )


async def test_a_verified_token_is_the_only_route_in():
    """The seam, unit-tested: nothing shipped here can verify, and it says so.

    A verifier that returned the token's unvalidated payload would be the original
    bypass wearing a verifier's name, so the one implementation refuses and declares
    what would have to replace it.
    """
    from infra.sso import IdTokenVerifier, NoVerifierConfigured, VerifierUnavailable

    verifier = NoVerifierConfigured()
    with pytest.raises(VerifierUnavailable):
        verifier.verify("any token at all")

    assert verifier.maturity == "mvp"
    assert IdTokenVerifier.production_adapter, "the seam does not name its replacement"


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
