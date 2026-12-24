"""Experiment E4's fixable weaknesses, as claims that can go red (ADR 0060).

  INTEG-ROW-01  the application's own database role cannot rewrite a version: not its digest,
                not its working copy's state, not the anchor row it recorded, and not delete it
  DISPOSE-2P-01 no disposal on one person's say: an order is needed, the investigating officer
                cannot approve, a decline destroys nothing, and only the station's SHO approves

The owner role is a superuser and could switch the guard off; Sentinel connects as the
application does, which is the claim being made.
"""
import sqlalchemy as sa

from sentinel.registry import Severity, scenario
from sentinel.scenarios_exceptional import _a_processed_version, _sign_in

SLICE = "integrity-hardening"


@scenario(
    id="INTEG-ROW-01",
    invariant="5 and reliability - originals are never overwritten; a version's record is its anchor's",
    setup=("As the application's database role, try to change an anchored version's SHA-256, set its "
           "working copy back to pending, move or clear the anchor row it recorded, and delete it."),
    expected="Every statement is refused, and the version still verifies.",
    severity=Severity.CRITICAL,
    slice_id=SLICE,
)
async def the_application_cannot_rewrite_a_version(ctx) -> str:
    _, version_id, _ = await _a_processed_version(ctx)
    async with ctx.engine.connect() as conn:
        seq = (await conn.execute(sa.text("SELECT anchored_seq FROM document_version WHERE id = :v"),
                                  {"v": version_id})).scalar_one()
    assert seq is not None, "the version recorded no anchor row, so a lost anchor would read PENDING"
    attempts = {
        "digest": f"UPDATE document_version SET sha256 = '{'b' * 64}' WHERE id = :v",
        "working copy": "UPDATE document_version SET working_copy = 'pending' WHERE id = :v",
        "anchor row": "UPDATE document_version SET anchored_seq = anchored_seq + 1 WHERE id = :v",
        "anchor row cleared": "UPDATE document_version SET anchored_seq = NULL WHERE id = :v",
        "delete": "DELETE FROM document_version WHERE id = :v",
    }
    allowed = []
    for name, statement in attempts.items():
        async with ctx.engine.connect() as conn:
            try:
                await conn.execute(sa.text(statement), {"v": version_id})
                allowed.append(name)
            except sa.exc.DBAPIError:
                pass
            await conn.rollback()
    assert not allowed, f"the application's role could change: {', '.join(allowed)}"
    verdict = (await ctx.client.get(f"/versions/{version_id}/integrity")).json()
    assert verdict["state"] == "VERIFIED", f"the untouched version reads {verdict['state']}"
    return f"{len(attempts)} rewrites refused; the version still verifies"


@scenario(
    id="DISPOSE-2P-01",
    invariant="AR-15 / E4 - no disposal on one person's say",
    setup=("The records officer proposes a disposal without an order, then with one. The investigating "
           "officer tries to approve it; the SHO declines it; it is proposed again and the proposer tries "
           "to approve it."),
    expected=("No order: refused. The officer and the proposer: refused. The decline destroys nothing. "
              "The version stays active throughout."),
    severity=Severity.CRITICAL,
    slice_id=SLICE,
)
async def no_disposal_on_one_persons_say(ctx) -> str:
    _, version_id, _ = await _a_processed_version(ctx)
    path = f"/versions/{version_id}/dispose"
    await _sign_in(ctx, "records")
    bare = await ctx.client.post(path, json={"basis": "court_order"})
    assert bare.status_code == 400, f"a disposal was proposed with no order: {bare.status_code}"
    first = await ctx.client.post(path, json={"basis": "court_order", "order_reference": "SNT/2P/1"})
    assert first.status_code == 202, f"proposal refused: {first.text}"
    proposal = first.json()["proposal_id"]
    await _sign_in(ctx, "officer")
    officer = await ctx.client.post(f"/disposals/{proposal}/approve")
    assert officer.status_code in (403, 404), f"the investigating officer approved a disposal: {officer.status_code}"
    await _sign_in(ctx, "cleared")
    declined = await ctx.client.post(f"/disposals/{proposal}/decline")
    assert declined.status_code == 200, f"the SHO could not decline: {declined.text}"
    await _sign_in(ctx, "records")
    again = await ctx.client.post(path, json={"basis": "court_order", "order_reference": "SNT/2P/2"})
    assert again.status_code == 202, f"proposal refused after a decline: {again.text}"
    own = await ctx.client.post(f"/disposals/{again.json()['proposal_id']}/approve")
    assert own.status_code == 403, f"the proposer approved their own disposal: {own.status_code}"
    async with ctx.engine.connect() as conn:
        state = (await conn.execute(sa.text("SELECT lifecycle_state FROM document_version WHERE id = :v"),
                                    {"v": version_id})).scalar_one()
    assert state == "active", f"the version is {state} with no second person's approval"
    return "no order, the officer and the proposer refused; the decline destroyed nothing"
