# Plan: an outside witness for the audit chain (RFC 3161 time-stamps)

Status: **proposed, awaiting the builder's approval** (CLAUDE.md: plan mode for anything touching
the ledger). SECURITY-CHECKLIST item 5; E4's fourth weakness.

## Why

The audit chain is hash-linked and its head is signed at checkpoints, but the key and the database
sit with the same administrator. Whoever holds both can rewrite history and re-sign it, and every
check passes (experiment E4, last row). Only something outside their control can stop that: an
independent time-stamping authority (TSA) that signs "this digest existed at this time", under the
Internet standard RFC 3161.

## What it does

- After the worker signs a checkpoint (`worker/main.py`, `infra/checkpoints.write_checkpoint`), a
  **separate, retryable step** sends a time-stamp request to the configured TSA. The request holds
  the **SHA-256 of the checkpoint payload and nothing else**: no name, no case, no content
  (invariant 4). The token that comes back is stored in a new append-only table
  `checkpoint_timestamp` (seq, tsa_url, token DER, gen_time, imprint), with no UPDATE or DELETE for
  the application's role. It goes in `db/privileges.json` too.
- **Off by default.** It runs only when `ORDIN_TSA_URL` is set. Ordin otherwise makes no outside
  calls (invariant 11). An outage never blocks a checkpoint: the step retries, and a checkpoint
  waiting for its stamp is shown as waiting, never as failed.
- **Checking** (`python tasks.py verify-audit` and the System health page): each stamped checkpoint's
  token must
  1. carry the checkpoint's own digest,
  2. be signed by the TSA's certificate, and
  3. be dated within minutes of the checkpoint.

  The check uses **`openssl ts -verify`**, an established tool that both the images and this PC
  already have (CLAUDE.md: no custom cryptography). Message formats come from `pyasn1-modules`,
  already locked. **No new library.**
- **What it proves:** a rewritten history needs re-signed checkpoints, and those cannot carry the
  TSA's old dates. A rewrite after a checkpoint was stamped is detected by anyone who holds the
  token, even the administrator's own auditor.
- **Its limit:** rows after the last stamped checkpoint are still unwitnessed until the next stamp.
  Truncating the whole tail and the stamp table together still needs someone to remember the stamps.
  Publishing the newest token outside the server (to the court or the laboratory) closes that later.

## Which TSA

The address is a setting, not code. For tests: a TSA made on the spot with `openssl ts` and a
throwaway certificate, so no test ever calls the internet. For use: a TSA the department trusts.
Public ones exist (for example DigiCert's or Sectigo's free time-stamp services), and a licensed
Indian certifying authority may be preferred. **Which one is the department's choice**, and the
screen names whichever is configured.

## Files

- `infra/timestamps.py`: `TimestampProvider` interface, `Rfc3161Witness` (maturity `mvp`;
  production adapter: the department's chosen TSA, possibly with a hardware-backed client).
- Migration `0039_checkpoint_timestamp`.
- `worker/main.py`: the step after a checkpoint.
- `infra/checkpoints.py`: verification.
- `api/health.py` and the System health page: the witness line, in three languages.
- `docs/adr/0061`, `docs/SECURITY-CHECKLIST.md` (item 5: PARTLY), `docs/THREAT-MODEL.md` (AR-4, PRV-06).

## Tests (written first)

A local test TSA:
- a stamp is stored for a new checkpoint;
- it verifies;
- a rewritten and re-signed checkpoint fails against its stamp;
- a tampered token fails;
- the setting off means no request at all (the network is never touched);
- a TSA outage leaves the checkpoint valid and the step retried;
- the application's role cannot change or delete a stamp.

A Sentinel scenario, `WITNESS-01`.
