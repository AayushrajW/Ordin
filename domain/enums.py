"""Domain vocabulary.

**This package imports no framework.** No FastAPI, no SQLAlchemy, no provider SDKs —
per CLAUDE.md, nothing below the service boundary may. Everything here is pure Python
and testable with no application and no database running, which is also what makes the
state machine and the audit chain unit-testable in isolation.
"""
from enum import StrEnum


class CaseState(StrEnum):
    """Case lifecycle.

    These are deliberately generic procedural states, not Indian statutory stages.
    CLAUDE.md forbids guessing statutory behaviour, and the real workflow for a
    women-safety case under the applicable code has stages this set does not name.
    Transitions live in `domain.case.ALLOWED_TRANSITIONS` as data precisely so that
    replacing this set is an edit to one table rather than a hunt through code.

    Open question carried in docs/STATUS.md: confirm the real stage names and their
    permitted transitions with a source before any of this reaches UI copy.
    """

    REGISTERED = "registered"
    UNDER_INVESTIGATION = "under_investigation"
    FILED = "filed"
    IN_TRIAL = "in_trial"
    CLOSED = "closed"


class LifecycleState(StrEnum):
    """One of the two independent axes a DocumentVersion carries.

    `active` compares live bytes to the anchor; `superseded` verifies the historical
    version; `disposed` verifies the anchor and disposition record only, returning
    DISPOSED_ANCHOR_ONLY. A lawfully disposed document is not a tampered one.
    """

    ACTIVE = "active"
    SUPERSEDED = "superseded"
    DISPOSED = "disposed"


class AccessClass(StrEnum):
    """The other axis. A document can be sealed *and* superseded simultaneously.

    Note the known gap (threat DIM-07): sealing is ordered judicially at the level of
    a case, a party, or a category of material, but this flag lives on the version.
    Slice 3 must evaluate a seal by join from the case, with this flag narrowing
    further — not as the sole locus.
    """

    NORMAL = "normal"
    SEALED = "sealed"


class PartyRole(StrEnum):
    COMPLAINANT = "complainant"
    VICTIM = "victim"
    WITNESS = "witness"
    ACCUSED = "accused"
    OTHER = "other"


class OrganizationKind(StrEnum):
    """Organization and jurisdiction are separate dimensions, never conflated."""

    POLICE = "police"
    PROSECUTION = "prosecution"
    COURT = "court"
    FORENSIC = "forensic"


class JobStage(StrEnum):
    """Pipeline stages. Enumerated, never a free string.

    The idempotency key is derived from this value (docs/adr/0004), so two spellings
    of the same stage would run the same work twice and defeat the invariant.
    """

    VALIDATE = "validate"
    # E1: making the sanitised copy of a large PDF, which the worker does from disk.
    WORKING_COPY = "working_copy"
    OCR = "ocr"
    EXTRACT = "extract"
    SIGN = "sign"
    ANCHOR = "anchor"
    REDACT = "redact"


class WorkingCopy(StrEnum):
    """Whether a version has a sanitised copy to read, beside its original (ADR 0050)."""

    READY = "ready"
    PENDING = "pending"   # a large PDF the worker has not prepared yet
    NONE = "none"         # kept, hashed and anchored, but not read; a reason says why


class NotRead(StrEnum):
    """Why an original is kept but not read. A PDF the sanitiser refused carries the
    refusal's own code instead (`infra.intake.RejectionCode`)."""

    AUDIO_VIDEO = "audio_video"
    OVER_PARSE_LIMIT = "over_parse_limit"
    READING_STOPPED = "reading_stopped"


class JobStatus(StrEnum):
    PENDING = "pending"
    RUNNING = "running"
    SUCCEEDED = "succeeded"
    FAILED = "failed"


class AuditAction(StrEnum):
    """What an audit row records. IDs and decisions only — never content."""

    CASE_CREATED = "case_created"
    CASE_STATE_CHANGED = "case_state_changed"
    DOCUMENT_UPLOADED = "document_uploaded"
    VERSION_CREATED = "version_created"
    DOCUMENT_VIEWED = "document_viewed"
    DOCUMENT_EXPORTED = "document_exported"
    GRANT_ISSUED = "grant_issued"
    GRANT_REVOKED = "grant_revoked"
    ASSIGNMENT_CHANGED = "assignment_changed"
    DISPOSAL_RECORDED = "disposal_recorded"
    # An exception to a seal was declared (ADR 0029). The justification itself is in
    # `break_glass_access`; this row carries its id, because invariant 4 fixes what
    # may go on the chain and free text on an audit table is where a case summary
    # eventually lands.
    SEAL_BREAK_GLASS = "seal_break_glass"
    # Bulk accounting for AR-17: export is a distinct verb, and a case-wide export
    # records how many versions left and under what filter (in `export_record`).
    CASE_EXPORTED = "case_exported"
    # Slice 5b. The human commit invariant 9 is about: the moment a person
    # takes responsibility for a machine-extracted value, and the moment a
    # person enters one by hand. Two actions, not one, because "a human agreed
    # with the extractor" and "a human overrode it" are different claims.
    FIELD_VERIFIED = "field_verified"
    FIELD_ENTERED = "field_entered"
    # Slice 12: a named person's authenticity decision on a document version. The
    # decision and reason live in `document_review`; this row carries its id.
    DOCUMENT_REVIEWED = "document_reviewed"
    # Slice 14: a document's L0-L3 level changed; the reason is in document_level_change.
    DOCUMENT_LEVEL_CHANGED = "document_level_changed"
    # P4: a protected identity was opened. The reason is in `identity_unmask`.
    IDENTITY_UNMASKED = "identity_unmasked"
    # P5: the case diary. The text is in `diary_version`; these rows carry its id.
    DIARY_WRITTEN = "diary_written"
    DIARY_SUBMITTED = "diary_submitted"
    DIARY_RETURNED = "diary_returned"
    DIARY_LOCKED = "diary_locked"
    # Slice 15: a case asked to move, moved, or not; the reason is in `case_transfer`.
    TRANSFER_REQUESTED = "transfer_requested"
    CASE_TRANSFERRED = "case_transferred"
    TRANSFER_DECLINED = "transfer_declined"
    TRANSFER_CANCELLED = "transfer_cancelled"
    # P6: an object seized, received or moved; the detail is in `custody_movement`.
    CUSTODY_RECORDED = "custody_recorded"
    # P7: a bundle of versions sent to a court post, and its withdrawal.
    BUNDLE_SENT = "bundle_sent"
    BUNDLE_WITHDRAWN = "bundle_withdrawn"
    # Explore mode only (ADR 0043): an administrator began or stopped viewing as someone.
    VIEW_AS_STARTED = "view_as_started"
    VIEW_AS_ENDED = "view_as_ended"
    # ADR 0046: the OCR fine-tuning set was asked for, built, or purged. Counts only,
    # never the text of a sample (invariant 12).
    OCR_TRAINING_REQUESTED = "ocr_training_requested"
    OCR_TRAINING_BUILT = "ocr_training_built"
    OCR_TRAINING_PURGED = "ocr_training_purged"
    # ADR 0049: an administrative placement or a disposal proposed, approved by a second
    # administrator, or withdrawn. The proposal row holds ids and the order reference.
    PROPOSAL_MADE = "proposal_made"
    PROPOSAL_APPROVED = "proposal_approved"
    PROPOSAL_WITHDRAWN = "proposal_withdrawn"
    # ADR 0060: the SHO declined a records officer's disposal proposal.
    PROPOSAL_DECLINED = "proposal_declined"
    # E1 (ADR 0050): a large upload begun, given up or left to expire (its completion is
    # `document_uploaded`), and an original handed over as it arrived. Ids only.
    UPLOAD_STARTED = "upload_started"
    UPLOAD_CANCELLED = "upload_cancelled"
    UPLOAD_EXPIRED = "upload_expired"
    ORIGINAL_DOWNLOADED = "original_downloaded"
    # E5: a draft of the BSA s.63(4) certificate, Part A, was made for a version. Nothing in it
    # is signed; the row records that the digest was handed to someone to certify.
    CERTIFICATE_DRAFTED = "certificate_drafted"
    # ADR 0052: a person recorded on a case, or that record withdrawn. The row carries an
    # id; the name stays in `party`.
    PERSON_RECORDED = "person_recorded"
    PERSON_WITHDRAWN = "person_withdrawn"
