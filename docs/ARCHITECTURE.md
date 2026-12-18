# How Ordin works

Three pictures: what happens to a piece of evidence, what runs where, and how one
access decision is made. Every box names the file that does the work.

---

## 1. The life of a document

The case record is the product; a document matters as evidence that a step in a case
legitimately happened. This is the path every upload takes.

```mermaid
flowchart TD
    A["Officer uploads a PDF or photo<br/><i>web/app/actions/upload</i>"] --> B
    B["Intake: type by content, refuse encrypted or oversized,<br/>strip active content, rebuild<br/><i>infra/intake.py</i>"] --> C
    C["SHA-256 and SHA3-512 recorded, bytes encrypted at rest,<br/>version row + audit row<br/><i>infra/pipeline.py, infra/crypto.py</i>"] --> Q
    Q[("Job queue in Postgres<br/>FOR UPDATE SKIP LOCKED")] --> D

    subgraph W["Worker - each stage idempotent, retried, never repeated"]
        D["OCR - Tesseract eng+hin+mar<br/><i>infra/textsource.py</i>"] --> E
        E["Extract - labelled patterns propose<br/>DRAFT fields with source spans<br/><i>domain/extraction.py</i>"] --> F
        F["Sign - Ed25519 over case, document, version,<br/>SHA-256 + SHA3-512, actor, time<br/><i>infra/signing.py</i>"] --> G
        G["Anchor - digest appended to<br/>LocalAnchorStore hash chain;<br/>chain head signed at checkpoints"]
    end

    E --> H["Officer reviews each field on the page:<br/>Confirm, Edit or Reject<br/><i>web/app/documents</i>"]
    G --> AR["Authenticity review by a named person<br/>(another officer on the case, or an Evidence Examiner;<br/>never the uploader): accepted / doubtful / rejected<br/><i>api/reviews.py, policies/review.v1.yaml</i>"]
    H --> I["Field becomes VERIFIED,<br/>attributed to a named person"]

    G --> V{"Integrity check<br/><i>domain/integrity.py</i>"}
    V --> V1["VERIFIED"]
    V --> V2["MISMATCH - altered"]
    V --> V3["PENDING - not yet anchored"]
    V --> V4["DISPOSED_ANCHOR_ONLY"]
    V --> V5["UNAVAILABLE"]

    I --> S["Case moves to its next stage<br/>only when the filing checklist allows<br/><i>api/cases.py, policies/completeness.v1.yaml</i>"]

    G --> R["Redaction - regions burned into the raster,<br/>text layer removed, new derivative version<br/><i>infra/redact.py</i>"]
    R --> P["A grantee (e.g. prosecutor) receives<br/>only the redacted derivative"]
```

**What the diagram is careful about.** Machine output is always a draft: no stage of
the worker can write `verified` (invariant 9). Integrity is one of five states, never a
yes/no (invariant 5). Signing and anchoring are local stand-ins that say so
(`SimulatedESignProvider`, `LocalAnchorStore`); the anchor store is a hash chain in this
system's own database, not a blockchain.

---

## 2. What runs where

Four containers on one laptop, offline. No Redis: the queue is a Postgres table.

```mermaid
flowchart LR
    U(["Browser"]) -->|"HTTPS / localhost:3001"| WEB

    subgraph C["docker compose"]
        WEB["web<br/>Next.js, TypeScript, Tailwind<br/>server-rendered pages"]
        API["api<br/>FastAPI, Python 3.11<br/>authorization in every query"]
        WRK["worker<br/>Tesseract OCR, PyMuPDF<br/>pipeline stages"]
        DB[("postgres 16<br/>cases, documents, fields,<br/>audit chain, anchors, job queue")]
        BLOB[("blob volume<br/>encrypted document bytes")]
    end

    WEB -->|"session cookie"| API
    API --> DB
    API --> BLOB
    WRK --> DB
    WRK --> BLOB
```

Only the web tier is published, and only to loopback. The api re-resolves who you are
from the database on every request; nothing the browser sends is trusted as identity.

---

## 3. How one access decision is made

```mermaid
flowchart TD
    R["Request for a case or document"] --> S["Resolve the subject from the database:<br/>post, organization, jurisdiction, clearance<br/><i>infra/authz.py</i>"]
    S --> P["Evaluate the versioned policy file<br/><i>policies/case_read.v2.yaml</i>"]
    P --> D1{"Active? Clearance current?"}
    D1 -->|no| DENY["Deny - 404, identical to<br/>a case that does not exist"]
    D1 -->|yes| D2{"Sealed case without clearance<br/>or declared break-glass?"}
    D2 -->|yes| DENY
    D2 -->|no| D3{"Designated, same organization<br/>and jurisdiction?"}
    D3 -->|yes| ORIG["Allow: originals"]
    D3 -->|no| D4{"Live grant, not self-issued?"}
    D4 -->|yes| RED["Allow: redacted derivatives only"]
    D4 -->|no| DENY
    ORIG --> LOG["Decision recorded with policy id and rule"]
    RED --> LOG
```

The same rules run as a SQL predicate inside every list, count, search and
autocomplete query, so an unauthorised case never appears even as a number
(invariant 1). An administrator holds a post that satisfies none of these rules: they
place people and register cases, and read no evidence.
