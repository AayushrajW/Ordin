# 0033 — OCR runs `eng+hin`, English first

**Status:** accepted · 2026-12-10

## Context

CLAUDE.md fixes the OCR language set as Hindi and English. The worker passed it to
Tesseract as `-l hin+eng`, and Tesseract treats the first language as primary. The
Hindi model read the Latin digit "1" as nothing or as "4". On the specimen complaint,
"12 January" became "2 January", "14 Marigold" became "4 Marigold", "VRN-N/2026/0001"
became "VRN-N/2026/0004", and the phone number vanished, all at word confidence 0.
Those are the values the extractors propose as fields, so every one arrived as a
wrong draft flagged "OCR 0%". No test caught it because every OCR test pinned `eng`.

## Decision

Same two models, English first: `eng+hin` is the `TesseractOcr` default, and
`evaluate.py` measures that default rather than naming its own.

## Consequences

On the host, the English specimen went from 0.89% to 0.00% character error, with all
four key values exact. The Hindi specimen measured 11.16% under both orders, its name
and address read the same, and so did its Latin reference. Over the whole 48-document corpus (`evaluate.py`, in the worker image) character error
fell from 3.83% to 2.93% for English and from 22.44% to 21.82% for Hindi. Documents already processed
keep their old text; the order applies to new uploads. `tests/test_ocr_language_order.py`
runs the real default against both specimens.
