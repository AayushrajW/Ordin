"""Account recovery (slice 13): change, temporary password, e-mailed reset, backup codes.

The deployment check found that a forgotten password had no way back: no change, no
reset, nothing an administrator could do. These are the four ways back, and the rules
that keep each from becoming a way in.
"""
import uuid

import httpx
import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from api.main import create_app
from infra.mailer import CapturingMailer
from tests.test_passkeys import SoftAuthenticator

pytestmark = pytest.mark.requires_db

PASSWORD = "the original long password"
NEW = "a brand new long password"
ADMIN = "administrator password here"


@pytest.fixture
async def ctx(live_settings):
    import admin as admin_module
    import seed as seed_module

    await seed_module.seed()
    await admin_module.ensure_admin(email="recovery.admin@specimen.invalid", password=ADMIN,
                                    display_name="Recovery Admin", settings=live_settings)
    app = create_app(live_settings)
    engine = create_async_engine(live_settings.app_dsn)
    app.state.engine = engine
    app.state.mailer = CapturingMailer()

    def client():
        return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t")

    yield app, client
    await engine.dispose()


async def _officer(client) -> str:
    email = f"{uuid.uuid4().hex[:10]}@specimen.invalid"
    assert (await client.post("/auth/signup", json={"email": email, "password": PASSWORD,
                                                    "display_name": "Recovering Officer"})).status_code == 201
    assert (await client.post("/auth/login", json={"email": email, "password": PASSWORD})).status_code == 200
    return email


async def _authenticated(client) -> bool:
    return (await client.get("/auth/status")).json()["authenticated"]


async def test_changing_your_password_ends_every_other_session(ctx):
    _, client = ctx
    async with client() as mine, client() as thief:
        email = await _officer(mine)
        assert (await thief.post("/auth/login", json={"email": email, "password": PASSWORD})).status_code == 200
        assert await _authenticated(thief)

        wrong = await mine.post("/auth/password", json={"current_password": "not it at all", "new_password": NEW})
        assert wrong.status_code == 409 and wrong.json()["detail"] == "current_password_wrong"

        assert (await mine.post("/auth/password", json={"current_password": PASSWORD, "new_password": NEW})).status_code == 200
        assert await _authenticated(mine), "the person who changed it was signed out"
        assert not await _authenticated(thief), "the other session survived the change"
        assert (await thief.post("/auth/login", json={"email": email, "password": PASSWORD})).status_code == 401
        assert (await thief.post("/auth/login", json={"email": email, "password": NEW})).status_code == 200


async def test_a_weak_new_password_is_refused(ctx):
    _, client = ctx
    async with client() as c:
        await _officer(c)
        assert (await c.post("/auth/password", json={"current_password": PASSWORD, "new_password": "short"})).status_code == 422


async def test_a_temporary_password_opens_only_the_change_step(ctx, live_settings):
    _, client = ctx
    async with client() as officer, client() as admin:
        email = await _officer(officer)
        await admin.post("/auth/login", json={"email": "recovery.admin@specimen.invalid", "password": ADMIN})
        target = next(u for u in (await admin.get("/admin/users")).json() if u["email"] == email)
        issued = await admin.post(f"/admin/users/{target['user_id']}/temporary-password")
        assert issued.status_code == 200
        temporary = issued.json()["temporary_password"]
        assert not await _authenticated(officer), "the officer's old session survived the reset"

        signed = await officer.post("/auth/login", json={"email": email, "password": temporary})
        assert signed.status_code == 200 and signed.json()["must_change_password"] is True
        assert (await officer.get("/auth/status")).json()["must_change_password"] is True
        assert (await officer.get("/cases")).status_code == 403
        assert (await officer.post("/auth/password", json={"current_password": temporary, "new_password": NEW})).status_code == 200
        assert (await officer.get("/auth/status")).json()["must_change_password"] is False
        # No longer held at the change step (unplaced, so 401 for "no post", not 403).
        assert (await officer.get("/cases")).status_code != 403
        assert await _authenticated(officer)


async def test_an_administrator_cannot_reset_themselves_this_way(ctx):
    _, client = ctx
    async with client() as admin:
        await admin.post("/auth/login", json={"email": "recovery.admin@specimen.invalid", "password": ADMIN})
        me = next(u for u in (await admin.get("/admin/users")).json() if u["email"] == "recovery.admin@specimen.invalid")
        refused = await admin.post(f"/admin/users/{me['user_id']}/temporary-password")
        # Policy rule `self-administration` (ADR 0049): change it in Settings instead.
        assert refused.status_code == 403 and refused.json()["detail"] == "self_administration"


async def test_an_emailed_link_resets_once_and_the_answer_never_reveals_an_account(ctx):
    app, client = ctx
    async with client() as c:
        email = await _officer(c)
        c.cookies.clear()
        assert (await c.get("/auth/forgot")).json() == {"email_enabled": True}
        known = await c.post("/auth/forgot", json={"email": email.upper()})
        unknown = await c.post("/auth/forgot", json={"email": "nobody@specimen.invalid"})
        assert known.status_code == unknown.status_code == 202
        assert known.json() == unknown.json()
        assert len(app.state.mailer.sent) == 1 and app.state.mailer.sent[0].to == email
        token = app.state.mailer.sent[0].body.split("token=")[1].split()[0]

        assert (await c.post("/auth/reset", json={"token": token, "new_password": NEW})).status_code == 200
        again = await c.post("/auth/reset", json={"token": token, "new_password": "another long password"})
        assert again.status_code == 409 and again.json()["detail"] == "reset_link_invalid"
        assert (await c.post("/auth/login", json={"email": email, "password": NEW})).status_code == 200


async def test_without_email_configured_forgot_says_so(ctx):
    app, client = ctx
    app.state.mailer = None
    async with client() as c:
        assert (await c.get("/auth/forgot")).json() == {"email_enabled": False}
        assert (await c.post("/auth/forgot", json={"email": "a@specimen.invalid"})).status_code == 404


async def test_a_backup_code_replaces_the_lost_passkey_once(ctx):
    _, client = ctx
    device = SoftAuthenticator()
    async with client() as c:
        email = await _officer(c)
        begun = (await c.post("/auth/passkeys/register/options")).json()
        await c.post("/auth/passkeys/register", json={"challenge_id": begun["challenge_id"],
                                                      "credential": device.create(begun["options"])})
        await c.post("/auth/passkeys/required", json={"required": True})
        codes = (await c.post("/auth/passkeys/recovery-codes")).json()["codes"]
        assert len(codes) == 10 and len(set(codes)) == 10
        assert (await c.get("/auth/passkeys")).json()["recovery_codes_left"] == 10
        c.cookies.clear()

        step = (await c.post("/auth/login", json={"email": email, "password": PASSWORD})).json()
        assert step["second_factor"]
        bad = await c.post("/auth/passkeys/second-factor/code", json={"challenge_id": step["challenge_id"], "code": "zzzzz-zzzzz"})
        assert bad.status_code == 401
        step = (await c.post("/auth/login", json={"email": email, "password": PASSWORD})).json()
        ok = await c.post("/auth/passkeys/second-factor/code", json={"challenge_id": step["challenge_id"], "code": codes[0].upper()})
        assert ok.status_code == 200 and await _authenticated(c)
        assert (await c.get("/auth/passkeys")).json()["recovery_codes_left"] == 9

        c.cookies.clear()
        step = (await c.post("/auth/login", json={"email": email, "password": PASSWORD})).json()
        reused = await c.post("/auth/passkeys/second-factor/code", json={"challenge_id": step["challenge_id"], "code": codes[0]})
        assert reused.status_code == 401, "a backup code worked twice"


async def test_regenerating_backup_codes_voids_the_old_set(ctx):
    _, client = ctx
    async with client() as c:
        await _officer(c)
        old = (await c.post("/auth/passkeys/recovery-codes")).json()["codes"]
        new = (await c.post("/auth/passkeys/recovery-codes")).json()["codes"]
        assert not set(old) & set(new)
        assert (await c.get("/auth/passkeys")).json()["recovery_codes_left"] == 10


async def test_a_session_from_before_tokens_carried_their_issue_time_ends_on_a_change(ctx, live_settings):
    """Old tokens have no `iat`; they must count as issued at the dawn of time."""
    import base64
    import hashlib
    import hmac
    import json
    from datetime import datetime, timezone

    _, client = ctx
    async with client() as c:
        email = await _officer(c)
        owner = create_async_engine(live_settings.owner_dsn)
        async with owner.begin() as conn:
            user_id = str((await conn.execute(sa.text("SELECT id FROM app_user WHERE email = :e"), {"e": email})).scalar_one())
            await conn.execute(sa.text("UPDATE app_user SET password_changed_at = :t WHERE id = :u"),
                               {"t": datetime.now(timezone.utc), "u": user_id})
        await owner.dispose()
        b64 = lambda raw: base64.urlsafe_b64encode(raw).rstrip(b"=").decode()  # noqa: E731
        payload = b64(json.dumps({"exp": 4102444800, "sub": user_id}, separators=(",", ":"), sort_keys=True).encode())
        key = live_settings.ordin_session_secret.get_secret_value().encode()
        legacy = f"{payload}.{b64(hmac.new(key, payload.encode(), hashlib.sha256).digest())}"
        c.cookies.clear()
        c.cookies.set("ordin_session", legacy)
        assert not await _authenticated(c)
