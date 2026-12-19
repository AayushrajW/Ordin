# 0055 - Showing Ordin: an administrator steps into demonstration roles

**Status:** accepted · 2026-12-20 (docs/PLAN-EVIDENCE-PLATFORM.md, E6)

## Context

"View as" (ADR 0043) is read only, and a new installation has no officers to view as. The
builder could not show anybody what a role does.

## Decision

- `python tasks.py showcase` (`showcase.py`) adds, beside whatever is there, a Demo region with
  two stations, an invented person on every kind of post, and seven cases. The cases are filed,
  reviewed, seized and sent by those people through the running API: no screen shows anything
  the product did not do.
- **`app_user.is_demo`** (migration 0035) is set when an account is made and never changes. The
  application's database role cannot make such an account or turn a real one into one, and a
  demonstration account cannot have a password.
- **In explore mode an administrator may act as a demonstration account, not only view.** The
  post's own policy decides everything it does. The audit chain and every decision name the
  administrator. A real officer is still only viewed, read only.
- Switching goes straight from one role to the next, from the header or the guide at `/demo`.
- Its own jurisdictions keep both sides apart by the ordinary rules: no demonstration officer
  reaches a real case, and no real officer a demonstration one.

## Consequences

Production refuses explore mode, so none of this exists there. Records hold the demonstration
officer's name as author, as they would for a real one, while the chain holds the
administrator's. The cases cannot be deleted, because nothing in Ordin can.
