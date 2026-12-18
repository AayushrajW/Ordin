# 0045 — Marathi: the interface in five choices, OCR with `eng+hin+mar`

**Status:** accepted · 2026-12-18 (builder: "add marathi as well. for language all over
as well as train ocr for it"; then "Five choices" and OCR options B and C)

## Context

Ordin's first deployment is in Mumbai, and Maharashtra police work in Marathi. The
interface offered English, Hindi or "bilingual" (English with Hindi beneath it), and OCR
read every page with `eng+hin`.

## Decision

- **Interface:** five choices per person — English, हिंदी, मराठी, English + हिंदी and
  English + मराठी (`web/app/lib/i18n.ts`, `Language`).
  - Pages compare the language only through helpers (`regional`, `isPaired`, `pick`),
    never by hand, so a further language is one change.
  - The old cookie value `bilingual` still reads as English + Hindi.
- **OCR:** every page is read with `eng+hin+mar`, English first (ADR 0033), and there is
  no language choice at upload. The model is Tesseract's published `mar` model, Apache
  2.0, from the same source as `hin` (`tesseract-ocr-mar`, about 15 MB).
- **Extraction:** Marathi form labels (तक्रारदाराचे नाव, गु.र.नं., घटनेचा दिनांक …) propose
  the same fields as their English twins, after them in order. They are form labels, not
  statute.
- **Fine-tuning** is a separate decision: ADR 0046.

## Consequences

- Each page is read with three models. Measured on the specimens (2026-12-18, one
  machine), each page took about 0.1–0.2 s longer, roughly 5–10%.
  - English and Hindi values are still all read exactly.
  - On `witness-0013-mr`, `eng+hin` read one of two values exactly, and `eng+hin+mar`
    read both.
  - These are a few synthetic pages, not a benchmark.
- The Marathi wording is a translation, not an official glossary.
  `docs/I18N-REVIEW.md` lists it for review by a Marathi-speaking officer, and nothing
  claims it is approved.
- `tests/test_i18n_marathi.py` fails on any Hindi text without Marathi.
