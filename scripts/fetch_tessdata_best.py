"""Fetch the float ("best") Tesseract models the trainer fine-tunes from (ADR 0046).

Run at image build time by the `trainer` target only. Each file is the official
tessdata_best release 4.1.0 (Apache-2.0), pinned by size and SHA-256; any difference
fails the build. Downloads approved by the builder on 2026-12-18 (mar, hin).
"""
import hashlib
import sys
import urllib.request
from pathlib import Path

RELEASE = "4.1.0"
PINNED = {
    "mar": ("799405456528ffd688bc8173ea9179c0646120436ac35099dccb175c4c70f652", 13437670),
    "hin": ("bd2e65a2184af08a167b0be2439e91fa5edbc4394399ca2f692b843ae26e78d6", 11895564),
}


def main(target: str = "/opt/tessdata_best") -> int:
    out = Path(target)
    out.mkdir(parents=True, exist_ok=True)
    for lang, (sha, size) in PINNED.items():
        url = f"https://github.com/tesseract-ocr/tessdata_best/raw/{RELEASE}/{lang}.traineddata"
        data = urllib.request.urlopen(url, timeout=180).read()
        if len(data) != size or hashlib.sha256(data).hexdigest() != sha:
            print(f"{lang}: size or checksum does not match the pinned file", file=sys.stderr)
            return 1
        (out / f"{lang}.traineddata").write_bytes(data)
        print(f"{lang}: {size} bytes, sha256 verified")
    return 0


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:]))
