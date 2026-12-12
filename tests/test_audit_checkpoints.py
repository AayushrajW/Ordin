"""Signed checkpoints of the audit chain (slice 12, A3).

A hash chain detects an edit only if the edit is not followed by recomputing every
later hash - and anyone with write access to this database could do exactly that,
leaving a chain that verifies perfectly. A checkpoint is the chain head (`seq`,
`row_hash`) signed with the Ed25519 key, which is not in the database. Rewriting
history before a checkpoint then breaks a signature that only the key can remake.
"""
from datetime import datetime, timezone

from infra.checkpoints import checkpoint_payload, sign_checkpoint, verify_checkpoints
from infra.signing import LocalEd25519Signer, generate_signing_key

AT = datetime(2026, 12, 12, tzinfo=timezone.utc)
CHAIN = {1: "h1", 2: "h2", 3: "h3", 4: "h4"}


def _signer():
    return LocalEd25519Signer(generate_signing_key())


def test_an_untouched_chain_verifies_against_its_checkpoints():
    signer = _signer()
    points = [sign_checkpoint(signer, seq=2, row_hash="h2", at=AT), sign_checkpoint(signer, seq=4, row_hash="h4", at=AT)]
    report = verify_checkpoints(CHAIN, points, signer.public_key_b64)
    assert report.problems == [] and report.verified_through == 4


def test_a_recomputed_rewrite_before_a_checkpoint_is_caught():
    """The attacker edits row 2 and recomputes rows 2..4 consistently."""
    signer = _signer()
    points = [sign_checkpoint(signer, seq=2, row_hash="h2", at=AT)]
    rewritten = {1: "h1", 2: "h2-forged", 3: "h3-forged", 4: "h4-forged"}
    report = verify_checkpoints(rewritten, points, signer.public_key_b64)
    assert report.problems and "seq 2" in report.problems[0]


def test_a_forged_checkpoint_without_the_key_is_caught():
    signer, attacker = _signer(), _signer()
    forged = sign_checkpoint(attacker, seq=2, row_hash="h2", at=AT)
    report = verify_checkpoints(CHAIN, [forged], signer.public_key_b64)
    assert report.problems


def test_a_checkpoint_for_rows_that_no_longer_exist_is_caught():
    signer = _signer()
    report = verify_checkpoints({1: "h1"}, [sign_checkpoint(signer, seq=4, row_hash="h4", at=AT)], signer.public_key_b64)
    assert report.problems


def test_the_payload_is_canonical():
    assert checkpoint_payload(seq=2, row_hash="h2", signed_at="t", key_id="k") == \
        b'{"key_id":"k","row_hash":"h2","seq":2,"signed_at":"t"}'


import pytest  # noqa: E402
import sqlalchemy as sa  # noqa: E402
from sqlalchemy.ext.asyncio import create_async_engine  # noqa: E402


@pytest.mark.requires_db
async def test_the_worker_checkpoint_catches_an_owner_rewrite(live_settings):
    import seed as seed_module
    from infra.checkpoints import load_and_verify, write_checkpoint

    await seed_module.seed()
    signer = _signer()
    owner = create_async_engine(live_settings.owner_dsn)
    try:
        from domain.enums import AuditAction
        from infra.audit_log import append_audit

        async with owner.begin() as conn:
            # Its own rows, through the real append path - never whatever an earlier
            # test happened to leave behind.
            await conn.execute(sa.text("TRUNCATE audit_event, audit_checkpoint RESTART IDENTITY CASCADE"))
            case_id, actor_id = (await conn.execute(sa.text(
                "SELECT c.id, u.id FROM case_record c, app_user u LIMIT 1"))).one()
            for _ in range(3):
                await append_audit(conn, case_id=case_id, actor_id=actor_id,
                                   action=AuditAction.CASE_CREATED, object_type="case_record",
                                   object_id=case_id, at=AT)
            first = await write_checkpoint(conn, signer, at=AT)
            assert first is not None
            assert await write_checkpoint(conn, signer, at=AT) is None, "an unchanged head was signed twice"
        async with owner.connect() as conn:
            assert (await load_and_verify(conn, signer.public_key_b64)).problems == []
        # The attack: rewrite the checkpointed row's hash with owner rights.
        async with owner.begin() as conn:
            await conn.execute(sa.text("ALTER TABLE audit_event DISABLE TRIGGER USER"))
            await conn.execute(sa.text("UPDATE audit_event SET row_hash = 'forged' WHERE seq = :s"), {"s": first.seq})
            await conn.execute(sa.text("ALTER TABLE audit_event ENABLE TRIGGER USER"))
        async with owner.connect() as conn:
            report = await load_and_verify(conn, signer.public_key_b64)
        assert report.problems, "a rewritten checkpointed row went unnoticed"
    finally:
        # The forged row must not outlive this test: other tests recompute the chain.
        async with owner.begin() as conn:
            await conn.execute(sa.text("TRUNCATE audit_event, audit_checkpoint RESTART IDENTITY CASCADE"))
        await owner.dispose()
