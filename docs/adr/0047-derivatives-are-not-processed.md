# 0047 — A redacted derivative is never processed by the pipeline

**Status:** accepted · 2026-12-18 (answers STATUS open question 2)

## Context

A redacted derivative is a first-class version (`derived_from_version_id`, its own
`sha256`, `redaction_manifest_hash`). Until now the pipeline left it alone only by
omission: `worker/intake_queue.claim_unprocessed` filtered `derived_from_version_id IS
NULL`, but `Pipeline.process_version` would OCR, extract, sign and anchor one if handed it.

## Decision

Never. A derivative is rasterised, its text layer stripped and its regions burned in.
OCR-ing it would mint a second field set from redacted content, and OCR beside a burned
region can re-surface partial text the redaction meant to remove. The claim query keeps
its filter, and `process_version` refuses a derivative before any stage runs
(`PipelineResult.refused = "derivative_not_processed"`): no job, no `ocr_text`, no field.

## Consequences

- Fields, search and completeness come from the original only; a derivative is read as a
  disclosure, not as a source.
- Its integrity rests on its own digest and manifest hash, not on a pipeline anchor.
- `tests/test_derivatives_not_processed.py` holds both doors shut.
