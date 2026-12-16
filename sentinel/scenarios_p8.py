"""The rank rule, the auditor and the administrator's disposal (slice 14 P8, ADR 0042).

  ITACT-01 an officer below Inspector is never made the investigator of an IT Act case
  AUD-01   the auditor reads the logs of its own area only, and no case
  DISP-02  the administrator disposes of a version without being shown its title
"""
import uuid

import sqlalchemy as sa

from sentinel.registry import Severity, scenario
from sentinel.scenarios_exceptional import _sign_in
from sentinel.scenarios_postings import _person

SLICE = "rules-and-audit"


@scenario(
    id="ITACT-01",
    invariant="An IT Act case is investigated by an Inspector or above - IT Act 2000 s.78 (ADR 0042)",
    setup="An SHO registers an IT Act case and tries to put a Sub-Inspector on it, then an Inspector.",
    expected="The Sub-Inspector is refused with rank_below_required and nothing is written; the Inspector is put on.",
    severity=Severity.HIGH,
    slice_id=SLICE,
)
async def an_it_act_case_needs_an_inspector(ctx) -> str:
    async with _person(ctx, "sho"), _person(ctx, "io") as (si, si_post), _person(ctx, "io") as (_, insp_post):
        inspector = ctx.ids["_io"]
        async with ctx.engine.begin() as conn:
            await conn.execute(sa.text("UPDATE post SET rank = 4 WHERE id = :p"), {"p": si_post})
            await conn.execute(sa.text("UPDATE post SET rank = 5 WHERE id = :p"), {"p": insp_post})
        await _sign_in(ctx, "_sho")
        made = await ctx.client.post("/cases", json={"reference": f"SNT-IT-{uuid.uuid4().hex[:6]}",
                                                     "offence_tags": ["it_act"]})
        assert made.status_code == 201, made.text
        case_id = made.json()["case_id"]
        refused = await ctx.client.post(f"/cases/{case_id}/officers", json={"user_id": si})
        assert refused.status_code == 409 and refused.json()["detail"] == "rank_below_required", refused.text
        async with ctx.engine.connect() as conn:
            rows = (await conn.execute(sa.text(
                "SELECT count(*) FROM case_assignment WHERE case_id = :c AND user_id = :u"),
                {"c": case_id, "u": si})).scalar_one()
        assert rows == 0, "a refused designation left a row"
        put = await ctx.client.post(f"/cases/{case_id}/officers", json={"user_id": inspector})
        assert put.status_code == 201, put.text
    return "Sub-Inspector refused and nothing written; Inspector put on"


@scenario(
    id="AUD-01",
    invariant="The auditor reads the logs of its own area and no case (ADR 0042)",
    setup="An auditor post at the primary case's station reads the logs, then asks for the case itself.",
    expected="Only cases of its station appear; no row carries an object id; the case answers 404.",
    severity=Severity.HIGH,
    slice_id=SLICE,
)
async def the_auditor_reads_logs_not_cases(ctx) -> str:
    case_id = ctx.ids["primary_case"]
    async with _person(ctx, "auditor"):
        async with ctx.engine.connect() as conn:
            station = (await conn.execute(sa.text("SELECT jurisdiction_id FROM case_record WHERE id = :c"),
                                          {"c": case_id})).scalar_one()
            here = set((await conn.execute(sa.text(
                "SELECT reference FROM case_record WHERE jurisdiction_id = :j"), {"j": station})).scalars())
        await _sign_in(ctx, "_auditor")
        log = await ctx.client.get("/audit?limit=500")
        assert log.status_code == 200, log.text
        seen = {e["case_reference"] for e in log.json()["events"]}
        assert seen <= here, f"the auditor saw {len(seen - here)} case(s) outside its area"
        assert all("object_id" not in e for e in log.json()["events"])
        assert (await ctx.client.get(f"/cases/{case_id}")).status_code == 404, "the auditor opened a case"
    return f"{len(seen)} case(s), all in its area; the case itself 404"


@scenario(
    id="DISP-02",
    invariant="The administrator disposes of a version without being shown its title (ADR 0042)",
    setup="An administrator lists a case's versions for disposal.",
    expected="Each version is described by class, number, level and date; no title or file name is returned.",
    severity=Severity.HIGH,
    slice_id=SLICE,
)
async def the_administrator_never_sees_a_title(ctx) -> str:
    case_id = ctx.ids["primary_case"]
    async with ctx.engine.connect() as conn:
        titles = [t for t in (await conn.execute(sa.text(
            "SELECT title FROM document WHERE case_id = :c"), {"c": case_id})).scalars() if t]
    async with _person(ctx, "unit_admin") as (_, post):
        async with ctx.engine.begin() as conn:
            await conn.execute(sa.text("UPDATE post SET is_administrative = true WHERE id = :p"), {"p": post})
        await _sign_in(ctx, "_unit_admin")
        listed = await ctx.client.get(f"/admin/cases/{case_id}/versions")
        assert listed.status_code == 200, listed.text
        body = listed.text
        leaked = [t for t in titles if t and t in body]
        assert not leaked, f"{len(leaked)} title(s) shown to the administrator"
        assert all("title" not in v for v in listed.json()["versions"])
    return f"{len(listed.json()['versions'])} version(s) listed by class and number, no title"
