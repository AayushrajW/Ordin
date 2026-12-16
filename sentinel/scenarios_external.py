"""Routes out of the police (slice 14 P7, ADR 0041).

  PROS-01  the prosecutor has nothing before the chargesheet, and the case after it
  LAB-01   a laboratory sees only the items sent to its post, and no case
  COURT-01 a court reads exactly the versions bundled to its post, and nothing once withdrawn
"""
import uuid
from contextlib import asynccontextmanager
from datetime import date
from pathlib import Path

import sqlalchemy as sa

from sentinel.registry import Severity, scenario
from sentinel.scenarios_exceptional import _sign_in
from sentinel.scenarios_postings import _person

SLICE = "external-routes"
SPECIMEN = Path(__file__).resolve().parent.parent / "fixtures" / "corpus" / "complaint-0001.pdf"


@asynccontextmanager
async def _outsider(ctx, kind: str, organization_kind: str):
    """Someone on a post of this kind, at the primary case's station, in an organization
    of this kind (made for the scenario when the seed has none)."""
    post_id, user_id = str(uuid.uuid4()), str(uuid.uuid4())
    async with ctx.engine.begin() as conn:
        org = (await conn.execute(sa.text("SELECT id FROM organization WHERE kind = :k LIMIT 1"),
                                  {"k": organization_kind})).scalar()
        if org is None:
            org = str(uuid.uuid4())
            await conn.execute(sa.text("INSERT INTO organization (id, name, kind) VALUES (:o, :n, :k)"),
                               {"o": org, "n": f"Specimen {organization_kind}", "k": organization_kind})
        await conn.execute(sa.text(
            "INSERT INTO post (id, organization_id, jurisdiction_id, title, kind) "
            "SELECT :p, :o, jurisdiction_id, :t, :k FROM case_record WHERE id = :c"),
            {"p": post_id, "o": org, "t": f"Specimen {kind}", "k": kind, "c": ctx.ids["primary_case"]})
        await conn.execute(sa.text(
            "INSERT INTO app_user (id, post_id, display_name, clearance_level, is_active) "
            "VALUES (:u, :p, :n, 2, true)"), {"u": user_id, "p": post_id, "n": f"Specimen {kind} holder"})
    ctx.ids[f"_{kind}"] = user_id
    try:
        yield user_id, post_id
    finally:
        async with ctx.engine.begin() as conn:
            await conn.execute(sa.text("UPDATE app_user SET is_active = false WHERE id = :u"), {"u": user_id})


async def _filed_case(ctx) -> tuple[str, dict]:
    """A fresh case at the primary station, given what filing needs, moved to filed by
    the SHO signed in now. (case id, {class: version id})."""
    made = await ctx.client.post("/cases", json={"reference": f"SNT-P7-{uuid.uuid4().hex[:6]}"})
    assert made.status_code == 201, made.text
    case_id = made.json()["case_id"]
    versions = {}
    for doc_class in ("fir", "statement", "charge_sheet"):
        up = await ctx.client.post(f"/cases/{case_id}/documents", params={"filename": f"{doc_class}.pdf",
                                   "doc_class": doc_class}, content=SPECIMEN.read_bytes() + uuid.uuid4().hex.encode())
        assert up.status_code == 202, up.text
        versions[doc_class] = up.json()["version_id"]
    return case_id, versions


async def _move(ctx, case_id: str, *states: str) -> None:
    for state in states:
        moved = await ctx.client.post(f"/cases/{case_id}/state", json={"state": state})
        assert moved.status_code == 200, moved.text


@scenario(
    id="PROS-01",
    invariant="The prosecutor has nothing before the chargesheet; filing opens the case to them by a grant (ADR 0041)",
    setup="An SHO registers a case and files its documents; a prosecutor post over the station asks for it before "
          "and after the SHO moves it to Chargesheet filed.",
    expected="404 before. After: 200, through the prosecution-grant rule, with a grant row of kind prosecution "
             "issued by the SHO.",
    severity=Severity.CRITICAL,
    slice_id=SLICE,
)
async def prosecution_opens_at_filing(ctx) -> str:
    async with _person(ctx, "sho"), _outsider(ctx, "prosecutor", "prosecution") as (pp, _):
        await _sign_in(ctx, "_sho")
        case_id, _ = await _filed_case(ctx)
        await _move(ctx, case_id, "under_investigation")
        await _sign_in(ctx, "_prosecutor")
        assert (await ctx.client.get(f"/cases/{case_id}")).status_code == 404, "open before the chargesheet"
        await _sign_in(ctx, "_sho")
        await _move(ctx, case_id, "filed")
        await _sign_in(ctx, "_prosecutor")
        summary = await ctx.client.get(f"/cases/{case_id}/summary")
        assert summary.status_code == 200, "the chargesheet did not open the case to the prosecutor"
        assert summary.json()["route"] == "prosecution", summary.json()["route"]
        async with ctx.engine.connect() as conn:
            kind = (await conn.execute(sa.text(
                "SELECT kind FROM access_grant WHERE case_id = :c AND grantee_id = :u"),
                {"c": case_id, "u": pp})).scalar_one()
        assert kind == "prosecution"
    return "404 while investigating; opened by a prosecution grant at filing"


@scenario(
    id="LAB-01",
    invariant="A laboratory sees only items sent to its post, and no case (ADR 0041)",
    setup="Two items received into a Malkhana; one sent to a laboratory post chosen from the list, the other sent "
          "with a typed name. The laboratory lists its items and asks for the case.",
    expected="Exactly the one item; the case and its documents answer 404.",
    severity=Severity.CRITICAL,
    slice_id=SLICE,
)
async def the_lab_sees_only_its_items(ctx) -> str:
    case_id = ctx.ids["primary_case"]
    async with _person(ctx, "sho"), _person(ctx, "malkhana"), _outsider(ctx, "fsl", "forensic") as (_, lab_post):
        await _sign_in(ctx, "_sho")
        items = []
        for what in ("Sentinel specimen phone", "Sentinel specimen knife"):
            seized = await ctx.client.post(f"/cases/{case_id}/custody",
                                           json={"description": what, "seized_on": date(2026, 1, 15).isoformat()})
            assert seized.status_code == 201, seized.text
            items.append(seized.json()["item_id"])
        await _sign_in(ctx, "_malkhana")
        for n, item in enumerate(items):
            got = await ctx.client.post(f"/custody/{item}/movements", json={
                "kind": "received", "register_no": f"SNT-L-{item[:8]}", "seal_intact": True})
            assert got.status_code == 201, got.text
            out = {"kind": "sent_out", "to_post_id": lab_post} if n == 0 else {"kind": "sent_out", "party": "Typed lab"}
            sent = await ctx.client.post(f"/custody/{item}/movements", json=out)
            assert sent.status_code == 201, sent.text
        await _sign_in(ctx, "_fsl")
        seen = [i["item_id"] for i in (await ctx.client.get("/lab")).json()["items"]]
        assert seen == [items[0]], f"the laboratory saw {len(seen)} items"
        for path in (f"/cases/{case_id}", f"/cases/{case_id}/documents", f"/cases/{case_id}/custody"):
            status = (await ctx.client.get(path)).status_code
            assert status == 404, f"{path} answered {status} to the laboratory"
    return "one item, the one sent to its post; the case 404 on every path"


@scenario(
    id="COURT-01",
    invariant="A court reads exactly the versions bundled to its post (ADR 0041)",
    setup="A filed case; the SHO bundles its FIR to a court post. The court reads that version, another version "
          "of the case, the case itself; then the bundle is withdrawn.",
    expected="The bundled FIR renders; everything else is 404; after withdrawal the FIR is 404 too.",
    severity=Severity.CRITICAL,
    slice_id=SLICE,
)
async def the_court_reads_its_bundle_only(ctx) -> str:
    async with _person(ctx, "sho"), _outsider(ctx, "court", "court") as (_, court_post):
        await _sign_in(ctx, "_sho")
        case_id, versions = await _filed_case(ctx)
        await _move(ctx, case_id, "under_investigation", "filed")
        sent = await ctx.client.post(f"/cases/{case_id}/bundles", json={
            "court_post_id": court_post, "version_ids": [versions["fir"]]})
        assert sent.status_code == 201, sent.text
        bundle = sent.json()["bundle_id"]
        page = f"/court/bundles/{bundle}/versions/{versions['fir']}/page.png"
        await _sign_in(ctx, "_court")
        assert (await ctx.client.get(page)).status_code == 200, "the bundled version did not render"
        for path in (f"/court/bundles/{bundle}/versions/{versions['statement']}/page.png",
                     f"/versions/{versions['fir']}/page.png", f"/cases/{case_id}"):
            status = (await ctx.client.get(path)).status_code
            assert status == 404, f"{path} answered {status} to the court"
        await _sign_in(ctx, "_sho")
        assert (await ctx.client.delete(f"/cases/{case_id}/bundles/{bundle}")).status_code == 200
        await _sign_in(ctx, "_court")
        assert (await ctx.client.get(page)).status_code == 404, "a withdrawn bundle still rendered"
    return "the bundled FIR only; nothing after withdrawal"
