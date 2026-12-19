"""Session routes — a demo identity switcher, named honestly.

This is **not a login**. There is no credential: anyone who can reach the endpoint can
request a session as any seeded identity. That is accepted risk AR-1, and the UI copy
says so rather than implying otherwise.

The real one is `api/auth.py`, which checks a password and issues the same token. This
switcher now refuses outside `ORDIN_ENV=dev`, because in a deployment it would be a
complete authentication bypass sitting next to a working authentication system.

What it does provide is the property the authorization model needs: the subject is
carried in a token the *server* signed, so a caller cannot name themselves. The
difference between that and a role dropdown is the difference between slice 3 meaning
something and slice 3 being theatre.

The cookie is HttpOnly (script cannot read it), SameSite=Lax (a cross-site page cannot
drive state changes with it, threat SESS-03) and, outside dev, Secure.
"""
import sqlalchemy as sa
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel

from api.deps import provider, require_subject
from domain.subject import Subject
from infra.subject_provider import COOKIE_NAME, DEFAULT_LIFETIME
from infra.tables import app_user, post

router = APIRouter(tags=["session"])


def _dev_only(request: Request) -> None:
    """The specimen switcher must not exist outside development.

    It issues a session for any seeded identity with no credential (AR-1). That is
    acceptable in a demo and is a complete authentication bypass in a deployment, so
    the endpoints are refused rather than merely hidden when `ORDIN_ENV` is not `dev`.
    Hiding them from the UI would leave them reachable by anyone who reads this file,
    which is everyone: the repository is public.
    """
    if request.app.state.settings.ordin_env != "dev":
        raise HTTPException(status_code=404, detail="not_found")


class SubjectOut(BaseModel):
    user_id: str
    display_name: str
    title: str
    organization_id: str
    jurisdiction_id: str
    clearance_level: int
    is_administrative: bool = False
    # Shows the Review screen as home; decides nothing (policies/review.v1.yaml does).
    is_reviewer: bool = False
    # Slice 14: the kind of post and what it may do, so a screen offers only what will
    # be accepted. The API asks the same policy again on every request.
    post_kind: str = ""
    capabilities: list[str] = []
    max_level: int = 0
    # True while ORDIN_ADMIN_EXPLORE gives the administrator every access (ADR 0037).
    exploring: bool = False
    provider: str = "SimulatedSubjectProvider"
    maturity: str = "mvp"
    # Explore mode only (ADR 0043): whom the administrator is viewing as.
    viewing_as: dict | None = None


class SwitchRequest(BaseModel):
    user_id: str


@router.get("/demo/subjects")
async def demo_subjects(request: Request):
    """The seeded identities the switcher offers.

    Deliberately labelled. Anyone looking at this screen should be able to tell it
    is a specimen switcher and not an authentication system.
    """
    _dev_only(request)
    engine = request.app.state.engine
    async with engine.connect() as conn:
        rows = (
            await conn.execute(
                sa.select(
                    app_user.c.id, app_user.c.display_name, post.c.title
                ).select_from(app_user.join(post, post.c.id == app_user.c.post_id))
                .order_by(app_user.c.display_name)
            )
        ).all()
    return {
        "provider": "SimulatedSubjectProvider",
        "maturity": "mvp",
        "production_adapter": "an OIDC identity provider bound to the agency directory",
        "note": "Specimen identities. This is a demo switcher, not a login: no credential is checked.",
        "subjects": [
            {"user_id": str(r.id), "display_name": r.display_name, "title": r.title}
            for r in rows
        ],
    }


@router.post("/session")
async def open_session(body: SwitchRequest, request: Request, response: Response):
    _dev_only(request)
    engine = request.app.state.engine
    async with engine.connect() as conn:
        exists = (
            await conn.execute(sa.select(app_user.c.id).where(app_user.c.id == body.user_id))
        ).scalar_one_or_none()
    if exists is None:
        raise HTTPException(status_code=404, detail="no_such_subject")

    token = provider(request).issue(str(exists))
    response.set_cookie(
        COOKIE_NAME,
        token,
        httponly=True,
        samesite="lax",
        secure=request.app.state.settings.ordin_env != "dev",
        max_age=int(DEFAULT_LIFETIME.total_seconds()),
        path="/",
    )
    return {"opened": True}


@router.delete("/session")
async def close_session(response: Response):
    response.delete_cookie(COOKIE_NAME, path="/")
    return {"closed": True}


class ViewAsRequest(BaseModel):
    user_id: str


def _set_session_cookie(request: Request, response: Response, token: str) -> None:
    response.set_cookie(COOKIE_NAME, token, httponly=True, samesite="lax",
                        secure=request.app.state.settings.ordin_env != "dev",
                        max_age=int(DEFAULT_LIFETIME.total_seconds()), path="/")


@router.post("/session/view-as")
async def start_viewing_as(body: ViewAsRequest, request: Request, response: Response):
    """Show the system exactly as this person sees it - explore mode only (ADR 0043).

    404 outside explore mode, and to anyone not an administrator: the surface does not
    exist for them. The viewed person must be active and not an administrator."""
    import uuid as _uuid

    from api.deps import require_subject
    from domain.enums import AuditAction
    from infra.audit_log import append_audit
    from infra.authz import load_subject

    if not request.app.state.settings.ordin_admin_explore:
        raise HTTPException(status_code=404, detail="not_found")
    from infra.acting import acting_viewer

    now = await require_subject(request)
    # From one role straight to another: while viewing, the administrator is the one
    # `require_subject` found behind the session, and it has just checked that they are one.
    admin_id = acting_viewer.get() or (now.user_id if now.post_is_administrative and now.may_explore else None)
    if admin_id is None or admin_id == body.user_id:
        raise HTTPException(status_code=404, detail="not_found")
    try:
        _uuid.UUID(body.user_id)
    except ValueError:
        raise HTTPException(status_code=404, detail="not_found") from None
    async with request.app.state.engine.begin() as conn:
        target = await load_subject(conn, body.user_id)
        if target is None or not target.is_active or target.post_is_administrative:
            raise HTTPException(status_code=404, detail="no_such_person")
        await append_audit(conn, case_id="-", actor_id=admin_id, action=AuditAction.VIEW_AS_STARTED,
                           object_type="app_user", object_id=body.user_id)
    _set_session_cookie(request, response, provider(request).issue(admin_id, view_as=body.user_id))
    return {"viewing_as": body.user_id}


@router.get("/demo/roles")
async def demo_roles(request: Request, subject: Subject = Depends(require_subject)):
    """The demonstration accounts an administrator can step into, one per kind of post.

    404 outside explore mode and to anybody else, like the act itself."""
    from infra.acting import acting_viewer

    if not request.app.state.settings.ordin_admin_explore or not (
            acting_viewer.get() or (subject.post_is_administrative and subject.may_explore)):
        raise HTTPException(status_code=404, detail="not_found")
    async with request.app.state.engine.connect() as conn:
        rows = (await conn.execute(sa.text(
            "SELECT u.id, u.display_name, p.title, p.kind, p.is_reviewer, j.name AS place, o.name AS organization "
            "FROM app_user u JOIN post p ON p.id = u.post_id JOIN jurisdiction j ON j.id = p.jurisdiction_id "
            "JOIN organization o ON o.id = p.organization_id "
            "WHERE u.is_demo AND u.is_active AND NOT p.is_administrative ORDER BY u.display_name"))).mappings().all()
    return {"acting_as": subject.user_id if acting_viewer.get() else None,
            "roles": [{"user_id": str(r["id"]), "display_name": r["display_name"], "title": r["title"],
                       "kind": "reviewer" if r["is_reviewer"] else r["kind"], "place": r["place"],
                       "organization": r["organization"]} for r in rows]}


@router.delete("/session/view-as")
async def stop_viewing_as(request: Request, response: Response):
    """Back to the administrator's own view."""
    from api.deps import require_subject
    from domain.enums import AuditAction
    from infra.acting import acting_viewer
    from infra.audit_log import append_audit

    token = request.cookies.get(COOKIE_NAME)
    viewed = provider(request).viewing_as(token)
    # Only a view-as session can be ended this way, and only in explore mode: anywhere
    # else this would be a way to renew any session without signing in again.
    if not (request.app.state.settings.ordin_admin_explore and viewed):
        raise HTTPException(status_code=404, detail="not_found")
    await require_subject(request)  # the view-as session must itself still be valid
    admin_id = acting_viewer.get()
    if not admin_id:
        raise HTTPException(status_code=404, detail="not_found")
    async with request.app.state.engine.begin() as conn:
        await append_audit(conn, case_id="-", actor_id=admin_id, action=AuditAction.VIEW_AS_ENDED,
                           object_type="app_user", object_id=viewed)
    _set_session_cookie(request, response, provider(request).issue(admin_id))
    return {"viewing_as": None}


@router.get("/session")
async def current_session(
    request: Request, subject: Subject = Depends(require_subject)
) -> SubjectOut:
    """Who the server thinks you are.

    Every field is read from the database against the id in the signed token. Nothing
    the caller sent is echoed back, so this endpoint cannot be used to make the UI
    display an identity the server does not agree with.
    """
    engine = request.app.state.engine
    async with engine.connect() as conn:
        row = (
            await conn.execute(
                sa.select(app_user.c.display_name, post.c.title, post.c.is_administrative)
                .select_from(app_user.join(post, post.c.id == app_user.c.post_id))
                .where(app_user.c.id == subject.user_id)
            )
        ).one()
    return SubjectOut(
        user_id=subject.user_id,
        display_name=row.display_name,
        title=row.title,
        organization_id=subject.organization_id,
        jurisdiction_id=subject.jurisdiction_id,
        clearance_level=subject.clearance_level,
        # From the post, resolved server-side like every other dimension. The web
        # tier uses it to show a link; the API decides the access by policy.
        is_administrative=subject.post_is_administrative,
        is_reviewer=subject.post_is_reviewer,
        post_kind=subject.post_kind,
        capabilities=sorted(subject.capabilities),
        max_level=subject.max_level,
        exploring=subject.exploring,
        viewing_as=await _viewing_as(request, subject),
    )


async def _viewing_as(request: Request, subject: Subject) -> dict | None:
    """Whom the administrator is viewing as, for the banner; None otherwise."""
    from infra.acting import acting_viewer

    if not acting_viewer.get():
        return None
    async with request.app.state.engine.connect() as conn:
        row = (await conn.execute(sa.text(
            "SELECT u.display_name, u.is_demo, p.title FROM app_user u JOIN post p ON p.id = u.post_id WHERE u.id = :u"),
            {"u": subject.user_id})).one()
    return {"user_id": subject.user_id, "display_name": row.display_name, "title": row.title,
            "demo": row.is_demo}
