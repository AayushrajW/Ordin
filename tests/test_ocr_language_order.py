"""The OCR path the worker actually runs reads the values it extracts.

Every other OCR test pins `languages="eng"`, so none of them exercised the default the
worker uses. That default was `hin+eng`, which makes Hindi Tesseract's *primary* model -
and the primary model read the Latin digit "1" as nothing or as "4". On the specimen
complaint, "12 January" became "2 January", "14 Marigold" became "4 Marigold",
"MUM-COL/2026/0001" became "MUM-COL/2026/0004", and the phone number vanished, each at
word confidence 0. Those are exactly the values the extractors propose as fields.

`eng+hin` loads the same two models (CLAUDE.md's "hin+eng" names the language set) with
English first. It reads the English specimen exactly and the Hindi specimen no worse.
"""
import json
import subprocess
from pathlib import Path

import pytest

from infra.textsource import TesseractOcr

CORPUS = Path(__file__).resolve().parent.parent / "fixtures" / "corpus"


def _has_hindi() -> bool:
    if not TesseractOcr.available():
        return False
    out = subprocess.run([TesseractOcr()._binary(), "--list-langs"], capture_output=True, text=True)
    return "hin" in (out.stdout or "").split()


pytestmark = pytest.mark.skipif(not _has_hindi(), reason="tesseract with the hin pack is not installed")


def _fixture(slug: str) -> Path:
    path = CORPUS / f"{slug}.pdf"
    if not path.exists():
        pytest.skip("no corpus - run `python tasks.py fixtures`")
    return path


def test_the_default_language_order_puts_english_first():
    assert TesseractOcr().languages.split("+")[0] == "eng"


def test_the_default_reads_the_digits_the_extractors_propose():
    text = TesseractOcr().extract(_fixture("complaint-0001").read_bytes()).text
    for value in ("MUM-COL/2026/0001", "12 January 2026", "14 Marigold Lane", "0900000101"):
        assert value in text, value


def test_the_default_still_reads_devanagari():
    path = _fixture("complaint-0008-hi")
    sidecar = json.loads(path.with_suffix(".json").read_text(encoding="utf-8"))
    names = [f["value"] for f in sidecar["identifying_fields"] if f["label"] == "complainant_name"]
    text = TesseractOcr().extract(path.read_bytes()).text
    assert names and all(name in text for name in names)
