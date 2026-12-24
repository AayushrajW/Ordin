"""Large uploads in pieces, and what becomes of them (E1, ADR 0050)."""
import asyncio
import contextlib
import hashlib
import json
import os
import shutil
import uuid
from datetime import datetime, timezone
from pathlib import Path

import httpx
import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

import api.uploads
from api.main import create_app
from infra.anchor import LocalAnchorStore
from infra.blobstore import LocalBlobStore
from infra.crypto import EnvironmentMasterKey
from infra.esign import SimulatedESignProvider
from infra.pipeline import MAX_STAGE_ATTEMPTS, Pipeline
from infra.progress import ProgressRecorder
from infra.system_actor import ensure_system_actor
from infra.textsource import EmbeddedTextLayer
from infra.uploads import clean_up
from infra.vault import LocalVault
from tests.test_vault import MEDIA
from worker.intake_queue import claim_unprocessed, process_pending

pytestmark = pytest.mark.requires_db

ROOT = Path(__file__).resolve().parents[1]
PDF = (ROOT / "fixtures" / "corpus" / "complaint-0001.pdf").read_bytes()
CHUNK = 16 * 1024
VIDEO = MEDIA["mp4"] + os.urandom(CHUNK * 2 + 100)
NAME = "video of the specimen witness.mp4"


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


class World:
    """The app over its own store, with small chunks, and a worker that reads text layers."""

    def __init__(self, client, app, ids, vault):
        self.client, self.app, self.ids, self.vault = client, app, ids, vault
        self.engine, self.blobs = app.state.engine, app.state.blobs

    async def sign_in(self, who):
        assert (await self.client.post("/session", json={"user_id": self.ids[who]})).status_code == 200

    async def start(self, data=VIDEO, **body):
        return await self.client.post(f"/cases/{self.ids['case']}/uploads", json={
            "filename": NAME, "size": len(data), **body})

    async def put(self, upload, index, piece, digest=None):
        return await self.client.put(f"/uploads/{upload}/chunks/{index}", content=piece,
                                     headers={"X-Chunk-SHA256": digest or sha(piece)})

    async def send(self, data=VIDEO, indexes=None, **body):
        started = await self.start(data, **body)
        assert started.status_code == 201, started.text
        upload = started.json()["upload_id"]
        for i in indexes if indexes is not None else range(started.json()["chunk_count"]):
            got = await self.put(upload, i, data[i * CHUNK:(i + 1) * CHUNK])
            assert got.status_code == 200, got.text
        return upload

    async def file(self, data=VIDEO, **body):
        done = await self.client.post(f"/uploads/{await self.send(data, **body)}/complete")
        assert done.status_code == 202, done.text
        return done.json()

    async def get(self, path):
        return await self.client.get(path)

    async def work(self, text_source=None):
        pipeline = Pipeline(blobs=self.blobs, vault=self.vault, text_source=text_source or EmbeddedTextLayer(),
                            signer=SimulatedESignProvider("test"), anchors=LocalAnchorStore(),
                            progress=ProgressRecorder(self.engine),
                            parse_max_bytes=self.app.state.settings.ordin_parse_max_bytes)
        async with self.engine.begin() as conn:
            actor = await ensure_system_actor(conn)
        for _ in range(20):
            async with self.engine.connect() as conn:
                n = await process_pending(conn, pipeline, actor_id=actor)
                await conn.commit()
            if not n:
                return
        raise AssertionError("the queue never empties")

    async def dispose(self, version, basis="court_order"):
        """As it is done now (ADR 0060): the records officer proposes, the station's SHO approves."""
        await self.sign_in("records")
        proposed = await self.client.post(f"/versions/{version}/dispose",
                                          json={"basis": basis, "order_reference": "CRT/ORD/12/2026"})
        if proposed.status_code != 202:
            return proposed
        await self.sign_in("sho")
        return await self.client.post(f"/disposals/{proposed.json()['proposal_id']}/approve")

    async def sql(self, statement, **params):
        async with self.engine.begin() as conn:
            result = await conn.execute(sa.text(statement), params)
            return result.mappings().all() if result.returns_rows else None

    async def as_owner(self, *statements, guard: bool = True):
        """As the owner role. `guard=False` switches the version guard (migration 0037) off for
        this transaction, as only a superuser can: for a test that builds a state the
        application could not, such as a version filed before originals were kept."""
        owner = create_async_engine(self.app.state.settings.owner_dsn)
        async with owner.begin() as conn:
            if not guard:
                await conn.execute(sa.text("SET LOCAL session_replication_role = replica"))
            for statement in statements:
                await conn.execute(sa.text(statement))
        await owner.dispose()

    async def clean_up(self):
        async with self.engine.begin() as conn:
            actor = await ensure_system_actor(conn)
        return await clean_up(self.engine, self.blobs, self.vault, actor_id=actor)

    def home(self, address):
        return self.vault.root / "vault" / address[:2] / address[2:4] / address


@pytest.fixture
async def world(live_settings, tmp_path):
    import seed as seed_module

    await seed_module.seed()
    settings = live_settings.model_copy(update={"ordin_upload_min_free_bytes": 0})
    app = create_app(settings)
    app.state.engine = create_async_engine(settings.app_dsn)
    key = EnvironmentMasterKey(b"k" * 32)
    app.state.blobs = LocalBlobStore(tmp_path / "blobs", key)
    app.state.vault = vault = LocalVault(tmp_path / "blobs", key, chunk_size=CHUNK)
    ids = {}
    async with app.state.engine.connect() as conn:
        for key, name in (("officer", "SI Kavya"), ("sho", "SHO Rahul"), ("grantee", "PP Arjun"),
                          ("records", "RO Nisha")):
            ids[key] = str((await conn.execute(sa.text("SELECT id FROM app_user WHERE display_name LIKE :n"),
                                               {"n": f"{name}%"})).scalar_one())
        ids["case"] = str((await conn.execute(sa.text(
            "SELECT id FROM case_record WHERE reference = 'MUM-COL/2026/0001'"))).scalar_one())
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as client:
        w = World(client, app, ids, vault)
        await w.sign_in("officer")
        yield w
    await app.state.engine.dispose()


def answer(response):
    return response.status_code, response.json()["detail"]


# --- the pieces -----------------------------------------------------------------------


async def test_a_dropped_upload_resumes_and_is_kept_bit_for_bit(world):
    upload = await world.send(indexes=[2, 0])
    status = (await world.get(f"/uploads/{upload}")).json()
    assert status["held"] == [0, 2] and status["chunk_count"] == 3 and status["chunk_size"] == CHUNK
    assert status["received_bytes"] == len(VIDEO) - CHUNK
    assert [u["upload_id"] for u in (await world.get("/uploads")).json()] == [upload]
    assert answer(await world.client.post(f"/uploads/{upload}/complete")) == (409, "chunks_missing")

    assert (await world.put(upload, 1, VIDEO[CHUNK:2 * CHUNK])).status_code == 200
    done = await world.client.post(f"/uploads/{upload}/complete", json={"sha256": sha(VIDEO)})
    assert done.status_code == 202, done.text
    body = done.json()
    assert body["original_sha256"] == sha(VIDEO) and body["original_size"] == len(VIDEO)
    assert body["original_kind"] == "mp4" and body["original_kept"] and not body["duplicate"]
    assert (body["reading"]["state"], body["reading"]["reason"]) == ("not_read", "audio_video")
    assert b"".join(world.vault.open_stream(sha(VIDEO))) == VIDEO
    assert not world.vault.staged()

    again = await world.client.post(f"/uploads/{upload}/complete")
    assert again.status_code == 202 and again.json() == body
    assert len(await world.sql("SELECT 1 FROM document_version")) == 1
    ended = (await world.get(f"/uploads/{upload}")).json()
    assert ended["status"] == "completed" and ended["filename"] is None
    assert ended["received_bytes"] == len(VIDEO)


async def test_a_chunk_is_idempotent_and_never_replaced(world):
    upload = await world.send(indexes=[1])
    same = await world.put(upload, 1, VIDEO[CHUNK:2 * CHUNK])
    assert (same.status_code, same.json()) == (200, {"index": 1, "already_held": True})
    assert answer(await world.put(upload, 1, os.urandom(CHUNK))) == (409, "chunk_conflict")
    left = list((world.vault.root / "uploads" / upload).iterdir())
    assert [p.name for p in left] == ["00000001.chunk"], "a refused chunk was left on disk"


@pytest.mark.parametrize("index,piece,digest,expected", [
    (0, VIDEO[:CHUNK], "0" * 64, (422, "chunk_digest_mismatch")),
    (0, VIDEO[:CHUNK], "nonsense", (422, "chunk_sha256_required")),
    (0, VIDEO[:CHUNK - 1], None, (422, "wrong_chunk_length")),
    (2, VIDEO[:CHUNK], None, (422, "wrong_chunk_length")),
    (3, b"x", None, (422, "no_such_chunk")),
    (-1, b"x", None, (422, "no_such_chunk")),
], ids=["digest", "no-digest", "short", "long-last", "past-the-end", "negative"])
async def test_a_wrong_chunk_is_refused(world, index, piece, digest, expected):
    upload = (await world.start()).json()["upload_id"]
    assert answer(await world.put(upload, index, piece, digest)) == expected
    assert (await world.get(f"/uploads/{upload}")).json()["held"] == []


async def test_an_oversized_chunk_is_refused_before_a_byte_of_it_is_read(world):
    upload = (await world.start()).json()["upload_id"]
    read = []

    async def body():
        read.append(1)
        yield b"x" * CHUNK

    def request(**headers):
        made = world.client.build_request("PUT", f"/uploads/{upload}/chunks/0", content=body(),
                                          headers={"X-Chunk-SHA256": "0" * 64, **headers})
        return made

    async def ask(made):
        """Through the app itself: the test transport would read the body for it."""
        sent, scope = [], {
            "type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "PUT", "scheme": "http",
            "path": made.url.path, "raw_path": made.url.raw_path, "query_string": b"", "root_path": "",
            "headers": [(k.lower(), v) for k, v in made.headers.raw], "client": ("127.0.0.1", 1), "server": ("t", 80)}

        async def receive():
            read.append(1)
            return {"type": "http.request", "body": b"x", "more_body": True}

        async def send(message):
            sent.append(message)

        await world.app(scope, receive, send)
        return sent[0]["status"]

    assert await ask(request(**{"Content-Length": str(CHUNK + 1)})) == 413
    assert await ask(request()) == 411
    assert not read, "the body was read before the refusal"


async def test_a_chunk_altered_on_disk_stops_completion_and_can_be_sent_again(world):
    upload = await world.send()
    path = world.vault.root / "uploads" / upload / "00000001.chunk"
    raw = bytearray(path.read_bytes())
    raw[-1] ^= 1
    path.write_bytes(bytes(raw))
    assert answer(await world.client.post(f"/uploads/{upload}/complete")) == (409, "upload_damaged")
    assert (await world.put(upload, 1, VIDEO[CHUNK:2 * CHUNK])).status_code == 200
    assert (await world.client.post(f"/uploads/{upload}/complete")).status_code == 202


async def test_the_senders_whole_file_digest_must_agree(world):
    upload = await world.send()
    bad = await world.client.post(f"/uploads/{upload}/complete", json={"sha256": "0" * 64})
    assert answer(bad) == (409, "file_digest_mismatch")
    assert (await world.client.post(f"/uploads/{upload}/complete")).status_code == 202


# --- limits ---------------------------------------------------------------------------


async def test_limits_are_settings_and_are_checked_at_the_start(world):
    settings = world.app.state.settings
    settings.ordin_upload_max_bytes = len(VIDEO) - 1
    assert answer(await world.start()) == (413, "exceeds_upload_limit")
    assert answer(await world.start(b"")) == (422, "empty_upload")
    assert (await world.start(b"x", doc_class="nonsense")).status_code == 422
    settings.ordin_upload_max_bytes = 2 * 1024 ** 3
    settings.ordin_upload_min_free_bytes = 2 ** 60
    assert answer(await world.start()) == (507, "not_enough_space")
    settings.ordin_upload_min_free_bytes = 0
    settings.ordin_upload_max_open = 2
    first = (await world.start()).json()["upload_id"]
    await world.start()
    assert answer(await world.start()) == (409, "too_many_open_uploads")
    assert (await world.client.delete(f"/uploads/{first}")).json()["status"] == "cancelled"
    assert (await world.start()).status_code == 201


def test_the_default_limit_is_two_gigabytes(settings):
    assert type(settings).model_fields["ordin_upload_max_bytes"].default == 2 * 1024 ** 3


async def test_cancelling_removes_the_chunks_and_the_name(world):
    upload = await world.send(indexes=[0])
    for _ in range(2):
        assert (await world.client.delete(f"/uploads/{upload}")).status_code == 200
    assert not world.vault.staged()
    assert dict((await world.sql("SELECT status, filename FROM upload_session"))[0]) == {
        "status": "cancelled", "filename": None}
    assert not await world.sql("SELECT 1 FROM upload_chunk")
    assert answer(await world.put(upload, 1, VIDEO[CHUNK:2 * CHUNK])) == (409, "upload_cancelled")


EXPIRE = "UPDATE upload_session SET expires_at = now() - interval '1 second'"


async def test_an_abandoned_upload_expires_and_the_worker_cleans_it_up(world):
    upload = await world.send(indexes=[0])
    stranger = str(uuid.uuid4())  # another database's upload in the same root
    world.vault.place_chunk(world.vault.stage_chunk(stranger, 0, b"x"))
    hours = await world.sql("SELECT round(extract(epoch FROM expires_at - created_at) / 3600) AS h FROM upload_session")
    assert hours[0]["h"] == 24
    assert await world.clean_up() == 0
    await world.as_owner(EXPIRE)
    assert answer(await world.put(upload, 1, VIDEO[CHUNK:2 * CHUNK])) == (409, "upload_expired")
    assert answer(await world.client.post(f"/uploads/{upload}/complete")) == (409, "upload_expired")
    assert await world.clean_up() == 1
    assert [name for name, _ in world.vault.staged()] == [stranger]
    assert (await world.get(f"/uploads/{upload}")).json()["status"] == "expired"


async def die_after_keeping(world, upload, data=VIDEO):
    """What a completion killed between its two transactions leaves."""
    chunks = [sha(data[i:i + CHUNK]) for i in range(0, len(data), CHUNK)]
    world.vault.check_staged(upload, chunks, len(data), CHUNK).keep()
    await world.sql("UPDATE upload_session SET content_sha256 = :h WHERE id = :s", h=sha(data), s=upload)


async def test_a_completion_that_died_after_keeping_the_file_is_resumed_or_cleaned(world):
    async def die(upload):
        await die_after_keeping(world, upload)

    cancelled = await world.send()
    await die(cancelled)
    assert (await world.client.delete(f"/uploads/{cancelled}")).json()["status"] == "cancelled"
    assert not world.vault.exists(sha(VIDEO)), "cancelled, and the whole file is still held"

    await die(await world.send())
    await world.as_owner(EXPIRE)
    await world.clean_up()
    assert not world.vault.exists(sha(VIDEO)), "an original no version refers to was left behind"

    upload = await world.send()
    await die(upload)
    assert (await world.client.post(f"/uploads/{upload}/complete")).status_code == 202
    assert world.vault.digest_of_stored(sha(VIDEO)) == sha(VIDEO)


async def test_cancelling_never_takes_an_original_a_version_needs(world):
    version = (await world.file())["version_id"]
    again = await world.send()
    await world.sql("UPDATE upload_session SET content_sha256 = :h WHERE id = :s", h=sha(VIDEO), s=again)
    assert (await world.client.delete(f"/uploads/{again}")).status_code == 200
    await world.work()
    assert (await world.get(f"/versions/{version}/integrity")).json()["state"] == "VERIFIED"


async def test_a_refusal_after_the_file_was_kept_does_not_keep_it(world):
    data = b"%PDF-1.7\n" + os.urandom(3000)
    upload = await world.send(data)
    await die_after_keeping(world, upload, data)
    assert answer(await world.client.post(f"/uploads/{upload}/complete")) == (422, "pdf_could_not_be_parsed")
    assert not world.vault.exists(sha(data))


async def test_a_resumed_completion_never_files_a_version_whose_original_has_gone(world, monkeypatch):
    """The last other user of the same bytes goes while the resumed filing is sanitising."""
    import infra.pipeline as pipeline
    from infra.vault import destroy_unshared

    upload = await world.send(PDF)
    await die_after_keeping(world, upload, PDF)
    real = pipeline.sanitise_off_loop

    async def overtaken(data):
        assert await destroy_unshared(world.engine, world.blobs, world.vault, sha256=None, vault_sha256=sha(PDF))
        return await real(data)

    with monkeypatch.context() as m:
        m.setattr(pipeline, "sanitise_off_loop", overtaken)
        assert answer(await world.client.post(f"/uploads/{upload}/complete")) == (409, "upload_damaged")
    assert not await world.sql("SELECT 1 FROM document_version")
    for i in range(0, len(PDF), CHUNK):  # what the browser does with that answer
        assert (await world.put(upload, i // CHUNK, PDF[i:i + CHUNK])).status_code == 200
    assert (await world.client.post(f"/uploads/{upload}/complete")).status_code == 202
    assert world.vault.digest_of_stored(sha(PDF)) == sha(PDF)


async def test_the_first_chunk_is_judged_off_the_event_loop_and_only_once(world, monkeypatch):
    import threading

    real, where = api.uploads.refuse_first_chunk, []
    monkeypatch.setattr(api.uploads, "refuse_first_chunk",
                        lambda data: (where.append(threading.current_thread()), real(data))[1])
    data = b"SPECIMEN text\n" * 3000
    upload = await world.send(data, indexes=[0])
    assert (await world.put(upload, 0, data[:CHUNK])).json()["already_held"]
    assert len(where) == 1 and where[0] is not threading.main_thread()


# --- who ------------------------------------------------------------------------------


@pytest.mark.parametrize("who", ["sho", "grantee", "records"])
async def test_an_upload_exists_only_for_the_person_who_began_it(world, who):
    upload, missing = await world.send(), uuid.uuid4()
    await world.sign_in(who)
    for method, path in (("GET", ""), ("DELETE", ""), ("POST", "/complete")):
        theirs = await world.client.request(method, f"/uploads/{upload}{path}")
        nobodys = await world.client.request(method, f"/uploads/{missing}{path}")
        assert theirs.status_code == 404 and theirs.content == nobodys.content
    assert (await world.put(upload, 0, VIDEO[:CHUNK])).status_code == 404
    assert (await world.get("/uploads")).json() == []
    await world.sign_in("officer")
    assert (await world.client.post(f"/uploads/{upload}/complete")).status_code == 202


async def test_a_grantee_cannot_start_one(world):
    await world.sign_in("grantee")
    assert (await world.start()).status_code == 404


async def test_access_is_asked_again_on_every_call(world):
    upload = await world.send()
    await world.sql("UPDATE case_assignment SET valid_to = now() - interval '1 minute' WHERE case_id = :c",
                    c=world.ids["case"])
    for got in (await world.get(f"/uploads/{upload}"), await world.put(upload, 0, VIDEO[:CHUNK]),
                await world.client.post(f"/uploads/{upload}/complete"),
                await world.client.delete(f"/uploads/{upload}")):
        assert got.status_code == 404
    assert (await world.get("/uploads")).json() == []
    assert not await world.sql("SELECT 1 FROM document_version")


async def test_nothing_about_the_file_is_logged(world, caplog):
    caplog.set_level("DEBUG")
    await world.file()
    await world.work()
    records = [r for r in caplog.records if r.name.startswith("ordin")]
    logged = " ".join(json.dumps({k: str(v) for k, v in r.__dict__.items()}) for r in records)
    assert records and "witness" not in logged and sha(VIDEO) not in logged


# --- filing ---------------------------------------------------------------------------


@pytest.mark.parametrize("kind", MEDIA)
async def test_media_is_kept_anchored_and_never_waits_to_be_read(world, kind):
    data = MEDIA[kind] + b"\x01" * 50
    url = f"/versions/{(await world.file(data))['version_id']}"
    await world.work()
    assert not await world.sql("SELECT 1 FROM processing_job WHERE stage IN ('ocr', 'extract', 'working_copy')")
    verdict = (await world.get(f"{url}/integrity")).json()
    assert verdict["state"] == "VERIFIED" and verdict["original"]["state"] == "VERIFIED"
    assert verdict["original"]["kind"] == kind and verdict["sha256"] == sha(data)
    async with world.engine.connect() as conn:
        assert await claim_unprocessed(conn) == []
    assert (await world.get(f"{url}/pages")).json() == {"page_count": 0, "reason": "kept_not_read"}
    assert answer(await world.get(f"{url}/page.png")) == (409, "kept_not_read")


async def test_an_unknown_file_is_refused_at_its_first_chunk(world):
    data = b"MZ" + VIDEO
    upload = (await world.start(data)).json()["upload_id"]
    assert answer(await world.put(upload, 0, data[:CHUNK])) == (422, "content_is_not_pdf")


async def test_a_file_the_sanitiser_refuses_is_refused_for_good(world):
    data = b"%PDF-1.7\n" + os.urandom(3000)
    upload = await world.send(data)
    for _ in range(2):
        assert answer(await world.client.post(f"/uploads/{upload}/complete")) == (422, "pdf_could_not_be_parsed")
    assert (await world.get(f"/uploads/{upload}")).json()["status"] == "refused"
    assert not world.vault.staged() and not world.vault.exists(sha(data))


async def test_a_small_pdf_is_sanitised_as_ever_and_its_original_kept_by_either_route(world):
    filed = await world.file(PDF)
    assert filed["original_sha256"] == sha(PDF) != filed["sha256"] and filed["reading"]["state"] == "ready"
    route = f"/cases/{world.ids['case']}/documents"
    small = await world.client.post(f"{route}?filename=b.txt", content=b"a specimen note")
    assert small.status_code == 202, small.text
    assert small.json()["original_kept"] and small.json()["original_kind"] == "text"
    assert b"".join(world.vault.open_stream(sha(b"a specimen note"))) == b"a specimen note"
    again = (await world.client.post(f"{route}?filename=c.pdf", content=PDF)).json()
    assert again["duplicate"] and again["version_id"] == filed["version_id"]
    clip = (await world.client.post(f"{route}?filename=c.mp4", content=VIDEO)).json()
    assert clip["reading"]["reason"] == "audio_video"
    await world.work()
    for version in (filed, small.json(), clip):
        assert (await world.get(f"/versions/{version['version_id']}/integrity")).json()["state"] == "VERIFIED"


async def test_a_filing_that_fails_leaves_no_original_behind(world, monkeypatch):
    async def broken(*_, **__):
        raise RuntimeError("the record was never written")

    monkeypatch.setattr(Pipeline, "_raise_level", broken)
    monkeypatch.setattr("infra.pipeline.second_digest", lambda data, enabled: "not a digest")
    with pytest.raises(Exception):
        await world.client.post(f"/cases/{world.ids['case']}/documents?filename=b.txt", content=b"a specimen note")
    assert not world.vault.exists(sha(b"a specimen note")) and not world.vault.staged()


@pytest.fixture
def large(monkeypatch):
    """Anything over 1 KB counts as too large for the api to sanitise."""
    monkeypatch.setattr(api.uploads, "MAX_BYTES", 1024)


async def test_a_large_pdf_is_sanitised_by_the_worker_from_disk_and_read(world, large):
    filed = await world.file(PDF)
    url = f"/versions/{filed['version_id']}"
    assert filed["reading"]["state"] == "pending" and filed["sha256"] == sha(PDF)
    assert (await world.get(f"{url}/pages")).json()["reason"] == "working_copy_pending"
    assert (await world.get(f"{url}/integrity")).json()["state"] == "PENDING"
    assert (await world.get(f"{url}/progress")).json()["status"] == "queued"
    await world.work()
    row = (await world.sql("SELECT sha256, working_copy, vault_sha256 FROM document_version"))[0]
    assert row["working_copy"] == "ready" and row["sha256"] != row["vault_sha256"] == sha(PDF)
    stages = {r["stage"] for r in await world.sql("SELECT stage FROM processing_job WHERE status = 'succeeded'")}
    assert stages == {"working_copy", "ocr", "extract", "sign", "anchor"}
    assert (await world.get(f"{url}/integrity")).json()["state"] == "VERIFIED"
    assert (await world.get(f"{url}/pages")).json()["page_count"] >= 1
    assert (await world.get(f"{url}/fields")).json(), "the large document was not read"


async def test_a_pdf_above_the_parse_limit_is_kept_and_says_it_was_not_read(world, large):
    world.app.state.settings.ordin_parse_max_bytes = len(PDF) - 1
    filed = await world.file(PDF)
    assert filed["reading"]["reason"] == "over_parse_limit" and "not read" in filed["reading"]["message"]
    await world.work()
    url = f"/versions/{filed['version_id']}"
    assert (await world.get(f"{url}/integrity")).json()["state"] == "VERIFIED"
    assert (await world.get(f"{url}/original")).content == PDF
    assert answer(await world.get(f"{url}/export")) == (409, "kept_not_read")
    whole = await world.get(f"/cases/{world.ids['case']}/export")
    assert whole.status_code == 200 and whole.headers["x-ordin-row-count"] == "0"


async def test_a_large_pdf_that_cannot_be_read_is_still_evidence(world, large):
    data = b"%PDF-1.7\n" + os.urandom(3000)
    filed = await world.file(data)
    await world.work()
    progress = (await world.get(f"/versions/{filed['version_id']}/progress")).json()
    assert progress["status"] == "done" and progress["reading"]["reason"] == "pdf_could_not_be_parsed"
    assert (await world.get(f"/versions/{filed['version_id']}/original")).content == data


async def test_a_worker_that_dies_reading_leaves_no_copy_the_record_does_not_name(world, large):
    """A killed worker rolls back. What was on disk by then must already be on record, or
    the disposal that follows cannot destroy it."""
    class Killed(BaseException):
        pass

    class Kills(EmbeddedTextLayer):
        def extract(self, *_, **__):
            raise Killed

    def held():
        return {p.name for p in world.blobs.root.rglob("*")
                if p.is_file() and not {"vault", "uploads"} & set(p.relative_to(world.blobs.root).parts)}

    version = (await world.file(PDF))["version_id"]
    for _ in range(MAX_STAGE_ATTEMPTS + 1):
        with contextlib.suppress(Killed):
            await world.work(Kills())
        row = (await world.sql("SELECT sha256, working_copy FROM document_version"))[0]
        assert held() <= {row["sha256"]}, "a readable copy is on disk and no row names it"
    assert row["working_copy"] == "ready" and held()
    assert (await world.get(f"/versions/{version}/progress")).json()["status"] == "failed"

    assert (await world.client.post(f"/versions/{version}/reprocess")).status_code == 200
    await world.work()
    assert (await world.get(f"/versions/{version}/integrity")).json()["state"] == "VERIFIED"
    gone = await world.dispose(version)
    assert gone.status_code == 200, gone.text
    assert not held() and not world.vault.exists(sha(PDF))


def test_the_file_sanitiser_strips_and_is_deterministic(tmp_path):
    import fitz

    from infra.intake import active_constructs, sanitise_file

    doc = fitz.open()
    doc.new_page().insert_text((72, 72), "SPECIMEN")
    doc.xref_set_key(doc.pdf_catalog(), "OpenAction", "<</S/JavaScript/JS(app.alert\\(1\\))>>")
    doc.save(tmp_path / "in.pdf")
    assert active_constructs((tmp_path / "in.pdf").read_bytes())
    outs = set()
    for n in range(3):
        assert sanitise_file(str(tmp_path / "in.pdf"), str(tmp_path / f"{n}.pdf")) == 1
        outs.add((tmp_path / f"{n}.pdf").read_bytes())
    assert len(outs) == 1 and active_constructs(outs.pop()) == []


# --- integrity, download, disposal ----------------------------------------------------


async def test_the_original_has_an_anchor_of_its_own_with_invariant_fours_fields(world):
    filed = await world.file(PDF)
    await world.work()
    rows = {r["action"]: r["content_sha256"] for r in await world.sql(
        "SELECT action, content_sha256 FROM anchor_record WHERE version_id = :v", v=filed["version_id"])}
    assert rows == {"anchor": filed["sha256"], "anchor_original": sha(PDF)}
    columns = {r["column_name"] for r in await world.sql(
        "SELECT column_name FROM information_schema.columns WHERE table_name = 'anchor_record'")}
    assert columns == {"seq", "case_id", "document_id", "version_id", "content_sha256", "actor_id", "action",
                       "utc_ts", "prev_row_hash", "row_hash"}


async def test_a_damaged_original_is_a_mismatch_though_the_working_copy_is_sound(world):
    url = f"/versions/{(await world.file(PDF))['version_id']}"
    await world.work()
    chunk = world.home(sha(PDF)) / "00000000.chunk"
    kept = chunk.read_bytes()
    chunk.unlink()
    verdict = (await world.get(f"{url}/integrity")).json()
    assert verdict["state"] == "MISMATCH" and verdict["original"]["state"] == "MISMATCH"
    assert answer(await world.get(f"{url}/original")) == (409, "not_exportable:MISMATCH")
    assert (await world.get(f"{url}/export")).status_code == 409
    chunk.write_bytes(kept)
    assert (await world.get(f"{url}/integrity")).json()["state"] == "VERIFIED"
    shutil.rmtree(world.home(sha(PDF)))
    assert (await world.get(f"{url}/integrity")).json()["state"] == "UNAVAILABLE"


async def test_a_version_filed_before_originals_were_kept_says_so_and_still_verifies(world):
    filed = await world.file(PDF)
    await world.work()
    await world.as_owner(
        "UPDATE document_version SET vault_sha256 = NULL, original_size = NULL, original_kind = NULL, "
        "original_anchored_seq = NULL",
        f"UPDATE anchor_record SET version_id = gen_random_uuid() WHERE version_id = '{filed['version_id']}' "
        "AND action = 'anchor_original'", guard=False)
    url = f"/versions/{filed['version_id']}"
    verdict = (await world.get(f"{url}/integrity")).json()
    assert verdict["state"] == "VERIFIED" and "before original files were kept" in verdict["detail"]
    assert verdict["original"]["kept"] is False
    assert answer(await world.get(f"{url}/original")) == (409, "original_not_kept")
    again = await world.client.post(f"/cases/{world.ids['case']}/documents?filename=c.pdf", content=PDF)
    assert again.json()["duplicate"] and again.json()["original_kept"] is False


async def test_the_download_is_the_exact_file_as_an_attachment_and_is_recorded(world):
    version = (await world.file())["version_id"]
    url = f"/versions/{version}/original"
    assert answer(await world.get(url)) == (409, "not_exportable:PENDING")
    await world.work()
    got = await world.get(url)
    assert got.status_code == 200 and got.content == VIDEO
    assert got.headers["content-disposition"].startswith("attachment;")
    assert got.headers["content-type"] == "application/octet-stream"
    assert got.headers["x-content-type-options"] == "nosniff"
    assert got.headers["x-ordin-sha256"] == sha(VIDEO) and "no-store" in got.headers["cache-control"]
    actions = [r["action"] for r in await world.sql("SELECT action FROM audit_event WHERE object_id = :v", v=version)]
    assert actions.count("original_downloaded") == 1
    assert [r["scope"] for r in await world.sql("SELECT scope FROM export_record")] == ["original"]


async def test_the_original_follows_the_masking_rules_of_every_other_original(world):
    url = f"/versions/{(await world.file(level=3))['version_id']}/original"
    await world.work()
    assert answer(await world.get(url)) == (403, "identity_masked")
    await world.sign_in("grantee")
    assert (await world.get(url)).status_code == 404


async def test_a_redacted_reader_never_gets_the_original(world):
    filed = await world.file(PDF)
    await world.work()
    made = await world.client.post(f"/versions/{filed['version_id']}/redact", json={})
    assert made.status_code == 201, made.text
    copy = made.json()["version_id"]
    await world.sign_in("grantee")
    for path in (f"/versions/{filed['version_id']}/original", f"/versions/{filed['version_id']}/progress",
                 f"/versions/{copy}/original"):
        assert (await world.get(path)).status_code == 404
    seen = [await world.get(path) for path in (
        f"/versions/{copy}/integrity", f"/versions/{copy}/progress", f"/cases/{world.ids['case']}/documents",
        f"/documents/{filed['document_id']}", f"/versions/{copy}/signature")]
    assert all(r.status_code == 200 for r in seen)
    assert not any(sha(PDF) in r.text or filed["sha256"] in r.text for r in seen)
    assert seen[0].json()["state"] == "VERIFIED" and seen[0].json()["original"]["kept"] is False
    assert seen[1].json()["status"] == "done"


async def test_disposal_destroys_the_original_unless_another_live_version_needs_it(world):
    from api.documents import record_disposal
    from infra.vault import destroy_unshared

    other = str((await world.sql("SELECT id FROM case_record WHERE id <> :c LIMIT 1", c=world.ids["case"]))[0]["id"])
    first = (await world.file())["version_id"]
    pipeline = Pipeline(blobs=world.blobs, vault=world.vault, text_source=None, signer=None)
    async with world.engine.begin() as conn:
        second = (await pipeline.ingest(conn, case_id=other, filename="b.mp4", data=VIDEO))[1]
    await world.work()

    gone = await world.dispose(first)
    assert gone.status_code == 200, gone.text
    assert world.vault.digest_of_stored(sha(VIDEO)) == sha(VIDEO), "another case's original was destroyed"
    verdict = (await world.get(f"/versions/{first}/integrity")).json()
    assert verdict["state"] == "DISPOSED_ANCHOR_ONLY" and verdict["original"]["kept"] is False
    assert answer(await world.get(f"/versions/{first}/original")) == (409, "not_exportable:DISPOSED_ANCHOR_ONLY")

    async with world.engine.begin() as conn:
        working, original, _ = await record_disposal(
            conn, actor_id=world.ids["sho"], disposed_by=world.ids["records"], approved_by=world.ids["sho"], case_id=other, version_id=second,
            basis="court_order", now=datetime.now(timezone.utc))
    assert await destroy_unshared(world.engine, world.blobs, world.vault, sha256=working, vault_sha256=original)
    assert not world.vault.exists(sha(VIDEO))


@pytest.mark.parametrize("path", ["integrity", "original", "export"])
async def test_a_check_overtaken_by_a_disposal_says_disposed_and_never_altered(world, monkeypatch, path):
    """The row was read as active, and the file went while it was being hashed."""
    from api.documents import record_disposal
    from infra.vault import destroy_unshared

    version = (await world.file(PDF))["version_id"]
    await world.work()
    real, due = LocalVault.digests_of_stored, []

    def overtaken(self, address, **how):
        if not due:
            due.append(1)
            asyncio.run_coroutine_threadsafe(dispose(), loop).result(30)
        return real(self, address, **how)

    async def dispose():
        async with world.engine.begin() as conn:
            working, original, _ = await record_disposal(
                conn, actor_id=world.ids["sho"], disposed_by=world.ids["records"], approved_by=world.ids["sho"], case_id=world.ids["case"],
                version_id=version, basis="court_order", now=datetime.now(timezone.utc))
        await destroy_unshared(world.engine, world.blobs, world.vault, sha256=working, vault_sha256=original)

    loop = asyncio.get_running_loop()
    monkeypatch.setattr(LocalVault, "digests_of_stored", overtaken)
    got = await world.get(f"/versions/{version}/{path}")
    assert due
    if path == "integrity":
        assert got.json()["state"] == "DISPOSED_ANCHOR_ONLY" and got.json()["original"]["kept"] is False
    else:
        assert answer(got) == (409, "not_exportable:DISPOSED_ANCHOR_ONLY")


async def test_a_disposal_that_stopped_before_the_files_went_is_finished(world):
    from api.documents import record_disposal
    from infra.vault import finish_destruction

    version = (await world.file(PDF))["version_id"]
    kept = (await world.file())["version_id"]
    abandoned = os.urandom(50)
    upload = await world.send(MEDIA["mp4"] + abandoned)
    await world.work()
    async with world.engine.begin() as conn:
        await record_disposal(conn, actor_id=world.ids["sho"], disposed_by=world.ids["records"], approved_by=world.ids["sho"],
                              case_id=world.ids["case"], version_id=version, basis="court_order",
                              now=datetime.now(timezone.utc))
    # A cancellation that stopped in the same place.
    await die_after_keeping(world, upload, MEDIA["mp4"] + abandoned)
    await world.sql("UPDATE upload_session SET status = 'cancelled', filename = NULL WHERE id = :s", s=upload)

    working = (await world.sql("SELECT sha256 FROM document_version WHERE id = :v", v=version))[0]["sha256"]
    assert world.vault.exists(sha(PDF)) and world.blobs.exists(working)
    assert await finish_destruction(world.engine, world.blobs, world.vault) == 2, "one version, one upload"
    assert not world.vault.exists(sha(PDF)) and not world.blobs.exists(working)
    assert not world.vault.exists(sha(MEDIA["mp4"] + abandoned))
    assert (await world.get(f"/versions/{kept}/integrity")).json()["state"] == "VERIFIED"
    assert await finish_destruction(world.engine, world.blobs, world.vault) == 0


def test_the_worker_finishes_interrupted_destruction():
    import inspect

    import worker.main

    assert "finish_destruction(" in inspect.getsource(worker.main.run)


async def test_the_app_role_has_the_least_it_needs(world):
    granted = {(r["table_name"], r["privilege_type"]) for r in await world.sql(
        "SELECT table_name, privilege_type FROM information_schema.role_table_grants WHERE grantee = 'ordin_app' "
        "AND table_name IN ('upload_session', 'upload_chunk', 'version_progress')")}
    assert granted == {("upload_session", "SELECT"), ("upload_session", "INSERT"), ("upload_chunk", "SELECT"),
                       ("upload_chunk", "INSERT"), ("upload_chunk", "DELETE"), ("version_progress", "SELECT"),
                       ("version_progress", "INSERT"), ("version_progress", "UPDATE")}
    for column in ("user_id", "case_id", "size", "expires_at"):
        with pytest.raises(sa.exc.ProgrammingError):
            await world.sql(f"UPDATE upload_session SET {column} = {column}")
