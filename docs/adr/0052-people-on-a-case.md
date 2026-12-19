# 0052 - People on a case: recorded by hand, last four digits only, no biometrics

**Status:** accepted · 2026-12-19 (docs/PLAN-EVIDENCE-PLATFORM.md, E2)

## Context

`party` held the people of a case but only the demonstration seed could fill it. A real case
therefore named nobody: autocomplete, the case questions and the redaction search, which all
read it, had nothing to read.

## Decision

- **`case.people`** (capabilities v10) lets the investigating officer and the SHO record a
  person or withdraw that record. Everyone else who reads the originals reads the list.
- **At most the last four digits of an Aadhaar number**, enforced by the edge, by a check
  constraint, and by the full-number guard on every text box. A name may hold no number.
- **No biometric has anywhere to go.** A measurement taken under the identification law is
  named by its NCRB reference. An unknown field is refused, not ignored.
- **Identifiers are read only by who may write them**, nulled in the query for anyone else.
- **A protected case reads no names back** (by its tags, or a document at L3), even to the
  officer who typed them. The name is read in the document, with a written reason.
- **Append-only.** The application's role can add a row and withdraw it once. It can no
  longer change or delete one (migration 0034). Redaction still searches for a withdrawn
  name, so withdrawing a record never puts a name back on a page.

## Consequences

A mistake is withdrawn and entered again. In a protected case, the list shows roles without
names, so two victims cannot be told apart there.
