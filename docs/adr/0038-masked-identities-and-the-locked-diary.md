# 0038 — Protected identities are masked until a reason is written; a locked diary is only superseded

**Status:** accepted · 2026-12-14 (builder's role specification, P4-P5; roles assignable on screen)

## Context

L3 documents name victims, juveniles and informants. The builder asked for them to be masked
by default with every unmask logged and reported, for case-diary entries an SHO locks, and
for an administrator to give any role to any new account.

## Decision

- Masking is a disclosure class, `MASKED`, computed for every document by
  `infra/disclosure.effective_disclosure`. A masked reader receives no version at all, so
  **no route needed a masking step of its own**. Pages are withheld whole, not blurred in
  guessed places, and redacted copies are withheld too: detection misses a name nobody
  labelled (AR-6), and a missed name would be the leak. A few fields are shown, each only
  when its value has the shape its name promises.
- Opening one takes `identity.unmask`, a written reason and a window of at most eight hours,
  for one person in one post, on one document or one case's diary. `identity_unmask` is
  append-only; the nearest held supervising post (`supervised_by`) gets a notice in the same
  transaction, as it now does for a broken seal. If nobody supervises, the administrator is told.
- A diary entry is draft, submitted, locked. A trigger refuses any change to a locked row.
  Locking files it as a `case_diary` document, so it is signed, anchored and verified like
  any other; a correction is a further version of both.
- Roles are assigned on screen (`POST /admin/users/{id}/place` with a role). Each person gets
  a post of their own, and a vacant one is reused so waiting cases pass on. This replaces
  "posts are made only in config/structure.yaml", and includes the unit administrator.

## Consequences

Nobody can browse a POCSO case without leaving reasons, the investigating officer included.
Autocomplete suggests no name from such a case to anyone. An SHO may lock an entry they wrote:
in a small station nobody else can. Notices are in-app only. A grantee still receives a
redacted copy of an L2 document, never an L3 one.
