# From evidence registry to evidence platform

**State:** approved 2026-12-19. The builder gave the brief, then chose: uploads up to 2 GB,
resumable; a law library with case answers (no AI); IndicTrans2 for offline translation;
an online central server. Building in order. Each phase is its own commit, with tests,
a review workflow, and a STATUS entry.

## Positioning (builder, 2026-12-19)

Ordin is a **product sold to police departments and courts**. It works alongside the
official systems (CCTNS, e-Courts, ICJS, e-Sakshya) and makes evidence handling better,
faster and more secure. It does not replace them.

## Context

The builder wants Ordin to carry everything a case needs, in one place, for police and
courts:
- large evidence files, with progress you can see;
- the people involved and where the evidence physically is;
- the law itself;
- translation;
- judges and advocates as roles;
- an online deployment.

Researched against the real systems (2026-12-19):

| Fact | How it shapes the plan |
|---|---|
| **BSA s.63(4)** certificates disclose the record's **hash**; upheld in *Pune Bar Association v. Union of India*. | The original is kept bit-for-bit, never re-compressed. |
| **Aadhaar Act s.33** (2019 amendment): disclosure only on a **High Court** order; core biometrics never. | Ordin records at most a masked Aadhaar number and never fetches one. |
| **Criminal Procedure (Identification) Act 2022**: NCRB is the national store of measurements. | Ordin records a reference, never the biometrics. |
| **BNSS s.230** proviso, ss.193(8) and 231: documents may be supplied electronically. | Advocate access is by court order. |
| **ICJS / CCTNS / e-Courts / e-Sakshya** are the official national systems. | Ordin is the evidence-integrity and case-workspace layer that connects to them; it does not replace them (CLAUDE.md non-goals). |

Every statutory reference in code cites its source in a comment. Where the exact text is
not yet verified against India Code or the Gazette, it is marked so, and never guessed.

## Progress

| Phase | State (2026-12-19) |
|---|---|
| E1 | Being built |
| E2 | Built (ADR 0051, 0052; migrations 0033-0034): people on a case, with at most the last four Aadhaar digits; five case questions answered from its records, with no AI; room, rack and shelf for each seized object; a barcode label for its packet; the full-Aadhaar guard. Left: a photograph of the seal at each hand-over, and an acknowledgement by the person handing over |
| E3 | Built: library, pages, search, links from documents. English only, **as enacted** in December 2023, from the Gazette copies the Home Ministry publishes: India Code's direct links no longer serve the files. Amendments still to add. Hindi is linked to the official PDFs, whose text cannot be read by machine |
| E5 | Part A of the certificate is drafted in `domain/certificate.py`, from the Schedule's own wording. It has no screen, and needs E1's originals |
| E7 | `docs/SECURITY-CHECKLIST.md`: eight gaps to close before real data goes online |
| E8 | `docs/LICENSING.md`: every component and its terms |

## Phases

### E1 — Large evidence: original vault, resumable uploads, live progress
- **Resumable uploads.** Upload in chunks, up to 2 GB. Chunks are kept on disk, never
  held in memory. Resume after a dropped connection. The SHA-256 is computed as the
  bytes stream in.
- **Original vault.** The upload is stored bit-for-bit, never opened by a parser, never
  re-compressed. Its hash is what a s.63(4) certificate discloses.
- **Vault format (decided 2026-12-19; no new cryptography).** `infra/crypto.seal` encrypts
  a file in one AES-GCM call, held whole in memory: wrong at 2 GB. The vault instead
  stores fixed-size chunks, **each sealed with the existing envelope**, plus a manifest
  (ordered chunk digests, size, whole-file SHA-256). A missing, swapped or truncated chunk
  fails the manifest; verification streams the chunks and recomputes the whole-file digest.
- **What changes about hashing.** Today `source_sha256` (the bytes as they arrived) is
  recorded but those bytes are not kept; the sanitised file is what is stored and anchored.
  E1 keeps both: the original in the vault, the working copy as now, each with its digest.
- **The 25 MB limit lives in five places**, which must move together: `infra/intake.py`,
  `api/documents.py`, `api/custody.py`, the two web upload actions, and the uploader's
  text. The limit stays 25 MB for what is *parsed*; only the vault takes 2 GB.
- **Working copy.** A separate copy is made for OCR and preview: the sanitised PDF for
  documents, a representative frame or page for images, and none for video or audio.
  Video and audio are kept, hashed and anchored, with metadata and no OCR.
- **Live progress.** A progress page and API: stage, percent, an elapsed-time estimate,
  automatic refresh. The state is server-side, so a refresh loses nothing.
- **Bounded processing.** The OCR raster is capped per page, and very long documents
  are processed page by page with progress recorded per page.

### E2 — The case in one place
- **People in a case:**
  - accused, victim, witness, complainant;
  - links from each person to the documents that mention them;
  - a masked Aadhaar number (last 4 only, as recorded on a document);
  - an NCRB measurement reference, and a reference ID to another system;
  - **never biometrics**;
  - victim identity masked at L3, as now.
- **Evidence location.** The Malkhana register gains room, rack and shelf, recorded with
  every movement.
- **"Ask about this case"**, answered exactly from Ordin's own records:
  - who is assigned, and by which route;
  - what is missing for the next stage;
  - where each item is;
  - which documents mention which person;
  - the integrity state of each document.

  Query templates, not AI.

### E3 — Law library
- BNS, BNSS and BSA as published on India Code (the official source), stored locally as
  sections with their text.
- Searchable, in English. Hindi text is added only where India Code publishes it.
- Statutory references found in documents link to the section text.
- The library states its source and version date. It is not legal advice.

### E4 — Translation (IndicTrans2, MIT, AI4Bharat)
- English, Hindi and Marathi, both ways, offline, run on demand in a capped container.
- The output is labelled "machine translation — draft" and never replaces the original.
- Model weights are pinned by checksum, like the trainer's.

### E5 — Courts and advocates
- Judge and court-staff roles (separate from today's court post).
- A defence advocate sees what a court order names, until a date, as a frozen bundle.
- The BSA s.63(4) Part A certificate is drafted from what Ordin holds: hash, algorithm,
  record identity. The Schedule's exact wording is verified first; until then it is
  marked as a draft.

### E6 — Demonstration "act as"
In explore mode only, the administrator can act as any placed person, beyond today's
read-only "view as":
- every act is attributed to the administrator;
- production refuses it, as it refuses explore mode.

### E7 — Online deployment
- A TLS reverse proxy.
- A seam for single sign-on.
- Notifications through a configurable SMS gateway, alongside today's in-app and email.
- A security hardening checklist covering CERT-In incident reporting.
- A design for anchoring across organizations, for when a court or forensic lab runs a
  node.

### E8 — Ready to sell
- **Licensing first.** PyMuPDF is AGPL. Selling or hosting Ordin would oblige releasing
  its source under the AGPL, unless a commercial licence is bought from Artifex or
  PyMuPDF is replaced for redaction and typesetting. **Decided (builder, 2026-12-19):
  replace it** before Ordin is sold, as funding and official approval arrive:
  - pypdfium2 (Apache/BSD) to read PDFs;
  - pikepdf (MPL) to rebuild them;
  - Pillow to burn redactions into the raster;
  - a HarfBuzz-based shaper (MIT) to typeset Devanagari.

  Development continues on PyMuPDF until then. `docs/LICENSING.md` lists every
  dependency and its terms.
- **Connectors, each behind an interface with a named stand-in** (`maturity: mvp`,
  `production_adapter` naming the real system):
  - import an FIR from CCTNS;
  - receive an e-Sakshya recording and its s.63(4) certificate;
  - send a bundle to e-Courts through ICJS.

  Real access needs MHA/NCRB approval, which a department obtains.
- **One installation per department:**
  - configuration for its name, its structure, its checklists and its ranks;
  - no shared data between departments.
- **Audit readiness:**
  - the security documentation a CERT-In-empanelled auditor asks for;
  - data-localisation notes;
  - an operations runbook.

  No certification is claimed until a certifying body grants it (CLAUDE.md honesty rules).

## Adopted from the research compendium (2026-12-19)
Gemini's compendium (`docs/research/`), with the verification notes beside it, also
surfaced these. Each joins the phase shown:
- **E1:** hash the exact incoming bytes before any sanitising, and link every working
  copy to its original by digest.
- **E2:** Malkhana items bound to printable QR or barcode seal identifiers. A photograph
  of the seal at every hand-over. Acknowledgement by both the person handing over and the
  person receiving.
- **E2:** a guard that stops a full Aadhaar number being typed or OCR-extracted into
  free text; at most the last four digits are kept.
- **E5:** disposal bound to a recorded disposal order.
- **E5:** certificate algorithm SHA-256, from the Schedule's options (SHA1, SHA256, MD5,
  other). Part B may be signed by a qualified expert in computer science or cyber
  forensics, not only an IT Act s.79A examiner (*Pune Bar Association*, 2026).
- **E7:** signed audit checkpoints witnessed externally (RFC 3161 time-stamping), so a
  single compromised administrator cannot rewrite history unnoticed.

## Not in this plan, and why
- Fetching Aadhaar data, storing biometrics or DNA: the law does not allow it (above).
- An AI that states the law: invented sections are a real harm. Revisit only as an
  offline model that quotes the library.
- Replacing CCTNS, e-Courts or ICJS: those are the official systems; Ordin connects to
  them.
