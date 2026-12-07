"""The interface may not claim compliance, certification or integration (ADR 0032).

A sweep on 2026-12-07 found about sixty places where the UI asserted something the
build does not do: "CCTNS INTEGRATED EVIDENCE VAULT · BSA § 63 COMPLIANT" on the
masthead of every page, "Government of India · Ministry of Home Affairs" over the
sign-in form, a paired CDAC/NIC hardware token in settings, a forged `Section 63(4)(c)`
court form, and `Official Record Under BSA § 63` burned into the raster of every
watermarked page.

`docs/THREAT-MODEL.md` had already predicted it. EVD-07 said, of the rule that a
stand-in is never named after the real thing: "Naming is enforced in code; UI copy and
generated PDF content are not covered by the hook." That was exactly right, and the
copy drifted for as long as nothing checked it.

**So this is the check.** It is a denylist over the rendered strings of the web app and
the text this API burns into documents, and it is deliberately dumb: no parsing, no
judgement, just terms that cannot appear in copy because they would be false. Comments
are exempt — the ones recording what was removed have to quote it to be worth reading.

The weakness is honest: a denylist catches recurrence of these phrasings, not a new
false claim phrased differently. "Approved by the Supreme Court" would pass. It raises
the cost of the specific regression that already happened once.
"""
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web" / "app"

# Each entry: the term, and why copy containing it would be a false claim.
FORBIDDEN: dict[str, str] = {
    # Statutes. Not because naming a statute is wrong, but because CLAUDE.md requires a
    # statutory reference to cite a source and never to be guessed, and the ones here
    # were guessed - one citing the penal code for a procedural provision, with the
    # superseded CrPC number, disagreeing with the Hindi beside it.
    "BSA": "a guessed statutory citation; name the document, not the provision (ADR 0032)",
    "BNSS": "a guessed statutory citation; name the document, not the provision (ADR 0032)",
    "Sakshya": "a statute named as authority for this build's own behaviour",
    "Suraksha Sanhita": "a statute named as authority for this build's own behaviour",
    # Integration with real government systems. Invariant 11 runs the demo path with
    # networking disabled, so every one of these is false by construction.
    "CCTNS": "invariant 11 forbids external network calls; nothing is integrated",
    "ICJS": "invariant 11 forbids external network calls; nothing is integrated",
    "SCRB": "invariant 11 forbids external network calls; nothing is synchronised",
    "CDAC": "no hardware token exists; the signer is SimulatedESignProvider",
    "Government of India": "this is a student prototype, not a government system",
    "Ministry of Home": "this is a student prototype, not a government system",
    # Claims about outcomes and compliance. CLAUDE.md: standards are "aligned to",
    # never "certified"; the product never decides outcomes.
    "admissib": "admissibility is a court's finding, never a system's output",
    "COMPLIANT": 'standards are "aligned to", never "compliant"',
    "compliance under": 'standards are "aligned to", never certified',
    # Overstated cryptography. The anchor chain is linear, lives in this system's own
    # Postgres, and detects alteration rather than preventing it.
    "Merkle": "the anchor chain is linear, not a Merkle tree",
    "tamper-proof": "a hash chain is tamper-evident; it does not prevent alteration",
    "HSM Key": "the master key is read from the environment (EnvironmentMasterKey)",
    "quantum": "Argon2id is memory-hard; it makes no claim about quantum adversaries",
    # Honesty rule: never name a stand-in after the real thing.
    "eSign 3.0": "the signer is SimulatedESignProvider, a soft HMAC",
    "Digital Signature Certificate": "the signer is SimulatedESignProvider, a soft HMAC",
    # Hindi. The sweep's first pass fixed English ternary branches and missed these,
    # which is the more dangerous half: a judge reading English never sees them.
    "सीसीटीएनएस": "invariant 11 forbids external network calls; nothing is integrated",
    "अपरिवर्तनीय": "append-only, not immutable - say केवल-वर्धित",
    "धारा 63": "a guessed statutory citation (ADR 0032)",
    "धारा 154": "a guessed statutory citation (ADR 0032)",
    "धारा 180": "a guessed statutory citation (ADR 0032)",
    "धारा 193": "a guessed statutory citation (ADR 0032)",
    "धारा 105": "a guessed statutory citation (ADR 0032)",
}

# Files whose text reaches a person: the web app, and the API module that writes copy
# into document rasters. `domain/extraction.py` is deliberately excluded - it holds a
# regex that *reads* statutory references out of OCR text, which is the system
# recording what a document says rather than asserting anything itself.
TARGETS: list[Path] = sorted(
    [p for p in WEB.rglob("*.tsx")] + [p for p in WEB.rglob("*.ts")]
) + [ROOT / "api" / "documents.py"]

_BLOCK_COMMENT = re.compile(r"/\*.*?\*/", re.DOTALL)
_LINE_COMMENT = re.compile(r"//[^\n]*")
_PY_COMMENT = re.compile(r"#[^\n]*")

# **Denying a claim is the point, so a denial must pass.** The first run of this check
# failed on the honest copy it was written to protect: "It makes no claim about
# admissibility" and "a soft HMAC - not a Digital Signature Certificate" are the two
# most valuable sentences in the interface, and a denylist that cannot tell them from
# the claims they replaced would pressure somebody into deleting them to get green.
#
# A term is therefore allowed when one of these precedes it on the same line. The rule
# is loose, and sits on the right side of its own failure mode: "not admissible" passes
# and so would a contrived "not not admissible", while a bare assertion is still caught.
_NEGATIONS = (
    "no claim",
    "not a ",
    "not the ",
    "not an ",
    "never ",
    "rather than",
    "is not",
    "are not",
    "nothing",
    "no such",
)


def _strip_comments(text: str, *, python: bool) -> str:
    """Blank out comments, keeping line numbers so a failure can name the line.

    Comments are exempt because the ones this sweep left behind have to quote what was
    removed - "this read 'BSA § 63 COMPLIANT'" is the whole value of the comment. Only
    what renders is checked.
    """
    def blank(match: re.Match[str]) -> str:
        return re.sub(r"[^\n]", " ", match.group(0))

    if python:
        # Docstrings first: this module's own prose would otherwise trip every term.
        text = re.sub(r'""".*?"""', blank, text, flags=re.DOTALL)
        return _PY_COMMENT.sub(blank, text)
    return _LINE_COMMENT.sub(blank, _BLOCK_COMMENT.sub(blank, text))


def _offences(path: Path) -> list[tuple[int, str, str]]:
    source = _strip_comments(
        path.read_text(encoding="utf-8"), python=path.suffix == ".py"
    )
    found: list[tuple[int, str, str]] = []
    for number, line in enumerate(source.splitlines(), start=1):
        for term, reason in FORBIDDEN.items():
            # Case-insensitive, because the first version of this check missed
            # "Admissible evidence" while catching "admissibility" - a denylist that
            # depends on capitalisation is one sentence-initial word away from useless.
            index = line.lower().find(term.lower())
            if index < 0:
                continue
            before = line[:index].lower()
            if any(negation in before for negation in _NEGATIONS):
                continue  # a disclaimer, which is what this file exists to protect
            found.append((number, term, reason))
    return found


@pytest.mark.parametrize("path", TARGETS, ids=lambda p: str(p.relative_to(ROOT)))
def test_no_false_claim_in_rendered_copy(path: Path):
    """One case per file, so a failure names the file rather than a list of sixty."""
    if not path.exists():  # a route may legitimately be deleted
        return
    offences = _offences(path)
    assert not offences, "\n".join(
        f"{path.relative_to(ROOT)}:{number}  '{term}'  — {reason}"
        for number, term, reason in offences
    )


def test_the_watermark_strip_says_specimen():
    """The one claim that leaves the building with the document.

    Every other instance was a screen somebody could be told to disregard. This string
    is burned into the raster of a page a person can print and carry out, so it is
    asserted directly rather than left to the denylist.
    """
    source = (ROOT / "api" / "documents.py").read_text(encoding="utf-8")
    assert "SPECIMEN - NOT A REAL RECORD" in source, (
        "the watermark strip no longer marks rendered pages as specimen output; it "
        "once read 'Official Record Under BSA § 63' over generated fixtures"
    )


def test_a_denial_passes_and_the_bare_claim_does_not(tmp_path):
    """The exemption needs its own test, or it is a hole rather than a rule.

    Both lines below contain "admissib". One asserts admissibility and one refuses to.
    If the negation check ever stops distinguishing them, this fails rather than the
    honest copy failing.
    """
    claim = tmp_path / "claim.tsx"
    claim.write_text('<p>Admissible evidence, certified.</p>\n', encoding="utf-8")
    denial = tmp_path / "denial.tsx"
    denial.write_text(
        '<p>It makes no claim about admissibility.</p>\n', encoding="utf-8"
    )

    assert [term for _, term, _ in _offences(claim)] == ["admissib"]
    assert _offences(denial) == []


def test_a_comment_may_quote_what_it_removed(tmp_path):
    """Comments are exempt, and that exemption is load-bearing.

    Most of this sweep's value is in comments that name the false claim they replaced.
    A checker that forbade quoting them would have deleted the record of the bug.
    """
    quoted = tmp_path / "quoted.tsx"
    quoted.write_text(
        '{/* This read "BSA § 63 COMPLIANT" and was a Merkle claim too. */}\n'
        "// Also tamper-proof, per CCTNS.\n"
        "<p>Evidence register</p>\n",
        encoding="utf-8",
    )
    assert _offences(quoted) == []


def test_the_denylist_would_catch_the_original_masthead():
    """A guard nobody has seen fail is a guard nobody can trust.

    The literal string that sat on top of every page until 2026-12-07.
    """
    masthead = "CCTNS INTEGRATED EVIDENCE VAULT"
    hits = [term for term in FORBIDDEN if term in masthead]
    assert hits, "the denylist no longer catches the masthead it was written for"
