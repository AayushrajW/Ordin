# 0037 — Access follows the posting; levels sit on the document; the administrator may explore

**Status:** accepted · 2026-12-14 (builder's role specification; supervisory rules confirmed)

## Context

CLAUDE.md said designation alone opens a case. The builder's specification gives a station
house officer the whole station, an SDPO or SP read access beneath their office, and a DIG
counts only; ties permissions to the posting rather than the person; and puts levels L0-L3
on documents. They also asked, "for now", for one account that can see the whole product.

## Decision

- `post.kind` says what a post does; `policies/capabilities.v1.yaml` says what each kind
  may do and the highest level it reads. Routes ask that policy, and log the answer.
- `case_read` v4 adds `station-post` and `supervisory-post`. Each allow rule states its
  `disclosure`, so the rule that opened a case decides originals or redacted copies.
- A designation or grant records the post it was made to and stops applying when its holder
  leaves it. Placing the post's sole new holder passes its designations on; grants end.
- `document.level` is a floor per class and case (`policies/classification.v1.yaml`),
  filtered inside every list, count, search, export, review and activity query.
- Only a records officer's post disposes. Everyone else files a new version.
- `ORDIN_ADMIN_EXPLORE=true` gives the administrator every capability, on a development
  machine. Default off; the production guard refuses to start with it on.

## Consequences

Exploring contradicts ADR 0025/0034 and the builder's own "unit admin cannot read case
content". It is temporary, marked on screen, and recorded under the administrator's name.
A case diary's original never reaches a grantee; a redacted copy somebody made of it can.
L3 stays shut to supervisors until P4 adds masking with a written reason. The statutory
sources behind L2 and L3 were supplied by the builder and are unverified.
