"""Integrity verification, as pure logic.

Security invariant 5, as amended by docs/adr/0010:

    VERIFIED | MISMATCH | DISPOSED_ANCHOR_ONLY | PENDING | UNAVAILABLE

A state, never a boolean. The reasoning behind that is legal as much as technical: a
lawfully disposed document reported as MISMATCH is not a cosmetic bug, it is a claim
that evidence was tampered with. The same holds for a document that is simply waiting
for its anchor.

The decision function here takes *facts already gathered* and returns a state. It
touches no database and no filesystem, so every branch — including the ones that are
awkward to reach in integration, like a disposed document whose blob still exists — is
testable directly.

CLAUDE.md invariant 4 fixes what an anchor may carry:
`case_id, doc_id, version, sha256, actor_id, action, utc_ts`. No PII, ever. The
`AnchorFacts` shape below is deliberately no wider.
"""
from dataclasses import dataclass
from enum import StrEnum


class VerificationState(StrEnum):
    VERIFIED = "VERIFIED"
    MISMATCH = "MISMATCH"
    DISPOSED_ANCHOR_ONLY = "DISPOSED_ANCHOR_ONLY"
    PENDING = "PENDING"
    UNAVAILABLE = "UNAVAILABLE"


@dataclass(frozen=True)
class AnchorFacts:
    """What the anchor recorded. Invariant 4's tuple, and nothing more."""

    content_sha256: str
    metadata_sha256: str | None = None


@dataclass(frozen=True)
class OriginalFacts:
    """The file as it arrived, kept in the vault with an anchor of its own (ADR 0050)."""

    recorded_sha256: str
    anchor: AnchorFacts | None
    live_sha256: str | None


@dataclass(frozen=True)
class VersionFacts:
    """What we know about the version being verified, gathered by the caller."""

    version_id: str
    lifecycle_state: str          # active | superseded | disposed
    recorded_sha256: str          # the digest stored on the version row
    anchor: AnchorFacts | None    # None means never anchored
    live_sha256: str | None       # digest of the bytes on disk now; None if absent
    disposition_recorded: bool = False
    # A second, independent digest (slice 12, A1). SHA-256 stays the anchored one;
    # SHA3-512 is a different construction, so a collision crafted against one does
    # not carry to the other. None on versions recorded before it existed.
    recorded_sha3_512: str | None = None
    live_sha3_512: str | None = None
    # None on a version filed before originals were kept, and on a redacted derivative.
    # That is not a missing file: nothing was promised, so nothing can be absent.
    original: OriginalFacts | None = None


@dataclass(frozen=True)
class Verification:
    state: VerificationState
    version_id: str
    detail: str
    """A short, enumerated-ish explanation. Never a driver message, never content."""


def verify_original(version_id: str, facts: OriginalFacts) -> Verification:
    """The state of the original alone.

    Compared with its recorded digest before the anchor is asked for: the digest was
    taken when the file arrived, so an original that no longer matches it is altered
    whether or not the anchor has been written yet.
    """
    def verdict(state: VerificationState, detail: str) -> Verification:
        return Verification(state, version_id, detail)

    if facts.live_sha256 is not None and facts.live_sha256 != facts.recorded_sha256:
        return verdict(VerificationState.MISMATCH, "the original file does not match its recorded digest")
    if facts.anchor is not None and facts.anchor.content_sha256 != facts.recorded_sha256:
        return verdict(VerificationState.MISMATCH, "the original's record does not match its anchor")
    if facts.live_sha256 is None:
        return verdict(VerificationState.UNAVAILABLE, "the original file could not be read")
    if facts.anchor is None:
        return verdict(VerificationState.PENDING, "original kept; its anchor is not yet written")
    return verdict(VerificationState.VERIFIED, "the original file matches its anchored digest")


# When the working copy and the original disagree, the version is as bad as the worse.
_WORST_FIRST = (VerificationState.MISMATCH, VerificationState.UNAVAILABLE,
                VerificationState.PENDING, VerificationState.VERIFIED)


def verify_version(facts: VersionFacts) -> Verification:
    """Decide the state, over the working copy and the original both."""
    working = _verify_working_copy(facts)
    if facts.original is None or working.state is VerificationState.DISPOSED_ANCHOR_ONLY \
            or facts.lifecycle_state == "disposed":
        return working
    original = verify_original(facts.version_id, facts.original)
    return min((working, original), key=lambda v: _WORST_FIRST.index(v.state))


def _verify_working_copy(facts: VersionFacts) -> Verification:
    """Order matters and is the whole design.

    Disposal is checked **before** the bytes, because a disposed document has no bytes
    by design and checking them first would report MISMATCH for a lawful disposal —
    the exact error invariant 5 names.

    Absence of an anchor is checked before absence of bytes, because a document
    mid-pipeline has a digest and no anchor, and that is normal (ADR 0010).
    """
    # 1. Lawfully disposed. The anchor and the disposition record are what survive.
    if facts.lifecycle_state == "disposed":
        if facts.anchor is None or not facts.disposition_recorded:
            # Disposed with no anchor or no disposition record is not a lawful
            # disposal we can attest to - it is an absence we cannot explain.
            return Verification(
                VerificationState.UNAVAILABLE,
                facts.version_id,
                "disposed without a complete anchor and disposition record",
            )
        return Verification(
            VerificationState.DISPOSED_ANCHOR_ONLY,
            facts.version_id,
            "lawfully disposed; anchor and disposition record verified, bytes not retained",
        )

    # 2. Not yet anchored. Normal, transient, and not a failure (ADR 0010).
    if facts.anchor is None:
        return Verification(
            VerificationState.PENDING,
            facts.version_id,
            "digest recorded; anchor not yet written",
        )

    # 3. Anchored, but the bytes are not there to compare.
    if facts.live_sha256 is None:
        return Verification(
            VerificationState.UNAVAILABLE,
            facts.version_id,
            "anchored, but the stored bytes could not be read",
        )

    # 4. The comparison itself. Both digests must agree: the anchor against the
    #    bytes, and the version row against the anchor. A version row that disagrees
    #    with its own anchor is a divergence even if the bytes match one of them.
    if facts.live_sha256 != facts.anchor.content_sha256:
        return Verification(
            VerificationState.MISMATCH,
            facts.version_id,
            "stored bytes do not match the anchored digest",
        )
    if facts.recorded_sha256 != facts.anchor.content_sha256:
        return Verification(
            VerificationState.MISMATCH,
            facts.version_id,
            "version record does not match the anchored digest",
        )
    # 5. The second digest, where one is on record. Bytes must match both.
    if facts.recorded_sha3_512 is not None and facts.live_sha3_512 != facts.recorded_sha3_512:
        return Verification(
            VerificationState.MISMATCH,
            facts.version_id,
            "stored bytes match SHA-256 but not the recorded SHA3-512 digest",
        )

    return Verification(
        VerificationState.VERIFIED,
        facts.version_id,
        "stored bytes match the anchored digest",
    )
