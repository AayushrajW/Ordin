"""View as (ADR 0043).

  VIEWAS-01 outside explore mode "view as" does not exist; inside it, nothing done while
            viewing is ever recorded in the viewed person's name, and nothing can be written
"""
import sqlalchemy as sa

from sentinel.registry import Severity, scenario
from sentinel.scenarios_exceptional import _sign_in
from sentinel.scenarios_postings import _person

SLICE = "admin-demo"


@scenario(
    id="VIEWAS-01",
    invariant="Viewing as someone is explore-only, read-only, and never attributed to the person viewed (ADR 0043)",
    setup="An administrator asks to view as an officer, reads that officer's case list, and tries to write.",
    expected="Outside explore mode: refused, and a token carrying the claim opens nothing. Inside: every decision "
             "row names the administrator, and the write is refused.",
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
        started = await ctx.client.post("/session/view-as", json={"user_id": officer})
        if not settings.ordin_admin_explore:
            assert started.status_code == 404, f"view-as answered {started.status_code} outside explore mode"
            token = SimulatedSubjectProvider(settings.ordin_session_secret).issue(admin, view_as=officer)
            ctx.client.cookies.set(COOKIE_NAME, token)
            assert (await ctx.client.get("/cases")).status_code == 401, "a view-as token opened a session"
            return "refused outside explore mode; a signed view-as token opens nothing"
        assert started.status_code == 200, started.text
        assert (await ctx.client.get("/cases")).status_code == 200
        write = await ctx.client.post("/cases", json={"reference": "SNT-VIEWAS"})
        assert write.status_code == 403, f"a write while viewing answered {write.status_code}"
        async with ctx.engine.connect() as conn:
            named = set((await conn.execute(sa.text(
                "SELECT DISTINCT CAST(subject_user_id AS text) FROM policy_decision WHERE seq > :b"),
                {"b": before})).scalars())
        assert officer not in named, "a decision was recorded in the viewed officer's name"
        await ctx.client.delete("/session/view-as")
    return "explore mode: read-only, and every decision named the administrator"
