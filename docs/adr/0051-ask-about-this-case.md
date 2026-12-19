# 0051 - Ask about this case: fixed questions, and where evidence is kept

**Status:** accepted · 2026-12-19 (docs/PLAN-EVIDENCE-PLATFORM.md, E2)

## Context

Officers want to ask the case a question. The builder chose no AI for this, and CLAUDE.md
forbids one from deciding anything. "Where is the knife" also had no answer: the Malkhana
register recorded who held an object, never which shelf it was on.

## Decision

- **Five questions, each its own query** (`api/ask.py`): who is on the case, what is missing,
  where each object is, which documents mention whom, and whether anything was altered (the
  existing integrity record). Typed text is matched to one by words, in three languages
  (`domain/ask.py`). No match, or a tie, is said to be no answer. Guilt, bail and outcome
  are never matched.
- **The same gates as the pages they summarise.** Originals only; levels and unopened
  identities are applied in the query; names are withheld wherever autocomplete withholds
  them; the checklist is answered only to a post that reads every level.
- **The sentence is not kept.** It travels in a body, is not logged, and never reaches a URL.
- **"Not mentioned" never means "not read".** Documents unread or not opened are counted.
- **A place is an entry on the register** (room, rack, shelf; migration 0033). Earlier places
  stay written. An object back from outside has no place until someone gives it one. Only the
  organization that keeps it is told.

## Consequences

Mentions are found as redaction finds them, so a surname on its own counts and two people
who share one are both listed; the page says so. One answer reads at most 200 documents.
