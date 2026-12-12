# Slice 12 — Stronger integrity, and human authenticity review

**Status: built 2026-12-12** — A1-A3 and B1-B5 landed with their tests; ADR 0035.
One deviation from the plan: B2 did not add a case_read v4. A reviewer post reaches
documents only through the review endpoints, so it gained no case read at all.

Approved by the builder on 2026-12-12: all three integrity upgrades; review by another
officer on the case *or* a dedicated reviewer post; unreviewed documents warn but do
not block a case's stage moves.

## A. Integrity beyond a single SHA-256

SHA-256 has no practical attack and stays the anchored digest - invariant 4 fixes the
anchor row's shape, and it is not widened. What is weak is not the hash but what binds
it: an HMAC anyone who can verify can also forge, and a chain only this database holds.

| Step | What | Acceptance test |
|---|---|---|
| A1 | `document_version.sha3_512` - a second, independent digest of the stored bytes, computed at ingest; integrity checks both | a version whose bytes match SHA-256 but not SHA3-512 reports MISMATCH |
| A2 | `LocalEd25519Signer` (maturity `mvp`, production adapter: a PKCS#11 token per officer) replaces the HMAC for new signatures; binds case, document, version, both digests, actor, time; `GET /signing/public-key` lets anyone verify offline. Old HMAC signatures stay verifiable by algorithm | a signature verifies with the public key alone; altering any bound field fails |
| A3 | Signed audit checkpoints: the worker signs the chain head (`seq`, `row_hash`) with Ed25519 into an append-only `audit_checkpoint` table | rewriting an audit row before a checkpoint is detected even if the chain is recomputed |

Honesty: a local Ed25519 key is still a server key, not a person's DSC or Aadhaar eSign.
It makes forgery need the private key rather than any verifier's secret; it does not
make the signature an officer's.

## B. Human authenticity review

A person attests that a *document* is what it claims to be - not just that its fields
were read correctly. Recorded as "reviewed by a named officer", never "certified".

| Step | What | Acceptance test |
|---|---|---|
| B1 | `document_review` (append-only): version, reviewer, decision `accepted / doubtful / rejected`, checklist, reason, time. Latest decision is the state; history is kept | the app role cannot UPDATE or DELETE a review |
| B2 | Who may review is policy (`policies/review.v1.yaml`): a designated officer on the case, or a `reviewer` post in the case's organization and jurisdiction - never the uploader (four-eyes). `case_read` v4 lets a reviewer post read originals in its own station | uploader refused; grantee refused; reviewer post in another station refused |
| B3 | `GET /reviews/queue` (predicate inside the query), `POST /versions/{id}/review`, `GET /versions/{id}/reviews` | the queue never lists a document the caller may not review |
| B4 | A separate **Review** screen: queue with ages, doubtful items, my recent decisions; a review workbench with the page, integrity, checklist and decision | browser walkthrough |
| B5 | Case stage panel and checklist warn about unreviewed, doubtful or rejected documents; nothing blocks | a filed move still succeeds with a warning |
