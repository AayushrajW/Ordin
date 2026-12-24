"""The outside witness (ADR 0061), as a claim that can go red.

  WITNESS-01  a time-stamp is checked against the checkpoint it names: one stamped for other
              contents is reported, and the application's role can neither change nor delete it

A time-stamping authority is made on the spot with `openssl ts` (sentinel/local_tsa.py), so Sentinel never
calls the internet. Without the openssl tool the scenario says it proves nothing, and fails.
"""
import tempfile
from datetime import datetime, timezone
from pathlib import Path

import sqlalchemy as sa

from sentinel.registry import Severity, scenario


@scenario(
    id="WITNESS-01",
    invariant="10 - audit is append-only; history cannot be rewritten unnoticed by an outside witness",
    setup=("Sign a checkpoint, store a time-stamp from a local authority that names other contents, then "
           "verify the chain. Try to change and to delete the stamp as the application's role."),
    expected="The verification reports the stamp as not matching its checkpoint; both writes are refused.",
    severity=Severity.CRITICAL,
    slice_id="witness",
)
async def a_stamp_is_checked_against_its_checkpoint(ctx) -> str:
    from api.config import Settings
    from infra.checkpoints import checkpoint_payload, load_and_verify, write_checkpoint
    from infra.signing import LocalEd25519Signer
    from infra.timestamps import Rfc3161Witness, checkpoint_digest
    from sentinel.local_tsa import LocalTSA, openssl_available

    key = Settings().ordin_signing_key.get_secret_value().strip()
    assert key, "no signing key here, so there are no checkpoints and this would prove nothing"
    assert openssl_available(), "no openssl tool here, so no local authority, and this would prove nothing"
    signer = LocalEd25519Signer(key)
    async with ctx.engine.begin() as conn:
        actor = (await conn.execute(sa.text("SELECT id FROM app_user LIMIT 1"))).scalar_one()
        from domain.enums import AuditAction
        from infra.audit_log import append_audit
        await append_audit(conn, case_id="-", actor_id=str(actor), action=AuditAction.DOCUMENT_VIEWED,
                           object_type="sentinel", object_id="witness")
        point = await write_checkpoint(conn, signer, at=datetime.now(timezone.utc))
    assert point is not None, "no checkpoint was written"
    folder = Path(tempfile.mkdtemp(prefix="ordin-tsa-"))
    authority = LocalTSA(folder)
    try:
        other = checkpoint_payload(seq=point.seq, row_hash="0" * 64, signed_at=point.signed_at, key_id=point.key_id)
        stamp = Rfc3161Witness(authority.url).stamp(checkpoint_digest(other))
    finally:
        authority.close()
    async with ctx.engine.begin() as conn:
        await conn.execute(sa.text("INSERT INTO checkpoint_timestamp (seq, tsa_url, imprint, token, gen_time) "
                                   "VALUES (:s, 'local', :i, :t, :g)"),
                           {"s": point.seq, "i": stamp.imprint, "t": stamp.token, "g": stamp.gen_time})
    async with ctx.engine.connect() as conn:
        report = await load_and_verify(conn, signer.public_key_b64)
    assert any("not what the TSA stamped" in p for p in report.problems), \
        f"a stamp of other contents passed: {report.problems}"
    for statement in ("UPDATE checkpoint_timestamp SET imprint = repeat('0', 64) WHERE seq = :s",
                      "DELETE FROM checkpoint_timestamp WHERE seq = :s"):
        async with ctx.engine.connect() as conn:
            try:
                await conn.execute(sa.text(statement), {"s": point.seq})
                raise AssertionError(f"the application's role could run: {statement.split()[0]}")
            except sa.exc.DBAPIError:
                await conn.rollback()
    return "a mismatched stamp was reported; the stamp could not be changed or deleted"
