# 0035 — Authenticity review by a named person; Ed25519 and a second digest

**Status:** accepted · 2026-12-12 (builder's choices recorded in docs/slices/12)

## Context

Ordin checked that bytes had not changed since filing, and a person confirmed each
machine-read *field*, but nobody attested that a *document* was what it claimed to be.
Separately, the signature was an HMAC under the session secret (whoever can verify can
forge) and only SHA-256 was recorded.

## Decision

- **Review.** `document_review` (append-only) records accepted / doubtful / rejected
  against a fixed checklist, with a reason unless accepted. Who may review is
  `policies/review.v1.yaml`: an officer designated on the case, or a *reviewer post* in
  the case's organization and jurisdiction. Nobody reviews what they uploaded. A
  reviewer post reaches documents only through `/reviews` - `case_read` does not admit
  it, so it gains no upload, field, export or stage power. Unreviewed documents warn in
  the Case stage panel and never block.
- **Integrity.** SHA3-512 beside the anchored SHA-256; `LocalEd25519Signer` for new
  signatures with a published public key; the worker signs audit-chain checkpoints.

## Consequences

A reviewer post is the one route by which a post, rather than a designation, reaches
case documents. It is bounded to its own station, to originals of active versions, and
to the review endpoints, and every view is watermarked and audited. A review is an
attributed human judgement, never a certification. The Ed25519 key is a server key,
not an officer's DSC; per-officer hardware keys remain the production adapter.
