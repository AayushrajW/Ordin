# 0034 — Administrators are denied in the read policy, not by assumption

**Status:** accepted · 2026-12-10

## Context

ADR 0025 says an administrator places people and reads no evidence. `ordin.case_read`
v2 enforced that only indirectly: it has no administrative rule, and an administrator
was expected never to be designated. Both admin routes refuse self-designation, but
the officer route `POST /cases` designates whoever creates the case. An administrator
could register a case, be designated on it in the same statement, and read every
document filed into it. Found while adding officer case creation to the interface.

## Decision

`case_read` v3 adds `administrative-post` as its first deny rule, using the existing
`post_is_administrative` predicate (implemented on both the evaluator and the SQL side).
v2 stays on disk unchanged, because decisions already recorded cite it.

## Consequences

The rule now holds whatever route writes a designation. Case creation already asks the
policy whether its creator could read the result, so an administrator's attempt is
refused with `would_not_be_readable` and nothing is written. Admin designation of an
administrator is refused by the policy check added in `_designate` as well.
