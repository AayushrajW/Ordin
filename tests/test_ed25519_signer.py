"""Signatures anyone can check and only the key holder can make (slice 12, A2).

The previous signer was HMAC-SHA256 under the session secret: whoever could verify a
signature held the very key that makes one. Ed25519 separates the two. The private key
signs; the public key - published at /signing/public-key - verifies, offline, with any
standard library, and cannot sign.

Still a server key: not a person's DSC, not Aadhaar eSign. It records which system
signed what, bound to the case, document, version, both digests, actor and time.
"""
import base64
import dataclasses
import json
from datetime import datetime, timezone

import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

from infra.signing import LocalEd25519Signer, generate_signing_key, verify_with_public_key

AT = datetime(2026, 12, 12, 10, 0, tzinfo=timezone.utc)
FACTS = dict(
    case_id="c1", document_id="d1", version_id="v1",
    content_sha256="a" * 64, content_sha3_512="b" * 128, actor_id="u1", at=AT,
)


@pytest.fixture
def signer():
    return LocalEd25519Signer(generate_signing_key())


def test_a_signature_verifies_and_declares_what_it_is(signer):
    signature = signer.sign(**FACTS)
    assert signer.verify(signature)
    assert signature.algorithm == "Ed25519"
    assert signature.provider == "LocalEd25519Signer"
    assert signature.maturity == "mvp"
    assert signature.bound_to["content_sha3_512"] == "b" * 128


@pytest.mark.parametrize("field", ["case_id", "document_id", "version_id", "content_sha256",
                                   "content_sha3_512", "actor_id", "signed_at"])
def test_changing_any_bound_field_breaks_it(signer, field):
    signature = signer.sign(**FACTS)
    tampered = dataclasses.replace(signature, bound_to={**signature.bound_to, field: "x"})
    assert not signer.verify(tampered)


def test_the_public_key_alone_verifies_with_a_standard_library(signer):
    """No Ordin code needed: the bound fields as canonical JSON, the hex signature, and
    the published raw public key."""
    signature = signer.sign(**FACTS)
    key = Ed25519PublicKey.from_public_bytes(base64.b64decode(signer.public_key_b64))
    payload = json.dumps(signature.bound_to, sort_keys=True, separators=(",", ":")).encode()
    key.verify(bytes.fromhex(signature.value), payload)  # raises if invalid
    assert verify_with_public_key(signer.public_key_b64, signature)


def test_a_different_key_does_not_verify(signer):
    signature = signer.sign(**FACTS)
    other = LocalEd25519Signer(generate_signing_key())
    assert not other.verify(signature)


def test_the_key_id_is_stable_and_public(signer):
    assert signer.key_id == LocalEd25519Signer(signer._seed_b64).key_id
    assert len(signer.key_id) == 16


def test_a_malformed_key_is_refused_not_guessed():
    with pytest.raises(ValueError):
        LocalEd25519Signer("not-a-key")
