"""Drafting Part A of the certificate in the Schedule to the BSA 2023 (section 63(4)(c)).

The form is the Gazette's, line for line (`config/law/bsa.json`, from scripts/law_import.py).
Ordin fills two lines: the hash value, and the tick beside SHA256. Everything else - who is
signing, the device, that it was working properly and in lawful control - is a solemn
statement only the person signing can make, so it stays blank. Part B is the expert's and is
never drafted. The result is a draft: unsigned, and no claim that a court will accept it.

Refused unless every record is VERIFIED now and its untouched original is held. The digest
of Ordin's sanitised copy is not the digest of the record that was produced.

Pure: no framework, no database.
"""
import re
from dataclasses import dataclass
from datetime import datetime

from domain.integrity import VerificationState
from domain.law import CertificatePart

_HASH_LINE = "I state that the HASH value/s of the electronic/digital record/s is"
_DIGEST = re.compile(r"^[0-9a-f]{64}$")


class CannotCertify(Exception):
    """No draft can honestly be made. `reason` is a code, never text from a record."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


@dataclass(frozen=True)
class CertifiedRecord:
    """What the enclosed hash report says about one record. No title, name or content."""

    case_reference: str
    document_class: str
    version_no: int
    original_sha256: str | None
    size_bytes: int
    received_at: datetime
    state: VerificationState


@dataclass(frozen=True)
class CertificateDraft:
    lines: tuple[str, ...]
    hash_report: tuple[CertifiedRecord, ...]
    algorithm: str = "SHA-256"
    signed: bool = False


def draft_part_a(form: CertificatePart, records: list[CertifiedRecord]) -> CertificateDraft:
    if form.part != "A":
        raise CannotCertify("not_part_a")
    if not records:
        raise CannotCertify("no_records")
    for r in records:
        if not r.original_sha256 or not _DIGEST.match(r.original_sha256):
            raise CannotCertify("original_not_held")
        if r.state is not VerificationState.VERIFIED:
            raise CannotCertify("not_verified")

    value = (records[0].original_sha256 if len(records) == 1
             else f"as listed in the enclosed hash report ({len(records)} records)")
    lines, filled = [], 0
    for line in form.lines:
        if line.startswith(_HASH_LINE):
            line, filled = f"{_HASH_LINE} {value},", filled + 1
        elif line.replace(" ", "") == "SHA256:":
            line, filled = "SHA256: [X]", filled + 1
        lines.append(line)
    if filled != 2:
        # The form is not the one this was written for: refuse rather than half-fill it.
        raise CannotCertify("form_not_recognised")
    return CertificateDraft(tuple(lines), tuple(records))
