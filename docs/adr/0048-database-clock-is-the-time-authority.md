# 0048 — The database clock is the audit chain's time authority

**Status:** accepted · 2026-12-18 (STATUS open question 1; builder: "decide what'll be
better in reality")

## Context

Audit rows took their `utc_ts` from whichever process appended them — the api, the
worker, a script — or from a time the caller passed in. With more than one process
(two workers are supported), clock skew could stamp a later row of the hash chain with
an earlier time. The chain would then prove one order and its timestamps claim another
(threat EVD-05: a hash chain proves order, never time).

## Decision

- `infra/audit_log.append_audit` reads the time from Postgres with `clock_timestamp()`
  **after** taking the chain's advisory lock. Chain order and time order then come from
  one place, in one transaction.
- Callers can no longer pass a time: the `at` parameter is gone.
- A row is never stamped before its predecessor. If the database host's clock steps
  back, the row takes the head's time and a warning is logged (no content).

## Consequences

- One clock to keep right: the database host's, which should run NTP. It is still a
  clock, not a trusted timestamp. An RFC 3161 time-stamping authority on the signed
  checkpoints remains the production path (`docs/THREAT-MODEL.md`).
- Field times such as `verified_at` still come from the api and may differ from their
  audit row by milliseconds; the audit row is the record of when.
- Tests: `tests/test_audit_time_authority.py`.
