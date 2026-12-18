# The production administrator model

**State:** approved 2026-12-18 (builder: "do everything on your own … decide what'll be
better in reality"). In progress.

## Context

The administrator was built as a demonstration tool (ADR 0043): one administrative post
may place, rank, suspend and restore any account, reset any password or second factor,
designate officers, issue grants and dispose of document versions — everywhere, alone,
with nothing tying an act to the written order behind it. Explore mode ("see
everything", "view as") is development-only and already refused in production. This
plan is what a real deployment needs. One compromised administrator account must not
be able to own the system.

## Decisions

1. **Scope follows the post.** An administrative post administers the accounts, posts,
   cases and grants **at or beneath its own jurisdiction** (`Subject.jurisdiction_scope`).
   - A commissionerate-level post covers everything; a zone-level post covers its zone.
   - Lists (users, posts, cases, officers, access) filter by scope **inside the query**
     (invariant 1).
   - Actions are decided by the admin policy (`policies/admin.v2.yaml`): a new predicate
     `target_within_admin_scope` and a deny rule when it fails.
   - Migration 0030 moves existing administrative posts to the root of their jurisdiction
     tree, so today's administrators keep today's reach.
2. **No self-administration.** No administrator places, ranks, suspends, restores, resets
   (password or second factor), designates or grants to **their own account**. This is
   a policy deny rule `self-administration` (predicate `target_is_self`), not a
   conditional in a route.
3. **Every administrative act cites its order.** Placement, rank change, designation,
   grant, revocation and disposal each require an `order_reference`, the office order
   that authorises it (e.g. "CP/Estt/1234/2026").
   - Free text, 3-80 characters, not validated against any real numbering scheme, which
     this build does not know.
   - Stored in a new append-only table `administrative_order` (kind, reference,
     object_type, object_id, issued_by, at). The app role may only INSERT it.
   - The audit chain is unchanged (invariant 4): its fixed fields name the act, and the
     order lives beside it.
   - Shown on the Administration screens.
4. **Two people for the two most dangerous acts:**
   - placing anyone on an **administrative post**;
   - **disposing** of a document version.

   One administrator proposes (with the order reference) and a *different* one, in
   scope, approves; the act runs on approval. Proposals expire after 7 days and can be
   withdrawn. Table `administrative_proposal`. This answers AR-15 for these two acts.
5. **Explore mode** keeps working for demonstrations, as before, and stays refused in
   production. Scope and two-person rules apply in explore mode too, except where
   explore mode by definition sees everything (lists).

## Not in this plan

- Splitting the administrator into separate kinds (accounts vs postings vs records).
  The capability machinery allows it later without code; one kind is kept until a
  department names its establishment.
- Validating order numbers against a real register: no such source exists here.

## Files

- New:
  - `policies/admin.v2.yaml`
  - `alembic/versions/0030_production_admin.py`
  - `infra/admin_orders.py`
  - `tests/test_production_admin.py`
  - `sentinel/scenarios_admin_scope.py`
  - `docs/adr/0049-production-administrator.md`
- Changed:
  - `domain/predicates.py`, `domain/policy.py` (target facts)
  - `api/deps.py` (`require_admin` takes the target)
  - `api/admin.py` (scope in queries, order reference, proposals)
  - the web Administration pages and forms (order reference field, proposals panel)

## Verification

1. Tests first:
   - scope (in and out, lists and actions);
   - self-administration refused;
   - order reference required and recorded;
   - two-person flow (a proposer cannot approve; expiry; out-of-scope approver refused);
   - migration keeps today's administrators' reach.
2. The full suite and Sentinel (a new ADMIN-SCOPE scenario).
3. An adversarial review workflow over the authz diff; every confirmed finding is fixed
   with a test.
4. Browser: two administrators — propose, approve — on desktop.
5. Back up the database, deploy, commit and push.
