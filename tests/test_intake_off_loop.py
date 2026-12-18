"""Sanitising runs off the api's event loop, in another process.

`sanitise` typesets text and docx into PDF with PyMuPDF, which is CPU-bound: a Hindi
text file of 70+ pages took about 15 seconds, and while `Pipeline.ingest` called it
inline every other request to the api waited behind it. PyMuPDF does not support
multithreading, so the work goes to a small process pool, never to a thread.

What these tests hold:

- the event loop keeps ticking while a long Hindi text is ingested;
- an `UploadRejected` raised in the child arrives in the caller with its code
  (exceptions cross a process boundary by pickling, and this one did not survive it);
- if the pool cannot start, sanitising still happens, in-process - it is never skipped.
"""
import asyncio
import logging
import pickle
import time
from pathlib import Path

import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from infra import intake
from infra.intake import RejectionCode, UploadRejected, sanitise, sanitise_off_loop

ROOT = Path(__file__).resolve().parents[1]

# Synthetic, visibly so. About eight pages typeset: several seconds of PyMuPDF on a
# laptop, which is what would stall the loop if it ran on it.
LINE = "नमूना अभिलेख - वास्तविक नहीं। शिकायतकर्ता काल्पनिक थाना XX-00 में उपस्थित हुआ। "
HINDI_TEXT = ("SPECIMEN - NOT A REAL RECORD\n" + "\n".join(LINE * 2 for _ in range(200))).encode()


# --- pickling: what crosses the process boundary --------------------------------

def test_upload_rejected_survives_pickling_with_its_code():
    for code in RejectionCode:
        back = pickle.loads(pickle.dumps(UploadRejected(code)))
        assert isinstance(back, UploadRejected)
        assert back.code is code
        assert str(back) == code.value


def test_intake_survives_pickling():
    got = sanitise(b"SPECIMEN - NOT A REAL RECORD\nplain text\n")
    assert pickle.loads(pickle.dumps(got)) == got


# --- the helper ------------------------------------------------------------------

async def test_off_loop_result_is_the_sanitised_file():
    data = b"SPECIMEN - NOT A REAL RECORD\nhello\n"
    got = await sanitise_off_loop(data)
    here = sanitise(data)
    assert got.original_sha256 == here.original_sha256
    assert got.pages == here.pages
    assert got.data.startswith(b"%PDF")


async def test_a_rejection_in_the_child_arrives_with_its_code():
    with pytest.raises(UploadRejected) as raised:
        await sanitise_off_loop(b"")
    assert raised.value.code is RejectionCode.EMPTY

    with pytest.raises(UploadRejected) as raised:
        await sanitise_off_loop(b"%PDF-1.7\n this is not a pdf at all")
    assert raised.value.code is RejectionCode.UNREADABLE


async def test_if_the_pool_cannot_start_sanitising_still_happens(monkeypatch, caplog):
    def no_pool():
        raise OSError("no processes for you")

    monkeypatch.setattr(intake, "_pool", None)
    monkeypatch.setattr(intake, "_new_pool", no_pool)
    data = b"SPECIMEN - NOT A REAL RECORD\nfallback\n"
    with caplog.at_level(logging.WARNING, logger="ordin.intake"):
        got = await sanitise_off_loop(data)
    assert got.data.startswith(b"%PDF")
    assert got.original_sha256 == sanitise(data).original_sha256
    # Type only: the message of an arbitrary exception is not ours to log.
    assert [getattr(r, "error_type", None) for r in caplog.records] == ["OSError"]
    assert "no processes for you" not in caplog.text

    # And a rejection on the fallback path is still a rejection.
    with pytest.raises(UploadRejected) as raised:
        await sanitise_off_loop(b"")
    assert raised.value.code is RejectionCode.EMPTY


async def test_the_loop_ticks_while_the_helper_sanitises():
    gaps = await _max_gap_while(sanitise_off_loop(HINDI_TEXT))
    assert gaps < 0.5, f"event loop stalled for {gaps:.2f}s"


async def _max_gap_while(work) -> float:
    ticks: list[float] = []
    stop = asyncio.Event()

    async def heartbeat():
        while not stop.is_set():
            ticks.append(time.perf_counter())
            await asyncio.sleep(0.02)

    beat = asyncio.create_task(heartbeat())
    await asyncio.sleep(0.05)
    started = time.perf_counter()
    try:
        result = await work
    finally:
        stop.set()
        await beat
    elapsed = time.perf_counter() - started
    # Not vacuous: the work was long enough that running it inline would have shown.
    assert elapsed > 0.5, f"the work took only {elapsed:.2f}s; the test proves nothing"
    assert result is not None
    return max(b - a for a, b in zip(ticks, ticks[1:]))


# --- through Pipeline.ingest, against the real database --------------------------

@pytest.fixture
async def ctx(live_settings, tmp_path):
    import seed as seed_module
    from infra.anchor import LocalAnchorStore
    from infra.blobstore import LocalBlobStore
    from infra.esign import SimulatedESignProvider
    from infra.pipeline import Pipeline
    from infra.textsource import EmbeddedTextLayer

    await seed_module.seed()
    engine = create_async_engine(live_settings.owner_dsn)
    pipeline = Pipeline(
        blobs=LocalBlobStore(tmp_path / "blobs"), text_source=EmbeddedTextLayer(),
        signer=SimulatedESignProvider("test-secret"), anchors=LocalAnchorStore(),
    )
    async with engine.connect() as conn:
        case_id = (await conn.execute(sa.text("SELECT id FROM case_record LIMIT 1"))).scalar_one()
        yield conn, pipeline, case_id
    await engine.dispose()


@pytest.mark.requires_db
async def test_ingest_keeps_the_loop_responsive(ctx):
    conn, pipeline, case_id = ctx
    gap = await _max_gap_while(
        pipeline.ingest(conn, case_id=case_id, filename="specimen-hindi.txt", data=HINDI_TEXT)
    )
    assert gap < 0.5, f"event loop stalled for {gap:.2f}s during ingest"


@pytest.mark.requires_db
async def test_ingest_rejection_keeps_its_code_and_writes_nothing(ctx):
    conn, pipeline, case_id = ctx
    before = (await conn.execute(sa.text("SELECT count(*) FROM document_version"))).scalar_one()
    with pytest.raises(UploadRejected) as raised:
        await pipeline.ingest(conn, case_id=case_id, filename="empty.pdf", data=b"")
    assert raised.value.code is RejectionCode.EMPTY
    after = (await conn.execute(sa.text("SELECT count(*) FROM document_version"))).scalar_one()
    assert after == before
