# 0041 — Routes out of the police: prosecutor, laboratory, court

**Status:** accepted · 2026-12-16 (builder: automatic grant; originals with L3 masked;
lab items and report; frozen court bundle)

## Context

Prosecution, forensic laboratories and courts are separate organizations. Until now they
reached a case only through an administrator's grant, giving redacted copies. CLAUDE.md
requires cross-organization access to be an explicit, purpose-limited, expiring grant,
never a role.

## Decision

- **Prosecutor.** Moving a case to Chargesheet filed issues a grant of kind `prosecution`
  (migration 0026) to each held prosecutor post at the case's station or above it, in the
  same transaction, issued by the officer who moved the case. `case_read` v6 adds
  `prosecution-grant` with originals; the post's level ceiling (L2) and L3 masking still
  apply, and the prosecutor unmasks with a reason like an officer. Closing the case
  revokes the grant; a new holder of the post inherits it (`_hand_over`).
- **Laboratory.** No `case_read` rule. The Malkhana sends an item to a post chosen from a
  list (`custody_movement.to_post_id`); the laboratory sees items sent to it (`/lab`),
  acknowledges receipt (`lab_received`) and files its report into the case as a
  `forensic_report` through the one intake path, with nothing returned to open.
- **Court.** No `case_read` rule either. The SHO, investigating officer or prosecutor sends
  a frozen bundle of versions they can read in the original to a court post over the
  station. The court reads exactly those (`/court`); L3 and over-level versions are listed
  and withheld. A withdrawn bundle stays withdrawn.

The plan had the court read through a new disclosure class in `case_read`. Ten code
paths branch on disclosure; a separate item- and bundle-scoped route set was chosen
instead, so a missed branch cannot leak a case to a court.

## Consequences

The prosecution grant lasts 5 years as a backstop to closing. Statutory stages use the
app's own names; no section numbers are cited.
