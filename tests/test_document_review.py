"""Human authenticity review of documents (slice 12, B).

A named person examines a document and records whether it is what it claims to be:
accepted, doubtful (needs more) or rejected, against a fixed checklist, with a reason
whenever it is not accepted. Two routes may review - an officer designated on the case,
or a reviewer post in the case's own organization and jurisdiction - and nobody reviews
a document they uploaded. The reviewer post reaches documents only through the review
endpoints: it does not become a reader of the case.
"""
import uuid

import httpx
import pytest
import sqlalchemy as sa
from pathlib import Path
from sqlalchemy.ext.asyncio import create_async_engine

from api.main import create_app
from infra.tables import app_user, case_record

pytestmark = pytest.mark.requires_db

FIXTURE = Path(__file__).resolve().parents[1] / "fixtures" / "corpus" / "complaint-0002.pdf"
ALL_CHECKS = {
    "source_known": True, "legible": True, "markings_present": True,
    "consistent_with_case": True, "no_signs_of_alteration": True,
}


@pytest.fixture
async def api(live_settings, tmp_path):
    import seed as seed_module
    from infra.blobstore import LocalBlobStore

    await seed_module.seed()
    owner = create_async_engine(live_settings.owner_dsn)
    ids: dict[str, str] = {}
    async with owner.begin() as conn:
        for fragment, key in (("SI Kavya", "uploader"), ("SHO Rahul", "colleague"), ("PP Arjun", "grantee")):
            ids[key] = str((await conn.execute(
                sa.select(app_user.c.id).where(app_user.c.display_name.like(f"{fragment}%")))).scalar_one())
        case = (await conn.execute(sa.select(case_record.c.id, case_record.c.organization_id,
                                             case_record.c.jurisdiction_id)
                                   .where(case_record.c.reference == "MUM-COL/2026/0001"))).one()
        ids["case"] = str(case.id)
        # A reviewer post in the case's station, and one in the other station.
        other_jurisdiction = (await conn.execute(sa.text(
            "SELECT id FROM jurisdiction WHERE id <> :j LIMIT 1"), {"j": case.jurisdiction_id})).scalar_one()
        for key, jurisdiction in (("reviewer", case.jurisdiction_id), ("far_reviewer", other_jurisdiction)):
            post_id, user_id = uuid.uuid4(), uuid.uuid4()
            await conn.execute(sa.text(
                "INSERT INTO post (id, organization_id, jurisdiction_id, title, is_reviewer, kind) "
                "VALUES (:p, :o, :j, 'Evidence Examiner', true, 'reviewer')"),
                {"p": post_id, "o": case.organization_id, "j": jurisdiction})
            await conn.execute(sa.text(
                "INSERT INTO app_user (id, post_id, display_name, clearance_level, is_active) "
                "VALUES (:u, :p, :n, 2, true)"), {"u": user_id, "p": post_id, "n": f"Examiner {key}"})
            ids[key] = str(user_id)
    await owner.dispose()

    app = create_app(live_settings)
    engine = create_async_engine(live_settings.app_dsn)
    app.state.engine = engine
    app.state.blobs = LocalBlobStore(tmp_path / "blobs")
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as client:
        await _as(client, ids["uploader"])
        uploaded = await client.post(
            f"/cases/{ids['case']}/documents?filename=review-me.pdf&doc_class=statement",
            content=FIXTURE.read_bytes(), headers={"content-type": "application/pdf"})
        assert uploaded.status_code == 202, uploaded.text
        ids["version"] = uploaded.json()["version_id"]
        yield client, engine, ids
    await engine.dispose()


async def _as(client, user_id: str) -> None:
    await client.delete("/session")
    assert (await client.post("/session", json={"user_id": user_id})).status_code == 200


def _accept() -> dict:
    return {"decision": "accepted", "checklist": ALL_CHECKS, "reason": None}


async def test_a_colleague_on_the_case_reviews_and_the_queue_moves_on(api):
    client, _, ids = api
    await _as(client, ids["colleague"])
    queue = (await client.get("/reviews/queue")).json()
    assert ids["version"] in {item["version_id"] for item in queue["items"]}

    decided = await client.post(f"/reviews/{ids['version']}", json=_accept())
    assert decided.status_code == 201, decided.text
    assert decided.json()["route"] == "designation"

    pending = (await client.get("/reviews/queue")).json()["items"]
    assert ids["version"] not in {item["version_id"] for item in pending}
    detail = (await client.get(f"/reviews/{ids['version']}")).json()
    assert detail["state"] == "accepted" and detail["history"][0]["decision"] == "accepted"


async def test_nobody_reviews_what_they_uploaded(api):
    client, _, ids = api
    await _as(client, ids["uploader"])
    assert ids["version"] not in {i["version_id"] for i in (await client.get("/reviews/queue")).json()["items"]}
    refused = await client.post(f"/reviews/{ids['version']}", json=_accept())
    assert refused.status_code == 409 and refused.json()["detail"] == "four_eyes"


async def test_a_station_reviewer_reviews_without_becoming_a_reader_of_the_case(api):
    client, _, ids = api
    await _as(client, ids["reviewer"])
    assert ids["version"] in {i["version_id"] for i in (await client.get("/reviews/queue")).json()["items"]}
    assert (await client.get(f"/reviews/{ids['version']}/page.png?page=0")).status_code == 200
    decided = await client.post(f"/reviews/{ids['version']}", json=_accept())
    assert decided.status_code == 201 and decided.json()["route"] == "reviewer_post"
    # ...and gains nothing else.
    assert (await client.get("/cases")).json() == []
    assert (await client.get(f"/cases/{ids['case']}")).status_code == 404
    assert (await client.post(f"/cases/{ids['case']}/state", json={"state": "filed"})).status_code == 404


@pytest.mark.parametrize("who", ["far_reviewer", "grantee"])
async def test_no_route_means_no_review_and_no_sign_it_exists(api, who):
    client, _, ids = api
    await _as(client, ids[who])
    assert ids["version"] not in {i["version_id"] for i in (await client.get("/reviews/queue")).json()["items"]}
    assert (await client.get(f"/reviews/{ids['version']}")).status_code == 404
    assert (await client.get(f"/reviews/{ids['version']}/page.png?page=0")).status_code == 404
    assert (await client.post(f"/reviews/{ids['version']}", json=_accept())).status_code == 404


async def test_doubt_and_rejection_must_say_why(api):
    client, _, ids = api
    await _as(client, ids["colleague"])
    bare = await client.post(f"/reviews/{ids['version']}",
                             json={"decision": "rejected", "checklist": {}, "reason": ""})
    assert bare.status_code == 422 and bare.json()["detail"] == "reason_required"
    contradictory = await client.post(f"/reviews/{ids['version']}",
                                      json={"decision": "accepted", "checklist": {"legible": True}, "reason": None})
    assert contradictory.status_code == 422 and contradictory.json()["detail"] == "accepted_with_open_checks"
    doubtful = await client.post(f"/reviews/{ids['version']}", json={
        "decision": "doubtful", "checklist": {"legible": True},
        "reason": "Page two is a phone photo of a photocopy; need the station copy."})
    assert doubtful.status_code == 201


async def test_a_review_is_on_the_audit_chain_and_cannot_be_edited(api):
    client, engine, ids = api
    await _as(client, ids["colleague"])
    review_id = (await client.post(f"/reviews/{ids['version']}", json=_accept())).json()["review_id"]
    async with engine.connect() as conn:
        actions = (await conn.execute(sa.text(
            "SELECT action FROM audit_event WHERE object_id = :r"), {"r": review_id})).scalars().all()
        assert "document_reviewed" in actions
    async with engine.begin() as conn:
        with pytest.raises(Exception):
            await conn.execute(sa.text("UPDATE document_review SET decision = 'rejected' WHERE id = :r"),
                               {"r": review_id})


async def test_an_administrator_has_no_review_route(api, live_settings):
    import admin as admin_module

    client, _, ids = api
    await admin_module.ensure_admin(email="review.admin@specimen.invalid", password="administrator password here",
                                    display_name="Review Admin", settings=live_settings)
    await client.delete("/session")
    await client.post("/auth/login", json={"email": "review.admin@specimen.invalid",
                                           "password": "administrator password here"})
    assert (await client.get("/reviews/queue")).json()["items"] == []
    assert (await client.post(f"/reviews/{ids['version']}", json=_accept())).status_code == 404


async def test_the_case_document_list_carries_each_documents_review_state(api):
    client, _, ids = api
    await _as(client, ids["colleague"])
    before = {d["id"]: d for d in (await client.get(f"/cases/{ids['case']}/documents")).json()}
    reviewed = next(d for d in before.values() if any(v["id"] == ids["version"] for v in d["versions"]))
    assert reviewed["review_state"] == "pending"
    await client.post(f"/reviews/{ids['version']}", json={
        "decision": "rejected", "checklist": {}, "reason": "The stamp on page one is pasted on."})
    after = {d["id"]: d for d in (await client.get(f"/cases/{ids['case']}/documents")).json()}
    assert after[reviewed["id"]]["review_state"] == "rejected"
