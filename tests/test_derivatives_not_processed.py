"""A redacted derivative is never processed by the pipeline (ADR 0047).

A derivative is rasterised, its text layer stripped and its regions burned in. OCR-ing
it would mint a second field set from redacted content - and OCR near a burned region
can re-surface partial text the redaction meant to remove. Its integrity comes from its
own sha256 and `redaction_manifest_hash`, not from running the thread over it again.

Two doors, both shut: the worker's claim query never offers a derivative, and
`Pipeline.process_version` refuses one handed to it directly, before any stage runs.
"""
import json
import uuid
from datetime import datetime, timezone
from pathlib import Path

import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from infra.redact import Region, redact

pytestmark = pytest.mark.requires_db

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "fixtures" / "corpus" / "complaint-0001.pdf"
SIDECAR = ROOT / "fixtures" / "corpus" / "complaint-0001.json"
NOW = datetime.now(timezone.utc)


def _regions() -> list[Region]:
    side = json.loads(SIDECAR.read_text(encoding="utf-8"))
    return [
        Region(page_no=f["page"], x0=f["bbox"][0], y0=f["bbox"][1], x1=f["bbox"][2],
               y1=f["bbox"][3], rule_id=f["label"], removed_text=f["value"])
        for f in side["identifying_fields"]
    ]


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
    blobs = LocalBlobStore(tmp_path / "blobs")
    pipeline = Pipeline(blobs=blobs, text_source=EmbeddedTextLayer(),
                        signer=SimulatedESignProvider("s"), anchors=LocalAnchorStore())

    async with engine.connect() as conn:
        case_id = (await conn.execute(sa.text("SELECT id FROM case_record LIMIT 1"))).scalar_one()
        actor_id = (await conn.execute(sa.text("SELECT id FROM app_user LIMIT 1"))).scalar_one()
        run = await pipeline.run(conn, case_id=case_id, actor_id=actor_id,
                                 filename="complaint.pdf", data=FIXTURE.read_bytes(), at=NOW)
        result = redact(FIXTURE.read_bytes(), _regions())
        derivative_sha = blobs.put(result.pdf_bytes)
        derivative_id = uuid.uuid4()
        next_no = (
            await conn.execute(
                sa.text("SELECT coalesce(max(version_no), 0) + 1 FROM document_version "
                        "WHERE document_id = :d"),
                {"d": run.document_id},
            )
        ).scalar_one()
        await conn.execute(
            sa.text(
                "INSERT INTO document_version (id, document_id, version_no, sha256, "
                " derived_from_version_id, redaction_manifest_hash) "
                "VALUES (:i,:d,:n,:h,:parent,:m)"
            ),
            {"i": derivative_id, "d": run.document_id, "n": next_no, "h": derivative_sha,
             "parent": run.version_id, "m": result.manifest_hash},
        )
        await conn.commit()
        yield conn, pipeline, {
            "case_id": str(case_id), "actor_id": str(actor_id),
            "document_id": run.document_id, "derivative_id": str(derivative_id),
            "derivative_sha": derivative_sha,
        }
    await engine.dispose()


async def _count(conn, table: str, column: str, version_id: str) -> int:
    return (
        await conn.execute(
            sa.text(f"SELECT count(*) FROM {table} WHERE {column} = :v"), {"v": version_id}
        )
    ).scalar_one()


async def test_processing_a_derivative_directly_does_nothing(ctx):
    conn, pipeline, ids = ctx
    result = await pipeline.process_version(
        conn, case_id=ids["case_id"], document_id=ids["document_id"],
        version_id=ids["derivative_id"], content_sha256=ids["derivative_sha"],
        source_sha256=ids["derivative_sha"], actor_id=ids["actor_id"], at=NOW,
    )
    await conn.commit()

    assert result.stages == []
    assert result.refused == "derivative_not_processed"
    assert not result.ok
    v = ids["derivative_id"]
    assert await _count(conn, "ocr_text", "version_id", v) == 0
    assert await _count(conn, "extracted_field", "version_id", v) == 0
    assert await _count(conn, "anchor_record", "version_id", v) == 0
    assert await _count(conn, "processing_job", "document_version_id", v) == 0


async def test_the_claim_query_never_offers_a_derivative(ctx, monkeypatch):
    from worker import intake_queue

    conn, _pipeline, ids = ctx
    # Every claimable row, not one: the derivative must be absent from the whole set,
    # not merely behind something older.
    monkeypatch.setattr(intake_queue, "BATCH", 100_000)
    claimed = await intake_queue.claim_unprocessed(conn)
    await conn.rollback()
    assert ids["derivative_id"] not in {str(r["version_id"]) for r in claimed}


async def test_an_original_is_still_processed(ctx):
    """The guard is about derivatives, not a door shut on everything."""
    conn, pipeline, ids = ctx
    parent = (
        await conn.execute(
            sa.text("SELECT derived_from_version_id FROM document_version WHERE id = :i"),
            {"i": ids["derivative_id"]},
        )
    ).scalar_one()
    assert await _count(conn, "ocr_text", "version_id", str(parent)) == 1
