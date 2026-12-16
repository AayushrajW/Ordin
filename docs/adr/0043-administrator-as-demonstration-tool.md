# 0043 — The administrator as a demonstration tool: ranks by post, explore pages, view as

**Status:** accepted · 2026-12-17 (builder: allowed ranks per post; everything plus
"view as"; the production administrator is designed later)

## Context

During development the builder shows people what Ordin does through the administrator.
Explore mode (ADR 0037) already opened every case; ranks were generic and limited to three
posts, and the lab, court, Malkhana and audit pages showed only the administrator's own
(empty) slice.

## Decision

- **Ranks follow the post** (`policies/capabilities.v7`, migration 0028): each police post
  lists the ranks it may carry and a default, in Mumbai Commissionerate names
  (illustrative). `post.rank_code` names the rank; `post.rank` stays the level the rules
  compare (API is level 4, below Inspector). The administrator ranks officers on
  `/admin/people`; a change that would break an IT Act case is refused.
- **Explore mode reads everything** on the post-scoped pages: any station's register,
  every laboratory's items, every court's bundles, every area's logs. Reads only.
- **View as** (explore mode only): the session carries a signed `as` claim, and the
  administrator sees exactly that person's screens. Read-only (403 on any write but
  "stop"). `infra/acting.acting_viewer` makes every audit and decision row written
  meanwhile name the administrator; start and stop are audit rows. Outside explore mode,
  or for anyone but an administrator, the claim fails the session (401).

## Consequences

None of this exists in a deployment: the production guard refuses explore mode. The
production administrator model is designed as a separate step.
