"""People recorded on a case (phase E2, ADR 0052).

What has to hold: only who works the case writes it; never a full Aadhaar number, only its
last four digits, and those only to who may write; a protected identity is not named back;
a record is withdrawn, never changed or deleted; nothing of a name reaches a log.
"""
import logging
import uuid

import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from domain.capabilities import load_capabilities
from domain.policy import latest_policy_path
from tests.test_ask import ask
from tests.test_postings import POLICIES, world  # noqa: F401 - the fixture

db = pytest.mark.requires_db
RAVI = {"role": "accused", "display_name": "Ravi Testperson"}


def test_only_who_investigates_may_record_people():
    policy = load_capabilities(latest_policy_path(POLICIES, "capabilities"))
    assert policy.kinds_with("case.people") == ["io", "sho"]


async def record(w, who="io", case="case", **over):
    return await (await w.as_(who)).post(f"/cases/{w.ids[case]}/people", json={**RAVI, **over})


async def people(w, who="io"):
    return (await (await w.as_(who)).get(f"/cases/{w.ids['case']}/people")).json()


async def as_owner(live_settings, sql, **p):
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.begin() as conn:
        done = await conn.execute(sa.text(sql), p)
        rows = done.all() if done.returns_rows else None
    await owner.dispose()
    return rows


@db
async def test_a_person_is_recorded_listed_and_audited(world, live_settings):  # noqa: F811
    w = world
    made = await record(w, aadhaar_last4="1234", ncrb_reference="NCRB/M/778", external_reference="CCTNS-55")
    assert made.status_code == 201, made.text
    person = next(p for p in (await people(w))["people"] if p["person_id"] == made.json()["person_id"])
    assert (person["display_name"], person["role"]) == ("Ravi Testperson", "accused")
    assert (person["aadhaar_last4"], person["ncrb_reference"], person["external_reference"]) == ("1234", "NCRB/M/778", "CCTNS-55")
    [(n,)] = await as_owner(live_settings, "SELECT count(*) FROM audit_event WHERE action = 'person_recorded' "
                            "AND object_id = :i", i=made.json()["person_id"])
    assert n == 1
    # And they are in the answer to "which documents mention whom".
    assert "Ravi Testperson" in [p["display_name"] for p in (await ask(w, "people")).json()["people"]]


@db
async def test_a_retry_records_one_person(world):  # noqa: F811
    w, key = world, str(uuid.uuid4())
    first, second = await record(w, person_id=key), await record(w, person_id=key)
    assert first.status_code == second.status_code == 201 and second.json()["repeated"]
    assert sum(p["display_name"] == "Ravi Testperson" for p in (await people(w))["people"]) == 1
    assert (await record(w, person_id=key, display_name="Someone Else")).status_code == 409


@db
@pytest.mark.parametrize("body", [
    {"role": "suspect-ish"}, {"display_name": " "}, {"display_name": "x" * 121},
    {"aadhaar_last4": "123"}, {"aadhaar_last4": "12345"}, {"aadhaar_last4": "\u0967\u0968\u0969\u096a"},
    {"aadhaar_last4": "234123412346"}, {"ncrb_reference": "x" * 61}, {"fingerprint": "AAAA"},
])
async def test_what_is_not_a_record_is_refused(world, body):  # noqa: F811
    assert (await record(world, **body)).status_code == 422, body


@db
async def test_a_full_aadhaar_number_is_refused_in_every_box(world):  # noqa: F811
    from domain.pii import verhoeff_check_digit

    number = "23412341234"
    number += verhoeff_check_digit(number)
    ungrouped = await record(world, display_name=f"Ravi {number}")
    assert ungrouped.status_code == 422 and number not in ungrouped.text
    number = " ".join((number[:4], number[4:8], number[8:]))
    for box in ("display_name", "ncrb_reference", "external_reference"):
        refused = await record(world, **{box: f"Ravi {number}"})
        assert refused.status_code == 422 and number not in refused.text, box


@db
async def test_the_identifiers_are_shown_only_to_who_may_write_them(world):  # noqa: F811
    w = world
    await record(w, aadhaar_last4="1234", ncrb_reference="NCRB/M/778")
    for reader in ("sdpo", "records"):
        body = await people(w, reader)
        seen = next(p for p in body["people"] if p["display_name"] == "Ravi Testperson")
        assert seen["aadhaar_last4"] is None and seen["ncrb_reference"] is None, reader
        assert not body["may_write"]


@db
async def test_who_may_not_write_is_refused_and_outsiders_learn_nothing(world):  # noqa: F811
    w = world
    for who in ("writer", "sdpo", "records"):
        assert (await record(w, who=who)).status_code == 403, who
    none = await (await w.as_("io")).get("/cases/00000000-0000-0000-0000-000000000001/people")
    for who in ("south_io", "malkhana", "dig", "admin", "grantee"):
        client = await w.as_(who)
        got = await client.get(f"/cases/{w.ids['case']}/people")
        assert (got.status_code, got.text) == (404, none.text), who
        assert (await record(w, who=who)).status_code == 404, who


@db
async def test_a_protected_identity_can_be_recorded_and_is_not_read_back(world, live_settings):  # noqa: F811
    from infra.authz import classification_policy

    w = world
    await as_owner(live_settings, "UPDATE case_record SET offence_tags = ARRAY[:t] WHERE id = :c",
                   t=sorted(classification_policy().protected_tags)[0], c=w.ids["case"])
    made = await record(w, role="victim", display_name="Protected Testperson", aadhaar_last4="1234")
    assert made.status_code == 201 and "Protected" not in made.text
    answer = await (await w.as_("io")).get(f"/cases/{w.ids['case']}/people")
    assert answer.json()["names_withheld"] and "Testperson" not in answer.text and "1234" not in answer.text
    # It can still be withdrawn: the officer who mistyped a name must be able to.
    assert any(p["person_id"] == made.json()["person_id"] and p["display_name"] is None for p in answer.json()["people"])


@db
async def test_a_record_is_withdrawn_once_and_never_changed(world, live_settings):  # noqa: F811
    w = world
    person = (await record(w)).json()["person_id"]
    client = await w.as_("io")
    url = f"/cases/{w.ids['case']}/people/{person}"
    assert (await client.delete(url)).status_code == 200
    assert (await client.delete(url)).status_code == 404
    assert "Ravi Testperson" not in [p["display_name"] for p in (await people(w))["people"]]
    suggested = (await client.get("/parties/suggest", params={"q": "Testperson"})).json()
    assert suggested == []
    [(name,)] = await as_owner(live_settings, "SELECT display_name FROM party WHERE id = :i", i=person)
    assert name == "Ravi Testperson", "the row is kept: who was once recorded is part of the record"
    for sql in ("UPDATE party SET display_name = 'x'", "DELETE FROM party",
                f"UPDATE party SET withdrawn_at = NULL WHERE id = '{person}'"):
        async with w.engine.connect() as conn:
            with pytest.raises(Exception):
                await conn.execute(sa.text(sql))


@db
async def test_a_person_is_withdrawn_only_through_their_own_case(world):  # noqa: F811
    w = world
    person = (await record(w)).json()["person_id"]
    client = await w.as_("south_sho")
    assert (await client.delete(f"/cases/{w.ids['south_case']}/people/{person}")).status_code == 404


@db
async def test_a_withdrawn_name_is_still_burned_out_of_a_redacted_copy(world):  # noqa: F811
    """Redaction looks for every name the case has ever held: withdrawing a record must not
    put a name back on a page."""
    from infra.redaction_service import plan_redaction
    from tests.test_ask import give_text

    w = world
    person = (await record(w)).json()["person_id"]
    filed = (await w.upload("io")).json()
    from api.config import Settings

    await give_text(Settings(), filed["document_id"], "Seen with Ravi Testperson at the gate.")
    await (await w.as_("io")).delete(f"/cases/{w.ids['case']}/people/{person}")
    async with w.engine.connect() as conn:
        plan, _ = await plan_redaction(conn, version_id=filed["version_id"], case_id=w.ids["case"])
    # The text has no word boxes, so the name is found but not placed on the page. It holds
    # nothing else identifying: whatever is counted here is the withdrawn name.
    assert len(plan.findings) + plan.unlocated >= 1


@db
async def test_no_name_reaches_a_log(world, caplog):  # noqa: F811
    with caplog.at_level(logging.DEBUG):
        await record(world, aadhaar_last4="1234")
        await record(world, role="nobody")
    assert "Testperson" not in "".join(str(r.__dict__) for r in caplog.records)
