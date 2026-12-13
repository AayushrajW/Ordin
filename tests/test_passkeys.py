"""Passkeys: fingerprint sign-in and the optional second step (ADR 0036).

A software authenticator stands in for the phone: a P-256 key pair, the CBOR and
authenticator-data layout the WebAuthn standard defines, and an ECDSA signature over
authenticatorData || SHA-256(clientDataJSON). It produces exactly what a browser would
send, so these tests drive the real verification path - including the refusals a real
attacker would try: a replayed response, the wrong website, a skipped fingerprint check,
and another account's passkey presented as the second step.
"""
import base64
import hashlib
import json
import os
import uuid

import cbor2
import httpx
import pytest
import sqlalchemy as sa
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from sqlalchemy.ext.asyncio import create_async_engine

from api.main import create_app

pytestmark = pytest.mark.requires_db

PASSWORD = "a-perfectly-long-password"
ADMIN = "administrator password here"


def b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


class SoftAuthenticator:
    def __init__(self, rp_id: str = "localhost", origin: str = "http://localhost:3001") -> None:
        self.rp_id, self.origin = rp_id, origin
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.credential_id = os.urandom(16)
        self.counter = 0
        self.user_handle = b""

    def create(self, options: dict) -> dict:
        self.user_handle = base64.urlsafe_b64decode(options["user"]["id"] + "==")
        client = json.dumps({"type": "webauthn.create", "challenge": options["challenge"],
                             "origin": self.origin, "crossOrigin": False}).encode()
        numbers = self.key.public_key().public_numbers()
        cose = cbor2.dumps({1: 2, 3: -7, -1: 1, -2: numbers.x.to_bytes(32, "big"), -3: numbers.y.to_bytes(32, "big")})
        auth = (hashlib.sha256(self.rp_id.encode()).digest() + bytes([0x45]) + self.counter.to_bytes(4, "big")
                + b"\0" * 16 + len(self.credential_id).to_bytes(2, "big") + self.credential_id + cose)
        attestation = cbor2.dumps({"fmt": "none", "attStmt": {}, "authData": auth})
        return {"id": b64(self.credential_id), "rawId": b64(self.credential_id), "type": "public-key",
                "response": {"clientDataJSON": b64(client), "attestationObject": b64(attestation)}}

    def get(self, options: dict, *, verified: bool = True, origin: str | None = None) -> dict:
        self.counter += 1
        client = json.dumps({"type": "webauthn.get", "challenge": options["challenge"],
                             "origin": origin or self.origin, "crossOrigin": False}).encode()
        flags = 0x05 if verified else 0x01  # UP | UV, or UP alone (no fingerprint check)
        auth = hashlib.sha256(self.rp_id.encode()).digest() + bytes([flags]) + self.counter.to_bytes(4, "big")
        signature = self.key.sign(auth + hashlib.sha256(client).digest(), ec.ECDSA(hashes.SHA256()))
        return {"id": b64(self.credential_id), "rawId": b64(self.credential_id), "type": "public-key",
                "response": {"clientDataJSON": b64(client), "authenticatorData": b64(auth),
                             "signature": b64(signature), "userHandle": b64(self.user_handle)}}


@pytest.fixture
async def api(live_settings):
    import admin as admin_module
    import seed as seed_module

    await seed_module.seed()
    await admin_module.ensure_admin(email="passkey.admin@specimen.invalid", password=ADMIN,
                                    display_name="Passkey Admin", settings=live_settings)
    app = create_app(live_settings)
    engine = create_async_engine(live_settings.app_dsn)
    app.state.engine = engine
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as client:
        yield client
    await engine.dispose()


async def _account(client) -> str:
    email = f"{uuid.uuid4().hex[:10]}@specimen.invalid"
    assert (await client.post("/auth/signup", json={"email": email, "password": PASSWORD,
                                                    "display_name": "Passkey Officer"})).status_code == 201
    assert (await client.post("/auth/login", json={"email": email, "password": PASSWORD})).status_code == 200
    return email


async def _register(client, device: SoftAuthenticator) -> None:
    begun = (await client.post("/auth/passkeys/register/options")).json()
    done = await client.post("/auth/passkeys/register", json={
        "challenge_id": begun["challenge_id"], "credential": device.create(begun["options"]), "name": "Phone"})
    assert done.status_code == 201, done.text


async def _signed_in(client) -> bool:
    return (await client.get("/auth/status")).json()["authenticated"]


async def test_a_registered_passkey_signs_in_alone(api):
    device = SoftAuthenticator()
    await _account(api)
    await _register(api, device)
    await api.post("/auth/logout")
    api.cookies.clear()
    assert not await _signed_in(api)

    begun = (await api.post("/auth/passkeys/login/options")).json()
    opened = await api.post("/auth/passkeys/login", json={
        "challenge_id": begun["challenge_id"], "credential": device.get(begun["options"])})
    assert opened.status_code == 200, opened.text
    assert await _signed_in(api)


async def test_a_replayed_response_is_refused(api):
    device = SoftAuthenticator()
    await _account(api)
    await _register(api, device)
    begun = (await api.post("/auth/passkeys/login/options")).json()
    response = device.get(begun["options"])
    assert (await api.post("/auth/passkeys/login", json={"challenge_id": begun["challenge_id"], "credential": response})).status_code == 200
    replay = await api.post("/auth/passkeys/login", json={"challenge_id": begun["challenge_id"], "credential": response})
    assert replay.status_code == 401


async def test_another_website_and_a_skipped_fingerprint_check_are_refused(api):
    device = SoftAuthenticator()
    await _account(api)
    await _register(api, device)
    for kwargs in ({"origin": "https://phishing.example"}, {"verified": False}):
        begun = (await api.post("/auth/passkeys/login/options")).json()
        refused = await api.post("/auth/passkeys/login", json={
            "challenge_id": begun["challenge_id"], "credential": device.get(begun["options"], **kwargs)})
        assert refused.status_code == 401, kwargs


async def test_a_required_second_step_means_a_password_alone_opens_nothing(api):
    device = SoftAuthenticator()
    email = await _account(api)
    await _register(api, device)
    assert (await api.post("/auth/passkeys/required", json={"required": True})).status_code == 200
    await api.post("/auth/logout")
    api.cookies.clear()

    first = await api.post("/auth/login", json={"email": email, "password": PASSWORD})
    assert first.status_code == 200
    body = first.json()
    assert body["second_factor"] is True and body["opened"] is False
    assert "ordin_session" not in first.cookies
    assert not await _signed_in(api)

    second = await api.post("/auth/passkeys/second-factor", json={
        "challenge_id": body["challenge_id"], "credential": device.get(body["options"])})
    assert second.status_code == 200, second.text
    assert await _signed_in(api)


async def test_someone_elses_passkey_cannot_be_the_second_step(api):
    mine, theirs = SoftAuthenticator(), SoftAuthenticator()
    await _account(api)
    await _register(api, theirs)
    api.cookies.clear()
    email = await _account(api)
    await _register(api, mine)
    await api.post("/auth/passkeys/required", json={"required": True})
    api.cookies.clear()

    body = (await api.post("/auth/login", json={"email": email, "password": PASSWORD})).json()
    refused = await api.post("/auth/passkeys/second-factor", json={
        "challenge_id": body["challenge_id"], "credential": theirs.get(body["options"])})
    assert refused.status_code == 401
    assert not await _signed_in(api)


async def test_it_cannot_be_required_without_a_passkey_nor_left_without_one(api):
    device = SoftAuthenticator()
    await _account(api)
    refused = await api.post("/auth/passkeys/required", json={"required": True})
    assert refused.status_code == 409 and refused.json()["detail"] == "no_passkey_registered"
    await _register(api, device)
    await api.post("/auth/passkeys/required", json={"required": True})
    only = (await api.get("/auth/passkeys")).json()["passkeys"][0]["id"]
    kept = await api.delete(f"/auth/passkeys/{only}")
    assert kept.status_code == 409 and kept.json()["detail"] == "last_passkey_required"


async def test_an_administrator_can_require_it_and_sees_who_has_passkeys(api):
    device = SoftAuthenticator()
    email = await _account(api)
    await _register(api, device)
    api.cookies.clear()
    await api.post("/auth/login", json={"email": "passkey.admin@specimen.invalid", "password": ADMIN})
    account = next(u for u in (await api.get("/admin/users")).json() if u["email"] == email)
    assert account["passkeys"] == 1 and account["second_factor_required"] is False
    assert (await api.post(f"/admin/users/{account['user_id']}/second-factor", json={"required": True})).status_code == 200
    api.cookies.clear()
    assert (await api.post("/auth/login", json={"email": email, "password": PASSWORD})).json()["second_factor"] is True


async def test_a_suspended_account_cannot_sign_in_with_its_passkey(api, live_settings):
    device = SoftAuthenticator()
    email = await _account(api)
    await _register(api, device)
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        await conn.execute(sa.text("UPDATE app_user SET is_active = false WHERE lower(email) = :e"), {"e": email})
    await owner.dispose()
    api.cookies.clear()
    begun = (await api.post("/auth/passkeys/login/options")).json()
    refused = await api.post("/auth/passkeys/login", json={
        "challenge_id": begun["challenge_id"], "credential": device.get(begun["options"])})
    assert refused.status_code == 401
