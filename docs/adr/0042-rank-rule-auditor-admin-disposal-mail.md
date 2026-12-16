# 0042 — IT Act rank rule, the auditor, administrator disposal, optional e-mail

**Status:** accepted · 2026-12-17 (builder: s.78 confirmed; auditor's own area;
administrator may dispose; keep e-mail open)

## Context

The last phase of slice 14. Four rules the builder specified for real deployment.

## Decision

- **IT Act rank rule** (`policies/offence_rules.v1.yaml`, source cited there: IT Act 2000
  s.78 as amended 2008). An IT Act case is never investigated by a post below Inspector;
  an unrecorded rank is refused. Checked wherever someone becomes an investigator: a
  designation (SHO, administrator, registration), assistance, a post passing to a new
  holder. Tagging a case IT Act is refused while someone below the rank is on it. An
  officer below the rank cannot register one (it would make them its investigator); the
  writer or SHO does.
- **Auditor** (`audit.read`, capabilities v6): `/audit` returns audit-chain rows and policy
  decisions for cases at or beneath its jurisdiction - actor, action, time, case number,
  rule - scoped in the query, with the checkpoint state. Never an object id, a purpose, a
  reason or content. No case route.
- **Administrator disposal**: `unit_admin` holds `document.dispose`, used only through
  `/admin/versions/{id}/dispose`, which lists versions by class, number, level and date and
  never by title. The checks are the records officer's (`record_disposal`, shared).
- **E-mail**: off unless `ORDIN_SMTP_HOST` is set. The worker mails each new notice to its
  post's holders through `smtplib` (no dependency), stamping `notice.emailed_at`
  (migration 0027). The message says nothing of the case.

## Consequences

The no-outside-calls invariant holds by default; an operator who sets a mail server
accepts that a "you have an alert" message leaves the machine. The rank of a post must be
recorded for IT Act work, which the Administration screen's role form already allows.
