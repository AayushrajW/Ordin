"""An outside witness for the audit chain: RFC 3161 time-stamps on signed checkpoints (ADR 0061).

A checkpoint signs the chain head with a key on the server, so whoever holds the server and the
key can rewrite history and sign it again (E4, last row). A time-stamping authority (TSA) outside
their control signs "this digest existed at this time". A rewritten checkpoint cannot carry the old
stamp, because the stamp names the digest.

What leaves the server is the SHA-256 of a checkpoint's canonical payload and a random nonce.
Nothing else: no name, no case, no content (invariant 4). Off unless `ORDIN_TSA_URL` is set; with it
unset this module makes no call (invariant 11).

The request and the reply are RFC 3161 structures from `pyasn1-modules`. **The signature on a stamp
is checked by `openssl ts -verify`**, the established tool, never by code written here (CLAUDE.md:
no custom cryptography). Without the TSA's certificate authority configured, a stamp's digest and
date are still checked, and the screen says the signature was not.
"""
from __future__ import annotations

import hashlib
import os
import secrets
import subprocess
import tempfile
import urllib.request
from dataclasses import dataclass
from datetime import datetime

from pyasn1.codec.der import decoder, encoder
from pyasn1.type import univ
from pyasn1_modules import rfc2459, rfc3161, rfc5652

SHA256 = univ.ObjectIdentifier("2.16.840.1.101.3.4.2.1")
TST_INFO = univ.ObjectIdentifier("1.2.840.113549.1.9.16.1.4")


class TimestampFailed(Exception):
    """The TSA did not answer, refused, or answered something that is not a stamp of this digest."""


@dataclass(frozen=True)
class Stamp:
    token: bytes            # the TimeStampToken, DER: a CMS SignedData over TSTInfo
    gen_time: datetime      # when the TSA says it stamped
    imprint: str            # the digest it stamped, hex


def checkpoint_digest(payload: bytes) -> bytes:
    """What is sent: the SHA-256 of a checkpoint's canonical payload (infra.checkpoints)."""
    return hashlib.sha256(payload).digest()


def build_request(digest: bytes, nonce: int) -> bytes:
    request = rfc3161.TimeStampReq()
    request["version"] = "v1"
    imprint = request["messageImprint"]
    imprint["hashAlgorithm"]["algorithm"] = SHA256
    imprint["hashedMessage"] = digest
    request["nonce"] = nonce
    request["certReq"] = True   # the TSA's certificate travels with the stamp, for checking later
    return encoder.encode(request)


def read_token(token: bytes) -> tuple[str, datetime, int | None]:
    """(imprint hex, generation time, nonce) from a TimeStampToken. Structure only, no trust."""
    info, _ = decoder.decode(token, asn1Spec=rfc5652.ContentInfo())
    signed, _ = decoder.decode(info["content"], asn1Spec=rfc5652.SignedData())
    encap = signed["encapContentInfo"]
    if encap["eContentType"] != TST_INFO:
        raise TimestampFailed("not a time-stamp token")
    tst, _ = decoder.decode(bytes(encap["eContent"]), asn1Spec=rfc3161.TSTInfo())
    if tst["messageImprint"]["hashAlgorithm"]["algorithm"] != SHA256:
        raise TimestampFailed("stamp is not over SHA-256")
    nonce = int(tst["nonce"]) if tst["nonce"].isValue else None
    return bytes(tst["messageImprint"]["hashedMessage"]).hex(), tst["genTime"].asDateTime, nonce


def parse_response(reply: bytes, digest: bytes, nonce: int) -> Stamp:
    response, _ = decoder.decode(reply, asn1Spec=rfc3161.TimeStampResp())
    if int(response["status"]["status"]) not in (0, 1):  # granted, grantedWithMods
        raise TimestampFailed(f"TSA refused: status {int(response['status']['status'])}")
    token = encoder.encode(response["timeStampToken"])
    imprint, gen_time, echoed = read_token(token)
    if imprint != digest.hex():
        raise TimestampFailed("TSA stamped a different digest")
    if echoed != nonce:
        raise TimestampFailed("TSA's reply is not for this request")
    return Stamp(token=token, gen_time=gen_time, imprint=imprint)


class Rfc3161Witness:
    """A TSA over HTTP. `maturity: mvp`: a plain HTTPS client of a TSA the department chooses."""

    maturity = "mvp"
    production_adapter = "the department's chosen TSA (a licensed Indian CA, or a public one), possibly over a hardware-backed client"

    def __init__(self, url: str, *, timeout: float = 20.0) -> None:
        self.url = url
        self.timeout = timeout

    def stamp(self, digest: bytes) -> Stamp:
        nonce = secrets.randbits(63)
        request = urllib.request.Request(self.url, data=build_request(digest, nonce),
                                         headers={"Content-Type": "application/timestamp-query"})
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as reply:
                body = reply.read(1 << 20)
        except OSError as exc:
            raise TimestampFailed(f"TSA unreachable: {type(exc).__name__}") from None
        return parse_response(body, digest, nonce)


def signature_holds(token: bytes, digest: bytes, ca_file: str) -> bool:
    """`openssl ts -verify`: the stamp is over this digest and signed by a certificate that chains
    to the configured authority."""
    with tempfile.TemporaryDirectory() as folder:
        path = os.path.join(folder, "token.der")
        with open(path, "wb") as handle:
            handle.write(token)
        done = subprocess.run(
            ["openssl", "ts", "-verify", "-token_in", "-in", path, "-digest", digest.hex(), "-CAfile", ca_file],
            capture_output=True, timeout=30)
    return done.returncode == 0


@dataclass(frozen=True)
class StampCheck:
    seq: int
    ok: bool
    signature_checked: bool
    problem: str | None = None


def check_stamp(seq: int, payload: bytes, token: bytes, ca_file: str = "") -> StampCheck:
    """A stored stamp against the checkpoint as it stands now."""
    digest = checkpoint_digest(payload)
    try:
        imprint, _, _ = read_token(token)
    except Exception:  # noqa: BLE001 - an unreadable token is a failed check, never a crash
        return StampCheck(seq, False, False, f"the stamp on checkpoint {seq} cannot be read")
    if imprint != digest.hex():
        return StampCheck(seq, False, False,
                          f"checkpoint {seq} is not what the TSA stamped - it was re-signed after the stamp")
    if not ca_file:
        return StampCheck(seq, True, False)
    if not signature_holds(token, digest, ca_file):
        return StampCheck(seq, False, True, f"the stamp on checkpoint {seq} is not signed by the configured TSA")
    return StampCheck(seq, True, True)


async def stamp_pending(conn, witness: Rfc3161Witness, *, limit: int = 5) -> int:
    """Stamp the newest checkpoints that have none yet. A separate, retryable step: a failure leaves
    them waiting, and a checkpoint waiting for its stamp is still a valid checkpoint."""
    import sqlalchemy as sa

    from infra.checkpoints import checkpoint_payload

    rows = (await conn.execute(sa.text(
        "SELECT c.seq, c.row_hash, c.signed_at, c.key_id FROM audit_checkpoint c "
        "WHERE NOT EXISTS (SELECT 1 FROM checkpoint_timestamp t WHERE t.seq = c.seq) "
        "ORDER BY c.seq DESC LIMIT :n"), {"n": limit})).mappings().all()
    done = 0
    for row in rows:
        payload = checkpoint_payload(seq=row["seq"], row_hash=row["row_hash"], signed_at=row["signed_at"],
                                     key_id=row["key_id"])
        stamp = witness.stamp(checkpoint_digest(payload))
        await conn.execute(sa.text(
            "INSERT INTO checkpoint_timestamp (seq, tsa_url, imprint, token, gen_time) "
            "VALUES (:s, :u, :i, :t, :g) ON CONFLICT (seq) DO NOTHING"),
            {"s": row["seq"], "u": witness.url, "i": stamp.imprint, "t": stamp.token, "g": stamp.gen_time})
        done += 1
    return done


def _unused(_: rfc2459.Certificate) -> None:  # keeps the import that registers certificate types
    return None
