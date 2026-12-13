"""Account recovery routes (slice 13): change your password, forgot password by e-mail.

Logs user ids and enumerated outcomes only - never an address, a password or a link.
"""
import logging
from datetime import datetime, timezone

from fastapi import APIRouter, BackgroundTasks, HTTPException, Request, Response
from pydantic import BaseModel, Field

from api.deps import provider, require_current_session
from infra.mailer import OutgoingMail
from infra.passwords import MAX_LENGTH, MIN_LENGTH, PasswordRejected
from infra.recovery import RecoveryRefused, change_password, create_reset, use_reset
from infra.subject_provider import COOKIE_NAME

log = logging.getLogger("ordin.api.account")
router = APIRouter(tags=["account"], prefix="/auth")


class ChangeRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=MAX_LENGTH)
    new_password: str = Field(min_length=MIN_LENGTH, max_length=MAX_LENGTH)


class ForgotRequest(BaseModel):
    email: str = Field(min_length=3, max_length=320)


class ResetRequest(BaseModel):
    token: str = Field(min_length=10, max_length=200)
    new_password: str = Field(min_length=MIN_LENGTH, max_length=MAX_LENGTH)


@router.post("/password")
async def change_my_password(body: ChangeRequest, request: Request, response: Response):
    """Change your own password - also how a temporary one is replaced. Ends every other
    session of this account; this one is re-issued so the person stays signed in."""
    from api.auth import _set_session

    token = request.cookies.get(COOKIE_NAME)
    user_id = provider(request).parse(token)
    if not user_id:
        raise HTTPException(status_code=401, detail="session_required")
    async with request.app.state.engine.begin() as conn:
        await require_current_session(conn, request, user_id, token, allow_pending_change=True)
        try:
            await change_password(conn, user_id, current=body.current_password, new=body.new_password,
                                  at=datetime.now(timezone.utc))
        except RecoveryRefused as refused:
            raise HTTPException(status_code=409, detail=refused.code) from None
        except PasswordRejected:
            raise HTTPException(status_code=422, detail="password_too_weak") from None
    _set_session(request, response, user_id)
    log.info("password changed", extra={"user_id": user_id})
    return {"changed": True}


@router.get("/forgot")
async def forgot_available(request: Request):
    """Whether e-mailed reset links exist on this deployment. Says nothing about accounts."""
    return {"email_enabled": request.app.state.mailer is not None}


@router.post("/forgot", status_code=202)
async def forgot(body: ForgotRequest, request: Request, background: BackgroundTasks):
    """E-mail a reset link. **The same answer for every address**, existing or not, and
    the mail goes out after the response, so the response time says nothing either."""
    mailer = request.app.state.mailer
    if mailer is None:
        raise HTTPException(status_code=404, detail="email_not_configured")
    async with request.app.state.engine.begin() as conn:
        found = await create_reset(conn, body.email, at=datetime.now(timezone.utc))
    if found is not None:
        token, address = found
        base = request.app.state.settings.ordin_public_url.rstrip("/")
        mail = OutgoingMail(
            to=address,
            subject="Reset your Ordin password",
            body=(
                "Someone asked to reset the password for your Ordin account.\n\n"
                f"To choose a new password, open this link within 30 minutes:\n{base}/reset?token={token}\n\n"
                "It works once. If you did not ask for this, ignore this message - your "
                "password has not changed.\n"
            ),
        )
        background.add_task(mailer.send, mail)
    log.info("password reset requested", extra={"matched": found is not None})
    return {"sent_if_account_exists": True}


@router.post("/reset")
async def reset(body: ResetRequest, request: Request):
    async with request.app.state.engine.begin() as conn:
        try:
            user_id = await use_reset(conn, body.token, body.new_password, at=datetime.now(timezone.utc))
        except RecoveryRefused as refused:
            raise HTTPException(status_code=409, detail=refused.code) from None
        except PasswordRejected:
            raise HTTPException(status_code=422, detail="password_too_weak") from None
    log.info("password reset", extra={"user_id": user_id})
    return {"reset": True}
