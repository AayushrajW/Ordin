"""Slice 14, P4-P5 and role assignment.

P4: an identity in an L3 document is masked for everyone - page, fields, title, search,
export, suggestions - until a person whose post may opens it with a written reason, for
a while; the reason is kept and the supervising post is told.

P5: a case-diary entry is written, submitted and locked by the station house officer.
Nobody edits a locked one: it is corrected by a further version, and the old text stays.
"""
import io
import json
import zipfile
from datetime import datetime

import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from api.diary import INDIA
from domain.capabilities import load_capabilities, load_classification
from domain.policy import latest_policy_path
from tests.test_postings import POLICIES, world  # noqa: F401 - the fixture

REASON = "Preparing the victim's statement for the magistrate"
TODAY = datetime.now(INDIA).date().isoformat()
db = pytest.mark.requires_db


# --- the policy, with nothing running -------------------------------------------------


def test_every_kind_of_post_can_be_assigned_as_a_role():
    policy = load_capabilities(latest_policy_path(POLICIES, "capabilities"))
    for kind, spec in policy.kinds.items():
        assert spec.title and spec.about and spec.organization and spec.sits_at, kind
    titles = [spec.title for spec in policy.kinds.values()]
    assert len(titles) == len(set(titles)), "two roles an administrator could not tell apart"


def test_whoever_may_open_an_identity_has_a_supervisor():
    policy = load_capabilities(latest_policy_path(POLICIES, "capabilities"))
    for kind in policy.kinds_with("identity.unmask"):
        assert policy.kinds[kind].supervised_by, f"nobody is told when a {kind} opens an identity"
    assert policy.kinds_with("diary.lock") == ["sho"]


def test_no_identifying_field_is_open_before_unmasking():
    from domain.extraction import EXTRACTORS
    from domain.pii import kind_for_field

    policy = load_classification(latest_policy_path(POLICIES, "classification"))
    for extractor in EXTRACTORS:
        if kind_for_field(extractor.key) is not None:
            assert not policy.shows_field(extractor.key), extractor.key
    assert not policy.shows_field("nickname_of_the_girl"), "a key nobody listed was shown"


# --- P4: masked by default --------------------------------------------------------------


async def protected(world, who="io"):  # noqa: F811
    """A processed document in a POCSO case, named after the person in it."""
    from infra.anchor import LocalAnchorStore
    from infra.esign import SimulatedESignProvider
    from infra.pipeline import Pipeline
    from infra.textsource import EmbeddedTextLayer

    filed = (await world.upload(who, name="anjali bhosle.pdf", doc_class="fir")).json()
    async with world.engine.begin() as conn:
        row = (await conn.execute(sa.text("SELECT sha256, source_sha256 FROM document_version WHERE id = :v"),
                                  {"v": filed["version_id"]})).one()
        done = await Pipeline(blobs=world.client._transport.app.state.blobs, text_source=EmbeddedTextLayer(),
                              signer=SimulatedESignProvider("t"), anchors=LocalAnchorStore()).process_version(
            conn, case_id=world.ids["case"], document_id=filed["document_id"], version_id=filed["version_id"],
            content_sha256=row.sha256, source_sha256=row.source_sha256, actor_id=world.ids[who])
        assert done.ok
    client = await world.as_(who)
    tagged = await client.post(f"/cases/{world.ids['case']}/offence-tags", json={"offence_tags": ["pocso"]})
    assert tagged.status_code == 200, tagged.text
    return filed["document_id"], filed["version_id"]


@db
async def test_a_protected_identity_is_masked_on_every_route(world):  # noqa: F811
    document, version = await protected(world)
    case = world.ids["case"]
    for who in ("io", "sho", "sdpo", "records"):
        client = await world.as_(who)
        one = await client.get(f"/documents/{document}")
        assert one.status_code == 200, who
        body = one.json()
        assert (body["masked"], body["disclosure"], body["versions"]) == (True, "masked", [])
        shown = {f["field_key"]: f["value"] for f in body["masked_fields"]}
        assert shown["case_reference"] and shown["complainant_name"] is None
        everything = [one.text, (await client.get(f"/cases/{case}/documents")).text,
                      (await client.get("/reviews/queue")).text,
                      (await client.get(f"/cases/{case}/activity")).text]
        for term in ("anjali", "bhosle"):
            found = await client.get(f"/search/all?q={term}")
            assert found.json()["documents"] == [], f"{who} searched a masked name and found it"
            assert (await client.get(f"/parties/suggest?q={term}")).json() == []
            assert not any(term in text.lower() for text in everything), (who, term)
        for path in ("page.png", "fields", "text", "integrity", "signature", "redaction-plan",
                     "processing", "export"):
            refused = await client.get(f"/versions/{version}/{path}")
            assert (refused.status_code, refused.json()["detail"]) == (403, "identity_masked"), path
        assert (await client.get(f"/reviews/{version}")).status_code == 404


@db
async def test_a_reason_opens_it_for_one_person_for_a_while(world, live_settings):  # noqa: F811
    document, version = await protected(world)
    client = await world.as_("sdpo")
    url = f"/documents/{document}/unmask"
    assert (await client.post(url, json={"reason": "because"})).status_code == 422
    opened = await client.post(url, json={"reason": REASON, "minutes": 30})
    assert opened.status_code == 201, opened.text

    body = (await client.get(f"/documents/{document}")).json()
    assert (body["masked"], body["title"]) == (False, "anjali bhosle.pdf")
    assert body["unmasked_until"]
    assert (await client.get(f"/versions/{version}/page.png")).status_code == 200
    assert (await client.get("/search/all?q=bhosle")).json()["documents"]
    # Reading it is not working on it.
    entered = await client.post(f"/versions/{version}/fields", json={"field_key": "note", "value": "x"})
    assert entered.json()["detail"] == "post_may_not:field.write"
    # Nobody else, and not after the window.
    assert (await (await world.as_("io")).get(f"/versions/{version}/page.png")).status_code == 403
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        await conn.execute(sa.text("UPDATE identity_unmask SET declared_at = now() - interval '2 hours', "
                                   "expires_at = now() - interval '1 hour'"))
    await owner.dispose()
    client = await world.as_("sdpo")
    assert (await client.get(f"/versions/{version}/page.png")).status_code == 403
    assert (await client.get(f"/documents/{document}")).json()["masked"] is True


@db
async def test_every_unmask_is_audited_with_a_reason_nobody_can_remove(world):  # noqa: F811
    document, _ = await protected(world)
    await (await world.as_("io")).post(f"/documents/{document}/unmask", json={"reason": REASON})
    async with world.engine.connect() as conn:
        audit = (await conn.execute(sa.text(
            "SELECT object_id, actor_id FROM audit_event WHERE action = 'identity_unmasked' "
            "ORDER BY seq DESC LIMIT 1"))).one()
        kept = (await conn.execute(sa.text("SELECT id, reason FROM identity_unmask"))).one()
        assert (audit.object_id, audit.actor_id) == (str(kept.id), world.ids["io"])
        assert kept.reason == REASON
        await conn.rollback()
        for statement in ("DELETE FROM identity_unmask", "UPDATE identity_unmask SET reason = repeat('x', 30)",
                          "DELETE FROM notice", "UPDATE notice SET actor_id = NULL"):
            with pytest.raises(sa.exc.DBAPIError, match="permission denied"):
                await conn.execute(sa.text(statement))
            await conn.rollback()


@db
async def test_the_supervisor_is_told_at_once(world):  # noqa: F811
    document, _ = await protected(world)
    opened = await (await world.as_("io")).post(f"/documents/{document}/unmask", json={"reason": REASON})
    assert opened.json()["supervisors_told"] == 1
    client = await world.as_("sho")
    assert (await client.get("/notices/count")).json() == {"unseen": 1}
    notice = (await client.get("/notices")).json()[0]
    assert (notice["kind"], notice["actor"], notice["reason"]) == ("identity_unmasked", "SI Kavya Raut", REASON)
    assert notice["case_reference"] == "MUM-COL/2026/0001"
    assert (await client.post("/notices/seen")).json() == {"seen": 1}
    assert (await client.get("/notices/count")).json() == {"unseen": 0}
    for other in ("io", "writer", "sdpo", "south_sho", "admin"):
        assert (await (await world.as_(other)).get("/notices")).json() == [], other
    # The SHO's own unmask goes one step further up.
    await (await world.as_("sho")).post(f"/documents/{document}/unmask", json={"reason": REASON})
    assert (await (await world.as_("sdpo")).get("/notices/count")).json() == {"unseen": 1}


@db
async def test_a_counts_only_supervisor_is_told_who_and_not_what(world):  # noqa: F811
    document, _ = await protected(world)
    opened = await (await world.as_("sdpo")).post(f"/documents/{document}/unmask", json={"reason": REASON})
    assert opened.json()["supervisors_told"] == 1
    response = await (await world.as_("dig")).get("/notices")
    notice = response.json()[0]
    assert notice["actor"] == "Test sdpo"
    assert (notice["case_reference"], notice["reason"], notice["document_class"]) == (None, None, None)
    assert "MUM-COL/2026" not in response.text


@db
async def test_posts_that_may_not_unmask_cannot(world):  # noqa: F811
    document, _ = await protected(world)
    for who in ("writer", "grantee", "south_sho", "dig", "admin", "malkhana"):
        refused = await (await world.as_(who)).post(f"/documents/{document}/unmask", json={"reason": REASON})
        assert refused.status_code == 404, who


@db
async def test_lowering_a_document_out_of_l3_needs_it_open_first(world):  # noqa: F811
    filed = (await world.upload("io", doc_class="fir", level=3)).json()
    url = f"/documents/{filed['document_id']}/level"
    client = await world.as_("sho")
    refused = await client.post(url, json={"level": 1, "reason": "no protected person in it"})
    assert refused.json()["detail"] == "identity_masked"
    await client.post(f"/documents/{filed['document_id']}/unmask", json={"reason": REASON})
    assert (await client.post(url, json={"level": 1, "reason": "no protected person in it"})).status_code == 200


@db
async def test_a_case_export_leaves_a_masked_original_out_and_says_so(world):  # noqa: F811
    await world.upload("io", name="note.pdf")
    document, version = await protected(world)
    client = await world.as_("io")
    exported = await client.get(f"/cases/{world.ids['case']}/export")
    # Everything in a POCSO case is protected, so nothing is left to export at all.
    assert (exported.status_code, exported.json()["detail"]) == (409, "nothing_to_export")
    await client.post(f"/documents/{document}/unmask", json={"reason": REASON})
    bundle = zipfile.ZipFile(io.BytesIO((await client.get(f"/cases/{world.ids['case']}/export")).content))
    manifest = json.loads(bundle.read("manifest.json"))
    assert manifest["withheld_protected_identity"] == 1
    assert [e["version_id"] for e in manifest["entries"]] == [version]


@db
async def test_breaking_a_seal_is_told_to_the_supervisor(world, live_settings):  # noqa: F811
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        await conn.execute(sa.text(
            "INSERT INTO case_assignment (id, case_id, user_id, valid_from, assigned_by) "
            "VALUES (gen_random_uuid(), :c, :u, now(), :u)"), {"c": world.ids["sealed"], "u": world.ids["spare"]})
    await owner.dispose()
    broken = await (await world.as_("spare")).post(
        f"/cases/{world.ids['sealed']}/break-glass",
        json={"justification": "The accused is to be produced tonight and the file is needed now"})
    assert broken.status_code == 201, broken.text
    assert broken.json()["supervisors_told"] == 1
    assert (await (await world.as_("sho")).get("/notices")).json()[0]["kind"] == "seal_broken"


# --- P5: the diary --------------------------------------------------------------------------


async def write(world, who: str, text: str = "Visited the spot and met the complainant.") -> dict:  # noqa: F811
    client = await world.as_(who)
    made = await client.post(f"/cases/{world.ids['case']}/diary", json={"entry_date": TODAY, "body": text})
    assert made.status_code == 201, made.text
    return made.json()


async def diary(world, who: str) -> dict:  # noqa: F811
    return (await (await world.as_(who)).get(f"/cases/{world.ids['case']}/diary")).json()


async def locked(world, author="writer") -> dict:  # noqa: F811
    v = await write(world, author)
    assert (await world.client.post(f"/diary/{v['version_id']}/submit")).json()["told"] == 1
    done = await (await world.as_("sho")).post(f"/diary/{v['version_id']}/lock")
    assert done.status_code == 200, done.text
    return {**v, **done.json()}


@db
async def test_a_writer_edits_a_draft_and_nothing_once_it_is_locked(world, live_settings):  # noqa: F811
    v = await write(world, "writer")
    url, new = f"/diary/{v['version_id']}", {"entry_date": TODAY, "body": "Changed."}
    client = world.client
    assert (await client.put(url, json=new)).status_code == 200
    assert (await client.post(f"{url}/submit")).status_code == 200
    assert (await client.put(url, json=new)).json()["detail"] == "diary_submitted"
    assert (await client.post(f"{url}/lock")).status_code == 404, "a writer locked a diary it cannot read"
    assert (await (await world.as_("sho")).post(f"{url}/lock")).status_code == 200
    client = await world.as_("writer")
    assert (await client.put(url, json=new)).json()["detail"] == "diary_locked"
    correct = await client.post(f"{url}/correct", json={**new, "reason": "to change what it says"})
    assert correct.status_code == 404

    # Not even the schema's owner, going round the application.
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.connect() as conn:
        for change in ("body = 'forged'", "locked_at = now()", "state = 'draft'"):
            with pytest.raises(sa.exc.DBAPIError, match="locked diary version"):
                await conn.execute(sa.text(f"UPDATE diary_version SET {change} WHERE id = :v"),
                                   {"v": v["version_id"]})
            await conn.rollback()
    await owner.dispose()
    async with world.engine.connect() as conn:
        with pytest.raises(sa.exc.DBAPIError, match="permission denied"):
            await conn.execute(sa.text("DELETE FROM diary_version"))


@db
async def test_a_locked_entry_is_corrected_by_a_new_version_and_the_old_text_stays(world):  # noqa: F811
    v = await locked(world)
    client = await world.as_("io")
    url = f"/diary/{v['version_id']}/correct"
    fix = {"entry_date": TODAY, "body": "Visited the spot; the complainant was away.",
           "reason": "the complainant was not met"}
    assert (await client.post(url, json={**fix, "reason": "typo"})).status_code == 422
    second = await client.post(url, json=fix)
    assert second.status_code == 201, second.text
    assert (await client.post(url, json=fix)).json()["detail"] == "correction_already_open"
    new = second.json()["version_id"]
    await client.post(f"/diary/{new}/submit")
    relocked = await (await world.as_("sho")).post(f"/diary/{new}/lock")
    assert relocked.json()["document_id"] == v["document_id"]
    assert (await (await world.as_("io")).post(url, json=fix)).json()["detail"] == "already_superseded"

    versions = (await diary(world, "io"))["entries"][0]["versions"]
    assert [(x["version_no"], x["state"], x["integrity"]) for x in versions] == [
        (2, "locked", "VERIFIED"), (1, "locked", "VERIFIED")]
    assert versions[0]["body"].endswith("was away.") and versions[1]["body"].endswith("met the complainant.")
    document = (await world.client.get(f"/documents/{v['document_id']}")).json()
    assert (document["doc_class"], document["level"], len(document["versions"])) == ("case_diary", 2, 2)


@db
async def test_a_writer_sees_only_their_own_drafts(world):  # noqa: F811
    await locked(world, author="io")
    v = await write(world, "io", "The informant met me at the bridge.")
    mine = await write(world, "writer", "Entry typed for the officer.")
    body = await diary(world, "writer")
    assert (body["reads"], body["may_write"], body["may_lock"]) == (False, True, False)
    assert [x["versions"][0]["version_id"] for x in body["entries"]] == [mine["version_id"]]
    assert body["entries"][0]["entry_no"] is None, "the number says how many entries there are"
    assert "bridge" not in json.dumps(body)
    other = await world.client.put(f"/diary/{v['version_id']}", json={"entry_date": TODAY, "body": "x"})
    assert other.status_code == 404
    activity = (await world.client.get(f"/cases/{world.ids['case']}/activity")).text
    assert "diary" not in activity, "the activity list told a writer about the diary"
    # A supervisor reads what is finished, and not what is being written.
    states = {x["versions"][0]["state"] for x in (await diary(world, "sdpo"))["entries"]}
    assert states == {"locked"}


@db
async def test_the_sho_returns_an_entry_with_a_remark_and_the_author_is_told(world):  # noqa: F811
    v = await write(world, "writer")
    await world.client.post(f"/diary/{v['version_id']}/submit")
    client = await world.as_("sho")
    assert (await client.get("/notices")).json()[0]["kind"] == "diary_submitted"
    sent = await client.post(f"/diary/{v['version_id']}/return", json={"remark": "Add the time of the visit"})
    assert sent.status_code == 200, sent.text
    assert (await client.post(f"/diary/{v['version_id']}/lock")).json()["detail"] == "diary_draft"
    draft = (await diary(world, "writer"))["entries"][0]["versions"][0]
    assert (draft["state"], draft["return_remark"], draft["editable"]) == (
        "draft", "Add the time of the visit", True)
    assert (await world.client.get("/notices")).json()[0]["kind"] == "diary_returned"


@db
async def test_only_the_sho_locks_and_only_the_author_edits(world):  # noqa: F811
    v = await write(world, "writer")
    edit = await (await world.as_("io")).put(f"/diary/{v['version_id']}",
                                             json={"entry_date": TODAY, "body": "x"})
    assert (edit.status_code, edit.json()["detail"]) == (403, "not_the_author")
    await (await world.as_("writer")).post(f"/diary/{v['version_id']}/submit")
    refused = await (await world.as_("io")).post(f"/diary/{v['version_id']}/lock")
    assert refused.json()["detail"] == "post_may_not:diary.lock"
    for who in ("south_sho", "dig", "admin", "grantee", "malkhana"):
        assert (await (await world.as_(who)).post(f"/diary/{v['version_id']}/lock")).status_code == 404, who
        assert (await world.client.get(f"/cases/{world.ids['case']}/diary")).status_code == 404, who
    assert (await (await world.as_("sdpo")).post(
        f"/cases/{world.ids['case']}/diary", json={"entry_date": TODAY, "body": "x"})).status_code == 403


@db
async def test_a_protected_cases_diary_is_masked_until_opened(world):  # noqa: F811
    v = await write(world, "writer", "Met Anjali at the shelter home.")
    await world.client.post(f"/diary/{v['version_id']}/submit")
    case = world.ids["case"]
    await (await world.as_("io")).post(f"/cases/{case}/offence-tags", json={"offence_tags": ["juvenile"]})
    client = await world.as_("sho")
    shut = await client.get(f"/cases/{case}/diary")
    assert (shut.json()["masked"], shut.json()["may_unmask"], shut.json()["may_lock"]) == (True, True, False)
    assert "Anjali" not in shut.text
    blind = await client.post(f"/diary/{v['version_id']}/lock")
    assert blind.json()["detail"] == "identity_masked", "a text was approved by somebody who had not seen it"
    assert (await client.post(f"/cases/{case}/diary/unmask", json={"reason": REASON})).status_code == 201
    assert "Anjali" in (await client.get(f"/cases/{case}/diary")).text
    done = await client.post(f"/diary/{v['version_id']}/lock")
    assert done.status_code == 200, done.text
    # One reason, one thing: the open diary does not open the document made from it.
    assert (await client.get(f"/documents/{done.json()['document_id']}")).json()["masked"] is True


@db
async def test_nothing_uploaded_can_pass_for_a_locked_entry(world):  # noqa: F811
    v = await locked(world)
    title = (await (await world.as_("io")).get(f"/documents/{v['document_id']}")).json()["title"]
    for name in (title, title.upper(), "x/" + title, "​" + title, "  " + title):
        filed = (await world.upload("io", name=name, doc_class="case_diary")).json()
        assert filed["document_id"] != v["document_id"], name


@db
async def test_an_entry_is_not_dated_ahead_or_empty(world):  # noqa: F811
    client = await world.as_("io")
    for bad in ({"entry_date": "2099-01-01", "body": "x"}, {"entry_date": TODAY, "body": "  "},
                {"entry_date": TODAY, "body": "a\x00b"}):
        assert (await client.post(f"/cases/{world.ids['case']}/diary", json=bad)).status_code == 422


def test_typed_hindi_and_symbols_survive_the_page():
    import fitz

    from infra.intake import pdf_from_text

    text = "Paid ₹500 — “as agreed”\nशिकायतकर्ता"
    with fitz.open(stream=pdf_from_text(text), filetype="pdf") as doc:
        assert doc[0].get_text().strip() == text
        assert doc[0].get_images(), "the Hindi line was not drawn shaped"


# --- roles an administrator can assign --------------------------------------------------------


async def newcomer(live_settings, name: str) -> str:
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        made = (await conn.execute(sa.text(
            "INSERT INTO app_user (id, display_name, clearance_level, is_active) "
            "VALUES (gen_random_uuid(), :n, 1, false) RETURNING id"), {"n": name})).scalar_one()
    await owner.dispose()
    return str(made)


@db
async def test_an_administrator_gives_any_new_account_any_role(world, live_settings):  # noqa: F811
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        for kind in ("forensic", "court"):
            await conn.execute(sa.text("INSERT INTO organization (id, name, kind) "
                                       "VALUES (gen_random_uuid(), :n, :n)"), {"n": kind})
        await conn.execute(sa.text("INSERT INTO jurisdiction (id, name, code, level) VALUES "
                                   "(gen_random_uuid(), 'Zone 1', 'MUM-Z1', 'district'), "
                                   "(gen_random_uuid(), 'Range', 'MUM-RS', 'range')"))
        # Every place beneath the commissionerate, and the administrator there: it places
        # people at or beneath its own post (ADR 0049).
        await conn.execute(sa.text(
            "UPDATE jurisdiction SET parent_id = (SELECT id FROM jurisdiction WHERE code = 'MUM-CP') "
            "WHERE parent_id IS NULL AND code <> 'MUM-CP'"))
        await conn.execute(sa.text(
            "UPDATE post SET jurisdiction_id = (SELECT id FROM jurisdiction WHERE code = 'MUM-CP') WHERE id = :p"),
            {"p": world.ids["admin_post"]})
    await owner.dispose()
    client = await world.as_("admin")
    roles = (await client.get("/admin/roles")).json()
    assert len(roles) == 14
    for role in roles:
        assert role["places"] and role["organizations"], role["kind"]
        person = await newcomer(live_settings, f"New {role['kind']}")
        placed = await (await world.as_("admin")).post(f"/admin/users/{person}/place", json={
            "order_reference": "TEST/ORD/1",
            "role": {"kind": role["kind"], "jurisdiction_id": role["places"][0]["jurisdiction_id"]},
            "clearance_level": 1})
        if role["administers"]:
            # An administrative post waits for a second administrator (ADR 0049).
            assert placed.status_code == 202 and placed.json()["status"] == "pending", placed.text
            continue
        assert placed.status_code == 200, (role["kind"], placed.text)
        world.ids["fresh"] = person
        session = (await (await world.as_("fresh")).get("/session")).json()
        assert session["post_kind"] == role["kind"]
        assert ("document.upload" in session["capabilities"]) == role["can_upload"]


@db
async def test_two_officers_given_one_role_get_a_post_each(world, live_settings):  # noqa: F811
    client = await world.as_("admin")
    north = next(p["jurisdiction_id"] for r in (await client.get("/admin/roles")).json() if r["kind"] == "io"
                 for p in r["places"] if p["code"] == "MUM-COL")
    body = {"role": {"kind": "io", "jurisdiction_id": north, "rank": "inspector"}, "clearance_level": 1,
            "order_reference": "TEST/ORD/1"}
    people = [await newcomer(live_settings, f"Officer {n}") for n in "AB"]
    for person in people:
        assert (await client.post(f"/admin/users/{person}/place", json=body)).status_code == 200
    async with world.engine.connect() as conn:
        posts = (await conn.execute(sa.text(
            "SELECT p.id, p.title, p.rank FROM app_user u JOIN post p ON p.id = u.post_id "
            "WHERE u.id = ANY(:u) ORDER BY p.title"), {"u": people})).all()
    assert [p.title for p in posts] == ["Investigating Officer", "Investigating Officer 2"]
    assert {p.rank for p in posts} == {5}

    # The first leaves with a case open; the next person given the role takes over the case.
    assigned = await client.post("/admin/assignments", json={"order_reference": "TEST/ORD/1", "case_id": world.ids["case"], "user_id": people[0]})
    assert assigned.status_code == 200, assigned.text
    await client.post(f"/admin/users/{people[0]}/suspend")
    successor = await newcomer(live_settings, "Officer C")
    placed = (await client.post(f"/admin/users/{successor}/place", json=body)).json()
    assert placed["cases_inherited"] == 1


@db
async def test_a_role_is_refused_where_it_cannot_sit(world, live_settings):  # noqa: F811
    person = await newcomer(live_settings, "Misplaced")
    client = await world.as_("admin")
    station = next(p["jurisdiction_id"] for r in (await client.get("/admin/roles")).json()
                   if r["kind"] == "sho" for p in r["places"])
    for role, detail in (({"kind": "sp", "jurisdiction_id": station}, "role_does_not_sit_there"),
                         ({"kind": "wizard", "jurisdiction_id": station}, "no_such_role"),
                         ({"kind": "fsl", "jurisdiction_id": station}, "no_organization_for_role")):
        refused = await client.post(f"/admin/users/{person}/place", json={"order_reference": "TEST/ORD/1", "role": role, "clearance_level": 1})
        assert (refused.status_code, refused.json()["detail"]) == (400, detail)
    assert (await client.post(f"/admin/users/{person}/place", json={"order_reference": "TEST/ORD/1", "clearance_level": 1})).status_code == 422
    assert (await (await world.as_("sho")).get("/admin/roles")).status_code == 404


@db
@pytest.mark.exploring
async def test_the_exploring_administrator_can_use_all_of_it(world):  # noqa: F811
    document, version = await protected(world, who="admin")
    client = world.client
    assert (await client.get(f"/versions/{version}/page.png")).status_code == 403, "exploring still writes a reason"
    assert (await client.post(f"/documents/{document}/unmask", json={"reason": REASON})).status_code == 201
    assert (await client.get(f"/versions/{version}/page.png")).status_code == 200
    v = await write(world, "admin")
    await client.post(f"/cases/{world.ids['case']}/diary/unmask", json={"reason": REASON})
    await client.post(f"/diary/{v['version_id']}/submit")
    assert (await client.post(f"/diary/{v['version_id']}/lock")).status_code == 200


# --- found by the review of 2026-12-14, each with the scenario that showed it -------------------


@db
async def test_a_redacted_copy_of_a_protected_document_is_masked_too(world, live_settings):  # noqa: F811
    """Detection misses a name nobody labelled, so a copy can still show one."""
    document, version = await protected(world)
    client = await world.as_("io")
    await client.post(f"/documents/{document}/unmask", json={"reason": REASON})
    made = await client.post(f"/versions/{version}/redact", json={})
    assert made.status_code == 201, made.text
    copy = made.json()["version_id"]
    assert (await client.get(f"/versions/{copy}/page.png")).status_code == 200
    typed = await client.post(f"/versions/{copy}/fields", json={"field_key": "note", "value": "x"})
    assert typed.json()["detail"] == "redacted_version", "a value typed on the copy goes to whoever gets the copy"
    for who in ("sho", "sdpo", "records"):
        client = await world.as_(who)
        assert (await client.get(f"/documents/{document}")).json()["versions"] == [], who
        assert (await client.get(f"/versions/{copy}/page.png")).status_code == 403, who

    # And a grant reaches no protected document, whatever post its holder has.
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        await conn.execute(sa.text(
            "INSERT INTO access_grant (id, grantee_id, case_id, purpose, expires_at, granted_by) "
            "VALUES (gen_random_uuid(), :g, :c, 'inter-station enquiry', now() + interval '1 day', :by)"),
            {"g": world.ids["south_sho"], "c": world.ids["case"], "by": world.ids["admin"]})
    await owner.dispose()
    client = await world.as_("south_sho")
    summary = (await client.get(f"/cases/{world.ids['case']}/summary")).json()
    assert (summary["route"], summary["documents"]) == ("grant", 0)
    listed = await client.get(f"/cases/{world.ids['case']}/documents")
    assert listed.json() == []
    assert (await client.get(f"/documents/{document}")).status_code == 404
    assert (await client.get(f"/versions/{copy}/page.png")).status_code == 404


@pytest.mark.parametrize("key,value,shown", [
    ("case_reference", "MUM-COL / 2026 / 0001", True),
    ("case_reference", "statement of Anjali Bhosle recorded at the shelter home", False),
    ("case_reference", "MUM-COL/2026/0001 \u0905\u0902\u091c\u0932\u093f", False),
    ("date_of_report", "14 December 2026", True),
    ("date_of_report", "14/12/2026", True),
    ("date_of_report", "14/12/2026 Anjali Bhosle", False),
    ("statutory_reference_1", "BNS 74", True),
    ("statutory_reference_1", "Anjali", False),
    ("officer_name", "SI Rao Victim Name: \u092a\u094d\u0930\u093f\u092f\u093e", False),
    ("victim_name", "Anjali Bhosle", False),
])
def test_an_open_field_is_shown_only_when_it_is_what_it_claims(key, value, shown):
    from api.identity import safe_to_show

    assert safe_to_show(key, value, case_reference="MUM-COL/2026/0001") is shown


@db
async def test_a_document_protected_by_hand_protects_the_cases_names(world):  # noqa: F811
    client = await world.as_("writer")
    assert (await client.get("/parties/suggest?q=Anj")).json()
    await world.upload("io", doc_class="fir", level=3)
    for who in ("writer", "io", "sdpo"):
        assert (await (await world.as_(who)).get("/parties/suggest?q=Anj")).json() == [], who


@db
async def test_filing_a_guessed_name_does_not_confirm_a_protected_document(world):  # noqa: F811
    document, _ = await protected(world)
    guess = (await world.upload("io", name="anjali bhosle.pdf")).json()
    assert guess["document_id"] != document
    statement = (await world.upload("io", name="sunita.pdf", doc_class="statement")).json()
    assert (await world.upload("writer", name="sunita.pdf")).json()["document_id"] != statement["document_id"]


@db
async def test_the_diary_is_masked_when_its_filed_entry_is_raised(world):  # noqa: F811
    v = await locked(world)
    client = await world.as_("io")
    await client.post(f"/documents/{v['document_id']}/level", json={"level": 3, "reason": "names a protected source"})
    for who in ("io", "sho", "sdpo"):
        assert (await diary(world, who))["masked"] is True, who
    opened = await (await world.as_("io")).post(f"/cases/{world.ids['case']}/diary/unmask", json={"reason": REASON})
    assert opened.status_code == 201


@db
async def test_a_correction_does_not_outlast_the_window_it_was_begun_in(world, live_settings):  # noqa: F811
    v = await locked(world)
    case = world.ids["case"]
    client = await world.as_("io")
    await client.post(f"/cases/{case}/offence-tags", json={"offence_tags": ["juvenile"]})
    await client.post(f"/cases/{case}/diary/unmask", json={"reason": REASON})
    fix = {"entry_date": TODAY, "body": "The whole protected text, copied.", "reason": "a detail was wrong"}
    new = (await client.post(f"/diary/{v['version_id']}/correct", json=fix)).json()["version_id"]
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        await conn.execute(sa.text("UPDATE identity_unmask SET declared_at = now() - interval '2 hours', "
                                   "expires_at = now() - interval '1 hour'"))
    await owner.dispose()
    client = await world.as_("io")
    assert "copied" not in (await client.get(f"/cases/{case}/diary")).text
    assert (await client.post(f"/diary/{new}/submit")).json()["detail"] == "identity_masked"


@db
async def test_a_locked_entry_is_not_disposed_of_by_its_copy(world):  # noqa: F811
    v = await locked(world)
    version = (await (await world.as_("io")).get(f"/documents/{v['document_id']}")).json()["versions"][0]["id"]
    refused = await (await world.as_("records")).post(f"/versions/{version}/dispose",
                                                       json={"basis": "erroneous_upload", "order_reference": "ORD/1/2026"})
    assert (refused.status_code, refused.json()["detail"]) == (409, "locked_diary_entry")


@db
async def test_an_abandoned_correction_is_taken_over_by_the_sho(world):  # noqa: F811
    v = await locked(world)
    fix = {"entry_date": TODAY, "body": "First attempt.", "reason": "a detail was wrong"}
    url = f"/diary/{v['version_id']}/correct"
    first = (await (await world.as_("io")).post(url, json=fix)).json()["version_id"]
    second = await (await world.as_("sho")).post(url, json={**fix, "body": "Finished by the SHO."})
    assert (second.status_code, second.json()["version_id"]) == (201, first)
    newest = (await diary(world, "sho"))["entries"][0]["versions"][0]
    assert (newest["body"], newest["author"], newest["editable"]) == ("Finished by the SHO.", "SHO Rahul Desai", True)


@db
async def test_writing_and_submitting_at_once_does_not_deadlock(world):  # noqa: F811
    import asyncio

    drafts = [await write(world, "io", f"Entry {n}") for n in range(6)]
    client = await world.as_("io")
    answers = await asyncio.gather(
        *(client.post(f"/diary/{d['version_id']}/submit") for d in drafts),
        *(client.post(f"/cases/{world.ids['case']}/diary", json={"entry_date": TODAY, "body": f"More {n}"})
          for n in range(6)))
    assert {a.status_code for a in answers} == {200, 201}, [a.text for a in answers if a.status_code >= 400]


@db
async def test_giving_a_role_again_keeps_the_post_and_its_cases(world, live_settings):  # noqa: F811
    client = await world.as_("admin")
    north = next(p["jurisdiction_id"] for r in (await client.get("/admin/roles")).json() if r["kind"] == "io"
                 for p in r["places"] if p["code"] == "MUM-COL")
    role = {"kind": "io", "jurisdiction_id": north}
    a, b = [await newcomer(live_settings, f"Officer {n}") for n in "AB"]
    for person in (a, b):
        await client.post(f"/admin/users/{person}/place", json={"order_reference": "TEST/ORD/1", "role": role, "clearance_level": 1})
    await client.post("/admin/assignments", json={"order_reference": "TEST/ORD/1", "case_id": world.ids["case"], "user_id": b})
    await client.post(f"/admin/users/{a}/suspend")  # leaves "Investigating Officer" vacant
    again = await client.post(f"/admin/users/{b}/place", json={"order_reference": "TEST/ORD/1", "role": {**role, "rank": "inspector"}, "clearance_level": 2})
    assert again.status_code == 200, again.text
    world.ids["b"] = b
    assert await world.references("b") == {"MUM-COL/2026/0001"}, "a change of rank cost them their case"


@db
async def test_restoring_someone_whose_post_was_given_away(world, live_settings):  # noqa: F811
    client = await world.as_("admin")
    north = next(p["jurisdiction_id"] for r in (await client.get("/admin/roles")).json() if r["kind"] == "io"
                 for p in r["places"] if p["code"] == "MUM-COL")
    place = {"role": {"kind": "io", "jurisdiction_id": north}, "clearance_level": 1, "order_reference": "TEST/ORD/1"}
    a, b = [await newcomer(live_settings, f"Officer {n}") for n in "AB"]
    await client.post(f"/admin/users/{a}/place", json=place)
    await client.post(f"/admin/users/{a}/suspend")
    await client.post(f"/admin/users/{b}/place", json=place)
    assert (await client.post(f"/admin/users/{a}/restore")).json() == {"restored": True, "needs_role": True}
    await client.post(f"/admin/users/{b}/suspend")
    assert (await client.post(f"/admin/users/{b}/restore")).json()["needs_role"] is False


@db
async def test_a_case_is_registered_at_a_station(world):  # noqa: F811
    # The administrator of the subdivision, which sees it and the station beneath (ADR 0049).
    async with world.engine.begin() as conn:
        await conn.execute(sa.text("UPDATE post SET jurisdiction_id = (SELECT parent_id FROM jurisdiction "
                                   "WHERE code = 'MUM-COL') WHERE id = :p"), {"p": world.ids["admin_post"]})
    client = await world.as_("admin")
    places = {j["level"]: j["jurisdiction_id"] for j in (await client.get("/admin/jurisdictions")).json()}
    refused = await client.post("/admin/cases", json={"reference": "MUM-DIV/2026/1", "jurisdiction_id": places["subdivision"]})
    assert refused.json()["detail"] == "case_needs_a_station"


def test_no_character_is_lost_and_no_syllable_is_split():
    import fitz

    from infra.intake import pdf_from_text

    def ink(text):
        with fitz.open(stream=pdf_from_text(text), filetype="pdf") as doc:
            pixels = doc[0].get_pixmap(dpi=60, colorspace=fitz.csGRAY)
            return sum(255 - p for p in pixels.samples)

    for c in "\u00bd\u00b2\u2192\u2713\u2265\u20b9\u0c95\u0ba4\u0627\u4e2d":
        assert ink(f"\u2014 {c}{c}{c}{c}") > ink("\u2014 ") + 500, f"U+{ord(c):04X} left nothing on the page"
    with fitz.open(stream=pdf_from_text("\u0915\u094d\u0937\u0924\u094d\u0930\u093f\u092f" * 60), filetype="pdf") as doc:
        rows = doc[0].get_text().split("\n")
    assert len(rows) > 2
    assert not any(r[0] in "\u094d\u093f" or r[-1] == "\u094d" for r in rows if r)


@db
async def test_an_entry_of_countless_lines_is_refused_when_written(world):  # noqa: F811
    client = await world.as_("io")
    long = {"entry_date": TODAY, "body": "a" + "\n" * 9000 + "b"}
    assert (await client.post(f"/cases/{world.ids['case']}/diary", json=long)).status_code == 422


@db
async def test_saving_an_inherited_draft_does_not_make_it_ones_own(world, live_settings):  # noqa: F811
    v = await write(world, "io", "Met Anjali at the shelter home.")
    case = world.ids["case"]
    await world.client.post(f"/cases/{case}/offence-tags", json={"offence_tags": ["juvenile"]})
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        await conn.execute(sa.text("UPDATE app_user SET is_active = false WHERE id = :u"), {"u": world.ids["io"]})
    client = await world.as_("admin")
    await client.post(f"/admin/users/{world.ids['spare']}/place",
                      json={"order_reference": "TEST/ORD/1", "post_id": world.ids["io_post"], "clearance_level": 1})
    client = await world.as_("spare")
    assert "Anjali" not in (await client.get(f"/cases/{case}/diary")).text
    await client.post(f"/cases/{case}/diary/unmask", json={"reason": REASON})
    saved = await client.put(f"/diary/{v['version_id']}", json={"entry_date": TODAY, "body": "Met Anjali there."})
    assert saved.status_code == 200, saved.text
    async with owner.begin() as conn:
        await conn.execute(sa.text("UPDATE identity_unmask SET declared_at = now() - interval '2 hours', "
                                   "expires_at = now() - interval '1 hour'"))
    await owner.dispose()
    client = await world.as_("spare")
    assert "Anjali" not in (await client.get(f"/cases/{case}/diary")).text


def test_a_long_hindi_file_does_not_hold_its_pages_uncompressed(monkeypatch):
    """It took 15 MB a page until the end: 76 pages ended the api process."""
    import fitz

    from infra import intake

    largest = 0
    real = fitz.Document.tobytes

    def measure(self, *args, **kwargs):
        nonlocal largest
        largest = sum(len(self.xref_stream_raw(x) or b"") for x in range(1, self.xref_length())
                      if self.xref_is_image(x))
        return real(self, *args, **kwargs)

    monkeypatch.setattr(fitz.Document, "tobytes", measure)
    intake.pdf_from_text("\u0935\u093e\u0939\u0928 \u092e\u093f\u0932\u093e\n" * 300)
    assert 0 < largest < 5_000_000, f"{largest} bytes of pictures held"
