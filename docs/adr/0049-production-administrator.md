# 0049 — The production administrator: scope, no self-administration, orders, two people

**Status:** accepted · 2026-12-18 (docs/PLAN-PRODUCTION-ADMIN.md, decisions 1-5)

## Context

ADR 0043 built the administrator as a demonstration tool: one administrative post could
place, rank, suspend, reset, designate, grant and dispose everywhere, alone, with nothing
tying an act to the order behind it. One compromised account owned the system.

## Decision

- **Scope follows the post.** An administrative post's `jurisdiction_scope` is its
  jurisdiction and everything beneath it. Every `/admin` list filters by it inside the
  query (invariant 1); explore mode lists everything. Every act is decided by
  `policies/admin.v2.yaml` against an `AdminTarget` (the account touched, every
  jurisdiction touched, ids only): `out-of-scope` denies; a missing target denies.
- **No self-administration**: rule `self-administration` (`target_is_self`), not a route
  conditional. Refusals answer 403 `self_administration` / `out_of_scope`, and every act's
  decision is persisted with the policy id (`resource_type = administration`).
- **Every act cites its order**: placement, rank, designation, undesignation, grant,
  revocation and disposal need `order_reference` (3-80 chars, trimmed; 400
  `order_reference_required`), written to the append-only `administrative_order` in the
  act's transaction. Free text, not validated against any register: none exists here.
- **Two people** for placing anyone on an administrative post and for disposal: the route
  answers 202 with a proposal; a different administrator in scope approves (rule
  `second-person`, and a check constraint `decided_by <> proposed_by`); proposals expire
  after 7 days and can be withdrawn by the proposer. Payloads hold ids and codes only.
- Migration 0030 moves every administrative post to the root of its jurisdiction tree;
  the structure gains a `Mumbai Commissionerate` root and `admin.py` keeps the bootstrap
  administrator there, so today's administrator keeps today's reach.

## Consequences

Approving needs an administrator who already exists, so a deployment's first two come from
`python tasks.py admin` (once per address; each is placed on the bootstrap post) - whoever
runs it already has the shell and the database. Suspend, restore, password and
second-factor resets stay one-person for an ordinary account, scoped and never on oneself.
The web screens need the order field and a proposals panel.

**Amended 2026-12-19 (adversarial review; `policies/admin.v3`, migration 0031).** Every
administrative post sits at the root, so "scoped" separated no administrator from another:
one could reset another's password, sign in as them and approve its own proposals. Any act
on an administrator's account - temporary password, second factor, suspend, restore, and
placement onto *or off* an administrative post - is now a proposal (kind `admin_account` or
`admin_placement`) on an order, approved by a third party (never the proposer, never the
account it is about; rule `administrator-account-alone`). With only two administrators,
recovering one of them is `python tasks.py admin` at the shell. Withdrawal is decided by the
policy too (`withdrawal-by-proposer`, scope re-checked). Account ids are canonicalised once
per route and an unknown account is nowhere, not in every scope. The administrator's
disposal is its own capability, `document.dispose.by_order` (capabilities v9), which explore
mode does not widen into the case route's `document.dispose`.
