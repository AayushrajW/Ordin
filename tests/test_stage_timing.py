"""Stage timestamps are real (reliability invariant: every stage records timestamps).

Both were written with Postgres `now()`, which is the start of the transaction - so
every stage's started_at and finished_at were identical and every duration read zero.
Found while checking that two workers overlap.
"""
from pathlib import Path

import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

pytestmark = pytest.mark.requires_db


async def test_a_stage_takes_measurable_time(live_settings, tmp_path):
    import seed as seed_module
    from infra.anchor import LocalAnchorStore
    from infra.blobstore import LocalBlobStore
    from infra.esign import SimulatedESignProvider
    from infra.pipeline import Pipeline
    from infra.textsource import EmbeddedTextLayer

    await seed_module.seed()
    owner = create_async_engine(live_settings.owner_dsn)
    try:
        async with owner.connect() as conn:
            case_id, actor = (await conn.execute(sa.text("SELECT c.id, u.id FROM case_record c, app_user u LIMIT 1"))).one()
            result = await Pipeline(blobs=LocalBlobStore(tmp_path), text_source=EmbeddedTextLayer(),
                                    signer=SimulatedESignProvider("t"), anchors=LocalAnchorStore()).run(
                conn, case_id=case_id, actor_id=actor, filename="timed.pdf",
                data=(Path(__file__).resolve().parents[1] / "fixtures/corpus/complaint-0002.pdf").read_bytes())
            await conn.commit()
            spans = (await conn.execute(sa.text(
                "SELECT stage, started_at, finished_at FROM processing_job WHERE document_version_id = :v"),
                {"v": result.version_id})).all()
    finally:
        await owner.dispose()
    assert spans and all(f >= s for _, s, f in spans)
    assert any(f > s for _, s, f in spans), "every stage recorded zero duration"
    starts = sorted(s for _, s, _ in spans)
    assert starts[0] < starts[-1], "every stage claims to have started at the same instant"
