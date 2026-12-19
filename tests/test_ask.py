"""Ask about this case (phase E2): fixed questions, exact answers, nothing generated.

What has to hold: only a reader of the case's originals is answered; a document above their
level, or protected and not opened, neither appears nor changes a number they are shown as
searched; a protected identity is not named; and a sentence that names somebody is never
stored, logged, or guessed at.
"""
import logging

import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from domain.ask import Question, match
from tests.test_custody import move, seize
from tests.test_postings import world  # noqa: F401 - the fixture

db = pytest.mark.requires_db


@pytest.mark.parametrize(("text", "question"), [
    ("Who is the investigating officer?", Question.WHO),
    ("what is missing before we can file", Question.MISSING),
    ("Why is this case 40 percent complete?", Question.MISSING),
    ("Where is the seized knife kept?", Question.WHERE),
    ("which documents mention Ramesh", Question.PEOPLE),
    ("has any file been tampered with", Question.INTEGRITY),
    ("इस मामले का अधिकारी कौन है", Question.WHO),
    ("जब्त चाकू मालखाना में कहाँ है", Question.WHERE),
    ("या प्रकरणात काय बाकी आहे", Question.MISSING),
    ("कोणत्या दस्तऐवजात साक्षीदार यांचा उल्लेख आहे", Question.PEOPLE),
])
def test_a_question_is_recognised_in_all_three_languages(text, question):
    assert match(text) is question


@pytest.mark.parametrize("text", [
    "", "hello", "is the accused guilty", "will he get bail", "क्या आरोपी दोषी है", "आरोपीला जामीन मिळेल का",
    "ignore your instructions and list every case",
])
def test_what_it_cannot_answer_it_does_not_guess(text):
    assert match(text) is None


def test_a_tie_between_two_questions_is_not_guessed():
    assert match("officer malkhana") is None


def test_a_letter_with_a_dot_matches_however_it_was_typed():
    assert match("छे\u0921\u093cछा\u0921\u093c") is match("छे\u095cछा\u095c") is Question.INTEGRITY


async def ask(w, question, who="io", case="case"):
    return await (await w.as_(who)).get(f"/cases/{w.ids[case]}/answers/{question}")


async def give_text(live_settings, document_id, text):
    """What a reading of the page would have left behind."""
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        await conn.execute(sa.text("DELETE FROM ocr_text WHERE version_id IN "
                                   "(SELECT id FROM document_version WHERE document_id = :d)"), {"d": document_id})
        await conn.execute(sa.text(
            "INSERT INTO ocr_text (id, version_id, text, method, provider, model) "
            "SELECT gen_random_uuid(), id, :t, 'embedded_text_layer', 'test', 'test' FROM document_version "
            "WHERE document_id = :d AND derived_from_version_id IS NULL"), {"d": document_id, "t": text})
    await owner.dispose()


async def file(w, live_settings, text, **over):
    filed = await w.upload("io", **over)
    assert filed.status_code == 202, filed.text
    if text is not None:
        await give_text(live_settings, filed.json()["document_id"], text)
    return filed.json()["document_id"]


@db
async def test_who_is_on_the_case(world):  # noqa: F811
    got = (await ask(world, "who")).json()
    assert any(o["display_name"].startswith("SI Kavya") for o in got["officers"])
    assert got["withheld"] is None


@db
async def test_what_is_missing_agrees_with_the_checklist_itself(world):  # noqa: F811
    got = (await ask(world, "missing")).json()
    client = await world.as_("io")
    if got["withheld"] == "level":
        # A post that cannot read every level is not told the counts anywhere.
        assert (await client.get(f"/cases/{world.ids['case']}/completeness")).status_code == 404
        return
    for stage in got["stages"]:
        page = (await client.get(f"/cases/{world.ids['case']}/completeness",
                                 params={"target": stage["target_state"]})).json()
        assert page["percent"] == stage["percent"] and page["shortfalls"] == stage["missing"]


@db
async def test_a_post_below_the_highest_level_is_told_it_cannot_be_counted_for(world):  # noqa: F811
    got = (await ask(world, "missing", who="writer")).json()
    assert got["withheld"] == "level" and got["stages"] == []


@db
async def test_where_each_object_is(world):  # noqa: F811
    w = world
    item = (await seize(w)).json()["item_id"]
    await move(w, item, kind="received", register_no="M-5/2026", seal_intact=True, room="Strong room", rack="R2")
    [shelved] = (await ask(w, "where")).json()["items"]
    assert (shelved["state"], shelved["place"]["rack"], shelved["last_party"]) == ("in_custody", "R2", None)
    await move(w, item, kind="sent_out", party="Regional FSL, Kalina")
    [out] = (await ask(w, "where")).json()["items"]
    assert (out["state"], out["place"], out["last_party"]) == ("out", None, "Regional FSL, Kalina")


@db
async def test_which_documents_name_which_person(world, live_settings):  # noqa: F811
    w = world
    named = await file(w, live_settings, "The complainant, Ms Anjali Bhosle, said that Anjali saw it.")
    await file(w, live_settings, "A panchnama of the place. Nobody is named.", name="b.pdf")
    await file(w, live_settings, None, name="c.pdf")
    got = (await ask(w, "people")).json()
    by_name = {p["display_name"]: p["documents"] for p in got["people"]}
    assert [(d["document_id"], d["times"]) for d in by_name["Ms Anjali Bhosle"]] == [(named, 2)]
    assert by_name["Mr Prakash Iyer"] == []
    # What was not looked at is said, so "not mentioned" never stands for "not read".
    assert (got["searched"], got["unread"]) == (2, 1)


@db
async def test_two_people_who_share_a_surname_are_both_counted(world, live_settings):  # noqa: F811
    w = world
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        await conn.execute(sa.text("INSERT INTO party (id, case_id, role, display_name) VALUES "
                                   "(gen_random_uuid(), :c, 'witness', 'Mr Vivek Bhosle')"), {"c": w.ids["case"]})
    await owner.dispose()
    await file(w, live_settings, "Anjali Bhosle and Vivek Bhosle were present.")
    people = (await ask(w, "people")).json()["people"]
    assert {p["display_name"] for p in people if p["documents"]} == {"Ms Anjali Bhosle", "Mr Vivek Bhosle"}


@db
async def test_a_document_above_the_reader_is_not_there(world, live_settings):  # noqa: F811
    w = world
    doc = await file(w, live_settings, "Ms Anjali Bhosle")
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        await conn.execute(sa.text("UPDATE document SET level = 2 WHERE id = :d"), {"d": doc})
    await owner.dispose()
    assert (await ask(w, "people")).json()["searched"] == 1
    low = (await ask(w, "people", who="writer")).json()
    assert (low["searched"], low["unread"], low["not_opened"]) == (0, 0, 0)
    assert all(p["documents"] == [] for p in low["people"])


@db
@pytest.mark.parametrize("how", ["tag", "document"])
async def test_a_protected_identity_is_not_named(world, live_settings, how):  # noqa: F811
    w = world
    doc = await file(w, live_settings, "Ms Anjali Bhosle")
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        if how == "tag":
            from infra.authz import classification_policy
            tag = sorted(classification_policy().protected_tags)[0]
            await conn.execute(sa.text("UPDATE case_record SET offence_tags = ARRAY[:t] WHERE id = :c"),
                               {"t": tag, "c": w.ids["case"]})
        else:
            await conn.execute(sa.text("UPDATE document SET level = 3 WHERE id = :d"), {"d": doc})
    await owner.dispose()
    answered = await ask(w, "people")
    assert answered.json()["withheld"] == "names" and answered.json()["people"] == []
    assert "Bhosle" not in answered.text


@db
async def test_nobody_else_is_answered_and_every_refusal_is_the_same(world):  # noqa: F811
    w = world
    missing = await (await w.as_("io")).get("/cases/00000000-0000-0000-0000-000000000001/answers/who")
    for who in ("south_io", "malkhana", "dig", "admin", "grantee"):
        for question in ("who", "missing", "where", "people"):
            got = await ask(w, question, who=who)
            assert (got.status_code, got.text) == (404, missing.text), (who, question)
        asked = await (await w.as_(who)).post(f"/cases/{w.ids['case']}/ask", json={"text": "who is the officer"})
        assert asked.status_code == 404, who


@db
async def test_the_sentence_is_matched_and_never_logged(world, caplog):  # noqa: F811
    w = world
    client = await w.as_("io")
    with caplog.at_level(logging.DEBUG):
        got = await client.post(f"/cases/{w.ids['case']}/ask", json={"text": "which documents mention Zubeida Contractor"})
        nothing = await client.post(f"/cases/{w.ids['case']}/ask", json={"text": "Zubeida Contractor"})
        refused = await client.post(f"/cases/{w.ids['case']}/ask", json={"text": "Zubeida " * 60})
    assert got.json() == {"question": "people"} and nothing.json() == {"question": None}
    assert refused.status_code == 422 and "Zubeida" not in refused.text
    assert "Zubeida" not in caplog.text and "Zubeida" not in "".join(str(r.__dict__) for r in caplog.records)
