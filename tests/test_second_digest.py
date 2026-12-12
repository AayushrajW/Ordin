"""A second, independent digest - SHA3-512 - beside the anchored SHA-256.

SHA-256 stays the anchored digest (invariant 4 fixes the anchor row's shape). SHA3-512
is a different construction: a collision crafted against one does not carry to the
other, so bytes must now match both to verify. Older versions have no SHA3-512 on
record and are judged on SHA-256 alone, which is said, not hidden.
"""
import hashlib

from domain.integrity import AnchorFacts, VerificationState, VersionFacts, verify_version
from infra.blobstore import LocalBlobStore

DATA = b"%PDF-1.7 the stored bytes"
SHA256 = hashlib.sha256(DATA).hexdigest()
SHA3 = hashlib.sha3_512(DATA).hexdigest()


def _facts(**overrides) -> VersionFacts:
    base = dict(
        version_id="v", lifecycle_state="active", recorded_sha256=SHA256,
        anchor=AnchorFacts(SHA256), live_sha256=SHA256,
        recorded_sha3_512=SHA3, live_sha3_512=SHA3,
    )
    base.update(overrides)
    return VersionFacts(**base)


def test_both_digests_matching_is_verified():
    assert verify_version(_facts()).state is VerificationState.VERIFIED


def test_a_sha3_mismatch_is_a_mismatch_even_when_sha256_agrees():
    verdict = verify_version(_facts(live_sha3_512="0" * 128))
    assert verdict.state is VerificationState.MISMATCH
    assert "SHA3-512" in verdict.detail


def test_a_version_with_no_sha3_on_record_is_judged_on_sha256():
    assert verify_version(_facts(recorded_sha3_512=None, live_sha3_512=None)).state is VerificationState.VERIFIED


def test_the_store_reports_both_digests_of_what_it_holds(tmp_path):
    store = LocalBlobStore(tmp_path)
    address = store.put(DATA)
    assert store.digests_of_stored(address) == (SHA256, SHA3)
    assert store.digests_of_stored("ab" * 32) is None
