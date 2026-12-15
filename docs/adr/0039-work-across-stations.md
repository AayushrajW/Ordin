# 0039 — Work across stations: transfer by acceptance, assistance, read-only sharing

**Status:** accepted · 2026-12-16 (builder: "SHO sends, other SHO accepts"; "assist or read")

## Context

Cases were bound to one station with no way to move them, and nobody outside a station
could be brought in except by an administrator's grant. The builder also asked for Mumbai
in place of the fictional Vranaspur.

## Decision

- **Transfer** (`case_transfer`, migration 0024): the SHO of the case's station asks another
  station, with a reason; the case moves only when that station's SHO accepts. One request
  at a time; either side can stop it. On acceptance the old station's designations end.
- **Assist** (`case_assignment.scope = 'assist'`): the SHO or investigating officer brings an
  officer of another station in to work the case, with a purpose, for at most 90 days.
  `case_read` v5 adds `assisting-officer`; it never crosses an organization.
- **Read** (an `access_grant` issued by an officer): redacted copies, at most 30 days, to
  anyone in the same police organization, supervisors included.
- Who may do each is `case.transfer`, `case.assist`, `case.share` in `capabilities.v3`.
  Each grant of access is checked against `case_read` inside the transaction and rolled
  back if it would not open the case by the rule meant for it.
- `config/structure.yaml` names Mumbai stations; `previously:` renamed the old rows in place.

## Consequences

Prosecution, courts and laboratories are still reached only by an administrator's grant.
The grouping of Mumbai stations into divisions, zones and regions is illustrative, not the
official map, and supervisors are told on that basis until it is replaced.
