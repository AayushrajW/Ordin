"""The barcode on a seized object's label says what it should (phase E2).

Drawn by web/app/lib/code128.ts, then read back by a decoder that had no part in drawing it
(ZXing, inside MuPDF). A wrong entry in the table would still look like a barcode.
"""
import json
import shutil
import string
import subprocess
from pathlib import Path

import pymupdf
import pytest

ROOT = Path(__file__).resolve().parents[1]
SOURCE = (ROOT / "web" / "app" / "lib" / "code128.ts").as_uri()


def drawn(*texts: str) -> list[dict | None]:
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    script = (f"import {{ code128 }} from {json.dumps(SOURCE)};"
              f"console.log(JSON.stringify({json.dumps(list(texts))}.map((t) => code128(t))));")
    done = subprocess.run([node, "--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", script],
                          capture_output=True, text=True, encoding="utf-8", timeout=60)
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout)


def read_back(code: dict) -> str:
    quiet, unit = 12, 2
    doc = pymupdf.open()
    page = doc.new_page(width=(code["width"] + 2 * quiet) * unit, height=90)
    for x, w in code["bars"]:
        page.draw_rect(pymupdf.Rect((x + quiet) * unit, 10, (x + quiet + w) * unit, 80), color=None, fill=(0, 0, 0))
    pixmap = page.get_pixmap(colorspace=pymupdf.csGRAY)
    text, _kind = pymupdf.mupdf.fz_decode_barcode_from_pixmap2(pixmap.this, 0)
    return text


ALPHABET = string.digits + string.ascii_letters + string.punctuation + " "


def test_every_character_a_register_number_can_hold_reads_back():
    chunks = ["M-117/2026", *(ALPHABET[i:i + 12].replace(" ", "x x") for i in range(0, len(ALPHABET), 12))]
    for text, code in zip(chunks, drawn(*chunks)):
        assert read_back(code) == text


def test_what_it_cannot_carry_is_refused_not_approximated():
    assert drawn("", "मु.११७/२०२६", "x" * 41, "a\nb") == [None] * 4
