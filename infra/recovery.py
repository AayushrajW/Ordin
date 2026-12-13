"""Password change, temporary passwords, reset links and backup codes (slice 13).

Every path ends the same way: a new Argon2id hash, `password_changed_at` = now (which
ends every older session), the lockout cleared. A reset link and a backup code are
single use and stored only as a digest, so a copy of the database holds nothing that
can be presented.
"""
from __future__ import annotations

import hashlib
import hmac
import secrets
import uuid
from datetime import datetime, timedelta

import sqlalchemy as sa

from infra.passwords import hash_password, verify_password

RESET_LIFETIME = timedelta(minutes=30)
RECOVERY_CODE_COUNT = 10
_CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"  # no 0/o, 1/l/i


class RecoveryRefused(Exception):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


async def set_password(conn, user_id: str, new_password: str, *, at: datetime, must_change: bool = False) -> None:
    hashed = hash_password(new_password)  # raises PasswordRejected for a weak one
    await conn.execute(
        sa.text("UPDATE app_user SET password_hash = :h, password_changed_at = :at, "
                "must_change_password = :m, failed_attempts = 0, locked_until = NULL WHERE id = :u"),
        {"h": hashed, "at": at, "m": must_change, "u": user_id},
    )


async def change_password(conn, user_id: str, *, current: str, new: str, at: datetime) -> None:
    stored = (await conn.execute(sa.text("SELECT password_hash FROM app_user WHERE id = :u AND is_active"),
                                 {"u": user_id})).scalar_one_or_none()
    if stored is None or not verify_password(stored, current):
        raise RecoveryRefused("current_password_wrong")
    if current == new:
        raise RecoveryRefused("password_unchanged")
    await set_password(conn, user_id, new, at=at)


def temporary_password() -> str:
    return "-".join("".join(secrets.choice(_CODE_ALPHABET) for _ in range(4)) for _ in range(4))


def _token_hash(token: str) -> bytes:
    return hashlib.sha256(token.encode("utf-8")).digest()


async def create_reset(conn, email: str, *, at: datetime) -> tuple[str, str] | None:
    """(token, address) for an active account with this e-mail, else None."""
    from infra.accounts import normalise_email

    row = (await conn.execute(sa.text(
        "SELECT id, email FROM app_user WHERE lower(email) = :e AND is_active AND email IS NOT NULL"),
        {"e": normalise_email(email)})).one_or_none()
    if row is None:
        return None
    await conn.execute(sa.text("DELETE FROM password_reset WHERE user_id = :u OR expires_at < :at"),
                       {"u": row[0], "at": at})
    token = secrets.token_urlsafe(32)
    await conn.execute(sa.text("INSERT INTO password_reset (token_hash, user_id, expires_at) VALUES (:t, :u, :e)"),
                       {"t": _token_hash(token), "u": row[0], "e": at + RESET_LIFETIME})
    return token, row[1]


async def use_reset(conn, token: str, new_password: str, *, at: datetime) -> str:
    row = (await conn.execute(sa.text(
        "DELETE FROM password_reset WHERE token_hash = :t RETURNING user_id, expires_at"),
        {"t": _token_hash(token or "")})).one_or_none()
    if row is None or row[1] < at:
        raise RecoveryRefused("reset_link_invalid")
    await set_password(conn, str(row[0]), new_password, at=at)
    return str(row[0])


def _code_hash(secret: bytes, code: str) -> bytes:
    normalised = code.strip().lower().replace(" ", "").replace("-", "")
    return hmac.new(secret, normalised.encode("utf-8"), hashlib.sha256).digest()


async def new_recovery_codes(conn, user_id: str, secret: bytes) -> list[str]:
    """Ten fresh codes, replacing any earlier set. Returned once; stored only as HMACs."""
    codes = ["-".join("".join(secrets.choice(_CODE_ALPHABET) for _ in range(5)) for _ in range(2))
             for _ in range(RECOVERY_CODE_COUNT)]
    await conn.execute(sa.text("DELETE FROM recovery_code WHERE user_id = :u"), {"u": user_id})
    for code in codes:
        await conn.execute(sa.text("INSERT INTO recovery_code (id, user_id, code_hash) VALUES (:i, :u, :h)"),
                           {"i": uuid.uuid4(), "u": user_id, "h": _code_hash(secret, code)})
    return codes


async def use_recovery_code(conn, user_id: str, code: str, secret: bytes, *, at: datetime) -> bool:
    used = (await conn.execute(sa.text(
        "UPDATE recovery_code SET used_at = :at WHERE user_id = :u AND code_hash = :h AND used_at IS NULL "
        "RETURNING id"), {"at": at, "u": user_id, "h": _code_hash(secret, code)})).scalar_one_or_none()
    return used is not None


async def remaining_recovery_codes(conn, user_id: str) -> int:
    return (await conn.execute(sa.text(
        "SELECT count(*) FROM recovery_code WHERE user_id = :u AND used_at IS NULL"), {"u": user_id})).scalar_one()
