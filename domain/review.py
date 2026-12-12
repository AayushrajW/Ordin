"""Human authenticity review - the rules that are not authorization (slice 12, B).

Who may review a case is policy (`policies/review.v1.yaml`). What lives here is what a
review *is*: its decisions, its checklist, and the four-eyes rule, which is about the
document rather than the case and so cannot be a case-level policy predicate.

A review records that a named person examined a document and what they concluded. It
is not a forensic finding and never a certification; the screen says
"reviewed by a named officer", never "authentic".
"""
from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum


class ReviewDecision(StrEnum):
    ACCEPTED = "accepted"     # examined; nothing found that undermines it
    DOUBTFUL = "doubtful"     # needs more: a better copy, a source, a second look
    REJECTED = "rejected"     # examined; not what it claims to be, or unusable


# What a reviewer looks at. Fixed keys, so a decision is comparable across reviewers.
CHECKLIST: dict[str, str] = {
    "source_known": "Where it came from is known and recorded",
    "legible": "Every page is legible and complete",
    "markings_present": "Stamps, signatures or seals expected on it are present",
    "consistent_with_case": "Consistent with the rest of the case record",
    "no_signs_of_alteration": "No visible signs of alteration or tampering",
}

MIN_REASON = 10


class ReviewInvalid(ValueError):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class ReviewSubmission:
    decision: ReviewDecision
    checklist: dict[str, bool]
    reason: str | None


def validate(decision: str, checklist: dict, reason: str | None) -> ReviewSubmission:
    """Refuse a review that does not say enough. Never fills anything in."""
    try:
        chosen = ReviewDecision(decision)
    except ValueError:
        raise ReviewInvalid("unknown_decision") from None
    unknown = set(checklist) - set(CHECKLIST)
    if unknown:
        raise ReviewInvalid("unknown_checklist_item")
    marks = {key: bool(checklist.get(key, False)) for key in CHECKLIST}
    text = (reason or "").strip() or None
    if chosen is not ReviewDecision.ACCEPTED and (text is None or len(text) < MIN_REASON):
        # Doubt and rejection must say why; "accepted" may, and need not.
        raise ReviewInvalid("reason_required")
    if chosen is ReviewDecision.ACCEPTED and not all(marks.values()):
        # Accepting a document while leaving a check unticked contradicts itself.
        raise ReviewInvalid("accepted_with_open_checks")
    return ReviewSubmission(chosen, marks, text)


def may_review_version(reviewer_id: str, uploader_ids: set[str]) -> bool:
    """Four eyes: nobody reviews a document they uploaded."""
    return str(reviewer_id) not in {str(u) for u in uploader_ids}
