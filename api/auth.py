"""Real authentication: proving which account you are.

The session cookie this issues is **byte-identical in kind** to the one the specimen
switcher issues. That is the point. `infra/subject_provider.py` mints a signed token
carrying a user id; `api/deps.require_subject` re-resolves the seven dimensions from the
database on every request and never trusts the token for anything but *who*. So
replacing "click a name" with "present a password" changes one boundary and leaves the
authorization model, the policy evaluator, the SQL filter, the disclosure class and every
Sentinel scenario untouched.

**Signup grants nothing.** It creates an account with no post, which means no
organization, no jurisdiction and no clearance, which means `load_subject` returns None
and every authorized query is empty. An administrator places the account afterwards. The
sequence is honest: you are who you say you are, and you have been given nothing yet.

**Failures are uniform.** Every unsuccessful login returns the same message and the same
status. "No such account" and "wrong password" are different answers to *does this person
work here*, and an unauthenticated caller must not be able to ask it. The enumerated
reason goes to the structured log for the operator, never to the response.

Invariant 12: no handler here logs an email address or a password. `user_id` and an
enumerated outcome only.
"""
import logging

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

from api.deps import provider
from infra.accounts import (
    GENERIC_FAILURE,
    AuthFailure,
    authenticate,
    create_account,
)
from infra.authz import load_subject
from infra.passwords import MAX_LENGTH, MIN_LENGTH, PasswordRejected
from sqlalchemy.exc import IntegrityError
from infra.subject_provider import COOKIE_NAME, DEFAULT_LIFETIME

log = logging.getLogger("ordin.api.auth")
router = APIRouter(tags=["auth"], prefix="/auth")


class SignupRequest(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=MIN_LENGTH, max_length=MAX_LENGTH)
    display_name: str = Field(min_length=1, max_length=120)


class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=1, max_length=MAX_LENGTH)


class StatusOut(BaseModel):
    authenticated: bool
    placed: bool
    display_name: str | None = None
    awaiting_placement: bool = False
    # An administrator issued a temporary password: nothing opens until it is replaced.
    must_change_password: bool = False


def _set_session(request: Request, response: Response, user_id: str) -> None:
    token = provider(request).issue(user_id)
    response.set_cookie(
        COOKIE_NAME,
        token,
        httponly=True,
        samesite="lax",
        secure=request.app.state.settings.ordin_env != "dev",
        max_age=int(DEFAULT_LIFETIME.total_seconds()),
        path="/",
    )


@router.post("/signup", status_code=201)
async def signup(body: SignupRequest, request: Request):
    """Create an account. Issues no session: an unplaced account has nothing to open.

    A duplicate address and a malformed one return the same 400 with the same text, so
    the form cannot be used to discover who already has an account here.

    **Signing up grants nothing, and that is the whole point.** This briefly
    auto-promoted the first account to the administrative post with clearance 3 when no
    placed user existed, "so the system can be configured from scratch". The effect was
    that whoever reached /signup first on a fresh deployment owned the system - every
    account it can place, every designation it can make, every grant it can issue. It is
    a race with no lock, won by a stranger with a browser.

    It also contradicted the claim this product is built on, asserted three lines above
    in `infra/accounts.create_account`, in this module's own header, and on the login
    screen: an account holds no post, so it reaches nothing until an administrator
    places it.

    The bootstrap problem is real and already solved, deliberately off the network:
    `python tasks.py admin` creates the first administrator from the command line, by
    somebody who already has shell access to the machine and the database. That is a
    person the threat model does not defend against; an anonymous HTTP caller is.
    """
    engine = request.app.state.engine
    try:
        async with engine.begin() as conn:
            user_id = await create_account(
                conn,
                email=body.email,
                password=body.password,
                display_name=body.display_name,
            )
    except PasswordRejected as exc:
        raise HTTPException(status_code=400, detail=f"password {exc}") from None
    except (ValueError, IntegrityError):
        # Deliberately indistinguishable from a rejected address. See the docstring.
        raise HTTPException(
            status_code=400,
            detail="that address cannot be registered",
        ) from None

    log.info("account created", extra={"user_id": user_id})
    return {
        "created": True,
        "awaiting_placement": True,
        "note": (
            "The account exists and holds no post, so it can open nothing until an "
            "administrator places it."
        ),
    }


@router.post("/login")
async def login(body: LoginRequest, request: Request, response: Response):
    engine = request.app.state.engine
    async with engine.begin() as conn:
        result = await authenticate(conn, email=body.email, password=body.password)

    if not result.ok:
        log.info(
            "login refused",
            extra={"outcome": (result.failure or AuthFailure.BAD_PASSWORD).value},
        )
        raise HTTPException(status_code=401, detail=GENERIC_FAILURE)

    # **A password alone opens nothing for an account that requires its fingerprint**
    # (ADR 0036). No session is issued; the caller gets a single-use challenge that only
    # one of this account's own passkeys can answer.
    import sqlalchemy as sa

    from api.passkeys import relying_party
    from infra.passkeys import authentication_options, now

    async with engine.begin() as conn:
        required = (await conn.execute(sa.text(
            "SELECT u.require_second_factor AND EXISTS (SELECT 1 FROM passkey_credential p "
            "WHERE p.user_id = u.id) FROM app_user u WHERE u.id = :u"), {"u": result.user_id})).scalar_one()
        if required:
            step = await authentication_options(conn, relying_party(request), purpose="second_factor",
                                                user_id=result.user_id, at=now())
    if required:
        log.info("login awaiting second factor", extra={"user_id": result.user_id})
        return {"opened": False, "second_factor": True, **step}

    _set_session(request, response, result.user_id)

    async with engine.connect() as conn:
        subject = await load_subject(conn, result.user_id)
        must_change = (await conn.execute(sa.text(
            "SELECT must_change_password FROM app_user WHERE id = :u"), {"u": result.user_id})).scalar_one()

    log.info(
        "login",
        extra={"user_id": result.user_id, "placed": subject is not None},
    )
    return {"opened": True, "placed": subject is not None, "must_change_password": bool(must_change)}


@router.post("/logout")
async def logout(response: Response):
    response.delete_cookie(COOKIE_NAME, path="/")
    return {"closed": True}


@router.get("/status")
async def status(request: Request) -> StatusOut:
    """Who this cookie is, without requiring that they can open anything.

    `require_subject` refuses an account with no post, which is correct for every other
    route and useless here: after a successful login the person needs to be told they are
    awaiting placement rather than bounced back to the login form for ever.
    """
    token = request.cookies.get(COOKIE_NAME)
    user_id = provider(request).parse(token)
    if not user_id:
        return StatusOut(authenticated=False, placed=False)

    import sqlalchemy as sa
    from fastapi import HTTPException as _Refused

    from api.deps import require_current_session

    engine = request.app.state.engine
    async with engine.connect() as conn:
        try:
            await require_current_session(conn, request, user_id, token, allow_pending_change=True)
        except _Refused:
            # Issued before the last password change: no longer a session at all.
            return StatusOut(authenticated=False, placed=False)
        row = (
            await conn.execute(
                sa.text("SELECT display_name, must_change_password FROM app_user WHERE id = :i"),
                {"i": user_id},
            )
        ).one_or_none()
        subject = await load_subject(conn, user_id) if row else None

    if row is None:
        return StatusOut(authenticated=False, placed=False)
    return StatusOut(
        authenticated=True,
        placed=subject is not None,
        display_name=row[0],
        awaiting_placement=subject is None,
        must_change_password=bool(row[1]),
    )
