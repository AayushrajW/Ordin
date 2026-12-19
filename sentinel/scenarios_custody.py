"""The Malkhana custody register (slice 14, P6).

  CUST-01  the Malkhana in-charge keeps the register of their own station's case property
           and reads no case: not its page, not its documents, not its custody list
"""
from datetime import date

from sentinel.registry import Severity, scenario
from sentinel.scenarios_exceptional import _sign_in
from sentinel.scenarios_postings import _person

SLICE = "custody"


@scenario(
    id="CUST-01",
    invariant="The Malkhana in-charge sees item and movement metadata only (slice 14, P6)",
    setup="An SHO records a seized object in a case at their station; the station's Malkhana in-charge "
          "receives it, then asks for the case, its documents and its custody list directly.",
    expected="The object is on the register with the case's number, and every path into the case itself "
             "answers 404.",
    severity=Severity.CRITICAL,
    slice_id=SLICE,
)
async def the_keeper_reads_no_case(ctx) -> str:
    case_id = ctx.ids["primary_case"]
    async with _person(ctx, "sho"), _person(ctx, "malkhana"):
        await _sign_in(ctx, "_sho")
        # A fixed past date: the host's "today" can be ahead of India's, which the API refuses.
        seized = await ctx.client.post(f"/cases/{case_id}/custody", json={
            "description": "Sentinel specimen object", "seized_on": date(2026, 1, 15).isoformat()})
        assert seized.status_code == 201, seized.text
        item = seized.json()["item_id"]

        await _sign_in(ctx, "_malkhana")
        received = await ctx.client.post(f"/custody/{item}/movements", json={
            "kind": "received", "register_no": f"SNT-{item[:8]}", "seal_intact": True})
        assert received.status_code == 201, received.text
        register = (await ctx.client.get("/malkhana")).json()["items"]
        row = next(r for r in register if r["item_id"] == item)
        allowed = {"item_id", "case_reference", "register_no", "description", "quantity", "seal_no",
                   "seized_on", "recorded_by", "recorded_at", "state", "movements", "place"}
        assert set(row) <= allowed, f"the register carried {set(row) - allowed}"
        moved = {"kind", "party", "reference", "seal_intact", "remark", "at", "by", "place"}
        assert row["movements"] and all(set(m) <= moved for m in row["movements"]), "a movement carried more"
        for path in (f"/cases/{case_id}", f"/cases/{case_id}/documents", f"/cases/{case_id}/custody",
                     f"/cases/{case_id}/summary"):
            status = (await ctx.client.get(path)).status_code
            assert status == 404, f"{path} answered {status} to the Malkhana in-charge"
    return "on the register by number; the case, its documents and its custody list all 404"
