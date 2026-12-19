"""View as (ADR 0043).

  VIEWAS-01 a new administrator can view as nobody, explore mode or not (ADR 0056), and a
            signed token that says otherwise opens nothing
"""
import sqlalchemy as sa

from sentinel.registry import Severity, scenario
from sentinel.scenarios_exceptional import _sign_in
from sentinel.scenarios_postings import _person

SLICE = "admin-view-as"


@scenario(
    id="VIEWAS-01",
    invariant="Viewing as someone belongs to named accounts and does not come with an administrative post (ADR 0056)",
    setup="A newly made administrator asks to view as an officer, lists cases, and presents a signed token that claims it.",
    expected="Refused as if it did not exist, no case is listed, the token opens nothing, and no decision is recorded "
             "in the officer's name.",
    severity=Severity.CRITICAL,
    slice_id=SLICE,
)
async def view_as_is_honest(ctx) -> str:
    from api.config import Settings
    from infra.subject_provider import COOKIE_NAME, SimulatedSubjectProvider

    settings = Settings()
    async with _person(ctx, "io") as (officer, _), _person(ctx, "unit_admin") as (admin, admin_post):
        async with ctx.engine.begin() as conn:
            await conn.execute(sa.text("UPDATE post SET is_administrative = true WHERE id = :p"), {"p": admin_post})
            before = (await conn.execute(sa.text("SELECT coalesce(max(seq), 0) FROM policy_decision"))).scalar_one()
        await _sign_in(ctx, "_unit_admin")
        # An administrative post alone gives none of it, explore mode or not (ADR 0056).
        session = (await ctx.client.get("/session")).json()
        assert session["is_administrative"] and not session["exploring"], "a new administrator was exploring"
        started = await ctx.client.post("/session/view-as", json={"user_id": officer})
        assert started.status_code == 404, f"view-as answered {started.status_code} to a new administrator"
        assert (await ctx.client.get("/demo/roles")).status_code == 404
        assert (await ctx.client.get("/cases")).json() == [], "a new administrator was shown cases"
        token = SimulatedSubjectProvider(settings.ordin_session_secret).issue(admin, view_as=officer)
        ctx.client.cookies.set(COOKIE_NAME, token)
        assert (await ctx.client.get("/cases")).status_code == 401, "a view-as token opened a session"
        async with ctx.engine.connect() as conn:
            named = set((await conn.execute(sa.text(
                "SELECT DISTINCT CAST(subject_user_id AS text) FROM policy_decision WHERE seq > :b"),
                {"b": before})).scalars())
        assert officer not in named, "a decision was recorded in the officer's name"
    return "refused to a new administrator; a signed view-as token opens nothing"
