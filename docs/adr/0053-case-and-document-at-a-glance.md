# 0053 - A case and a document at a glance, without a model

**Status:** accepted · 2026-12-20

## Context

The builder asked for what matters and what is missing in each document and case, and for
the percentage to be explained. CLAUDE.md keeps every model out of this build.

## Decision

- **Counted or quoted, never written.** Figures are queries. Passages are slices of the read
  text with their position, chosen by fixed rules (`domain/brief.py`): sentences that tell
  something, first those naming a recorded person, object, section or date.
- **Form lines and headings are not passages.** Their values are listed once, as confirmed
  by a person or as read by the machine, and the two never look alike.
- **The percentage is always of something:** "3 of 4, missing: charge sheet". When the next
  stage asks for nothing, the first later stage with a checklist is shown.
- **The gates of the pages summarised.** Originals only; levels and unopened identities in
  the query; a protected case quotes nothing and names nobody.
- What a kind of document usually holds is configuration (`policies/document_brief`).

## Consequences

It cannot paraphrase, join two documents into one account, or translate. It also cannot
invent anything. A model may be added later beside it, as a draft and never in its place.
