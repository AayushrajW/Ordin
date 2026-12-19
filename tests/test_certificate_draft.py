"""A draft of the BSA s.63(4)(c) certificate, Part A (phase E5).

A certificate is a person's solemn statement. Ordin fills in the one thing it can prove -
the digest and how it was computed - and leaves every statement of fact about the device,
its custody and its working to the person who signs.
"""
from datetime import datetime, timezone
from pathlib import Path

import pytest

from domain.certificate import CannotCertify, CertifiedRecord, draft_part_a
from domain.integrity import VerificationState
from domain.law import LawLibrary

ROOT = Path(__file__).resolve().parents[1]
FORM = LawLibrary.load(ROOT / "config" / "law").act("BSA").certificate[0]
A, B = "a" * 64, "b" * 64


def record(digest=A, state=VerificationState.VERIFIED, **kw) -> CertifiedRecord:
    return CertifiedRecord(**{
        "case_reference": "MUM-COL/2026/0301", "document_class": "statement", "version_no": 1,
        "original_sha256": digest, "size_bytes": 1234, "state": state,
        "received_at": datetime(2026, 12, 19, 10, 0, tzinfo=timezone.utc), **kw})


def test_one_record_puts_its_digest_and_algorithm_in_the_schedules_own_words():
    draft = draft_part_a(FORM, [record()])
    text = "\n".join(draft.lines)
    assert f"I state that the HASH value/s of the electronic/digital record/s is {A}," in text
    assert "SHA256: [X]" in text and "SHA1:" in text and "SHA1: [X]" not in text and "MD5: [X]" not in text
    assert "(Hash report to be enclosed with the certificate)" in text


def test_everything_a_person_must_state_is_left_blank():
    draft = draft_part_a(FORM, [record()])
    changed = [(a, b) for a, b in zip(FORM.lines, draft.lines) if a != b]
    assert len(draft.lines) == len(FORM.lines) and len(changed) == 2
    text = "\n".join(draft.lines)
    for blank in ("(Name), Son/daughter/spouse of ____", "Make & Model: ____", "Serial Number: ____",
                  "Date (DD/MM/YYYY): ____", "Place: ____"):
        assert blank in text, blank
    assert draft.signed is False


def test_several_records_point_to_the_enclosed_report_which_lists_every_one():
    draft = draft_part_a(FORM, [record(A), record(B, version_no=2)])
    assert "as listed in the enclosed hash report (2 records)" in "\n".join(draft.lines)
    assert [r.original_sha256 for r in draft.hash_report] == [A, B]


@pytest.mark.parametrize("state", [s for s in VerificationState if s is not VerificationState.VERIFIED])
def test_no_certificate_for_a_record_that_does_not_verify(state):
    with pytest.raises(CannotCertify) as refused:
        draft_part_a(FORM, [record(), record(B, state=state)])
    assert refused.value.reason == "not_verified"


def test_no_certificate_without_the_original():
    """The digest of Ordin's cleaned copy is not the digest of the record that was produced."""
    with pytest.raises(CannotCertify) as refused:
        draft_part_a(FORM, [record(None)])
    assert refused.value.reason == "original_not_held"
    with pytest.raises(CannotCertify):
        draft_part_a(FORM, [])
    with pytest.raises(CannotCertify):
        draft_part_a(FORM, [record("not-a-digest")])


def test_part_b_is_never_drafted():
    """Part B is the expert's own finding; a filled-in one would be evidence nobody gave."""
    expert = LawLibrary.load(ROOT / "config" / "law").act("BSA").certificate[1]
    with pytest.raises(CannotCertify) as refused:
        draft_part_a(expert, [record()])
    assert refused.value.reason == "not_part_a"
