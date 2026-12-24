"""Signed checkpoints of the audit chain (slice 12, A3).

`audit_event` is hash-chained (invariant 10), and the application role cannot UPDATE
or DELETE it. Someone with the owner role - or the database files - still could, and
could then recompute every later `row_hash` so the chain verifies again. A checkpoint
signs the chain head with the Ed25519 key, which is not in the database: rewriting any
row at or before a checkpoint changes that row's hash, and the signed checkpoint no
longer matches. Making it match needs the private key.

What it does not do: witness rows after the latest checkpoint, or survive theft of the
signing key. It narrows AR-4; it does not close it - an external witness would.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import datetime

import sqlalchemy as sa

from infra.esign import Signature
from infra.signing import LocalEd25519Signer, verify_with_public_key


@dataclass(frozen=True)
class Checkpoint:
    seq: int
    row_hash: str
    signed_at: str
    key_id: str
    signature: str


@dataclass
class CheckpointReport:
    checked: int = 0
    verified_through: int | None = None
    problems: list[str] = field(default_factory=list)
    # The outside witness (ADR 0061): checkpoints stamped by a TSA, those whose stamp's signature
    # was checked against the configured authority, and the newest stamped one.
    stamped: int = 0
    stamp_signatures_checked: int = 0
    witnessed_through: int | None = None


def checkpoint_payload(*, seq: int, row_hash: str, signed_at: str, key_id: str) -> bytes:
    return json.dumps({"seq": seq, "row_hash": row_hash, "signed_at": signed_at, "key_id": key_id},
                      sort_keys=True, separators=(",", ":")).encode("utf-8")


def _as_signature(point: Checkpoint) -> Signature:
    bound = {"seq": point.seq, "row_hash": point.row_hash, "signed_at": point.signed_at,
             "key_id": point.key_id}
    return Signature(value=point.signature, algorithm="Ed25519", provider="LocalEd25519Signer",
                     maturity="mvp", signed_at=point.signed_at, bound_to=bound)


def sign_checkpoint(signer: LocalEd25519Signer, *, seq: int, row_hash: str, at: datetime) -> Checkpoint:
    signed_at = at.isoformat()
    payload = checkpoint_payload(seq=seq, row_hash=row_hash, signed_at=signed_at, key_id=signer.key_id)
    return Checkpoint(seq=seq, row_hash=row_hash, signed_at=signed_at, key_id=signer.key_id,
                      signature=signer._key.sign(payload).hex())


def verify_checkpoints(chain: dict[int, str], points: list[Checkpoint], public_key_b64: str) -> CheckpointReport:
    """Each checkpoint must be validly signed and match the chain row it names."""
    report = CheckpointReport()
    for point in sorted(points, key=lambda p: p.seq):
        report.checked += 1
        if not verify_with_public_key(public_key_b64, _as_signature(point)):
            report.problems.append(f"checkpoint at seq {point.seq} is not signed by this deployment's key")
            continue
        current = chain.get(point.seq)
        if current is None:
            report.problems.append(f"checkpoint at seq {point.seq} names a row that no longer exists")
        elif current != point.row_hash:
            report.problems.append(f"the audit row at seq {point.seq} differs from what was signed - history was rewritten")
        else:
            report.verified_through = point.seq
    return report


async def write_checkpoint(conn, signer, *, at: datetime) -> Checkpoint | None:
    """Sign the current chain head if it moved since the last checkpoint. Idempotent."""
    if not isinstance(signer, LocalEd25519Signer):
        return None  # the HMAC stand-in would sign with a key every verifier holds
    head = (await conn.execute(sa.text(
        "SELECT seq, row_hash FROM audit_event ORDER BY seq DESC LIMIT 1"))).mappings().one_or_none()
    if head is None:
        return None
    last = (await conn.execute(sa.text("SELECT max(seq) FROM audit_checkpoint"))).scalar_one()
    if last is not None and last >= head["seq"]:
        return None
    point = sign_checkpoint(signer, seq=head["seq"], row_hash=head["row_hash"], at=at)
    await conn.execute(
        sa.text(
            "INSERT INTO audit_checkpoint (seq, row_hash, signed_at, key_id, signature) "
            "VALUES (:s, :h, :t, :k, :sig) ON CONFLICT (seq) DO NOTHING"
        ),
        {"s": point.seq, "h": point.row_hash, "t": point.signed_at, "k": point.key_id, "sig": point.signature},
    )
    return point


def main() -> int:
    """`python -m infra.checkpoints` - verify the audit chain's signed checkpoints.

    Runs inside the api container (`docker compose exec api python -m infra.checkpoints`),
    because a deployment publishes no database port for the host to reach.
    """
    import asyncio

    from sqlalchemy.ext.asyncio import create_async_engine

    from api.config import Settings

    settings = Settings()
    key = settings.ordin_signing_key.get_secret_value().strip()
    if not key:
        print("  ORDIN_SIGNING_KEY is not set, so there are no checkpoints to verify")
        return 1

    async def run():
        engine = create_async_engine(settings.owner_dsn)
        try:
            async with engine.connect() as conn:
                return await load_and_verify(conn, LocalEd25519Signer(key).public_key_b64,
                                             tsa_ca_file=settings.ordin_tsa_ca_file)
        finally:
            await engine.dispose()

    report = asyncio.run(run())
    print(f"  checkpoints checked : {report.checked}")
    print(f"  verified through    : audit row {report.verified_through}")
    print(f"  outside witness     : {report.stamped} stamped, through audit row {report.witnessed_through}")
    for problem in report.problems:
        print(f"  ! {problem}")
    print("  INTACT" if not report.problems else "  HISTORY WAS ALTERED")
    return 0 if not report.problems else 1


async def load_and_verify(conn, public_key_b64: str, *, tsa_ca_file: str = "") -> CheckpointReport:
    chain = {r[0]: r[1] for r in (await conn.execute(sa.text("SELECT seq, row_hash FROM audit_event"))).all()}
    points = [
        Checkpoint(seq=r["seq"], row_hash=r["row_hash"], signed_at=r["signed_at"], key_id=r["key_id"],
                   signature=r["signature"])
        for r in (await conn.execute(sa.text(
            "SELECT seq, row_hash, signed_at, key_id, signature FROM audit_checkpoint"))).mappings().all()
    ]
    report = verify_checkpoints(chain, points, public_key_b64)
    from infra.timestamps import check_stamp

    by_seq = {p.seq: p for p in points}
    for seq, token in (await conn.execute(sa.text(
            "SELECT seq, token FROM checkpoint_timestamp ORDER BY seq"))).all():
        point = by_seq.get(seq)
        if point is None:
            report.problems.append(f"a time-stamp names checkpoint {seq}, which no longer exists")
            continue
        stamped = check_stamp(seq, checkpoint_payload(seq=point.seq, row_hash=point.row_hash,
                                                      signed_at=point.signed_at, key_id=point.key_id),
                              bytes(token), tsa_ca_file)
        report.stamped += 1
        report.stamp_signatures_checked += stamped.signature_checked
        if stamped.ok:
            report.witnessed_through = seq
        else:
            report.problems.append(stamped.problem)
    return report


if __name__ == "__main__":
    raise SystemExit(main())
