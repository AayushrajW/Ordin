"""Marathi pages are read and their labelled fields proposed (ADR 0045).

Maharashtra police write their forms in Marathi, so a label such as तक्रारदाराचे नाव
("complainant's name") has to produce the same draft field as "Complainant Name". The
extractor tests are pure. The OCR tests need Tesseract with the `mar` model and are
skipped where it is not installed, like the Hindi ones (tests/test_ocr_language_order.py).
"""
import json
import subprocess
from pathlib import Path

import pytest

from domain.extraction import extract_fields
from infra.textsource import TesseractOcr

CORPUS = Path(__file__).resolve().parent.parent / "fixtures" / "corpus"


# --- the extractor, with nothing running ------------------------------------------------


@pytest.mark.parametrize(
    "line, key, value",
    [
        ("तक्रारदाराचे नाव: सुनीता पाटील", "complainant_name", "सुनीता पाटील"),
        ("तक्रारदाराचा पत्ता: १४ चाफा गल्ली, वरुणगाव", "complainant_address", "१४ चाफा गल्ली, वरुणगाव"),
        ("तक्रारदाराचा दूरध्वनी: 0900000222", "complainant_phone", "0900000222"),
        ("पीडिताचे नाव: आशा कदम", "victim_name", "आशा कदम"),
        ("साक्षीदाराचे नाव: गणेश शिंदे", "witness_name", "गणेश शिंदे"),
        ("अधिकारी नाव: पो.उ.नि. किरण मोरे", "officer_name", "पो.उ.नि. किरण मोरे"),
        ("गु.र.नं.: MUM-COL/2026/0012", "case_reference", "MUM-COL/2026/0012"),
        ("घटनेचा दिनांक: १२ फेब्रुवारी २०२६", "date_of_incident", "१२ फेब्रुवारी २०२६"),
        ("तक्रारीचा दिनांक: 13 February 2026", "date_of_report", "13 February 2026"),
    ],
)
def test_a_marathi_label_proposes_the_same_field_as_its_english_one(line, key, value):
    text = f"नमुना अभिलेख\n{line}\nपुढील मजकूर"
    found = {f.field_key: f for f in extract_fields(text)}
    assert key in found, f"{key} not proposed from {line!r}"
    field = found[key]
    assert field.value == value
    # The span is the value's, never the label's (invariant 7).
    assert text[field.span_start:field.span_end] == value


def test_the_english_label_still_wins_when_both_are_present():
    """Order is unchanged: an English line earlier on the page is still the one proposed."""
    text = "Complainant Name: Meera Joshi\nतक्रारदाराचे नाव: मीरा जोशी\n"
    found = {f.field_key: f.value for f in extract_fields(text)}
    assert found["complainant_name"] == "Meera Joshi"


def test_a_marathi_value_never_runs_into_the_next_line():
    text = "तक्रारदाराचे नाव:\nतक्रारदाराचा पत्ता: १४ चाफा गल्ली\n"
    found = {f.field_key: f.value for f in extract_fields(text)}
    assert "complainant_name" not in found or "पत्ता" not in found["complainant_name"]


# --- the engine --------------------------------------------------------------------------


def test_the_worker_reads_english_hindi_and_marathi_with_english_first():
    """ADR 0033 still holds: English is the primary model, so Latin digits read exactly."""
    assert TesseractOcr().languages == "eng+hin+mar"


def _has_marathi() -> bool:
    if not TesseractOcr.available():
        return False
    out = subprocess.run([TesseractOcr()._binary(), "--list-langs"], capture_output=True, text=True)
    return "mar" in (out.stdout or "").split()


needs_marathi = pytest.mark.skipif(not _has_marathi(), reason="tesseract with the mar pack is not installed")


def _fixture(slug: str) -> tuple[Path, dict]:
    pdf = CORPUS / f"{slug}.pdf"
    if not pdf.exists():
        pytest.skip("no corpus - run `python tasks.py fixtures`")
    return pdf, json.loads((CORPUS / f"{slug}.json").read_text(encoding="utf-8"))


@needs_marathi
def test_the_marathi_specimen_proposes_its_labelled_fields():
    pdf, truth = _fixture("complaint-0012-mr")
    text = TesseractOcr().extract(pdf.read_bytes()).text
    found = {f.field_key: f.value for f in extract_fields(text)}
    assert found.get("case_reference") == truth["reference"]
    for key in ("complainant_name", "date_of_incident"):
        assert key in found, f"{key} not proposed from the Marathi specimen"


@needs_marathi
def test_the_english_specimen_is_still_read_exactly_with_marathi_loaded():
    pdf, truth = _fixture("complaint-0001")
    text = TesseractOcr().extract(pdf.read_bytes()).text
    found = {f.field_key: f.value for f in extract_fields(text)}
    assert found.get("case_reference") == truth["reference"]
    for field in truth["identifying_fields"]:
        if field["label"] in found:
            assert found[field["label"]] == field["value"], field["label"]
