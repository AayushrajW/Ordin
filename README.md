# Ordin

Case-centric evidence intelligence for Indian police, prosecution, forensic
laboratories and courts.

**The product is the case record, not the document store.** A document only has
meaning as evidence that a statutory transition in a case legitimately occurred.

## How it works

```mermaid
flowchart LR
    U["Upload<br/>PDF or photo"] --> I["Intake<br/>sanitise, hash,<br/>encrypt"]
    I --> O["OCR<br/>Tesseract"]
    O --> E["Extract<br/>draft fields"]
    E --> H["Human review<br/>confirm / edit"]
    O --> A["Sign + anchor<br/>hash chain"]
    A --> V["Verify<br/>5 states"]
    H --> S["Case stage<br/>checklist-gated"]
    A --> R["Redact<br/>for grantees"]
```

An officer files a document into a case they are designated on. It is checked by
content, stripped of active content, hashed and encrypted; a worker reads it, proposes
fields that stay **drafts** until a named person confirms them, then signs and anchors
its digest. Integrity is re-checked on demand and answers one of five states. A case
moves to its next stage only when the filing checklist allows, and a prosecutor
reaches it only through an expiring grant that delivers redacted copies.
Access is decided by a versioned policy inside every database query.

**Full diagrams — the document lifecycle, the four containers, and an access
decision: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).**

---

## Running it

**New machine? Follow [SETUP.md](SETUP.md)** — prerequisites, clone, setup, first sign-in
and first case, step by step.

Needs [Docker](https://docs.docker.com/get-docker/) and Python 3.11.

```bash
python tasks.py setup     # venv, dependencies, .env with a fresh master key, fixtures
python tasks.py start     # the working system: all four containers, in the background
python tasks.py doctor    # says what is still missing, and what to do about it
python tasks.py sample    # instead of start, on an empty Ordin: practice people, cases and documents (sample/)
```

`start` deletes nothing and is safe to run again. It migrates, applies
`config/structure.yaml` (your organizations, jurisdictions and posts, each with its `kind`; edit it first),
creates or restores the administrator named in `.env`, and starts the api, worker and
web containers, which keep running until `python tasks.py down`. Officers request an
account at `/signup`; the administrator places them on a post, registers cases and
designates who works each one. Nothing else is in it: no specimen officers, cases or
documents.

`python tasks.py test` and `sentinel` run in their own database (`ordin_test`), so they
never touch the system's records. `fresh` and `demo` **do** wipe them: `demo` replaces
everything with the specimen case file below.

For development, `python tasks.py up` runs postgres in docker and the api, worker and web
natively instead, which needs [Tesseract 5](https://github.com/tesseract-ocr/tesseract)
with the `eng` and `hin` language packs and Node 20+.

Moving to a machine this has never run on: **[docs/HANDOVER.md](docs/HANDOVER.md)**.
Clone it, do not copy the folder — `.env`, `var/` and the generated corpus are
deliberately not carried, and copying them fails in three different ways, one of them
silently.

Then open **http://127.0.0.1:3001**.

**To sign in there are two doors, and they are not the same door.**

`/login` is real: an email, a password, Argon2id, lockout on the account row. Signing in
grants *nothing* on its own — a new account holds no post, so no organization, no
jurisdiction and no clearance, and every case query comes back empty until an
administrator places it. That is the system working, not a fault.

`/specimen` is the identity switcher, which checks no credential. It is how you see
"same URL, three identities" in one click, and the API **refuses its endpoints entirely**
unless `ORDIN_ENV=dev` — hiding it from the UI would not be a control, because this
repository is public.

`tasks.py admin` closes the bootstrap hole every administration system has: the screen
that creates administrators requires an administrator. Put the same values in `.env` as
`ORDIN_ADMIN_EMAIL` / `ORDIN_ADMIN_PASSWORD` and `demo` will restore the account after it
reseeds, rather than locking you out of your own system. An administrator holds an
administrative *post*, carries no case designation, and therefore reads no evidence.

`demo` is what turns a correct-but-empty case list into something worth looking at.

`doctor` works on a machine where nothing is set up yet — that is the situation it
exists for. If something is wrong it tells you which thing.

### The three things worth seeing

```bash
python tasks.py sentinel         # 28 security scenarios, each able to go red
python tasks.py evaluate         # OCR accuracy and latency, with its caveats
python tasks.py verify-compose   # all four containers, inside 8 GB
```

`sentinel` is the one to run first. Every scenario names the invariant it protects,
what was set up, what was expected, and what actually happened — so a claim like
"three letters of a victim's name never surface from a case you cannot open" is
something you watch pass rather than something we assert.

---

## What is actually built

| | |
|---|---|
| Skeleton | four containers, `/health` checking each dependency, two Postgres roles |
| Domain model | 12 tables, case state machine, hash-chained append-only audit |
| Authorization | versioned YAML policy, seven dimensions, predicate inside every query |
| Integrity | content-addressed storage, `LocalAnchorStore`, five-state `verify()` |
| Golden thread | upload → OCR → extract → sign → anchor, idempotent |
| Redaction | destructive, rasterised, with the derived text closed off too |
| Verification UI | draft fields beside the scan; the human commit that writes `verified` |
| Intake | PDFs **and photographs** — re-encoded, so EXIF and GPS never reach the store |
| Voice | reads a screen aloud; never speaks a name; cannot commit or redact |
| Accounts | password login (Argon2id); signing in grants nothing until an administrator places you |
| Administration | place accounts, designate officers, issue and revoke grants — decided by policy, and reading no case |
| Search | full-text over OCR, predicate inside the query, snippets gated by disclosure class |
| Deployment | production compose overlay, a config guard that refuses template secrets, backup and restore scripts |
| Sentinel | 28 scenarios, rendered on a page and re-run live on every load |
| Upload hardening | content sniffing, size cap, structural sanitisation before storage |
| Fixtures | 48 synthetic documents, English and Hindi, 10 of them degraded scans |

567 test functions across 51 files, which parametrisation expands into more cases when they run. `python tasks.py test` prints the number it actually executed, and `python tasks.py counts` computes every figure quoted here from the source rather than from memory - which is the only reason these are right, because they were wrong before.

---

## What is deliberately not built

Read `docs/THREAT-MODEL.md` before believing anything above. Its **accepted risks**
section is the honest inventory: no independent witness for the anchor chain, no
malware scanning, no entity recognition, and a privileged insider defeats most
controls in the document. Each is recorded with what would fix it.

Two entries there are now narrower than when they were written. **Authentication is
real** (ADR 0024) — accepted risk AR-1 described a switcher that checked no
credential, and that switcher is now refused outside `ORDIN_ENV=dev`. **Rate limiting
exists** (AR-9), narrowed rather than closed: it is per api process and resets on
restart, which `api/security.py` states about itself.

Three claims in particular are narrower than they look, and the code says so where
it makes them:

- **The audit chain is tamper-evident, not tamper-proof.** Unkeyed, so whoever can
  write the table can recompute it; tail truncation is undetectable without an
  externally witnessed head; and it only covers rows the application wrote.
- **`SimulatedESignProvider` records an attribution, not a proof of authorship.** A
  soft key on the shared host, no certificate, no binding to a natural person.
- **Redaction removes what it was told to remove.** Region selection is patterns over
  OCR text plus a human; there is no entity recognition and no LLM, so a handwritten
  name or a photographed ID card is never located. OCR bounds it further: character
  error rate is **2.1% on clean renders and 28.7% on degraded scans**, and **23.1% on
  Hindi**. Redaction is least reliable exactly where the documents are worst — which
  is why it now finds every mention of a known value, including OCR-mangled ones,
  rather than only the labelled line.
- **Upload hardening strips active content; it is not malware scanning.** A PDF's
  JavaScript, launch actions and embedded files are removed and the result is
  re-checked before storage. Nothing inspects what the document *says*.

Nothing here claims a certification or a compliance status. Standards are "aligned
to", never "certified", and no statistic appears that was not measured by a command
in this repository.

---

## Documents

| | |
|---|---|
| `CLAUDE.md` | the invariants, the decided stack, and the non-goals |
| `docs/PLAN.md` | build order, budget, and what was cut |
| `docs/THREAT-MODEL.md` | 8 attacker classes, invariant coverage, accepted risks |
| `docs/STATUS.md` | where the build actually is, written for a cold start |
| `docs/adr/` | 31 decisions, each with its consequences |
| `docs/DEPLOYMENT.md` | how to deploy it, and what deploying it does not cover |
| `docs/PLAN-PRODUCT.md` | the work from demo to deployable, and what was actually true |
| `docs/modules/` | one page per landed slice: what it does, why this design, and the obvious questions |
