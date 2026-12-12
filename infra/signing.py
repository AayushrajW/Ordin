"""LocalEd25519Signer - an asymmetric signature over what the system holds (slice 12, A2).

`SimulatedESignProvider` signs with HMAC-SHA256 under the session secret, so anything
that can verify one of its signatures holds the key that makes them. Ed25519 separates
the two: the private key signs, and the public key - published at
`GET /signing/public-key` - verifies offline with any standard library and cannot sign.

**What this is not**, stated where it is defined (CLAUDE.md, honesty rules): a server
key on the application host is not an officer's Digital Signature Certificate, not
Aadhaar eSign, and carries no binding to a natural person. It makes a forged signature
require the private key rather than any verifier's secret. Non-repudiation still needs
per-officer keys in hardware - the production adapter named below.

Established library only (`cryptography`), never custom cryptography.
"""
from __future__ import annotations

import base64
import binascii
import hashlib
import json
from datetime import datetime

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey

from infra.esign import Signature


def generate_signing_key() -> str:
    """A fresh 32-byte Ed25519 seed, base64. Goes in ORDIN_SIGNING_KEY; never in git."""
    seed = Ed25519PrivateKey.generate().private_bytes(
        serialization.Encoding.Raw, serialization.PrivateFormat.Raw, serialization.NoEncryption()
    )
    return base64.b64encode(seed).decode()


def _canonical(bound_to: dict) -> bytes:
    return json.dumps(bound_to, sort_keys=True, separators=(",", ":")).encode("utf-8")


def _raw_public(key: Ed25519PublicKey) -> bytes:
    return key.public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)


def verify_with_public_key(public_key_b64: str, signature: Signature) -> bool:
    """Verify with nothing but the published public key."""
    try:
        key = Ed25519PublicKey.from_public_bytes(base64.b64decode(public_key_b64))
        key.verify(bytes.fromhex(signature.value), _canonical(signature.bound_to))
        return True
    except (InvalidSignature, ValueError, binascii.Error):
        return False


class LocalEd25519Signer:
    """Ed25519 under a key held by this deployment. Declares itself; see module docstring."""

    maturity = "mvp"
    production_adapter = "a PKCS#11 hardware token issued to each signing officer"
    algorithm = "Ed25519"

    def __init__(self, seed_b64) -> None:
        value = getattr(seed_b64, "get_secret_value", lambda: seed_b64)()
        try:
            seed = base64.b64decode(str(value), validate=True)
        except (binascii.Error, ValueError):
            raise ValueError("ORDIN_SIGNING_KEY is not base64") from None
        if len(seed) != 32:
            raise ValueError("ORDIN_SIGNING_KEY must decode to a 32-byte Ed25519 seed")
        self._seed_b64 = str(value)
        self._key = Ed25519PrivateKey.from_private_bytes(seed)
        raw = _raw_public(self._key.public_key())
        self.public_key_b64 = base64.b64encode(raw).decode()
        # A short public identifier, so a stored signature says which key made it.
        self.key_id = hashlib.sha256(raw).hexdigest()[:16]

    def sign(self, *, case_id: str, document_id: str, version_id: str, content_sha256: str,
             actor_id: str, at: datetime, content_sha3_512: str | None = None) -> Signature:
        signed_at = at.isoformat()
        bound_to = {
            "case_id": str(case_id),
            "document_id": str(document_id),
            "version_id": str(version_id),
            "content_sha256": content_sha256,
            "content_sha3_512": content_sha3_512,
            "actor_id": str(actor_id),
            "signed_at": signed_at,
            "key_id": self.key_id,
        }
        return Signature(
            value=self._key.sign(_canonical(bound_to)).hex(),
            algorithm=self.algorithm,
            provider=type(self).__name__,
            maturity=self.maturity,
            signed_at=signed_at,
            bound_to=bound_to,
        )

    def verify(self, signature: Signature) -> bool:
        return verify_with_public_key(self.public_key_b64, signature)


def build_signer(settings):
    """Ed25519 when a signing key is configured; otherwise the declared HMAC stand-in.

    A development checkout without ORDIN_SIGNING_KEY keeps working on the old signer, and
    says so through its provider name. A deployment refuses to start without the key
    (`Settings.refuse_unsafe_production`).
    """
    from infra.esign import SimulatedESignProvider

    key = settings.ordin_signing_key.get_secret_value().strip()
    if key:
        return LocalEd25519Signer(key)
    return SimulatedESignProvider(settings.ordin_session_secret.get_secret_value())
