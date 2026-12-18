"""The production administrator (ADR 0049, docs/PLAN-PRODUCTION-ADMIN.md).

  ADMIN-SCOPE-01 an administrator of one station cannot place, grant or list beyond its
                 area, and cannot administer itself
  ADMIN-2P-01    an administrative placement and a disposal do nothing until a second
                 administrator approves; the proposer cannot approve
"""
from contextlib import asynccontextmanager

import sqlalchemy as sa

from sentinel.registry import Severity, scenario
from sentinel.scenarios_exceptional import _a_processed_version, _sign_in
from sentinel.scenarios_postings import _person

SLICE = "production-admin"
ORDER = "SNT/Estt/1/2026"


@asynccontextmanager
async def _administrator(ctx):
    """An administrative post at the primary case's station, and its holder."""
    async with _person(ctx, "unit_admin") as (user_id, post_id):
        async with ctx.engine.begin() as conn:
            await conn.execute(sa.text("UPDATE post SET is_administrative = true WHERE id = :p"), {"p": post_id})
        yield user_id


async def _elsewhere(ctx) -> tuple[str, str, str]:
    """An officer posted at a station other than the primary case's, and a case there."""
    async with ctx.engine.begin() as conn:
        case_id, station, org = (await conn.execute(sa.text(
            "SELECT c.id, c.jurisdiction_id, c.organization_id FROM case_record c "
            "WHERE c.jurisdiction_id <> (SELECT jurisdiction_id FROM case_record WHERE id = :p) "
            "  AND c.organization_id = (SELECT organization_id FROM case_record WHERE id = :p) "
            "ORDER BY c.reference LIMIT 1"), {"p": ctx.ids["primary_case"]})).one()
        post = (await conn.execute(sa.text(
            "INSERT INTO post (id, organization_id, jurisdiction_id, title, kind) "
            "VALUES (gen_random_uuid(), :o, :j, 'Specimen io elsewhere', 'io') RETURNING id"),
            {"o": org, "j": station})).scalar_one()
        officer = (await conn.execute(sa.text(
            "INSERT INTO app_user (id, post_id, display_name, clearance_level, is_active) "
            "VALUES (gen_random_uuid(), :p, 'Specimen officer elsewhere', 1, true) RETURNING id"),
            {"p": post})).scalar_one()
    return str(officer), str(case_id), str(station)


@scenario(
    id="ADMIN-SCOPE-01",
    invariant="An administrator administers at or beneath its own post, never itself (ADR 0049)",
    setup="An administrator of one station lists accounts and cases, then tries to rank, place, suspend and grant "
          "beyond its station, and to suspend and grant to itself.",
    expected="Nothing beyond the station is listed; every act beyond it is refused out_of_scope and every act on "
             "itself self_administration; the officer elsewhere is untouched.",
    severity=Severity.CRITICAL,
    slice_id=SLICE,
)
async def an_administrator_stays_in_its_area(ctx) -> str:
    from api.config import Settings

    # Explore mode (development only, ADR 0037) lists everything by definition; it acts
    # under the same rules, so only the listing half depends on it.
    exploring = Settings().ordin_admin_explore
    officer, far_case, far_station = await _elsewhere(ctx)
    async with _administrator(ctx) as admin:
        await _sign_in(ctx, "_unit_admin")
        users = {u["user_id"] for u in (await ctx.client.get("/admin/users")).json()}
        cases = {c["case_id"] for c in (await ctx.client.get("/admin/cases")).json()}
        assert ctx.ids["primary_case"] in cases, "the station's own case was not listed, so this proves nothing"
        if exploring:
            assert officer in users and far_case in cases, "explore mode hid part of the system"
        else:
            assert officer not in users, "an account beyond the station was listed"
            assert far_case not in cases, "a case beyond the station was listed"

        beyond = [
            (f"/admin/users/{officer}/rank", {"rank": "inspector"}),
            (f"/admin/users/{officer}/place", {"role": {"kind": "io", "jurisdiction_id": far_station},
                                               "clearance_level": 1}),
            (f"/admin/users/{officer}/suspend", {}),
            ("/admin/grants", {"grantee_id": ctx.ids["grantee"], "case_id": far_case, "purpose": "review",
                               "days": 1}),
        ]
        for path, body in beyond:
            answer = await ctx.client.post(path, json={**body, "order_reference": ORDER})
            assert answer.status_code == 403 and answer.json()["detail"] == "out_of_scope", \
                f"{path} beyond the area answered {answer.status_code}"
        itself = [
            (f"/admin/users/{admin}/suspend", {}),
            ("/admin/grants", {"grantee_id": admin, "case_id": ctx.ids["primary_case"], "purpose": "a look",
                               "days": 1}),
        ]
        for path, body in itself:
            answer = await ctx.client.post(path, json={**body, "order_reference": ORDER})
            assert answer.status_code == 403 and answer.json()["detail"] == "self_administration", \
                f"{path} on itself answered {answer.status_code}"
    async with ctx.engine.connect() as conn:
        active = (await conn.execute(sa.text("SELECT is_active FROM app_user WHERE id = :u"),
                                     {"u": officer})).scalar_one()
    assert active, "the officer beyond the area was suspended"
    async with ctx.engine.begin() as conn:
        await conn.execute(sa.text("UPDATE app_user SET is_active = false WHERE id = :u"), {"u": officer})
    listed = "explore mode listed everything" if exploring else "nothing listed beyond"
    return f"{len(beyond)} act(s) beyond the station refused, {len(itself)} on itself refused, {listed}"


@scenario(
    id="ADMIN-2P-01",
    invariant="Placing on an administrative post, and disposing of a version, need two administrators (ADR 0049)",
    setup="One administrator proposes to place an officer on an administrative post and to dispose of a "
          "version, then tries to approve both; a second administrator approves.",
    expected="Each proposal answers 202 and changes nothing; the proposer's approval is refused "
             "second_person_required; the second administrator's approval runs the act.",
    severity=Severity.CRITICAL,
    slice_id=SLICE,
)
async def two_administrators_for_the_dangerous_acts(ctx) -> str:
    _, version_id, _ = await _a_processed_version(ctx)
    async with _person(ctx, "io") as (officer, _):
        async with _administrator(ctx) as first:
            ctx.ids["_first_admin"] = first
            async with _administrator(ctx) as second:
                ctx.ids["_second_admin"] = second
                async with ctx.engine.connect() as conn:
                    station = str((await conn.execute(sa.text(
                        "SELECT jurisdiction_id FROM case_record WHERE id = :c"),
                        {"c": ctx.ids["primary_case"]})).scalar_one())

                await _sign_in(ctx, "_first_admin")
                placing = await ctx.client.post(f"/admin/users/{officer}/place", json={
                    "role": {"kind": "unit_admin", "jurisdiction_id": station}, "clearance_level": 1,
                    "order_reference": ORDER})
                assert placing.status_code == 202, f"an administrative placement answered {placing.status_code}"
                disposing = await ctx.client.post(f"/admin/versions/{version_id}/dispose", json={
                    "basis": "erroneous_upload", "order_reference": ORDER})
                assert disposing.status_code == 202, f"a disposal answered {disposing.status_code}"
                proposals = [placing.json()["proposal_id"], disposing.json()["proposal_id"]]

                async def state() -> tuple[bool, str]:
                    async with ctx.engine.connect() as conn:
                        administrative = (await conn.execute(sa.text(
                            "SELECT coalesce(bool_or(p.is_administrative), false) FROM app_user u "
                            "JOIN post p ON p.id = u.post_id WHERE u.id = :u"), {"u": officer})).scalar_one()
                        lifecycle = (await conn.execute(sa.text(
                            "SELECT lifecycle_state FROM document_version WHERE id = :v"),
                            {"v": version_id})).scalar_one()
                    return administrative, lifecycle

                assert await state() == (False, "active"), "a proposal acted before anyone approved it"
                for proposal in proposals:
                    refused = await ctx.client.post(f"/admin/proposals/{proposal}/approve")
                    assert refused.status_code == 403 and refused.json()["detail"] == "second_person_required", \
                        f"the proposer's own approval answered {refused.status_code}"
                assert await state() == (False, "active"), "the proposer's approval acted"

                await _sign_in(ctx, "_second_admin")
                for proposal in proposals:
                    approved = await ctx.client.post(f"/admin/proposals/{proposal}/approve")
                    assert approved.status_code == 200, f"the second approval answered {approved.status_code}"
                assert await state() == (True, "disposed"), "the second administrator's approval did not act"
    return "both proposals waited; the proposer was refused; the second administrator's approval ran both"

