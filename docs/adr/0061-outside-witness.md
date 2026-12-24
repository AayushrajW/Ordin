# 0061 - An outside witness for the audit chain: RFC 3161 time-stamps

**Status:** accepted · 2026-12-25 (`docs/PLAN-OUTSIDE-TIMESTAMPS.md`, approved by the builder)

## Context

Checkpoints sign the audit chain's head with a key on the server. Whoever holds the server and the
key can rewrite history and sign it again, and every check passes (E4, last row; AR-4).

## Decision

- After a checkpoint, the worker sends the **SHA-256 of its canonical payload** to a time-stamping
  authority (`ORDIN_TSA_URL`). Nothing else leaves the server (invariant 4). The signed token is
  kept in `checkpoint_timestamp`, which is append-only for the application's role.
- **Off by default:** no address means no call (invariant 11). An outage leaves checkpoints
  waiting and valid, and the next tick retries.
- **Checking:** a stamp must name its checkpoint's digest. Its signature is checked by
  `openssl ts -verify` against `ORDIN_TSA_CA_FILE` (no custom cryptography); without that file, the
  screen says the signature was not checked. Results go to `tasks.py verify-audit` and the auditor's
  Access logs page.
- **No new library:** `pyasn1-modules` (already locked) for the message formats, OpenSSL (already in
  the images) for the signature. Tests and Sentinel make a local authority with `openssl ts`, and
  never call the internet.

## Consequences

A history rewritten after a checkpoint was stamped is detected by anyone who keeps the stamps.
Rows after the newest stamp are unwitnessed until the next one. Deleting the stamps along with the
history still needs someone outside to have kept a copy, so the newest token should also go to the
court or the laboratory later. **Which authority to use is the department's choice.**
