"""The case and a document at a glance (ADR 0053).

What has to hold: only a reader of originals is answered, and every refusal is the same; a
document above the reader's level changes no figure, and one not opened adds nothing but
the fact that it is there; where an identity is protected no name comes out of any part;
the percentage says what it is made of; a draft is never shown as a fact; and a passage is
the document's own words at the position it gives.
"""
import json
import logging
import uuid

import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from tests.test_ask import file
from tests.test_custody import move, seize
from tests.test_postings import world  # noqa: F401 - the fixture

pytestmark = pytest.mark.requires_db

TEXT = ("Reference: MUM-COL/2026/0001\nComplainant Name: Anjali Bhosle\nDate Of Incident: 12 January 2026\n"
        "The station was open. Ms Anjali Bhosle identified the kitchen\nknife on 13/01/2026. "
        "An offence under BNS 303 and BNS 999 is alleged. It rained.")


async def brief(w, who="io", case="case"):
    return await (await w.as_(who)).get(f"/cases/{w.ids[case]}/brief")


async def of_document(w, version_id, who="io"):
    return await (await w.as_(who)).get(f"/versions/{version_id}/brief")


async def owner_sql(live_settings, *statements):
    engine = create_async_engine(live_settings.owner_dsn)
    async with engine.begin() as conn:
        got = [(await conn.execute(sa.text(sql), params)) for sql, params in statements]
        got = [r.scalars().all() if r.returns_rows else None for r in got]
    await engine.dispose()
    return got


async def version_of(live_settings, document_id) -> str:
    [[found]] = await owner_sql(live_settings, (
        "SELECT id FROM document_version WHERE document_id = :d AND derived_from_version_id IS NULL", {"d": document_id}))
    return str(found)


async def give_field(live_settings, document_id, key, value, *, verified_by=None, start=0):
    [[field_id]] = await owner_sql(live_settings, (
        "INSERT INTO extracted_field (id, version_id, case_id, field_key, value, source, source_span_start, source_span_end, "
        "  confidence, provider, model, prompt_version, status, verified_by, verified_at) "
        "SELECT gen_random_uuid(), v.id, d.case_id, :k, :val, 'regex', :s, :e, 1.0, 'test', 'test', 'test', :st, "
        "  CAST(:by AS uuid), CASE WHEN :st = 'verified' THEN now() END "
        "FROM document_version v JOIN document d ON d.id = v.document_id "
        "WHERE d.id = :d AND v.derived_from_version_id IS NULL RETURNING id",
        {"d": document_id, "k": key, "val": value, "s": start, "e": start + len(value),
         "st": "verified" if verified_by else "draft", "by": verified_by}))
    return str(field_id)


async def protect(w, live_settings, how, document_id=None):
    if how == "tag":
        from infra.authz import classification_policy
        await owner_sql(live_settings, ("UPDATE case_record SET offence_tags = ARRAY[:t] WHERE id = :c", {
            "t": sorted(classification_policy().protected_tags)[0], "c": w.ids["case"]}))
    else:
        await owner_sql(live_settings, ("UPDATE document SET level = 3 WHERE id = :d", {"d": document_id}))


# --- the case -------------------------------------------------------------------------


async def test_a_case_at_a_glance_agrees_with_the_pages_it_summarises(world, live_settings):  # noqa: F811
    w = world
    read = await file(w, live_settings, TEXT, doc_class="fir")
    await file(w, live_settings, None, name="b.pdf")
    await give_field(live_settings, read, "officer_name", "A. Draft")
    await give_field(live_settings, read, "date_of_incident", "12 January 2026", verified_by=w.ids["io"])
    got = (await brief(w)).json()

    client = await w.as_("io")
    summary = (await client.get(f"/cases/{w.ids['case']}/summary")).json()
    assert got["documents"] == summary["documents"] == sum(c["count"] for c in got["by_class"])
    assert got["waiting"]["drafts"] == summary["drafts_awaiting"] == 1
    people = (await client.get(f"/cases/{w.ids['case']}/people")).json()["people"]
    assert [(p["person_id"], p["display_name"]) for p in got["people"]] == [(p["person_id"], p["display_name"]) for p in people]
    assert any(o["display_name"].startswith("SI Kavya") for o in got["officers"])

    waiting = got["waiting"]
    assert (waiting["reviews_pending"], waiting["unread"], waiting["failed"]) == (2, 1, 0)
    assert waiting["documents"][0]["document_id"] == read and waiting["documents_total"] == 2
    # A draft is counted, and is not among the facts.
    assert [(f["field_key"], f["value"], f["document_id"]) for f in got["facts"]] == [
        ("date_of_incident", "12 January 2026", read)]
    assert got["facts"][0]["verified_by"].startswith("SI Kavya")
    assert "A. Draft" not in json.dumps(got)


async def test_the_percentage_says_what_it_is_made_of(world, live_settings):  # noqa: F811
    w = world
    await file(w, live_settings, None, doc_class="fir")
    await owner_sql(live_settings, ("UPDATE case_record SET state = 'under_investigation' WHERE id = :c", {"c": w.ids["case"]}))
    got = (await brief(w, "sho")).json()["completeness"]
    page = (await w.client.get(f"/cases/{w.ids['case']}/completeness")).json()
    [stage] = got["stages"]
    assert (stage["target_state"], stage["satisfied"], stage["total"]) == ("filed", 1, 4)
    assert stage["percent"] == page["percent"] == 25
    assert [m["doc_class"] for m in stage["present"]] == ["fir"]
    assert stage["missing"] == page["shortfalls"]


async def test_the_level_decides_what_is_counted(world, live_settings):  # noqa: F811
    w = world
    await file(w, live_settings, TEXT, doc_class="fir")
    before = (await brief(w, "writer")).json()
    assert before["completeness"] == {"withheld": "level", "policy": "ordin.completeness", "stages": []}
    secret = await file(w, live_settings, TEXT, name="secret.pdf")
    await give_field(live_settings, secret, "case_reference", "MUM-COL/2026/0001", verified_by=w.ids["io"])
    await owner_sql(live_settings, ("UPDATE document SET level = 2 WHERE id = :d", {"d": secret}))
    assert (await brief(w)).json()["documents"] == 2
    assert (await brief(w, "writer")).json() == before, "a document above the writer's level changed the answer"


async def test_objects_say_where_they_are_not_known_to_be(world):  # noqa: F811
    w = world
    placed, loose = [(await seize(w, seal_no=s)).json()["item_id"] for s in ("S-1", "S-2")]
    await seize(w, seal_no="S-3")
    await move(w, placed, kind="received", register_no="M-1/2026", seal_intact=True, room="Strong room")
    await move(w, loose, kind="received", register_no="M-2/2026", seal_intact=True)
    got = (await brief(w)).json()
    assert got["objects"] == {"total": 3, "by_state": {"in_custody": 2, "awaiting": 1}, "no_place": 1}
    seized = [e for e in got["timeline"] if e["kind"] == "seized"]
    assert len(seized) == 3 and all(e["day_only"] and e["at"].startswith("2026-12-") for e in seized)
    assert sorted(e["detail"] for e in got["timeline"] if e["kind"] == "moved") == ["received", "received"]


async def test_a_reader_who_is_never_told_the_place_is_not_told_it_is_missing(world, live_settings):  # noqa: F811
    from api.brief import _objects

    w = world
    item = (await seize(w)).json()["item_id"]
    await move(w, item, kind="received", register_no="M-1/2026", seal_intact=True)
    async with w.engine.connect() as conn:
        mine, elsewhere = (await conn.execute(sa.text(
            "SELECT c.organization_id, (SELECT id FROM organization WHERE kind = 'prosecution' LIMIT 1) "
            "FROM case_record c WHERE c.id = :c"), {"c": w.ids["case"]})).one()

        class Reader:
            organization_id = str(elsewhere)

        assert (await _objects(conn, w.ids["case"], Reader, str(mine))).no_place is None


async def test_the_timeline_is_newest_first_and_says_how_much_it_left_out(world, live_settings):  # noqa: F811
    w = world
    item = (await seize(w)).json()["item_id"]
    await move(w, item, kind="received", register_no="M-1/2026", seal_intact=True, room="A")
    await (await w.as_("sho")).post(f"/cases/{w.ids['case']}/state", json={"state": "under_investigation"})
    keeper = await w.as_("malkhana")
    for n in range(30):
        placed = await keeper.post(f"/custody/{item}/movements", json={"kind": "placed", "room": f"R{n}"})
        assert placed.status_code == 201, placed.text
    got = (await brief(w)).json()
    times = [e["at"] for e in got["timeline"]]
    assert len(times) == 30 and times == sorted(times, reverse=True)
    assert got["timeline_total"] > 30


async def test_a_change_of_stage_names_only_the_stage_the_record_shows(world, live_settings):  # noqa: F811
    w = world
    start = (await brief(w, "sho")).json()
    client = await w.as_("sho")
    moved = await client.post(f"/cases/{w.ids['unassigned']}/state", json={"state": "under_investigation"})
    assert moved.status_code == 200, moved.text
    got = (await brief(w, "sho", case="unassigned")).json()
    assert got["state"] == "under_investigation" and got["state_since"]
    assert [(e["kind"], e["detail"]) for e in got["timeline"]] == [("stage", "under_investigation"), ("registered", None)]
    if start["state"] != "registered":
        # Nothing recorded when it got there, so no date is offered for it.
        assert start["state_since"] is None


async def test_what_failed_is_said_once_as_failed(world, live_settings):  # noqa: F811
    from infra.pipeline import MAX_STAGE_ATTEMPTS

    w = world
    doc = await file(w, live_settings, None)
    v = await version_of(live_settings, doc)
    await owner_sql(live_settings, ("DELETE FROM processing_job WHERE document_version_id = :v AND stage = 'ocr'", {"v": v}), (
        "INSERT INTO processing_job (id, idempotency_key, document_version_id, stage, status, attempts, error_code) "
        "VALUES (gen_random_uuid(), :k, :v, 'ocr', 'failed', :n, 'text_source_unavailable')",
        {"k": uuid.uuid4().hex, "v": v, "n": MAX_STAGE_ATTEMPTS}))
    waiting = (await brief(w)).json()["waiting"]
    assert (waiting["failed"], waiting["unread"]) == (1, 0) and waiting["documents"][0]["failed"]
    assert (await of_document(w, v)).json()["failed"] is True


# --- names ----------------------------------------------------------------------------


@pytest.mark.parametrize("how", ["tag", "document"])
async def test_a_protected_identity_is_named_by_no_part_of_either(world, live_settings, how):  # noqa: F811
    w = world
    doc = await file(w, live_settings, TEXT, name="Anjali Bhosle.pdf")
    other = await file(w, live_settings, TEXT, name="Bhosle again.pdf")
    for d in (doc, other):
        await give_field(live_settings, d, "complainant_name", "Anjali Bhosle", verified_by=w.ids["io"])
        await give_field(live_settings, d, "date_of_incident", "12 January 2026, Anjali Bhosle", verified_by=w.ids["io"])
        await give_field(live_settings, d, "date_of_report", "13 January 2026", verified_by=w.ids["io"])
        await give_field(live_settings, d, "note_bhosle", "x")
    await seize(w, description="Phone of Anjali Bhosle")
    await protect(w, live_settings, how, doc)

    case = await brief(w)
    got = case.json()
    assert got["names_withheld"] is True and "bhosle" not in case.text.lower()
    assert got["people"] and all(p["display_name"] is None for p in got["people"]), "that somebody is recorded is said"
    if how == "document":
        assert got["waiting"]["not_opened"] == 1
        assert doc not in {d["document_id"] for d in got["waiting"]["documents"]} | {f["document_id"] for f in got["facts"]}
        refused = await of_document(w, await version_of(live_settings, doc))
        assert (refused.status_code, refused.json()["detail"]) == (403, "identity_masked")
    by_key = {f["field_key"]: f["value"] for f in got["facts"]}
    assert by_key == {"date_of_incident": None, "date_of_report": "13 January 2026"}

    one = await of_document(w, await version_of(live_settings, other))
    assert one.status_code == 200 and "bhosle" not in one.text.lower()
    body = one.json()
    assert body["withheld"] == "names" and body["passages"] == [] and body["people"] == []
    assert {s["written"] for s in body["sections"]} == {"BNS 303", "BNS 999"}
    assert "other" in {f["field_key"] for f in body["fields"]}


# --- one document ---------------------------------------------------------------------


async def test_a_document_at_a_glance(world, live_settings):  # noqa: F811
    w = world
    await seize(w)
    doc = await file(w, live_settings, TEXT, doc_class="fir")
    v = await version_of(live_settings, doc)
    at = TEXT.index("Anjali Bhosle")
    await give_field(live_settings, doc, "complainant_name", "Anjali Bhosle", start=at)
    await give_field(live_settings, doc, "case_reference", "MUM-COL/2026/0001", verified_by=w.ids["io"], start=11)
    await owner_sql(live_settings, (
        "INSERT INTO ocr_word (version_id, page_no, char_start, char_end, x0, y0, x1, y1) "
        "VALUES (:v, 0, 0, 60, 0, 0, 1, 1), (:v, 1, 60, 9999, 0, 0, 1, 1)",
        {"v": v}))
    got = (await of_document(w, v)).json()

    assert (got["doc_class"], got["was_read"], got["withheld"]) == ("fir", True, None)
    assert got["filed_by"].startswith("SI Kavya")
    assert {f["field_key"]: (f["status"], f["source"], f["page"]) for f in got["fields"]} == {
        "complainant_name": ("draft", "regex", 0), "case_reference": ("verified", "regex", 0)}
    assert got["not_found"] == [["date_of_incident"], ["date_of_report"], ["officer_name"], ["statutory_reference"]]
    assert got["usually_found"] == 6
    assert [(p["display_name"], p["times"]) for p in got["people"]] == [("Ms Anjali Bhosle", 2)]
    # Linkable only where the library holds the section; the other is shown as it was read.
    assert [(s["written"], s["code"], s["number"]) for s in got["sections"]] == [
        ("BNS 303", "BNS", "303"), ("BNS 999", None, None)]

    for p in got["passages"]:
        assert p["text"] == TEXT[p["char_start"]:p["char_end"]] and p["why"]
        assert all(y["written"] == TEXT[y["char_start"]:y["char_end"]] for y in p["why"])
    [knife] = [p for p in got["passages"] if "knife" in p["text"]]
    assert {y["kind"] for y in knife["why"]} == {"account", "person", "object", "date"} and knife["page"] == 1
    assert "It rained." not in {p["text"] for p in got["passages"]}


async def test_a_document_nobody_has_read_claims_nothing_about_its_contents(world, live_settings):  # noqa: F811
    doc = await file(world, live_settings, None, doc_class="fir")
    got = (await of_document(world, await version_of(live_settings, doc))).json()
    assert got["was_read"] is False
    assert got["not_found"] == [] and got["passages"] == [] and got["sections"] == []


# --- who is answered ------------------------------------------------------------------


async def test_nobody_else_is_answered_and_every_refusal_is_the_same(world, live_settings):  # noqa: F811
    w = world
    v = await version_of(live_settings, await file(w, live_settings, TEXT))
    none = "00000000-0000-0000-0000-000000000001"
    no_case = await (await w.as_("io")).get(f"/cases/{none}/brief")
    no_version = await of_document(w, none)
    assert (no_case.status_code, no_version.status_code) == (404, 404)
    for who in ("south_io", "malkhana", "dig", "admin", "grantee"):
        case, one = await brief(w, who), await of_document(w, v, who)
        assert (case.status_code, case.content) == (404, no_case.content), who
        assert (one.status_code, one.content) == (404, no_version.content), who
    assert (await w.client.get("/cases/not-an-id/brief")).content == no_case.content
    assert (await w.client.get("/versions/not-an-id/brief")).content == no_version.content


async def test_a_document_above_the_reader_is_not_there(world, live_settings):  # noqa: F811
    w = world
    doc = await file(w, live_settings, TEXT)
    await owner_sql(live_settings, ("UPDATE document SET level = 2 WHERE id = :d", {"d": doc}))
    v = await version_of(live_settings, doc)
    assert (await of_document(w, v)).status_code == 200
    assert (await of_document(w, v, "writer")).status_code == 404


async def test_the_holder_of_a_redacted_copy_is_not_told_about_the_original(world, live_settings):  # noqa: F811
    w = world
    v = await version_of(live_settings, await file(w, live_settings, TEXT))
    [[copy]] = await owner_sql(live_settings, (
        "INSERT INTO document_version (id, document_id, version_no, sha256, derived_from_version_id) "
        "SELECT gen_random_uuid(), document_id, version_no + 1, repeat('a', 64), id FROM document_version WHERE id = :v "
        "RETURNING id", {"v": v}))
    await owner_sql(live_settings, (
        "INSERT INTO access_grant (id, grantee_id, post_id, case_id, purpose, expires_at, granted_by) "
        "SELECT gen_random_uuid(), u.id, u.post_id, :c, 'test', now() + interval '1 day', :by FROM app_user u WHERE u.id = :g",
        {"c": w.ids["case"], "by": w.ids["sho"], "g": w.ids["grantee"]}))
    client = await w.as_("grantee")
    assert (await client.get(f"/cases/{w.ids['case']}")).status_code == 200, "the grant opened nothing, so this proves nothing"
    for path in (f"/cases/{w.ids['case']}/brief", f"/versions/{v}/brief", f"/versions/{copy}/brief"):
        assert (await client.get(path)).status_code == 404, path


async def test_nothing_of_the_text_or_the_names_is_logged(world, live_settings, caplog):  # noqa: F811
    v = await version_of(live_settings, await file(world, live_settings, TEXT))
    caplog.clear()
    with caplog.at_level(logging.DEBUG, logger="ordin"):
        assert (await brief(world)).status_code == 200 and (await of_document(world, v)).status_code == 200
    written = "".join(str(r.__dict__) for r in caplog.records if r.name.startswith("ordin"))
    assert "Bhosle" not in written and "knife" not in written



@pytest.mark.requires_db
async def test_the_case_tells_what_its_documents_say(world, live_settings):  # noqa: F811
    from tests.test_ask import file

    w = world
    await file(w, live_settings, "Reference: A/1/2\nShe was followed home from the bus stand.", doc_class="fir")
    brief = (await (await w.as_("io")).get(f"/cases/{w.ids['case']}/brief")).json()
    assert [p["passages"] for p in brief["story"]] == [["She was followed home from the bus stand."]]
    # The percentage is always of something, even when the very next stage asks for nothing.
    assert brief["completeness"]["stages"] and brief["completeness"]["stages"][0]["total"] > 0


@pytest.mark.requires_db
async def test_a_protected_case_tells_nothing(world, live_settings):  # noqa: F811
    from tests.test_ask import file
    from tests.test_people import as_owner
    from infra.authz import classification_policy

    w = world
    await file(w, live_settings, "Zubeida was followed home from the bus stand.")
    await as_owner(live_settings, "UPDATE case_record SET offence_tags = ARRAY[:t] WHERE id = :c",
                   t=sorted(classification_policy().protected_tags)[0], c=w.ids["case"])
    answered = await (await w.as_("io")).get(f"/cases/{w.ids['case']}/brief")
    assert answered.json()["story"] == [] and "Zubeida" not in answered.text
