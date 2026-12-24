"""Ordin worker.

In slice 1 the worker has no jobs — the Postgres queue with `FOR UPDATE SKIP LOCKED`
arrives in slice 5a. What it has is a heartbeat, so that `/health`'s worker check says
something true rather than something decorative: a green worker means this process is
alive *and* can reach the database as ordin_app.

Note what the worker is, architecturally, because it matters later: it is the one
component that sits **outside** the authorization model. It must, in order to OCR
anything it has to read every original. The seven dimensions do not apply to it (threat
CD-01), which is why it connects as ordin_app and owns nothing, and why nothing it
persists may carry document content into a field that is read back over the API.

Configuration and logging are imported from `api/` rather than duplicated. They are
process-agnostic wiring, and a second copy drifts.
"""
import asyncio
import contextlib
import logging
import signal
import sys
import time
from pathlib import Path

import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from api.config import Settings  # noqa: E402
from api.logging import configure_logging  # noqa: E402
from infra.uploads import clean_up  # noqa: E402
from infra.vault import finish_destruction  # noqa: E402
from worker.intake_queue import process_pending  # noqa: E402

log = logging.getLogger("ordin.worker")

COMPONENT = "worker"
HEARTBEAT_INTERVAL_SECONDS = 10.0
# It looks for every address ever disposed of, so not on every tick.
FINISH_DESTRUCTION_SECONDS = 600.0

_shutdown = asyncio.Event()


async def beat(engine) -> None:
    """Upsert this component's heartbeat. One row per component, ever."""
    async with engine.begin() as conn:
        await conn.execute(
            sa.text(
                "INSERT INTO system_heartbeat (component, beat_at) "
                "VALUES (:c, now()) "
                "ON CONFLICT (component) DO UPDATE SET beat_at = now()"
            ),
            {"c": COMPONENT},
        )


@contextlib.asynccontextmanager
async def _beating(engine):
    """Keep the heartbeat going through a long document. Reading 200 pages takes minutes,
    and a worker busy for that long is not a worker that is down."""
    async def keep() -> None:
        while True:
            await asyncio.sleep(HEARTBEAT_INTERVAL_SECONDS)
            try:
                await beat(engine)
            except Exception as exc:  # noqa: BLE001 - type only (invariant 12)
                log.warning("heartbeat failed", extra={"error_type": type(exc).__name__})

    task = asyncio.create_task(keep())
    try:
        yield
    finally:
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task


def _remove_stale_plaintext() -> None:
    """A worker killed while sanitising a large PDF leaves it on its own disk. Any older
    than a run could be is removed, every tick (ADR 0050)."""
    import shutil
    import tempfile

    from infra.pipeline import PARSE_PREFIX

    for left in Path(tempfile.gettempdir()).glob(f"{PARSE_PREFIX}*"):
        try:
            if time.time() - left.stat().st_mtime > 1800:
                shutil.rmtree(left, ignore_errors=True)
        except OSError:
            continue


async def run() -> int:
    settings = Settings()
    configure_logging(settings.ordin_log_level)

    engine = create_async_engine(settings.app_dsn, pool_size=2, pool_pre_ping=True)
    log.info(
        "worker starting",
        extra={"env": settings.ordin_env, "database": settings.redacted_dsn,
               "interval_s": HEARTBEAT_INTERVAL_SECONDS},
    )

    pipeline = _build_pipeline(settings, engine)
    blobs, vault = _stores(settings)
    actor_id = None
    # Alerts by e-mail only when an operator configured a mail server (P8): NoMail otherwise.
    from infra.mail import mail_provider, send_pending_notices

    mailer = mail_provider(settings)

    failures = 0
    finish_at = 0.0  # at once: a restart is what interrupts a destruction
    try:
        while not _shutdown.is_set():
            try:
                await beat(engine)
                if failures:
                    log.info("heartbeat recovered", extra={"after_failures": failures})
                failures = 0
            except Exception as exc:  # noqa: BLE001
                failures += 1
                # Type only, never the message: a driver error carries the DSN
                # (invariant 12).
                log.warning(
                    "heartbeat failed",
                    extra={"error_type": type(exc).__name__, "consecutive": failures},
                )
            done_this_tick = 0
            _remove_stale_plaintext()
            # Whether or not this worker can read: abandoned uploads are evidence-sized.
            try:
                if actor_id is None:
                    actor_id = await _system_actor(engine)
                if actor_id is not None:
                    await clean_up(engine, blobs, vault, actor_id=actor_id)
            except Exception as exc:  # noqa: BLE001
                log.warning("upload cleanup failed", extra={"error_type": type(exc).__name__})
            if time.monotonic() >= finish_at:
                finish_at = time.monotonic() + FINISH_DESTRUCTION_SECONDS
                try:
                    finished = await finish_destruction(engine, blobs, vault)
                    if finished:
                        log.info("interrupted destruction finished", extra={"count": finished})
                except Exception as exc:  # noqa: BLE001
                    log.warning("finishing destruction failed", extra={"error_type": type(exc).__name__})
            if pipeline is not None:
                try:
                    if actor_id is None:
                        actor_id = await _system_actor(engine)
                    if actor_id is not None:
                        async with _beating(engine), engine.connect() as conn:
                            done = await process_pending(conn, pipeline, actor_id=actor_id)
                            await conn.commit()
                        if done:
                            log.info("intake batch", extra={"versions": done})
                        done_this_tick = done
                    if actor_id is not None:
                        await _ocr_training_tick(engine, pipeline, settings, actor_id)
                    # Sign the audit chain head when it has moved (slice 12, A3).
                    # Cheap when nothing changed; never stops the pipeline.
                    from datetime import datetime, timezone

                    from infra.checkpoints import write_checkpoint

                    async with engine.connect() as conn:
                        point = await write_checkpoint(conn, pipeline.signer,
                                                       at=datetime.now(timezone.utc))
                        await conn.commit()
                    if point is not None:
                        log.info("audit checkpoint signed", extra={"seq": point.seq})
                    await _witness_tick(engine, settings)
                except Exception as exc:  # noqa: BLE001
                    # Type only, never the message. A parser error can carry a
                    # fragment of the document (invariant 12, threat CD-01).
                    log.warning(
                        "intake batch failed", extra={"error_type": type(exc).__name__}
                    )

            if getattr(mailer, "enabled", False):
                try:
                    async with engine.connect() as conn:
                        await send_pending_notices(conn, mailer)
                        await conn.commit()
                except Exception as exc:  # noqa: BLE001
                    # Type only: an SMTP error can carry the server's reply, an address.
                    # The notices stay unstamped and are tried again next tick.
                    log.warning("alert mail failed", extra={"error_type": type(exc).__name__})

            # **Straight on while there is a backlog.** Waiting the full interval after
            # every document halved throughput and kept a second worker from ever
            # overlapping the first (found by deploying two). Idle only when the queue
            # came back empty.
            if pipeline is not None and done_this_tick:
                continue
            try:
                await asyncio.wait_for(
                    _shutdown.wait(), timeout=HEARTBEAT_INTERVAL_SECONDS
                )
            except asyncio.TimeoutError:
                pass
    finally:
        await engine.dispose()
        log.info("worker stopped")
    return 0


def _ocr_engine(settings, TesseractOcr):
    """The stock models, or a fine-tuned set an operator installed (ADR 0046).

    `scripts/ocr_train.py install` writes `models/active/MODEL` only after the tuned model
    beat the stock one on held-out lines; anything unreadable falls back to stock."""
    import json

    languages = TesseractOcr.usable_languages()
    marker = _var_root(settings) / "ocr-training" / "models" / "active" / "MODEL"
    try:
        tag = json.loads(marker.read_text(encoding="utf-8"))["id"]
    except Exception:  # noqa: BLE001 - absent or unreadable: the stock models
        return TesseractOcr(languages=languages)
    log.info("ocr using a fine-tuned model", extra={"model_id": tag})
    return TesseractOcr(languages=languages, tessdata_dir=str(marker.parent), model_tag=str(tag))


async def _witness_tick(engine, settings) -> None:
    """Send the newest unstamped checkpoints to the outside time-stamping authority (ADR 0061).

    Only when `ORDIN_TSA_URL` is set. Its own step, after the checkpoint is committed: an outage
    leaves the checkpoints waiting and valid, and the next tick tries again."""
    if not settings.ordin_tsa_url:
        return
    from infra.timestamps import Rfc3161Witness, TimestampFailed, stamp_pending

    try:
        async with engine.begin() as conn:
            done = await stamp_pending(conn, Rfc3161Witness(settings.ordin_tsa_url))
        if done:
            log.info("checkpoints time-stamped", extra={"count": done})
    except TimestampFailed as exc:
        log.warning("time-stamp not obtained", extra={"error_type": type(exc).__name__})


async def _ocr_training_tick(engine, pipeline, settings, actor_id) -> None:
    """The OCR fine-tuning set (ADR 0046): retire what no longer qualifies, then run a
    build or purge someone authorised asked for. Its own guard, so a failure here never
    stops the audit checkpoint that follows."""
    from infra.ocr_training import process_pending as training_pending
    from infra.ocr_training import reconcile

    try:
        async with engine.connect() as conn:
            await reconcile(conn, _var_root(settings))
            await conn.commit()
            await training_pending(conn, pipeline.blobs, _var_root(settings), actor_id=actor_id)
            await conn.commit()
    except Exception as exc:  # noqa: BLE001
        log.warning("ocr training tick failed", extra={"error_type": type(exc).__name__})


def _var_root(settings) -> Path:
    """Where the OCR training set lives: beside the blob root, never inside it."""
    blob_root = Path(settings.ordin_blob_root)
    if not blob_root.is_absolute():
        blob_root = ROOT / blob_root
    return blob_root.parent


def _stores(settings):
    """The blob store and the vault beside it, under the same key as the api's.

    A worker writing plaintext while the api writes envelopes would leave half the store
    readable and nothing would look wrong until somebody copied the disk."""
    from infra.blobstore import LocalBlobStore
    from infra.crypto import EnvironmentMasterKey
    from infra.vault import vault_beside

    blob_root = Path(settings.ordin_blob_root)
    if not blob_root.is_absolute():
        blob_root = ROOT / blob_root
    blobs = LocalBlobStore(
        blob_root, master=EnvironmentMasterKey.from_setting(settings.ordin_master_key.get_secret_value()))
    return blobs, vault_beside(blobs)


def _build_pipeline(settings, engine=None):
    """The pipeline the worker runs, or None if it cannot.

    A missing OCR engine is reported once at startup and the worker keeps its
    heartbeat, because `/health`'s worker check is about liveness and database reach.
    What it must not do is fall back to reading the PDF's own text layer and calling
    it OCR (ADR 0012).
    """
    from infra.anchor import LocalAnchorStore
    from infra.signing import build_signer
    from infra.pipeline import Pipeline
    from infra.progress import ProgressRecorder
    from infra.textsource import TesseractOcr

    source = _ocr_engine(settings, TesseractOcr)
    if not source.available():
        log.warning(
            "no OCR engine; uploads will queue and not be processed by this worker",
            extra={"component": COMPONENT},
        )
        return None
    blobs, vault = _stores(settings)
    return Pipeline(
        blobs=blobs,
        vault=vault,
        progress=ProgressRecorder(engine) if engine is not None else None,
        parse_max_bytes=settings.ordin_parse_max_bytes,
        text_source=source,
        signer=build_signer(settings),
        second_digest=settings.ordin_second_digest,
        anchors=LocalAnchorStore(),
    )


async def _system_actor(engine) -> str | None:
    """Who the worker records as the actor for machine stages.

    A dedicated machine identity, **not the first officer in the table**. This used to
    be `SELECT id FROM app_user ORDER BY display_name LIMIT 1`, which in the shipped
    seed resolves to a Public Prosecutor from a different organization - so every
    anchor and every signature written by the worker named a real, uninvolved officer
    as the person who performed it. `infra/system_actor.py` has the full reasoning.
    """
    from infra.system_actor import ensure_system_actor

    async with engine.begin() as conn:
        return await ensure_system_actor(conn)


def _request_shutdown(*_args) -> None:
    _shutdown.set()


def main() -> int:
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            signal.signal(sig, _request_shutdown)
        except (ValueError, AttributeError):
            # Not all signals exist on Windows; ctrl-c still raises KeyboardInterrupt.
            pass
    try:
        return asyncio.run(run())
    except KeyboardInterrupt:
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
