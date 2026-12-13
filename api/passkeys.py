"""Passkey routes: register a fingerprint/face passkey, sign in with it, and the second
step after a password (ADR 0036). Logs user ids and enumerated outcomes only.

These are not case events, so - like placing an account - they are recorded in the
application log rather than on the case audit chain, whose row shape is fixed.
"""
import logging

import sqlalchemy as sa
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

from api.deps import provider
from infra.passkeys import (
    PasskeyRefused,
    RelyingParty,
    authentication_options,
    finish_authentication,
    finish_registration,
    now,
    registration_options,
)
from infra.subject_provider import COOKIE_NAME

log = logging.getLogger("ordin.api.passkeys")
router = APIRouter(tags=["passkeys"], prefix="/auth/passkeys")
GENERIC = "That passkey could not be verified."


def relying_party(request: Request) -> RelyingParty:
    settings = request.app.state.settings
    origins = [o.strip() for o in settings.ordin_webauthn_origin.split(",") if o.strip()]
    return RelyingParty(rp_id=settings.ordin_webauthn_rp_id, origin=origins if len(origins) > 1 else origins[0])


async def _account(request: Request, conn) -> dict:
    """The signed-in account - placed or not - or 401."""
    from api.deps import require_current_session

    token = request.cookies.get(COOKIE_NAME)
    user_id = provider(request).parse(token)
    if not user_id:
        raise HTTPException(status_code=401, detail="session_required")
    await require_current_session(conn, request, user_id, token)
    row = (await conn.execute(sa.text(
        "SELECT id, display_name, require_second_factor FROM app_user WHERE id = :u AND is_active"),
        {"u": user_id})).mappings().one_or_none()
    if row is None:
        raise HTTPException(status_code=401, detail="session_required")
    return dict(row)


class Ceremony(BaseModel):
    challenge_id: str = Field(max_length=64)
    credential: dict
    name: str = Field(default="", max_length=60)


class Required(BaseModel):
    required: bool


@router.get("")
async def my_passkeys(request: Request):
    async with request.app.state.engine.connect() as conn:
        account = await _account(request, conn)
        rows = (await conn.execute(sa.text(
            "SELECT id, name, created_at, last_used_at FROM passkey_credential WHERE user_id = :u "
            "ORDER BY created_at"), {"u": account["id"]})).mappings().all()
    from infra.recovery import remaining_recovery_codes

    async with request.app.state.engine.connect() as conn2:
        codes_left = await remaining_recovery_codes(conn2, str(account["id"]))
    return {
        "recovery_codes_left": codes_left,
        "required": account["require_second_factor"],
        "passkeys": [{"id": str(r["id"]), "name": r["name"], "created_at": r["created_at"].isoformat(),
                      "last_used_at": r["last_used_at"].isoformat() if r["last_used_at"] else None} for r in rows],
    }


@router.post("/register/options")
async def register_options(request: Request):
    async with request.app.state.engine.begin() as conn:
        account = await _account(request, conn)
        try:
            return await registration_options(conn, relying_party(request), user_id=str(account["id"]),
                                              display_name=account["display_name"], at=now())
        except PasskeyRefused as refused:
            raise HTTPException(status_code=409, detail=refused.code) from None


@router.post("/register", status_code=201)
async def register(body: Ceremony, request: Request):
    async with request.app.state.engine.begin() as conn:
        account = await _account(request, conn)
        try:
            passkey_id = await finish_registration(
                conn, relying_party(request), user_id=str(account["id"]), challenge_id=body.challenge_id,
                credential=body.credential, name=body.name, at=now())
        except PasskeyRefused as refused:
            raise HTTPException(status_code=422, detail=refused.code) from None
    log.info("passkey registered", extra={"user_id": str(account["id"])})
    return {"id": passkey_id}


@router.delete("/{passkey_id}")
async def remove(passkey_id: str, request: Request):
    async with request.app.state.engine.begin() as conn:
        account = await _account(request, conn)
        count = (await conn.execute(sa.text(
            "SELECT count(*) FROM passkey_credential WHERE user_id = :u"), {"u": account["id"]})).scalar_one()
        if account["require_second_factor"] and count <= 1:
            # Removing the last passkey of an account that requires one would lock it out.
            raise HTTPException(status_code=409, detail="last_passkey_required")
        try:
            gone = (await conn.execute(sa.text(
                "DELETE FROM passkey_credential WHERE id = CAST(:i AS uuid) AND user_id = :u RETURNING id"),
                {"i": passkey_id, "u": account["id"]})).scalar_one_or_none()
        except sa.exc.DBAPIError:
            gone = None
    if gone is None:
        raise HTTPException(status_code=404, detail="not_found")
    log.info("passkey removed", extra={"user_id": str(account["id"])})
    return {"removed": True}


@router.post("/required")
async def set_required(body: Required, request: Request):
    """Turn the fingerprint second step on or off for your own account."""
    async with request.app.state.engine.begin() as conn:
        account = await _account(request, conn)
        await _set_required(conn, str(account["id"]), body.required)
    log.info("second factor changed", extra={"user_id": str(account["id"]), "required": body.required})
    return {"required": body.required}


async def _set_required(conn, user_id: str, required: bool) -> None:
    if required:
        count = (await conn.execute(sa.text(
            "SELECT count(*) FROM passkey_credential WHERE user_id = :u"), {"u": user_id})).scalar_one()
        if count == 0:
            # Requiring a passkey the account does not have would lock it out.
            raise HTTPException(status_code=409, detail="no_passkey_registered")
    await conn.execute(sa.text("UPDATE app_user SET require_second_factor = :r WHERE id = :u"),
                       {"r": required, "u": user_id})


@router.post("/recovery-codes")
async def recovery_codes(request: Request):
    """Ten new backup codes, replacing any earlier set. Shown once; stored as HMACs."""
    from infra.recovery import new_recovery_codes

    async with request.app.state.engine.begin() as conn:
        account = await _account(request, conn)
        codes = await new_recovery_codes(conn, str(account["id"]), _code_secret(request))
    log.info("backup codes issued", extra={"user_id": str(account["id"])})
    return {"codes": codes}


def _code_secret(request: Request) -> bytes:
    return request.app.state.settings.ordin_session_secret.get_secret_value().encode() + b"|recovery"


class CodeStep(BaseModel):
    challenge_id: str = Field(max_length=64)
    code: str = Field(min_length=6, max_length=40)


@router.post("/second-factor/code")
async def second_factor_code(body: CodeStep, request: Request, response: Response):
    """The second step answered with a backup code instead of the passkey - for a lost
    or broken phone. Uses the same single-use challenge, so each guess costs a fresh
    password sign-in (and its lockout); each code works once."""
    from api.auth import _set_session
    from infra.authz import load_subject
    from infra.passkeys import _take_challenge
    from infra.recovery import use_recovery_code

    async with request.app.state.engine.begin() as conn:
        try:
            row = await _take_challenge(conn, challenge_id=body.challenge_id, purpose="second_factor", at=now())
        except PasskeyRefused:
            raise HTTPException(status_code=401, detail=GENERIC) from None
        user_id = str(row["user_id"])
        if not await use_recovery_code(conn, user_id, body.code, _code_secret(request), at=now()):
            log.info("backup code refused", extra={"user_id": user_id})
            raise HTTPException(status_code=401, detail=GENERIC)
        _set_session(request, response, user_id)
        placed = await load_subject(conn, user_id) is not None
    log.info("backup code sign-in", extra={"user_id": user_id})
    return {"opened": True, "placed": placed}


@router.post("/login/options")
async def login_options(request: Request):
    async with request.app.state.engine.begin() as conn:
        return await authentication_options(conn, relying_party(request), purpose="login", user_id=None, at=now())


async def _open_session(request: Request, response: Response, conn, *, purpose: str, body: Ceremony) -> dict:
    from api.auth import _set_session
    from infra.authz import load_subject

    try:
        user_id = await finish_authentication(conn, relying_party(request), purpose=purpose,
                                              challenge_id=body.challenge_id, credential=body.credential, at=now())
    except PasskeyRefused:
        log.info("passkey refused", extra={"purpose": purpose})
        raise HTTPException(status_code=401, detail=GENERIC) from None
    _set_session(request, response, user_id)
    placed = await load_subject(conn, user_id) is not None
    log.info("passkey sign-in", extra={"user_id": user_id, "purpose": purpose})
    return {"opened": True, "placed": placed}


@router.post("/login")
async def login(body: Ceremony, request: Request, response: Response):
    """Sign in with a passkey alone. The device has already checked the fingerprint
    (user verification is required), so this is two factors in one gesture."""
    async with request.app.state.engine.begin() as conn:
        return await _open_session(request, response, conn, purpose="login", body=body)


@router.post("/second-factor")
async def second_factor(body: Ceremony, request: Request, response: Response):
    """The step after a correct password, for an account that requires it."""
    async with request.app.state.engine.begin() as conn:
        return await _open_session(request, response, conn, purpose="second_factor", body=body)
