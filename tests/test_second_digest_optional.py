"""The second digest is a deployment choice (builder, 2026-12-14).

`ORDIN_SECOND_DIGEST` defaults on. Off, new versions record SHA-256 only - the anchored
digest, which is never optional - and integrity judges them on it, saying so. A
redacted derivative follows its original: it gets SHA3-512 exactly when the original
has one, so a document never mixes regimes.
"""
import hashlib

import pytest

from api.config import Settings
from infra.pipeline import second_digest


def test_it_defaults_on():
    assert Settings(_env_file=None).ordin_second_digest is True


def test_the_helper_computes_or_withholds():
    assert second_digest(b"x", enabled=True) == hashlib.sha3_512(b"x").hexdigest()
    assert second_digest(b"x", enabled=False) is None


@pytest.mark.requires_db
async def test_with_it_off_a_version_records_sha256_only_and_still_verifies(live_settings, tmp_path):
    from pathlib import Path

    import sqlalchemy as sa
    from sqlalchemy.ext.asyncio import create_async_engine

    import seed as seed_module
    from domain.integrity import AnchorFacts, VerificationState, VersionFacts, verify_version
    from infra.anchor import LocalAnchorStore
    from infra.blobstore import LocalBlobStore
    from infra.esign import SimulatedESignProvider
    from infra.pipeline import Pipeline
    from infra.textsource import EmbeddedTextLayer

    await seed_module.seed()
    blobs = LocalBlobStore(tmp_path / "blobs")
    fixture = Path(__file__).resolve().parents[1] / "fixtures" / "corpus" / "complaint-0002.pdf"
    owner = create_async_engine(live_settings.owner_dsn)
    try:
        async with owner.connect() as conn:
            case_id, actor = (await conn.execute(sa.text(
                "SELECT c.id, u.id FROM case_record c, app_user u LIMIT 1"))).one()
            result = await Pipeline(blobs=blobs, text_source=EmbeddedTextLayer(),
                                    signer=SimulatedESignProvider("t"), anchors=LocalAnchorStore(),
                                    second_digest=False).run(
                conn, case_id=case_id, actor_id=actor, filename="no-sha3.pdf", data=fixture.read_bytes())
            await conn.commit()
            sha256, sha3, anchored = (await conn.execute(sa.text(
                "SELECT dv.sha256, dv.sha3_512, a.content_sha256 FROM document_version dv "
                "JOIN anchor_record a ON a.version_id = dv.id AND a.action = 'anchor' WHERE dv.id = :v"), {"v": result.version_id})).one()
    finally:
        await owner.dispose()
    assert sha3 is None and sha256
    live = blobs.digests_of_stored(sha256)
    verdict = verify_version(VersionFacts(
        version_id=result.version_id, lifecycle_state="active", recorded_sha256=sha256,
        anchor=AnchorFacts(anchored), live_sha256=live[0], recorded_sha3_512=sha3, live_sha3_512=live[1]))
    assert verdict.state is VerificationState.VERIFIED
