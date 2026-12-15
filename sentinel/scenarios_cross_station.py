"""Work across stations (slice 15).

  XFER-01  a case does not move until the receiving station accepts it, and then the
           sending station stops reaching it
"""
import uuid

import sqlalchemy as sa

from sentinel.registry import Severity, scenario
from sentinel.scenarios_exceptional import _sign_in
from sentinel.scenarios_postings import _person

SLICE = "cross-station"


@scenario(
    id="XFER-01",
    invariant="A case changes station only when the receiving station accepts (ADR 0039)",
    setup="A case registered by an SHO, offered to another station, looked at by both SHOs before and after "
          "the receiving one accepts.",
    expected="Before: only the sender reaches it. After: only the receiver does, and the sender's designations "
             "have ended.",
    severity=Severity.CRITICAL,
    slice_id=SLICE,
)
async def a_case_moves_only_when_accepted(ctx) -> str:
    async with _person(ctx, "sho") as (sender, _):
        await _sign_in(ctx, "_sho")
        made = await ctx.client.post("/cases", json={"reference": f"SNT-XFER-{uuid.uuid4().hex[:6]}"})
        assert made.status_code == 201, made.text
        case_id = made.json()["case_id"]
        async with ctx.engine.begin() as conn:
            # The receiving station: a station of the same organization, with an SHO of its own.
            station = (await conn.execute(sa.text(
                "SELECT j.id FROM jurisdiction j JOIN case_record c ON c.id = :c "
                "WHERE j.level = 'station' AND j.id <> c.jurisdiction_id LIMIT 1"), {"c": case_id})).scalar_one()
            receiver_post, receiver = str(uuid.uuid4()), str(uuid.uuid4())
            await conn.execute(sa.text(
                "INSERT INTO post (id, organization_id, jurisdiction_id, title, kind) "
                "SELECT :p, organization_id, :j, 'Specimen receiving SHO', 'sho' FROM case_record WHERE id = :c"),
                {"p": receiver_post, "j": station, "c": case_id})
            await conn.execute(sa.text(
                "INSERT INTO app_user (id, post_id, display_name, clearance_level, is_active) "
                "VALUES (:u, :p, 'Specimen receiving SHO', 1, true)"), {"u": receiver, "p": receiver_post})
        ctx.ids["_receiver"] = receiver
        try:
            asked = await ctx.client.post(f"/cases/{case_id}/transfer", json={
                "to_jurisdiction_id": str(station), "reason": "Sentinel scenario: the accused lives there"})
            assert asked.status_code == 201, asked.text
            await _sign_in(ctx, "_receiver")
            assert (await ctx.client.get(f"/cases/{case_id}")).status_code == 404, "it moved before acceptance"
            accepted = await ctx.client.post(f"/transfers/{asked.json()['transfer_id']}/accept")
            assert accepted.status_code == 200, accepted.text
            assert (await ctx.client.get(f"/cases/{case_id}")).status_code == 200, "the receiver cannot open it"
            await _sign_in(ctx, "_sho")
            assert (await ctx.client.get(f"/cases/{case_id}")).status_code == 404, "the sender kept it"
        finally:
            async with ctx.engine.begin() as conn:
                await conn.execute(sa.text("UPDATE app_user SET is_active = false WHERE id = :u"), {"u": receiver})
    return "404 to the receiver while pending; theirs alone once accepted"
