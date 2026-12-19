"""Progress that survives a refresh and a restart, and estimates nothing it has not measured."""
import asyncio
import threading
import time

import pytest

from infra.pipeline import MAX_STAGE_ATTEMPTS, stages_owed
from infra.progress import ProgressRecorder
from infra.textsource import EmbeddedTextLayer
from tests.test_resumable_uploads import PDF, large, world  # noqa: F401 - fixtures

pytestmark = pytest.mark.requires_db


def pdf_of(pages: int) -> bytes:
    import fitz

    doc = fitz.open()
    for n in range(pages):
        doc.new_page().insert_text((72, 72), f"SPECIMEN page {n}")
    return doc.tobytes()


async def progress(world, version):  # noqa: F811
    got = await world.client.get(f"/versions/{version}/progress")
    assert got.status_code == 200, got.text
    return got.json()


class Paused(EmbeddedTextLayer):
    """Reads its pages, then waits to be told to go on from the fourth."""

    def __init__(self):
        self.reached, self.go = threading.Event(), threading.Event()

    def extract(self, pdf_bytes, on_page=None):
        def slowly(done, total):
            if done:
                time.sleep(0.2)
            on_page(done, total)
            if done == 4:
                self.reached.set()
                assert self.go.wait(30)
        return super().extract(pdf_bytes, slowly)


async def test_pages_are_visible_while_the_worker_is_still_reading(world):  # noqa: F811
    version = (await world.file(pdf_of(10)))["version_id"]
    queued = await progress(world, version)
    assert (queued["status"], queued["percent"], queued["seconds_left"]) == ("queued", 0, None)

    source = Paused()
    working = asyncio.create_task(world.work(source))
    assert await asyncio.to_thread(source.reached.wait, 30)
    for _ in range(2):  # a refresh loses nothing
        now = await progress(world, version)
        assert (now["status"], now["stage"], now["pages_done"], now["pages_total"], now["percent"]) == (
            "running", "ocr", 4, 10, 40)
    # Four pages took 0.2 s or more each, so the six left cannot honestly be "now".
    assert now["seconds_left"] >= 1
    source.go.set()
    await working
    done = await progress(world, version)
    assert (done["status"], done["stage"], done["percent"], done["pages_done"]) == ("done", "done", 100, 10)
    assert done["seconds_left"] is None and done["reading"]["state"] == "ready"


async def test_the_estimate_is_this_documents_own_pace_or_nothing(world):  # noqa: F811
    version = (await world.file(pdf_of(2)))["version_id"]
    recorder = ProgressRecorder(world.engine)
    assert await recorder.begin(version) == 1
    assert (await progress(world, version))["percent"] is None, "no page count yet, so no percentage"
    await recorder.stage(version, "ocr")
    await recorder.pages(version, 0, 20)
    await recorder.pages(version, 2, 20)
    assert (await progress(world, version))["seconds_left"] is None
    await recorder.pages(version, 10, 20)
    await world.sql("UPDATE version_progress SET stage_started_at = updated_at - interval '30 seconds'")
    assert (await progress(world, version))["seconds_left"] == 30
    await recorder.pages(version, 20, 20)
    await recorder.stage(version, "extract")
    now = await progress(world, version)
    assert (now["stage"], now["seconds_left"], now["percent"]) == ("extract", None, 99), "100 is for finished"


async def test_a_worker_that_vanished_is_not_called_running(world):  # noqa: F811
    version = (await world.file(pdf_of(2)))["version_id"]
    await ProgressRecorder(world.engine).begin(version)
    await world.sql("UPDATE version_progress SET updated_at = now() - interval '1 hour'")
    assert (await progress(world, version))["status"] == "interrupted"


async def test_a_document_that_keeps_killing_the_worker_is_given_up_on(world, large):  # noqa: F811
    """A killed worker rolls back, so no job row counts the attempt. The progress row does."""
    pending = (await world.file(PDF))["version_id"]
    recorder = ProgressRecorder(world.engine)
    for _ in range(MAX_STAGE_ATTEMPTS):
        await recorder.begin(pending)
    await world.work()
    stopped = await progress(world, pending)
    assert stopped["status"] == "done" and stopped["reading"]["reason"] == "reading_stopped"
    assert (await world.client.get(f"/versions/{pending}/integrity")).json()["state"] == "VERIFIED"


async def test_the_same_for_a_document_already_sanitised_which_can_be_tried_again(world):  # noqa: F811
    version = (await world.file(pdf_of(2)))["version_id"]
    recorder = ProgressRecorder(world.engine)
    for _ in range(MAX_STAGE_ATTEMPTS):
        await recorder.begin(version)
    await world.work()
    assert (await progress(world, version))["status"] == "failed"
    assert (await world.client.post(f"/versions/{version}/reprocess")).json() == {"rearmed": ["ocr"]}
    await world.work()
    assert (await progress(world, version))["status"] == "done"


async def test_progress_is_read_only_by_who_may_read_the_version(world):  # noqa: F811
    version = (await world.file(pdf_of(2)))["version_id"]
    await world.sign_in("grantee")
    assert (await world.client.get(f"/versions/{version}/progress")).status_code == 404
    await world.sign_in("officer")
    masked = (await world.file(pdf_of(3), level=3))["version_id"]
    assert (await world.client.get(f"/versions/{masked}/progress")).status_code == 403


async def test_recording_progress_never_fails_the_document(world):  # noqa: F811
    recorder = ProgressRecorder(world.engine)
    assert await recorder.begin("00000000-0000-0000-0000-000000000001") == 0
    await recorder.pages("not-a-uuid", 1, 2)


def test_what_each_kind_of_version_owes():
    assert stages_owed("ready") == ["ocr", "extract", "sign", "anchor"]
    assert stages_owed("pending") == ["working_copy", "ocr", "extract", "sign", "anchor"]
    assert stages_owed("none") == ["sign", "anchor"]
