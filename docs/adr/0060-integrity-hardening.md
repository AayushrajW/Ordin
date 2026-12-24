# 0060 - Closing the fixable weaknesses of experiment E4

**Status:** accepted · 2026-12-24 (`docs/PLAN-INTEGRITY-HARDENING.md`, approved by the builder)

## Context

The report's tamper study (E4) found that editing a version's digest read UNAVAILABLE, deleting
the newest anchors read PENDING, and one records officer could dispose of a document alone.
While building the fixes, a fourth problem appeared: the live database let the application's
role UPDATE and DELETE the audit chain, the anchors and the disposition, because a restore had
widened its permissions and every later backup carried them on.

## Decision

- **The record is compared with its anchor before the bytes**, in every branch, disposal included.
- **A version records its anchor rows** (`anchored_seq`, `original_anchored_seq`), written by
  `LocalAnchorStore.anchor` itself. A recorded row that is missing or replaced is MISMATCH.
- **The application's role loses UPDATE and DELETE on `document_version`**, except the columns
  it changes, and a trigger allows only the transitions the code makes (migration 0037).
- **Disposal on the case route takes two people:** the records officer proposes with an order
  reference, and the SHO of the case's own station approves (`policies/disposal.v1.yaml`).
  - An assisting SHO, an SHO of another station, the proposer, the same human behind another
    account, and an exploring administrator all fail.
  - A moved case or a changed posting lapses the proposal, and a proposal expires after 7 days.
  - The order is recorded on approval. A vacant SHO post means the disposal waits.
- **Permissions are data:** `db/privileges.json`, generated from a database migrated from
  nothing, tested against one, and re-applied on every `tasks.py start`.

## Consequences

**The owner role is a superuser.** It can switch the trigger off and clear the recorded rows,
so a determined DBA is still stopped only by an outside witness (E4's fourth weakness, still
open). An administrator can no longer demonstrate a disposal alone through two practice
accounts, because both seats would be the same human.
