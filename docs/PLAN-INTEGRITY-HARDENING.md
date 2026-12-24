# Plan: close the three integrity weaknesses found by experiment E4

## Context

The project report's tamper study (E4, Table 4.4) found four weaknesses. The fourth, an insider who
holds both the database and the key, needs an outside witness and is not part of this plan. The
other three are still present at `e84132c`:

1. **Editing a version's digest reads UNAVAILABLE, not MISMATCH.** The app's database role may
   UPDATE (and DELETE) any column of `document_version`, and `_verify_working_copy` checks
   "bytes missing" before "record disagrees with anchor".
2. **Deleting the newest anchors reads PENDING.** Nothing on the version says it was anchored.
3. **One person can destroy a document.** The records officer's `POST /versions/{id}/dispose`
   needs only a basis. **Decided (builder, 2026-12-24): the SHO of the case's own station approves.**

**Outcome:** rows 1 and 2 read **MISMATCH**, and no disposal happens without an order reference
and a second named person. An adversarial review (three reviewers, against the code) changed this
plan. Their findings are folded in below.

**Stated honestly (in ADR 0060 and the report):** the owner role is the Postgres superuser. It can
switch the triggers off, so these fixes stop the application's role and a careless DBA, not a
determined one. Only an outside witness stops a determined DBA, and that is still open.

## Fix 1: a digest edit is a mismatch, and the app's role cannot make one

- `domain/integrity.py`: compare the record with its anchor **before** asking whether the bytes are
  readable, in `_verify_working_copy` **and in the disposed branch**. A disposed version whose
  record disagrees with its anchor is MISMATCH, not lawfully disposed.
- Migration `0037_integrity_hardening` (idempotent: `CREATE OR REPLACE FUNCTION`, `DROP TRIGGER IF
  EXISTS`, so restoring an older backup and migrating again works):
  - `REVOKE UPDATE, DELETE, TRUNCATE ON document_version FROM ordin_app` at table level (a
    column-level revoke does nothing against the table grant), then `GRANT UPDATE (lifecycle_state,
    working_copy, not_read_reason, access_class, anchored_seq, original_anchored_seq, sha256,
    sha3_512)`. The pattern is from migration 0024.
  - A `BEFORE UPDATE` trigger. `working_copy` may only go `pending → ready` or `pending → none`.
    Digests may change only on `pending → ready`, only while `sha256 = vault_sha256` and
    `anchored_seq IS NULL`, and only while no anchor row exists. That is exactly the worker's one
    rewrite, `infra/pipeline.py:742`. The trigger refuses every other change to a digest,
    `document_id`, `version_no` or `derived_from_version_id`.

## Fix 2: a version remembers its anchors, and a missing or replaced one is a mismatch

- Same migration: `anchored_seq` and `original_anchored_seq` on `document_version`, filled in from
  `anchor_record` **before** the trigger is created. The trigger accepts a value only if an anchor row
  with that seq, version, action and digest exists. It is set once and never changed; writing the
  same value again is a no-op, so idempotent anchoring still works.
- `infra/anchor.py` `LocalAnchorStore.anchor` writes the seq to the version **itself**, in the same
  transaction. That covers the pipeline and the redaction service, which anchors derivatives outside
  the pipeline.
- `domain/integrity.py`: `AnchorFacts.seq`. A seq recorded with no anchor is **MISMATCH**
  ("the anchor at row n is missing"), and so is an anchor whose seq differs ("replaced"). This
  applies to the working copy, the original and disposed versions. In `verify_original` the check
  comes before "file could not be read". `infra/verification.py` `version_record` reads the new
  columns and the anchors' seqs.

## Fix 3: the SHO of the case's station approves every records-officer disposal

- `POST /versions/{id}/dispose` (records officer) **proposes** (202). It needs `basis` and
  `order_reference` (3-80 characters, `clean_reference`). New table `disposal_proposal` (modelled on
  `administrative_proposal`):
  - a CHECK that the decider is not the proposer, checked on the **acting human** (the admin's id
    under view-as or explore), not only on the account used;
  - a unique pending proposal per version;
  - the case's jurisdiction recorded on it;
  - expiry after 7 days, applied when the proposal is next touched and when it is read, as the
    admin route does.
- `POST /disposals/{id}/approve` and `/decline` (SHO), and `/withdraw` (proposer). Approval locks the
  version row and asks again:
  - the case is still at the recorded station;
  - the proposer still holds the records post there;
  - no administrator proposal for the version is pending.

  Then it calls `record_order` and `record_disposal` in one transaction. **The order is recorded only
  on approval**, as `api/admin.py:1917` does.
- `record_disposal` takes `disposed_by` (the proposer) and `approved_by` (the SHO) explicitly.
  `disposition.approved_by` gets a CHECK that it differs from `disposed_by`. The approval gets its own
  audit row. The admin route fills `approved_by` with its second administrator. Either route
  disposing a version closes the other's pending proposals.
- **Who may approve is policy data:** `policies/disposal.v1.yaml`. It allows only `post_reads_station
  AND same_organization AND same_jurisdiction`, so an SHO who only *assists* on the case cannot
  approve. Capability `document.dispose.approve` (capabilities v11) goes to the SHO. Explore mode
  withholds it (`EXPLORE_WITHHELD`), and so does view-as.
- A vacant SHO post: the disposal waits. No fallback, written in the ADR.
- Notices: `ck_notice_kind` gains `disposal_proposed`, addressed to the SHO **post**, so it survives
  a transfer.
- Screens: the dispose form becomes "propose", with the order field (`web/app/actions/govern/route.ts`
  handles 202). The SHO sees pending disposals on the case page and in Alerts, with Approve and
  Decline. All in three languages.

## Files

`domain/integrity.py`, `infra/verification.py`, `infra/anchor.py`, `api/documents.py`, new
`api/disposals.py`, `domain/capabilities.py`, `alembic/versions/0037_integrity_hardening.py`,
`policies/disposal.v1.yaml`, `policies/capabilities.v11.yaml`, `web/app/actions/govern/route.ts`,
the document and case pages, `docs/adr/0060-integrity-hardening.md`, `docs/THREAT-MODEL.md`
(AR-15, PRV-06/07, OPS-04), `showcase.py`.

**Callers that change:** about 18 tests that dispose in one step (`test_export_and_disposal.py`,
`test_resumable_uploads.py`, `test_identity_and_diary.py`, `test_production_admin.py`) move to a
shared propose-and-approve helper. Sentinel `DISPOSE-01` does the same. Two owner-role tests that
clear `vault_sha256` switch the trigger off for their session and clear `original_anchored_seq` too.

## Tests (written first)

- **Domain:** record ≠ anchor → MISMATCH with bytes missing, and when disposed; seq recorded but no
  anchor → MISMATCH; anchor replaced (different seq) → MISMATCH; the original's missing anchor
  comes before "unreadable".
- **Database, as the app role:** cannot change a digest (with the trigger off, to test the grant);
  cannot DELETE a version; cannot move `working_copy` back to `pending`; cannot stamp a seq with no
  anchor. The worker's real large-PDF path still works through `app_dsn`. The backfill fills every
  anchored version, and a restored pre-0037 dump migrates again.
- **Replay of E4 rows 5 and 8**: edit the row digest → MISMATCH; delete the newest anchor(s) →
  MISMATCH from `/integrity` and `/original`; the same for a redacted derivative.
- **Disposal:**
  - the records officer alone disposes nothing;
  - the proposer cannot approve, nor can the same human through view-as or explore;
  - an assisting SHO or an SHO of another station cannot approve;
  - after the case moves, the proposal lapses;
  - an approval disposes exactly once, records both people and records the order;
  - withdrawal, decline and expiry all work;
  - with no order reference, the request is refused with 400.
- **Sentinel:** `INTEG-ROW-01`, `INTEG-TRUNC-01`, `DISPOSE-2P-01`.

## Verification

Targeted tests, then the full suite and Sentinel once. Back up, migrate the live database,
`tasks.py start`. Check that every existing version still reads VERIFIED after the backfill. In the
browser, a records officer proposes and the SHO approves, in three languages. The report's E4
table gets a footnote saying which rows are now fixed, in which commit, and the superuser limit.
