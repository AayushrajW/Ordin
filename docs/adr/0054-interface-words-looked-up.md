# 0054 - The interface's words are looked up by their English

**Status:** accepted · 2026-12-20

## Context

About 1,700 pieces of English were left in 61 files after the Marathi work (ADR 0045). The
test compared Hindi with Marathi, so text that had neither was never noticed.

## Decision

- `tx("Filed at {0}.", name)` and `rich(...)` look the sentence up in `lib/catalogue.json`
  (English -> Hindi, Marathi). Client components use `lib/trClient`, with a catalogue of
  their own so a browser is not sent every screen's words.
- **Only words written in the source are looked up.** Nothing a record holds is passed in: a
  document titled "Statement" must never be shown as something else.
- The language belongs to the request: a page calls `await loadLanguage()` first.
- `scripts/untranslated.mjs` reads the source with the TypeScript parser and lists any English
  left; `tests/test_every_screen_is_translated.py` fails on it.

## Consequences

Stays English on purpose: what people typed, text read from evidence, the Gazette's law text,
policy names, and Sentinel's scenario descriptions, which the API writes for engineers. The
Hindi and Marathi are translations nobody fluent has reviewed (`docs/I18N-REVIEW.md`).
