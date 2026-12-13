"""Passkeys (WebAuthn) - fingerprint or face sign-in, and an optional second step.

ADR 0036. **No biometric is stored, here or anywhere in Ordin.** The device verifies the
fingerprint and signs a one-time challenge with a private key that never leaves it; the
server stores the matching public key and verifies the signature with the established
`webauthn` library. User verification is *required*, so a signature only exists after
the person passed the device's fingerprint, face or PIN check.

Challenges are single-use and expire in five minutes: consumed with DELETE ... RETURNING,
so a captured response cannot be replayed.
"""
from __future__ import annotations

import json
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import sqlalchemy as sa
from webauthn import (
    generate_authentication_options,
    generate_registration_options,
    options_to_json,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers import base64url_to_bytes
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

CHALLENGE_LIFETIME = timedelta(minutes=5)
MAX_PASSKEYS_PER_ACCOUNT = 10


class PasskeyRefused(Exception):
    """An enumerated refusal. The code is safe to show; nothing else is."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class RelyingParty:
    rp_id: str          # the domain, e.g. "localhost" or "ordin.example.gov.in"
    origin: str         # e.g. "http://localhost:3001" or "https://ordin.example.gov.in"
    name: str = "Ordin"


async def _store_challenge(conn, *, purpose: str, user_id: str | None, challenge: bytes, at: datetime) -> str:
    # Expired ones are swept here rather than by a job: there are only ever a handful.
    await conn.execute(sa.text("DELETE FROM auth_challenge WHERE expires_at < :at"), {"at": at})
    challenge_id = uuid.uuid4()
    await conn.execute(
        sa.text("INSERT INTO auth_challenge (id, purpose, user_id, challenge, expires_at) "
                "VALUES (:i, :p, :u, :c, :e)"),
        {"i": challenge_id, "p": purpose, "u": user_id, "c": challenge, "e": at + CHALLENGE_LIFETIME},
    )
    return str(challenge_id)


async def _take_challenge(conn, *, challenge_id: str, purpose: str, at: datetime):
    try:
        uuid.UUID(str(challenge_id))
    except ValueError:
        raise PasskeyRefused("challenge_invalid") from None
    row = (await conn.execute(
        sa.text("DELETE FROM auth_challenge WHERE id = :i RETURNING purpose, user_id, challenge, expires_at"),
        {"i": challenge_id})).mappings().one_or_none()
    if row is None or row["purpose"] != purpose or row["expires_at"] < at:
        raise PasskeyRefused("challenge_invalid")
    return row


async def registration_options(conn, rp: RelyingParty, *, user_id: str, display_name: str,
                               at: datetime) -> dict:
    existing = (await conn.execute(
        sa.text("SELECT credential_id FROM passkey_credential WHERE user_id = :u"), {"u": user_id})).scalars().all()
    if len(existing) >= MAX_PASSKEYS_PER_ACCOUNT:
        raise PasskeyRefused("too_many_passkeys")
    options = generate_registration_options(
        rp_id=rp.rp_id, rp_name=rp.name, user_name=display_name, user_display_name=display_name,
        user_id=uuid.UUID(str(user_id)).bytes,
        # Discoverable, so it can sign in without typing an email; verification required,
        # so the device must check the fingerprint (or face/PIN), not just a tap.
        authenticator_selection=AuthenticatorSelectionCriteria(
            resident_key=ResidentKeyRequirement.REQUIRED,
            user_verification=UserVerificationRequirement.REQUIRED,
        ),
        exclude_credentials=[PublicKeyCredentialDescriptor(id=bytes(c)) for c in existing],
    )
    challenge_id = await _store_challenge(conn, purpose="register", user_id=user_id,
                                          challenge=options.challenge, at=at)
    return {"challenge_id": challenge_id, "options": json.loads(options_to_json(options))}


async def finish_registration(conn, rp: RelyingParty, *, user_id: str, challenge_id: str,
                              credential: dict, name: str, at: datetime) -> str:
    row = await _take_challenge(conn, challenge_id=challenge_id, purpose="register", at=at)
    if str(row["user_id"]) != str(user_id):
        raise PasskeyRefused("challenge_invalid")
    try:
        verified = verify_registration_response(
            credential=credential, expected_challenge=bytes(row["challenge"]),
            expected_rp_id=rp.rp_id, expected_origin=rp.origin, require_user_verification=True,
        )
    except Exception:  # noqa: BLE001 - the library's message is not for the screen
        raise PasskeyRefused("passkey_not_verified") from None
    passkey_id = uuid.uuid4()
    try:
        await conn.execute(
            sa.text("INSERT INTO passkey_credential (id, user_id, credential_id, public_key, sign_count, name, created_at) "
                    "VALUES (:i, :u, :c, :k, :n, :name, :at)"),
            {"i": passkey_id, "u": user_id, "c": verified.credential_id, "k": verified.credential_public_key,
             "n": verified.sign_count, "name": (name.strip() or "Passkey")[:60], "at": at},
        )
    except sa.exc.IntegrityError:
        raise PasskeyRefused("passkey_already_registered") from None
    return str(passkey_id)


async def authentication_options(conn, rp: RelyingParty, *, purpose: str, user_id: str | None,
                                 at: datetime) -> dict:
    """Options for signing in (any of this deployment's passkeys) or, with a user, for
    the second step after their password (only that account's passkeys)."""
    allow = []
    if user_id is not None:
        ids = (await conn.execute(
            sa.text("SELECT credential_id FROM passkey_credential WHERE user_id = :u"), {"u": user_id})).scalars().all()
        allow = [PublicKeyCredentialDescriptor(id=bytes(c)) for c in ids]
    options = generate_authentication_options(
        rp_id=rp.rp_id, allow_credentials=allow, user_verification=UserVerificationRequirement.REQUIRED,
    )
    challenge_id = await _store_challenge(conn, purpose=purpose, user_id=user_id,
                                          challenge=options.challenge, at=at)
    return {"challenge_id": challenge_id, "options": json.loads(options_to_json(options))}


async def finish_authentication(conn, rp: RelyingParty, *, purpose: str, challenge_id: str,
                                credential: dict, at: datetime) -> str:
    """Verify an assertion and return the account it proves. Refuses generically."""
    row = await _take_challenge(conn, challenge_id=challenge_id, purpose=purpose, at=at)
    try:
        raw_id = base64url_to_bytes(str(credential.get("rawId") or credential.get("id") or ""))
    except Exception:  # noqa: BLE001
        raise PasskeyRefused("passkey_not_verified") from None
    stored = (await conn.execute(
        sa.text("SELECT p.id, p.user_id, p.public_key, p.sign_count, u.is_active, u.locked_until "
                "FROM passkey_credential p JOIN app_user u ON u.id = p.user_id WHERE p.credential_id = :c"),
        {"c": raw_id})).mappings().one_or_none()
    if stored is None:
        raise PasskeyRefused("passkey_not_verified")
    if row["user_id"] is not None and str(row["user_id"]) != str(stored["user_id"]):
        # The second step must be this account's own passkey, not anyone's.
        raise PasskeyRefused("passkey_not_verified")
    try:
        verified = verify_authentication_response(
            credential=credential, expected_challenge=bytes(row["challenge"]),
            expected_rp_id=rp.rp_id, expected_origin=rp.origin,
            credential_public_key=bytes(stored["public_key"]),
            credential_current_sign_count=stored["sign_count"], require_user_verification=True,
        )
    except Exception:  # noqa: BLE001 - includes a counter that went backwards (a cloned key)
        raise PasskeyRefused("passkey_not_verified") from None
    if not stored["is_active"] or (stored["locked_until"] is not None and stored["locked_until"] > at):
        raise PasskeyRefused("passkey_not_verified")
    await conn.execute(
        sa.text("UPDATE passkey_credential SET sign_count = :n, last_used_at = :at WHERE id = :i"),
        {"n": verified.new_sign_count, "at": at, "i": stored["id"]},
    )
    return str(stored["user_id"])


def now() -> datetime:
    return datetime.now(timezone.utc)
