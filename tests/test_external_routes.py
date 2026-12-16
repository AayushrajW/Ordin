"""Slice 14, P7: the routes out of the police - prosecutor, forensic lab, court.

Acceptance, from docs/slices/14-postings-roles-and-classification.md and the builder's
decisions of 2026-12-16 (ADR 0041):

  - the prosecutor has nothing before the chargesheet stage; when an officer moves the
    case to Chargesheet filed, the zone's prosecutor is given it by an automatic,
    purpose-limited, expiring grant, reads originals up to L2, and L3 stays masked until
    they write a reason. Closing the case ends it;
  - the lab cannot see an item not sent to it; it records receipt, files its report into
    the case, and reads nothing else of the case;
  - the court reads only versions in a bundle sent to its post, and nothing once the
    bundle is withdrawn.
"""
import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from tests.test_custody import move, seize
from tests.test_postings import FIXTURE, world  # noqa: F401 - the fixture

db = pytest.mark.requires_db
REASON = "Preparing the examination of the complainant for trial"


@pytest.fixture
async def outside(world, live_settings):  # noqa: F811
    """A prosecutor, a lab examiner and a court officer over the station's subdivision,
    each in their own organization; a second lab elsewhere."""
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        async def one(sql, **p):
            return str((await conn.execute(sa.text(sql), p)).scalar_one())

        div = await one("SELECT id FROM jurisdiction WHERE code = 'MUM-DIV'")
        south = await one("SELECT id FROM jurisdiction WHERE code = 'MUM-CFP'")
        pros = await one("SELECT id FROM organization WHERE kind = 'prosecution'")
        lab = await one("INSERT INTO organization (id, name, kind) VALUES (gen_random_uuid(), 'Test Laboratory', "
                        "'forensic') RETURNING id")
        court = await one("INSERT INTO organization (id, name, kind) VALUES (gen_random_uuid(), 'Test Court', "
                          "'court') RETURNING id")
        for name, org, at, kind in (("pp", pros, div, "prosecutor"), ("fsl", lab, div, "fsl"),
                                    ("fsl2", lab, south, "fsl"), ("court", court, div, "court")):
            post = await one("INSERT INTO post (id, organization_id, jurisdiction_id, title, kind) "
                             "VALUES (gen_random_uuid(), :o, :j, :t, :k) RETURNING id", o=org, j=at, t=f"Test {name}", k=kind)
            world.ids[f"{name}_post"] = post
            world.ids[name] = await one("INSERT INTO app_user (id, post_id, display_name, clearance_level, is_active) "
                                        "VALUES (gen_random_uuid(), :p, :n, 2, true) RETURNING id", p=post, n=f"Test {name}")
    await owner.dispose()
    return world


async def file_case(w, case="case"):
    """Give the case what the checklist blocks on, and move it to Chargesheet filed."""
    versions = {}
    for doc_class in ("fir", "statement", "charge_sheet"):
        made = await w.upload("io", case=case, doc_class=doc_class, name=f"{doc_class}.pdf")
        assert made.status_code == 202, made.text
        versions[doc_class] = made.json()["version_id"]
    io = await w.as_("io")
    # The seeded case is already under investigation; only the move to filed remains.
    moved = await io.post(f"/cases/{w.ids[case]}/state", json={"state": "filed"})
    assert moved.status_code == 200, moved.text
    return versions


async def opens(w, who, case="case"):
    return (await (await w.as_(who)).get(f"/cases/{w.ids[case]}")).status_code


# --- prosecutor ------------------------------------------------------------------------


@db
async def test_the_prosecutor_has_nothing_before_the_chargesheet(outside):
    w = outside
    await w.upload("io", doc_class="fir", name="fir.pdf")
    assert await opens(w, "pp") == 404
    assert "MUM-COL/2026/0001" not in await w.references("pp")


@db
async def test_filing_the_chargesheet_gives_the_prosecutor_the_originals(outside):
    w = outside
    versions = await file_case(w)
    pp = await w.as_("pp")
    summary = (await pp.get(f"/cases/{w.ids['case']}/summary")).json()
    assert (summary["route"], summary["disclosure"]) == ("prosecution", "original")
    listed = (await pp.get(f"/cases/{w.ids['case']}/documents")).json()
    # The statement (L2) is there in the original, not as a redacted copy.
    statement = next(d for d in listed if d["doc_class"] == "statement")
    assert any(v["id"] == versions["statement"] for v in statement["versions"])
    assert (await pp.get(f"/versions/{versions['statement']}/page.png")).status_code == 200
    assert (await pp.get("/notices")).json()[0]["kind"] == "prosecution_opened"
    async with w.engine.connect() as conn:
        grant = (await conn.execute(sa.text(
            "SELECT kind, granted_by, purpose, expires_at > now() + interval '1 year' AS lasting "
            "FROM access_grant WHERE case_id = :c AND grantee_id = :u"),
            {"c": w.ids["case"], "u": w.ids["pp"]})).mappings().one()
    assert grant["kind"] == "prosecution" and str(grant["granted_by"]) == w.ids["io"]
    assert grant["purpose"] and grant["lasting"]
    # Reaching the case is not directing it.
    assert (await pp.post(f"/cases/{w.ids['case']}/state", json={"state": "in_trial"})).status_code == 403


@db
async def test_a_protected_identity_stays_masked_for_the_prosecutor_until_a_reason(outside):
    w = outside
    hidden = await w.upload("io", doc_class="statement", name="victim.pdf", level=3)
    document = hidden.json()["document_id"]
    await file_case(w)
    pp = await w.as_("pp")
    masked = await pp.get(f"/versions/{hidden.json()['version_id']}/page.png")
    # The answer an officer gets: it is there, and closed until a reason is written.
    assert (masked.status_code, masked.json()["detail"]) == (403, "identity_masked")
    opened = await pp.post(f"/documents/{document}/unmask", json={"reason": REASON, "minutes": 30})
    assert opened.status_code in (200, 201), opened.text
    assert (await pp.get(f"/versions/{hidden.json()['version_id']}/page.png")).status_code == 200


@db
async def test_closing_the_case_ends_the_prosecutors_access(outside):
    w = outside
    await file_case(w)
    assert await opens(w, "pp") == 200
    io = await w.as_("io")
    assert (await io.post(f"/cases/{w.ids['case']}/state", json={"state": "closed"})).status_code == 200
    assert await opens(w, "pp") == 404


@db
async def test_the_prosecution_follows_the_post_not_the_person(outside):
    w = outside
    await file_case(w)
    async with w.engine.begin() as conn:
        # The prosecutor is moved away: the grant was made to the post they held.
        await conn.execute(sa.text("UPDATE app_user SET post_id = :p WHERE id = :u"),
                           {"p": w.ids["court_post"], "u": w.ids["pp"]})
    assert await opens(w, "pp") == 404
    async with w.engine.begin() as conn:
        successor = str((await conn.execute(sa.text(
            "INSERT INTO app_user (id, post_id, display_name, clearance_level, is_active) "
            "VALUES (gen_random_uuid(), :p, 'Test successor', 2, true) RETURNING id"),
            {"p": w.ids["pp_post"]})).scalar_one())
        from api.admin import _hand_over

        await _hand_over(conn, post_id=w.ids["pp_post"], to=successor, by=w.ids["admin"])
    w.ids["successor"] = successor
    assert await opens(w, "successor") == 200


# --- forensic lab ----------------------------------------------------------------------


async def received_item(w, **over):
    item = (await seize(w, **over)).json()["item_id"]
    got = await move(w, item, kind="received", register_no=f"M-{item[:6]}", seal_intact=True)
    assert got.status_code == 201, got.text
    return item


@db
async def test_the_lab_sees_only_what_was_sent_to_it(outside):
    w = outside
    sent = await received_item(w)
    other = await received_item(w, description="Mobile phone, blue")
    labs = (await (await w.as_("malkhana")).get("/custody/destinations")).json()
    assert w.ids["fsl_post"] in {p["post_id"] for p in labs}
    out = await move(w, sent, kind="sent_out", to_post_id=w.ids["fsl_post"], reference="FSL/2026/12")
    assert out.status_code == 201, out.text
    # Sent with a typed name, not to the lab's post: the lab is not given it.
    await move(w, other, kind="sent_out", party="Regional FSL, Kalina")

    lab = await w.as_("fsl")
    assert (await lab.get("/notices")).json()[0]["kind"] == "lab_dispatched"
    seen = (await lab.get("/lab")).json()["items"]
    assert [i["item_id"] for i in seen] == [sent]
    assert set(seen[0]) <= {"item_id", "case_reference", "register_no", "description", "quantity", "seal_no",
                            "seized_on", "recorded_by", "recorded_at", "state", "movements", "with_you", "may_report"}
    assert (await (await w.as_("fsl2")).get("/lab")).json()["items"] == [], "another lab saw it"
    # And the case stays closed to the lab, on every path.
    assert await opens(w, "fsl") == 404
    assert (await lab.get(f"/cases/{w.ids['case']}/documents")).status_code == 404
    assert (await lab.get(f"/cases/{w.ids['case']}/custody")).status_code == 404


@db
async def test_the_lab_records_receipt_only_of_what_is_with_it(outside):
    w = outside
    item = await received_item(w)
    # Not yet sent: nothing to receive.
    assert (await move(w, item, who="fsl", kind="lab_received", seal_intact=True)).status_code == 404
    await move(w, item, kind="sent_out", to_post_id=w.ids["fsl_post"])
    assert (await move(w, item, who="fsl2", kind="lab_received", seal_intact=True)).status_code == 404
    got = await move(w, item, who="fsl", kind="lab_received", seal_intact=True)
    assert got.status_code == 201 and got.json()["state"] == "out", got.text
    # The lab receives; it does not keep the register.
    assert (await move(w, item, who="fsl", kind="returned", party="x", seal_intact=True)).status_code == 403


@db
async def test_the_lab_files_its_report_into_the_case_and_cannot_open_it(outside):
    w = outside
    item = await received_item(w)
    lab = await w.as_("fsl")
    pdf = FIXTURE.read_bytes() + b"\n%report"
    assert (await lab.post(f"/custody/{item}/report", params={"filename": "r.pdf"}, content=pdf)).status_code == 404
    await move(w, item, kind="sent_out", to_post_id=w.ids["fsl_post"])
    filed = await (await w.as_("fsl")).post(f"/custody/{item}/report", params={"filename": "report.pdf"}, content=pdf)
    assert filed.status_code == 202, filed.text
    assert filed.json() == {"filed": True}, "the lab was told more than that it was filed"
    listed = (await (await w.as_("io")).get(f"/cases/{w.ids['case']}/documents")).json()
    assert any(d["doc_class"] == "forensic_report" for d in listed)
    assert await opens(w, "fsl") == 404
    assert (await (await w.as_("fsl2")).post(f"/custody/{item}/report", params={"filename": "x.pdf"},
                                              content=pdf)).status_code == 404


# --- court -----------------------------------------------------------------------------


@db
async def test_the_court_reads_exactly_the_bundle_sent_to_it(outside):
    w = outside
    sho = await w.as_("sho")
    early = await sho.post(f"/cases/{w.ids['case']}/bundles",
                           json={"court_post_id": w.ids["court_post"], "version_ids": []})
    versions = await file_case(w)
    assert early.status_code in (409, 422)
    courts = (await sho.get(f"/cases/{w.ids['case']}/bundles")).json()["courts"]
    assert w.ids["court_post"] in {c["post_id"] for c in courts}
    sent = await (await w.as_("sho")).post(f"/cases/{w.ids['case']}/bundles", json={
        "court_post_id": w.ids["court_post"], "version_ids": [versions["charge_sheet"], versions["fir"]],
        "note": "Charge sheet and FIR for cognizance"})
    assert sent.status_code == 201, sent.text
    bundle = sent.json()["bundle_id"]

    court = await w.as_("court")
    assert (await court.get("/notices")).json()[0]["kind"] == "bundle_received"
    listed = (await court.get("/court")).json()
    assert [b["bundle_id"] for b in listed] == [bundle]
    assert {d["version_id"] for d in listed[0]["documents"]} == {versions["charge_sheet"], versions["fir"]}
    page = f"/court/bundles/{bundle}/versions/{versions['fir']}/page.png"
    assert (await court.get(page)).status_code == 200
    # A version of the same case outside the bundle, and the case itself, are not there.
    assert (await court.get(f"/court/bundles/{bundle}/versions/{versions['statement']}/page.png")).status_code == 404
    assert (await court.get(f"/versions/{versions['fir']}/page.png")).status_code == 404
    assert await opens(w, "court") == 404
    assert "MUM-COL/2026/0001" not in await w.references("court")

    assert (await (await w.as_("sho")).delete(f"/cases/{w.ids['case']}/bundles/{bundle}")).status_code == 200
    assert (await (await w.as_("court")).get(page)).status_code == 404


@db
async def test_a_bundle_holds_only_what_its_sender_could_read_and_masks_l3(outside):
    w = outside
    hidden = (await w.upload("io", doc_class="statement", name="victim.pdf", level=3)).json()
    versions = await file_case(w)
    other_case = (await w.upload("south_sho", case="south_case", doc_class="fir", name="f.pdf")).json()["version_id"]
    sho = await w.as_("sho")
    # A protected statement goes into a bundle only once the sender has opened it.
    blind = await sho.post(f"/cases/{w.ids['case']}/bundles", json={
        "court_post_id": w.ids["court_post"], "version_ids": [hidden["version_id"]]})
    assert blind.status_code == 404, "the sender bundled what they could not read"
    opened = await sho.post(f"/documents/{hidden['document_id']}/unmask", json={"reason": REASON, "minutes": 30})
    assert opened.status_code == 201, opened.text
    stranger = await sho.post(f"/cases/{w.ids['case']}/bundles",
                              json={"court_post_id": w.ids["court_post"], "version_ids": [other_case]})
    assert stranger.status_code == 404, "a version of another case went into the bundle"
    sent = await (await w.as_("sho")).post(f"/cases/{w.ids['case']}/bundles", json={
        "court_post_id": w.ids["court_post"], "version_ids": [versions["fir"], hidden["version_id"]]})
    assert sent.status_code == 201, sent.text
    court = await w.as_("court")
    docs = (await court.get("/court")).json()[0]["documents"]
    masked = next(d for d in docs if d["version_id"] == hidden["version_id"])
    assert masked["masked"] is True and "victim" not in (masked["title"] or "")
    bundle = sent.json()["bundle_id"]
    assert (await court.get(f"/court/bundles/{bundle}/versions/{hidden['version_id']}/page.png")).status_code == 404


# --- found in review, 2026-12-16 ------------------------------------------------------


@db
async def test_a_prosecutor_placed_after_filing_still_gets_the_case(outside):
    """Nobody held the post when the case was filed; the next person placed in it, and
    every holder of a shared post, receives it."""
    w = outside
    async with w.engine.begin() as conn:
        await conn.execute(sa.text("UPDATE app_user SET is_active = false WHERE id = :u"), {"u": w.ids["pp"]})
    await file_case(w)
    async with w.engine.begin() as conn:
        await conn.execute(sa.text("UPDATE app_user SET is_active = true WHERE id = :u"), {"u": w.ids["pp"]})
        second = str((await conn.execute(sa.text(
            "INSERT INTO app_user (id, post_id, display_name, clearance_level, is_active) "
            "VALUES (gen_random_uuid(), :p, 'Test second prosecutor', 2, true) RETURNING id"),
            {"p": w.ids["pp_post"]})).scalar_one())
        from api.admin import _hand_over

        await _hand_over(conn, post_id=w.ids["pp_post"], to=second, by=w.ids["admin"])
    w.ids["second_pp"] = second
    assert await opens(w, "pp") == 200
    assert await opens(w, "second_pp") == 200


@db
async def test_an_officer_cannot_end_the_prosecution_grant(outside):
    w = outside
    await file_case(w)
    sho = await w.as_("sho")
    shared = (await sho.get(f"/cases/{w.ids['case']}/access")).json()
    assert all(r.get("display_name") != "Test pp" for r in shared.get("reading", [])), "the prosecution listed as a read view"
    async with w.engine.connect() as conn:
        grant = str((await conn.execute(sa.text(
            "SELECT id FROM access_grant WHERE case_id = :c AND kind = 'prosecution'"),
            {"c": w.ids["case"]})).scalar_one())
    assert (await sho.delete(f"/cases/{w.ids['case']}/access/read/{grant}")).status_code == 404
    assert await opens(w, "pp") == 200


@db
async def test_the_lab_acknowledges_once_and_does_not_see_what_happens_after(outside):
    w = outside
    item = await received_item(w)
    await move(w, item, kind="sent_out", to_post_id=w.ids["fsl_post"])
    assert (await move(w, item, who="fsl", kind="lab_received", seal_intact=True)).status_code == 201
    assert (await move(w, item, who="fsl", kind="lab_received", seal_intact=True)).json()["detail"] == "already_received"
    await move(w, item, kind="returned", party="Test Laboratory", seal_intact=True)
    await move(w, item, kind="released", party="Owner Ramesh Kale", reference="Order 12/2026")
    seen = (await (await w.as_("fsl")).get("/lab")).json()["items"][0]
    assert [m["kind"] for m in seen["movements"]] == ["received", "sent_out", "lab_received", "returned"]
    assert "Ramesh" not in str(seen), "the laboratory saw who the item was released to"


@db
async def test_a_lab_report_says_nothing_about_what_the_case_already_holds(outside):
    w = outside
    item = await received_item(w)
    await move(w, item, kind="sent_out", to_post_id=w.ids["fsl_post"])
    pdf = FIXTURE.read_bytes() + b"\n%already-in-the-case"
    # The same bytes the lab will file, already in the case as "other".
    first = await (await w.as_("io")).post(f"/cases/{w.ids['case']}/documents",
                                          params={"filename": "copy.pdf", "doc_class": "other"}, content=pdf)
    filed = await (await w.as_("fsl")).post(f"/custody/{item}/report", params={"filename": "r.pdf"}, content=pdf)
    assert filed.status_code == 202 and filed.json() == {"filed": True}
    async with w.engine.connect() as conn:
        held_class = (await conn.execute(sa.text("SELECT doc_class FROM document WHERE id = :d"),
                                         {"d": first.json()["document_id"]})).scalar_one()
    assert held_class == "other", "the laboratory reclassified a document it cannot read"


@db
async def test_the_report_window_survives_a_later_dispatch(outside):
    w = outside
    item = await received_item(w)
    await move(w, item, kind="sent_out", to_post_id=w.ids["fsl_post"])
    await move(w, item, kind="returned", party="Test Laboratory", seal_intact=True)
    await move(w, item, kind="sent_out", party="Court of the Metropolitan Magistrate")
    pdf = FIXTURE.read_bytes() + b"\n%late-report"
    filed = await (await w.as_("fsl")).post(f"/custody/{item}/report", params={"filename": "r.pdf"}, content=pdf)
    assert filed.status_code == 202, filed.text
