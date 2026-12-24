"""An outside witness for the audit chain (ADR 0061), against a TSA made on the spot.

A stamp names the digest of one checkpoint. A checkpoint re-signed after it was stamped no longer
matches, which is what makes rewriting history detectable by someone who does not trust the server.
"""
import pytest

from infra.checkpoints import checkpoint_payload
from infra.timestamps import Rfc3161Witness, TimestampFailed, check_stamp, checkpoint_digest
from sentinel.local_tsa import LocalTSA, openssl_available

pytestmark = pytest.mark.skipif(not openssl_available(), reason="needs the openssl tool")


@pytest.fixture(scope="module")
def tsa(tmp_path_factory):
    authority = LocalTSA(tmp_path_factory.mktemp("tsa"))
    yield authority
    authority.close()


def payload(row_hash="a" * 64, seq=7):
    return checkpoint_payload(seq=seq, row_hash=row_hash, signed_at="2026-12-25T10:00:00+00:00", key_id="k1")


def test_a_stamp_names_the_checkpoints_digest_and_its_signature_holds(tsa):
    stamp = Rfc3161Witness(tsa.url).stamp(checkpoint_digest(payload()))
    assert stamp.imprint == checkpoint_digest(payload()).hex()
    assert check_stamp(7, payload(), stamp.token, tsa.ca_file) == check_stamp(7, payload(), stamp.token, tsa.ca_file)
    checked = check_stamp(7, payload(), stamp.token, tsa.ca_file)
    assert checked.ok and checked.signature_checked


def test_a_checkpoint_re_signed_after_its_stamp_is_caught(tsa):
    stamp = Rfc3161Witness(tsa.url).stamp(checkpoint_digest(payload()))
    rewritten = payload(row_hash="b" * 64)
    checked = check_stamp(7, rewritten, stamp.token, tsa.ca_file)
    assert not checked.ok and "re-signed" in checked.problem


def test_a_stamp_from_another_authority_or_altered_bytes_fails(tsa, tmp_path):
    stamp = Rfc3161Witness(tsa.url).stamp(checkpoint_digest(payload()))
    other = LocalTSA(tmp_path / "other")
    try:
        assert not check_stamp(7, payload(), stamp.token, other.ca_file).ok
    finally:
        other.close()
    # The signature is the token's last field: a forgery has to change it, or what it covers.
    broken = bytearray(stamp.token)
    broken[-12] ^= 0xFF
    assert not check_stamp(7, payload(), bytes(broken), tsa.ca_file).ok


def test_without_the_authoritys_certificate_the_digest_is_still_checked(tsa):
    stamp = Rfc3161Witness(tsa.url).stamp(checkpoint_digest(payload()))
    checked = check_stamp(7, payload(), stamp.token, "")
    assert checked.ok and not checked.signature_checked
    assert not check_stamp(7, payload(row_hash="c" * 64), stamp.token, "").ok


def test_an_authority_that_is_down_raises_and_stamps_nothing(tsa):
    tsa.down = True
    try:
        with pytest.raises(TimestampFailed):
            Rfc3161Witness(tsa.url).stamp(checkpoint_digest(payload()))
    finally:
        tsa.down = False
    with pytest.raises(TimestampFailed):
        Rfc3161Witness("http://127.0.0.1:9/", timeout=2).stamp(checkpoint_digest(payload()))


# --- in the database: stored, unchangeable, and checked against the checkpoint -----------

from datetime import datetime, timezone  # noqa: E402

import sqlalchemy as sa  # noqa: E402
from sqlalchemy.ext.asyncio import create_async_engine  # noqa: E402

from infra.checkpoints import load_and_verify, sign_checkpoint, write_checkpoint  # noqa: E402
from infra.signing import LocalEd25519Signer, generate_signing_key  # noqa: E402
from infra.timestamps import stamp_pending  # noqa: E402


@pytest.fixture
async def chain(live_settings):
    """A seeded database with one signed checkpoint, as the app's role and the owner see it."""
    import seed as seed_module

    await seed_module.seed()
    app = create_async_engine(live_settings.app_dsn)
    owner = create_async_engine(live_settings.owner_dsn)
    signer = LocalEd25519Signer(generate_signing_key())
    async with owner.begin() as conn:
        await conn.execute(sa.text("DELETE FROM checkpoint_timestamp"))
        await conn.execute(sa.text("DELETE FROM audit_checkpoint"))
    async with app.begin() as conn:
        from infra.audit_log import append_audit
        from domain.enums import AuditAction
        actor = (await conn.execute(sa.text("SELECT id FROM app_user LIMIT 1"))).scalar_one()
        await append_audit(conn, case_id="-", actor_id=str(actor), action=AuditAction.DOCUMENT_VIEWED,
                           object_type="test", object_id="witness")
        point = await write_checkpoint(conn, signer, at=datetime.now(timezone.utc))
    assert point is not None
    yield app, owner, signer, point
    await app.dispose()
    await owner.dispose()


@pytest.mark.requires_db
async def test_a_stamp_is_stored_and_the_applications_role_cannot_change_it(chain, tsa):
    app, owner, signer, point = chain
    async with app.begin() as conn:
        assert await stamp_pending(conn, Rfc3161Witness(tsa.url)) == 1
        assert await stamp_pending(conn, Rfc3161Witness(tsa.url)) == 0, "a checkpoint was stamped twice"
    async with app.connect() as conn:
        report = await load_and_verify(conn, signer.public_key_b64, tsa_ca_file=tsa.ca_file)
    assert (report.stamped, report.stamp_signatures_checked, report.witnessed_through) == (1, 1, point.seq)
    assert not report.problems
    for statement in ("UPDATE checkpoint_timestamp SET imprint = repeat('0', 64)", "DELETE FROM checkpoint_timestamp"):
        async with app.connect() as conn:
            with pytest.raises(sa.exc.DBAPIError):
                await conn.execute(sa.text(statement))


@pytest.mark.requires_db
async def test_history_re_signed_after_its_stamp_is_reported(chain, tsa):
    """The administrator's rewrite: same key, new checkpoint. Every signature checks; the stamp does not."""
    app, owner, signer, point = chain
    async with app.begin() as conn:
        await stamp_pending(conn, Rfc3161Witness(tsa.url))
    forged = sign_checkpoint(signer, seq=point.seq, row_hash="f" * 64, at=datetime.now(timezone.utc))
    async with owner.begin() as conn:
        await conn.execute(sa.text("UPDATE audit_checkpoint SET row_hash = :h, signed_at = :t, signature = :s "
                                   "WHERE seq = :q"), {"h": forged.row_hash, "t": forged.signed_at,
                                                       "s": forged.signature, "q": point.seq})
    async with app.connect() as conn:
        report = await load_and_verify(conn, signer.public_key_b64, tsa_ca_file=tsa.ca_file)
    assert any("re-signed after the stamp" in p for p in report.problems), report.problems


@pytest.mark.requires_db
async def test_with_no_address_set_nothing_is_sent(chain, tsa, live_settings):
    from worker.main import _witness_tick

    before = tsa.requests
    await _witness_tick(chain[0], live_settings.model_copy(update={"ordin_tsa_url": ""}))
    assert tsa.requests == before
    await _witness_tick(chain[0], live_settings.model_copy(update={"ordin_tsa_url": tsa.url}))
    assert tsa.requests == before + 1
