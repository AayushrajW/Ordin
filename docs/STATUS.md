# Ordin — status

> Rewritten at the end of every session via `/wrap`. Written for a reader with no
> memory of any prior conversation.

## Start here

```bash
python tasks.py setup     # venv, dependencies, .env, fixtures — safe to re-run
python tasks.py doctor    # says what is missing and what to type; works on a bare clone
python tasks.py demo      # fresh database, seed, and documents ingested through the pipeline
python tasks.py up        # postgres in docker; api, worker and web native
```

Then open **http://127.0.0.1:3001** and pick a specimen identity.

`README.md` is the entry point. This file is the state of the build.

## Current slice

**The production administrator, and the open questions closed** (ADR 0047, 0048, 0049;
migrations 0030-0031; `policies/admin.v3.yaml`, `capabilities.v9.yaml`). 2026-12-19:

- **Administrator** (`docs/PLAN-PRODUCTION-ADMIN.md`): acts only in its own area; never on
  its own account; every act cites an office order (append-only register); two people for an
  administrative placement and for a disposal; a third for any act on another
  administrator's account. Sentinel ADMIN-SCOPE-01, ADMIN-2P-01. Locked out? `tasks.py admin`.
- **Upgrading an installation that predates MUM-CP:** run
  `scripts/lift_admins_to_root.py` once after `tasks.py start`. Migration 0030 runs before
  the structure step adds the top, so it lifts administrators only as far as their region.
- Audit rows take the **database clock** (ADR 0048). Redacted copies are **never processed**
  (ADR 0047). Sanitising runs in its **own process**, so a long file no longer stalls the api.
- Spoken briefings in Hindi and Marathi, on-device voices only.
- `.dockerignore` added: the web build was sending over 1 GB of local node_modules and .next.

**The evidence platform, E1-E3, summaries, and every screen in three languages**
(`docs/PLAN-EVIDENCE-PLATFORM.md` holds the state of every phase). 2026-12-20:

- **E1** (ADR 0050, migration 0032): the file as it arrived is kept bit for bit in a vault;
  uploads to 2 GB resume after a dropped connection; progress survives a refresh. Checked
  with a real 2 GB file: interrupted half-way, resumed, verified, downloaded identical.
- **E2** (ADR 0051, 0052, migrations 0033-0034, `capabilities.v10.yaml`): people on a case,
  "Ask about this case", where each seized object is kept, barcode labels, and refusal of a
  full Aadhaar number in any text box.
- **E3**: the law library (`config/law`, `scripts/law_import.py`), as enacted, English.
- **Case and document at a glance** (ADR 0053, `domain/brief.py`, `api/brief.py`): counted and
  quoted, no model. The percentage says what it is a percentage of.
- **Hindi and Marathi on every screen** (ADR 0054, `lib/tr.tsx`, `lib/catalogue.json`);
  `scripts/untranslated.mjs` fails a test on any English left. Not yet read by a fluent officer.
- Images build from `requirements.lock`, by hash (`scripts/lock_dependencies.py`).

**Since (2026-12-20 to 12-24):** 29 more Acts from India Code (ADR 0057); the project report and
slides in `docs/report/`; the synthetic corpus and `docs/archive/` in git; a public sample
installation, `python tasks.py sample` (ADR 0058); the certificate draft on a screen (ADR 0059,
`/certificate/{version}`).

**2026-12-24, ADR 0060** (migrations 0037-0038, `policies/disposal.v1.yaml`, `capabilities.v11`):
E4's three fixable weaknesses are closed. A digest edit and a lost anchor read MISMATCH; the
application's role cannot rewrite a version; disposal on the case route is proposed by the records
officer with an order and approved by the station's SHO. `db/privileges.json` is re-applied on every
start, because a restore had widened the app role's permissions on the live database.

**Next:** measure the downloaded Sarvam 30B (`var/ai/`, not in git) on this PC, then translation of
documents (E4).

**Marathi: interface, OCR and a fine-tuning path** (`docs/PLAN-MARATHI.md`, ADR 0045,
ADR 0046, migration 0029, `policies/capabilities.v8.yaml`). 2026-12-18, the builder's
decisions: five interface choices (English, हिंदी, मराठी, English + हिंदी, English +
मराठी); OCR reads every page with `eng+hin+mar`; and a fine-tuning pipeline.

- **Interface.** `web/app/lib/i18n.ts` holds the five languages and the helpers. No page
  compares the language by hand (`tests/test_i18n_marathi.py`). The old cookie value
  `bilingual` reads as English + Hindi. Settings offers the five; `<html lang>` follows the
  choice; Devanagari is never letter-spaced. The Marathi is a translation, listed for a
  Marathi-speaking officer's review in `docs/I18N-REVIEW.md` (regenerate with
  `python scripts/i18n_review.py`).
- **OCR.** The worker image adds `tesseract-ocr-mar`. Measured on the specimens: about
  5-10% slower per page and no accuracy lost. A native install without `mar` reads with the
  models it has. Marathi form labels (तक्रारदाराचे नाव, गु.र.नं., घटनेचा दिनांक …) propose fields.
  Two Marathi specimens (`complaint-0012-mr`, `witness-0013-mr`).
- **Fine-tuning** (ADR 0046):
  - The worker crops human-verified fields into a set. Only fields that name no one
    (references, dates, statutory references) from L0-L1, unsealed, undisposed originals
    qualify, and the set is re-checked on every tick.
  - The set is sealed with the master key, on a worker-only volume. The capability
    `ocr.training_build` is granted to no post.
  - `tasks.py ocr-train` / `ocr-eval` / `ocr-install` / `ocr-status` run in an optional
    `trainer` container (no network). It fine-tunes from the official tessdata_best models,
    pinned by SHA-256 (mar, hin; downloads approved 2026-12-18).
  - A model is installed only if it beats the stock model on held-out lines.
  - Accepted risk AR-20: a model can memorise its lines.
- **Also fixed:**
  - The settings route redirected to any `next` address. It now accepts same-origin paths
    only.
  - A label with no value took the next line as its value.
  - The voice assistant uses on-device voices only.
- Spoken briefings followed on 2026-12-19 (above).

**Interface redesign, and the hackathon framing removed** (`docs/PLAN-REDESIGN.md`).
2026-12-17: a calm institutional look - navy top bar with search, alerts, language and the
account; a light sectioned sidebar; white cards on cool grey; one accent (`accent`, formerly
`brass`); one sans family. Every SIH / hackathon reference is gone from code, docs and
screens; CLAUDE.md's hackathon-era hard limits are dropped at the builder's request.

**The administrator as a demonstration tool** (ADR 0043, migration 0028,
`policies/capabilities.v7.yaml`, `tests/test_admin_demo.py`, Sentinel VIEWAS-01). 2026-12-17:

- Each police post has its allowed ranks and a default in Mumbai Commissionerate names;
  `/admin/people` lists officers with a rank picker. The role form offers the post's ranks.
- Explore mode (development only) shows the whole system on the Malkhana (station picker),
  laboratory, court and audit pages.
- "View as" (explore mode only, `/admin/people`): exactly a person's screens, read-only,
  with every row written meanwhile naming the administrator; a banner and a Stop button.
- The production administrator model followed on 2026-12-19 (above).

**Slice 14 is complete: P8 is built** (ADR 0042, migration 0027, `policies/offence_rules.v1.yaml`,
`api/audit.py`, `infra/mail.py`, `tests/test_offence_and_audit.py`, Sentinel ITACT-01, AUD-01,
DISP-02). 2026-12-17, the builder's decisions:

- **IT Act cases** are investigated by an Inspector or above (IT Act 2000 s.78, cited in the
  policy file). Refused for a designation, assistance, inheritance by a new post holder, and
  registration by a lower rank; tagging is refused while a lower rank is on the case.
- **The auditor** reads `/audit`: who did what to which case and which rule decided, for its
  area only, with the checkpoint state. No content, no typed reason, no case route.
- **The administrator** may dispose of a version from `/admin/disposal`, chosen by class,
  number, level and date, never by title; the records officer's checks apply.
- **E-mail alerts** only when `ORDIN_SMTP_HOST` is set (off by default); the message says
  nothing of the case. The health page shows whether it is on.

Docker Desktop now keeps its data at `D:\Aayushraj\Docker\DockerDesktopWSL` (moved by the
builder 2026-12-17; verified intact). Three unused old Postgres volumes were removed (their archives deleted 2026-12-18), and 21 GB of
build cache cleared.

**Slice 14, P7: routes out of the police are built** (ADR 0041, migration 0026,
`infra/prosecution.py`, `api/bundles.py`, `api/custody.py`, `tests/test_external_routes.py`,
Sentinel PROS-01, LAB-01, COURT-01). 2026-12-16, the builder's four decisions:

- **Prosecutor:** moving a case to Chargesheet filed makes the system issue each held
  prosecutor post over the station a `prosecution` grant (originals; L3 behind the mask,
  opened with a reason). Closing revokes it. A post's later or extra holders get it
  (`sync_prosecution_for_post`, run from `_hand_over`). Officers cannot end it from the
  sharing panel.
- **Laboratory:** the Malkhana sends an item to a lab post picked from a list; the lab sees
  only items sent to it (`/lab`), records receipt once, and files its report into the case
  (while the item is with it, or within 30 days of its return). It sees nothing of what
  happens after the return, and is told nothing about what the case already holds.
- **Court:** the SHO, IO or prosecutor sends a court post a frozen bundle of versions they
  can read in the original (`/cases/{id}/bundles`); the court reads exactly those
  (`/court`), L3 and over-level ones withheld; withdrawal is final.
- The lab and the court have no `case_read` rule and no longer hold `case.granted`.
  Capabilities v5, case_read v6.
- An adversarial review found 12 defects, all fixed with tests.

Next: P8 (deletion by records officer or administrator only, auditor, IT Act rank rule).
Docker Desktop: if it is not running, ask the builder to open it; it starts reliably by hand.

**Slice 14, P6: the Malkhana custody register is built** (ADR 0040, migration 0025,
`api/custody.py`, `domain/custody.py`, `tests/test_custody.py`, Sentinel CUST-01). 2026-12-16:

- An officer of a case records a seized object on the case page ("Seized property"). The
  station's Malkhana in-charge is told, receives it under a register number with the seal
  checked, and records each movement on `/malkhana`: sent out, returned, released or
  destroyed on an order. Movements cannot be changed or deleted; the case page shows the
  whole chain, a broken seal in red.
- The in-charge's home is the register. It shows the object and the case's number and
  nothing else; every case route answers 404 to that post.
- Mumbai only: every Vranaspur name in seed, tests, fixtures, Sentinel and demo logins is now
  a Mumbai one; `previously:` lines are gone; 19 unused old posts were pruned from the live
  database (`prune_unused_posts`).
- A full walkthrough fixed: Hindi sample documents drawn with broken vowel signs (so OCR read
  them wrongly too); file sizes shown as "0.00 MB"; a document page that had to be reloaded
  by hand while it was read; "Case" in place of the case number in the breadcrumb; an export
  button on an empty case; activity rows in raw code words and English on Hindi screens; the
  phone layout's account card; the "no such case" page shown when the server was down;
  places in the role picker without their division; a seizure date taken from UTC.

Next: P7 (external routes: the laboratory sees only what was sent to it), then P8.

**Slice 15, work across stations (ADR 0039, migration 0024, `tests/test_cross_station.py`)
is built, and the structure is Mumbai.** 2026-12-16:

- `config/structure.yaml`: 12 real Mumbai police stations in 5 ACP divisions, 3 DCP zones and
  3 regions. The grouping is illustrative, not the official map. `previously:` renamed the
  Vranaspur rows in place, so the existing case now sits at Colaba.
- Transfers between stations by acceptance (`api/transfers.py`, case page and `/alerts`);
  assistance from another station; read-only sharing by officers and supervisors.
- Exploring the copy as every kind of user found and fixed: assistance labelled as a grant;
  no station shown on a case; grants and designations offered that could never work;
  unread alerts after a transfer; times in UTC (now IST); a cut-off documents table; a
  vacant SHO post duplicated by role assignment; the home page loading in series.

Next: P6 (Malkhana custody register). Before relying on supervision, replace the
illustrative Mumbai grouping with the real one.

**Slice 14, `docs/slices/14-postings-roles-and-classification.md`. P1-P5 are built;
P6-P8 are not started.**

P4-P5 and role assignment, 2026-12-14 (ADR 0038, migration 0023,
`tests/test_identity_and_diary.py`):

- **L3 is masked for everyone** (`infra/disclosure.effective_disclosure`): no version, no
  file name, no search hit, no suggested name, redacted copies included, until
  `POST /documents/{id}/unmask` with a written reason opens it for one person for a while.
- **Notices** (`infra/notices.py`, `/alerts`): the nearest held supervising post is told of
  an unmask or a broken seal at once; the administrator where nobody supervises.
- **Case diary** (`api/diary.py`, `/cases/{id}/diary`): draft, submitted, locked by the SHO,
  corrected only by a further version. A trigger refuses any change to a locked row. A locked
  entry is filed as a document, so it is signed and anchored.
- **Roles** are given on the Administration screen, 14 of them, each person on a post of
  their own (`api/admin._post_for_role`). Text: `policies/capabilities.v2.yaml`.
- Typed text: `infra/intake.pdf_from_text` now shapes Hindi and keeps every character.
  Text files filed before this kept their old page; the original digest was always right.

Two review passes found 37 defects, all fixed, each server one with a test. The last one - a
Hindi text file of 70+ pages held the api's event loop for about 15 seconds while it was
typeset - is fixed: sanitising now runs in a small spawn process pool
(`infra/intake.sanitise_off_loop`, `tests/test_intake_off_loop.py`), in-process only if the
pool cannot start.

Landed 2026-12-14 (ADR 0037, migration 0022, `tests/test_postings.py`):

- **What a post may do is `policies/capabilities.v1.yaml`.** Writer, investigating officer
  and SHO upload; no other post does. `api/deps.require_capability` asks it and logs it.
- **Who reaches a case** is `policies/case_read.v4.yaml`: designation, station post,
  supervisory post, grant. Each rule states originals or redacted copies.
- **Access follows the posting.** Designations and grants carry `post_id`; a transfer ends
  them, and placing the post's only new holder passes its designations on
  (`api/admin._hand_over`). An administrator cannot place themselves.
- **Document levels L0-L3**, filtered in every query; changes keep a written reason.
- SHO assigns officers from the case page; SDPO/SP/DIG see counts on the home page.
- Disposal needs the Station Records Officer post.
- **`ORDIN_ADMIN_EXPLORE=true`** in this machine's `.env` gives the administrator every
  access. Temporary, off by default, refused by a production configuration.

Limits: the IT Act rank rule is not enforced (the tag and the rank are recorded);
statutory sources are the builder's and unverified.

**Next:** P6 (Malkhana custody register), then P7 and P8. Open question for the builder:
whether prosecutors may receive a redacted copy of an L2 document, as now, or nothing.

## Working system and interface pass, 2026-12-10

Done without supervision; every item is committed with its reason in the message.

- **OCR misread the digit 1** (ADR 0033). `hin+eng` made Hindi the primary model; the
  specimen complaint's reference, date, address number and phone all came back wrong at
  word confidence 0. Default is now `eng+hin`; `tests/test_ocr_language_order.py`.
  Documents processed before this keep their old text.
- **Sentinel could not run in the containers.** `fixtures/corpus/` is gitignored and was
  never in the image, so six scenarios raised `FileNotFoundError`. The image now
  generates the corpus at build time. The Sentinel headline now separates "could not
  run" (an error) from "not holding" (a claim shown false).
- **The case page guessed document class from the filename.** `web/app/lib/docClass.ts`
  is now the single source; every screen reads the stored class.
- **The brand seal was a shield with a tick** (AR-12). Now an "O" monogram; also the
  favicon (`web/app/icon.svg`).
- **Photographs could not be uploaded** from any screen although intake accepts them.
- Interface: dashboard leads with cases; upload is two steps; shared `.panel`,
  `.table-register`, `.segmented` primitives in `globals.css`; mobile frame shortened.

- **A repeated upload now says so.** Identical bytes return the existing version
  (unchanged); the response carries `duplicate` and the class held, a repeat may
  classify a document filed as `other` (never re-classify), and the document page says
  nothing new was stored.
- **`GET /sentinel/claims`** lists every claim without running anything, so the Sentinel
  page still shows them on a system holding real records, where the live run refuses.

**Administrator pass, 2026-12-10** (signed in as the administrator and as a grantee,
and used every control on the Administration screen):

- The pipeline's system account was offered for placement; placing it would have made
  the actor every anchor names a principal. Now excluded and refused in the query.
- A designation the read policy would not honour (a prosecutor on a police case) was
  accepted and listed as full access. `_designate` now asks `ordin.case_read` and
  rolls back if `designated-officer` would not fire (seal and grants set aside).
- There was no control to end a designation; each row now has End.
- Post choices did not name their jurisdiction (two identical SHO options).
- A duplicate case reference now says so; grantees are no longer offered upload.
- Administrators land on a page describing their role, not an officer's zeros.

Test accounts now in the database (credentials in gitignored
`var/walkthrough-accounts.txt`): the walkthrough officer (designated on
`VRN-N/2026/W48764` and `VRN-N/2026/0002`) and a walkthrough prosecutor (placed; their
grant was issued, used and revoked; a redacted derivative of the FIR exists).

**Later the same day** (builder: "do everything; something new and better for the
administrator"):

- **Security fix, ADR 0034.** An administrator could read a case by creating one:
  `POST /cases` designates its creator. `case_read` v3 denies administrative posts first.
- **Needs attention** (`GET /admin/oversight`): unassigned open cases, dormant accounts
  holding access, grants and clearances about to lapse, suspended-but-designated,
  locked accounts, stalled documents, cases by stage per station - with actions.
- **Restore drill** (`python tasks.py restore-drill`): replays the newest backup into a
  throwaway container and checks records, the audit chain and every version's bytes.
  AR-18 closed.
- Officers register their own cases (New case on the dashboard); "Review fields" opens
  the first document with fields waiting; documents show "N to review".
- Case stages can be moved from the case page; processing that stopped can be retried;
  field review shows compact rows and a real "Correct the value".
- The administrator password in `.env` was replaced with a 24-character random one.
- Architecture diagrams: `docs/ARCHITECTURE.md`; fresh-machine guide: `SETUP.md`.

Verified: 740 tests, Sentinel 28/28, restore drill RESTORABLE.

**Still needs the builder:** the real names of the case stages (currently generic
placeholders - CLAUDE.md forbids guessing statutory stages; give a source).

**2026-12-14 — slice 13: account recovery and capacity, verified in production**

- Change password (Settings), administrator-issued temporary passwords (forced change
  at next sign-in), "forgot password" by e-mail when `ORDIN_SMTP_HOST` is set, backup
  codes for a lost fingerprint device. A password change or reset ends every other
  session (tokens carry a millisecond issue time).
- Workers scale: `--scale worker=N`; a worker no longer idles 10 s between documents.
- Stage timings are real (`clock_timestamp()`); reset e-mails are plain 7-bit.
- Verified on the production overlay with two workers and a real SMTP server: 35/35
  walkthrough checks and 22/22 recovery and scaling checks. 829 tests, Sentinel 28/28.

Still needs the builder: real stage names, and `config/structure.yaml` for the real
stations before building the production images.

**2026-12-14 — deployment readiness, verified by deploying**

The production overlay was deployed onto empty volumes with production secrets and
walked through: signup, placement, case registration, uploads of PDF, PNG, HEIC, WebP,
DOCX, TXT and 48 MP photos, review, in-container audit verification, backup and restore
drill. Fixed on the way: no way to create the first administrator or the structure in
production (now done by the api at start, `admin.py --if-absent`); a 48 MP photo
OOM-killed the api (photos filed at most 12 MP, api 768 MB); password echoed by
`tasks.py admin`; laptop DB passwords accepted in production; passkey origin not
required. DEPLOYMENT.md corrected. 814 tests, Sentinel 28/28.

**Known limits for a deployment** (documented, not blocking): one worker processes
documents one at a time (OCR timeout 180 s/page, 5 attempts); the worker's
`container_name` prevents `--scale`; no self-service password reset (the administrator
cannot reset an officer's password either); no email; no lost-passkey recovery code.

**2026-12-14 — HEIC, optional fingerprints, clean database**

- iPhone HEIC and WebP photos are filed (Pillow + pi-heif, decode-only), upright.
- The second digest is a setting: `ORDIN_SECOND_DIGEST` (default true).
- Passkeys (ADR 0036): sign in with a fingerprint/face/PIN, or require it after the
  password (officer or administrator). Needs a domain origin: use
  `http://localhost:3001` locally, an HTTPS hostname when deployed
  (`ORDIN_WEBAUTHN_RP_ID`, `ORDIN_WEBAUTHN_ORIGIN`). No biometric is stored.
- Test data cleared (backup `var/backups/2026-12-13T19-00-36`, drill RESTORABLE). The
  database holds the administrator, the pipeline account and the structure only.
- Verified: 808 tests, Sentinel 28/28.

**2026-12-12 — deployment readiness, slice 12** (builder: deploying for real use):

- File types measured end to end on the live stack: PDF, PNG, JPEG, BMP, TIFF, GIF,
  and now TXT, XML, CSV, JSON, HTML and Word .docx (typeset into a PDF; the original's
  digest kept). HEIC/WebP and .doc/.xlsx/.pptx are refused by name with what to do.
  Every accepted file: rows in Postgres, encrypted bytes in the blob volume.
- Integrity: SHA3-512 beside SHA-256; Ed25519 signatures (`ORDIN_SIGNING_KEY`,
  public key at `/signing/public-key`); signed audit checkpoints (`verify-audit`).
- Authenticity review: `/review` dashboard and workbench; another officer on the case
  or an Evidence Examiner post; four eyes; warns, never blocks. ADR 0035.
- `setup` now generates a strong administrator password and a signing key.

**The application database was cleared on 2026-12-10** at the builder's direction
("do whatever you feel is right"). Backup first: `var/backups/2026-12-09T20-36-18/`
(`database.sql`, `blobs.tar.gz`; restore with `scripts/restore.sh`). It now holds the
administrator, the structure from `config/structure.yaml`, and one walkthrough officer
with case `VRN-N/2026/W48764` carrying two documents, created through the real
signup -> placement -> upload flow.

**Verified at the end of the session:** 712 tests passing; Sentinel 28/28 both on the
host and inside the rebuilt api image (`docker compose exec -e POSTGRES_DB=ordin_test
api python -m sentinel.run`); the live stack walked end to end over HTTP (upload of a
PDF and a photograph, OCR digits exact, integrity VERIFIED, re-filing as an FIR moves
the checklist from 25% to 50%).

## From demo to product, 2026-09-20

The builder's direction: *"I want the product that could be published or deployed. This
is just for show — I cannot upload files or images, cannot search the database, cannot
login/signup."* Two of the three were accurate; `docs/PLAN-PRODUCT.md` records which,
and what was done about each.

| | |
|---|---|
| **Upload** | Worked all along; the control was styled `file:hidden`, so there was no visible way to open the picker. A working feature with an invisible affordance. |
| **Accounts** (ADR 0024) | Email and password, Argon2id at OWASP minimum parameters, lockout on the account row. Signup creates an account with **no post**, so no organization, no jurisdiction, no clearance, no Subject — and every query empty until an administrator places it. |
| **Administration** (ADR 0025) | `post.is_administrative`, decided by `policies/admin.v1.yaml`, logging the rule id. An administrator places people and **reads no case**: `/cases` returns `[]` for them, verified live. |
| **Search** (ADR 0026) | Postgres full-text, predicate inside the query, snippets gated by disclosure class. A grantee finds the case and receives **no document text at all**. |
| **Deployment** (ADR 0027) | `docker-compose.prod.yml`, a config guard that refuses to start on template secrets, `scripts/backup.sh` and `restore.sh`, `render.yaml`, `docs/DEPLOYMENT.md`. |

**Why authentication was half a day rather than four.** `require_subject` already
re-resolved all seven dimensions from the database on every request and trusted the token
for nothing but *who*. Verifying a password and issuing that same token left the policy
evaluator, the SQL filter, the disclosure class and every Sentinel scenario untouched —
**no authorization test needed changing.** Worth saying out loud in any walkthrough.

**The specimen switcher survives at `/specimen`, under `ORDIN_ENV=dev` only.** The API
404s its endpoints outside dev. Hiding it from the UI is not a control: this repository
is public.

**Signing in as the administrator shows zero cases. That is the control, not a bug.**

### Bootstrap

```bash
python tasks.py admin --email you@example.org --password '<12+ characters>'
```

Put the same values in `.env` as `ORDIN_ADMIN_EMAIL` / `ORDIN_ADMIN_PASSWORD` and
`tasks.py demo` restores the account after it reseeds, instead of locking the operator
out of their own system. This machine currently has `admin@gmail.com` with a **five
character password**, at the builder's request — fine on a specimen laptop, and it must
not survive into anything deployed.

## Half-done, and exactly where — superseded, see below Every slice in the build order is built, including the
Tier C items that were listed as optional.

## What a demo looks like

1. `python tasks.py demo` — four documents ingested through the real pipeline, one with
   a redacted derivative, fourteen fields left as drafts.
2. `python tasks.py up`, then http://127.0.0.1:3001.
3. **SI Kavya Raut** (designated): sees one case of three, opens the complaint, sees the
   original with draft fields and their provenance. Clicking a field highlights the OCR
   words it was read from. Pressing *Verify* is the only thing in the system that writes
   `verified`, and it names her.
4. **PP Arjun Nair** (purpose-limited grant, other organization): same URL, receives the
   redacted derivative only. The original's version id returns 404 when named directly,
   and so does its OCR text.
5. **PP Meera Nadkarni** (live grant, lapsed clearance): sees nothing. Three validity
   clocks intersect rather than union.
6. **/sentinel** — fifteen scenarios run live against the application on every load.
   Break something on purpose and reload to watch a critical row go red.

## Test suite state

**One measured count, from one command.** `python tasks.py test` prints what it ran;
`python tasks.py counts` computes every figure quoted anywhere in this repository from
the source. As of 2026-09-26 that is **567 test functions across 51 files** and
**Sentinel 28/28**, verified twice back to back without re-seeding.

This section previously gave the suite size three different ways in one file — 442, 325
and 377 — and Sentinel as both 19/19 and 21 scenarios. None of them could be used as a
regression baseline, which is the only thing a number here is for. Do not hand-maintain
these: run `counts`.

Compose path last verified at **234 MiB**.

**Do not run two suites against one database.** A session-scoped guard in
`tests/conftest.py` refuses the second one with an explanation — see *Surprising*
below, because this was the "unexplained flake" for weeks.

`pytest -q` **hides the pass count** — `pyproject.toml` already sets `-q` in addopts, so
a second one makes it `-qq`. Use `tasks.py test`.

## Landed since 2026-09-21 — ADRs 0028-0031, migrations 0013-0015

A cold session reading the list below would have thought none of this existed.

- **Encryption at rest** (ADR 0028, `infra/crypto.py`). Envelope encryption: a master
  key wraps a per-blob data key, AES-256-GCM, composing the `cryptography` library and
  implementing nothing. The content address stays the digest of the **plaintext** —
  addressing the ciphertext would break idempotency and `verify()` at once, silently.
  A tampered blob reports MISMATCH, not UNAVAILABLE. `ORDIN_MASTER_KEY` is generated
  per machine by `tasks.py setup`; turning encryption on does **not** re-encrypt what
  is already stored.
- **Break-glass** (ADR 0029, migration 0013). A designated officer without sealed
  clearance may declare a bounded, justified exception to a seal. Two policies, and the
  split is the design: `ordin.break_glass` decides who may declare, `ordin.case_read`
  decides whether a declaration counts — and it appears there in a **deny** rule only,
  so it subtracts an obstacle and is never a ground for access. A grant can never
  declare one. The justification lives in its own table, never on the chain.
- **Export and disposal** (ADR 0031, migration 0014). `DOCUMENT_EXPORTED` and
  `DISPOSAL_RECORDED` had no writers, so `DISPOSED_ANCHOR_ONLY` was unreachable.
  Exports are byte-exact and unwatermarked so the recipient's digest still matches;
  attribution lives in `export_record` instead. Disposal deletes the bytes, the OCR
  text, the word boxes and the extracted fields in one transaction, refuses an
  unanchored version, and keeps bytes another version still shares.
- **Signatures are persisted** (migration 0015). The sign stage computed an HMAC and
  threw it away; it now stores the value and its `bound_to` tuple, and a test verifies
  a signature reconstructed from the row alone.
- **The worker queue asks about jobs, not about `ocr_text`.** That one predicate both
  starved the queue (a permanently failing document held the only slot for ever) and
  made the anchor stage unretryable (once OCR succeeded, the version left the ready set
  whatever else had failed). Stages now get `MAX_STAGE_ATTEMPTS` attempts.
- **`LocalAnchorStore` takes an advisory lock**, the one `infra/audit_log.py` takes and
  documented as unique to itself. Without it two concurrent anchors forked the chain and
  `verify_chain` reported tampering on an untouched store, permanently.
- **Machine stages are attributed to a machine** (`infra/system_actor.py`), not to
  whichever officer sorted first by display name — which in the seed is a prosecutor
  from another organization.

## Landed 2026-09-21

- **Redesigned UI.** A design system (ink chrome, archival paper, brass for authority),
  an identity chooser, a case dashboard, case pages that explain *why* you can see them,
  a three-pane document workbench, and a Sentinel security console. Server-rendered,
  no client JavaScript required.
- **Detection engine** (`domain/pii.py`, ADR 0020). Every mention of an identifying
  value across the whole page — narrative, OCR-mangled, surname-only — plus Aadhaar
  with Verhoeff validation, PAN, mobile, e-mail, vehicle. Redaction of the specimen
  statement went from 3 labelled lines to 16 regions. Preview before burning.
- **Consistency engine** (`domain/consistency.py`). Flags the real OCR misreads —
  a reference one character off its case, a phone with a digit missing — and offers
  the correction as a button a person must press. Real per-word OCR confidence
  replaces the pattern's hardcoded 1.0.
- **Hardening** (ADR 0021). Verify-on-read, per-viewer watermark, audit row per view,
  rate limits, hardened headers on API and web, cross-site refusal on form routes.
  Sentinel REDACT-05, INTEG-01, SEC-01, SEC-02.

- **Slice 5b — verification UI** (Tier A). Case list, case view, the verify-and-commit
  screen with provenance on the page, corrections, manual entry, and the redact action.
  The human commit invariant 9 describes was until now unreachable.
- **Slice 5b+ — span highlighting.** Selecting a field highlights the OCR word boxes it
  was read from, positioned as percentages of the page so the overlay tracks any width.
- **Slice 8 — Sentinel dashboard.** Runs the scenarios live on every load; never renders
  a stored result (ADR 0015).
- **Slice 4b — upload hardening.** Size cap, content sniffing, structural sanitisation
  with PyMuPDF rather than qpdf (ADR 0016), inside `Pipeline.run` so no caller can skip
  it. The sanitiser re-scans its own output and refuses rather than lying.
- **Slice 6b — corpus scale-up.** 48 seeded documents, 10 of them degraded scans.
- **`infra/audit_log.py`** — the first thing in the build that writes the audit chain,
  serialised by a Postgres advisory lock so two appenders cannot fork it.
- **`infra/redaction_service.py`** — slice 7 had the algorithm and no persistence path.
  Redaction is now a product action driven by the field spans 5b+ computes.
- **`worker/intake_queue.py`** — the Postgres queue CLAUDE.md decided on and nothing
  had built. The upload route versions and answers 202; the worker claims with
  `FOR UPDATE SKIP LOCKED` and runs the thread (ADR 0019). The api keeps no OCR engine.
- **`demo.py` / `tasks.py demo`** — one command from clean checkout to a case file.
- ADRs 0014–0019. Module briefs 04b, 05b, 06b, 08. Migration 0008.

## Intake: what the system accepts

**PDFs and photographs.** PNG, JPEG, TIFF, GIF and BMP are accepted on their magic
bytes and wrapped into a one-page document; the pixels are re-encoded, so EXIF — camera,
owner, GPS — never reaches the store (ADR 0022). Anything else is refused on content,
whatever it is named. Encrypted PDFs are refused rather than guessed at. Caps: 25 MB,
200 pages, 80 megapixels.

A photograph goes through the same path as everything else — sanitise, version, queue,
OCR, extract, sign, anchor — and the worker picks it up within one tick, about ten
seconds.

## Voice assistant

Reads the current screen aloud and takes a fixed set of spoken commands (ADR 0022).
**It never speaks a name, number or address**, and it **cannot commit a value or burn a
redaction** — a misheard word must not write evidence. Speech output is on-device;
speech input uses the browser's recogniser, which streams audio to its vendor, so it is
**off by default** behind a switch that says so.

This machine has en-US and en-GB voices installed and no en-IN, so it speaks in en-GB.
In an embedded preview pane with no voices at all, the panel reports that the engine did
not start rather than appearing to work.

## Half-done, and exactly where

**Nothing is half-done.** Working tree committed, the suite green (see *Test suite state* for the current count, which is measured rather than quoted here), no partially written
file and no partially implemented code path.

## Measured, 2026-09-21 (`python tasks.py evaluate`)

OCR character error rate, real Tesseract over rasterised pages, 48-document corpus:

| language | documents | chars | errors | CER |
|---|---|---|---|---|
| eng | 37 | 17035 | 670 | **3.93%** |
| hin | 11 | 4527 | 1047 | **23.13%** |

| condition | documents | chars | errors | CER |
|---|---|---|---|---|
| clean renders | 37 | 16794 | 349 | **2.08%** |
| degraded scans | 11 | 4768 | 1368 | **28.69%** |

Latency p50 0.91s, p95 1.96s. Four containers: 317 MiB total (measured after the
worker gained real work; it was 206 MiB when the worker only beat).

**Three findings to say out loud rather than bury:**

- **Degradation costs an order of magnitude.** 2.08% on clean renders against 28.69% on
  a mild synthetic degradation — tilt, 120 dpi, speckle, no text layer. The earlier
  0.34% headline was true of ten clean renders and is not a claim about real intake.
  Re-measured 2026-09-21 after every specimen gained a date line: the corpus changed,
  so the figures changed, and stale numbers here would be the exact drift the
  docs-vs-build audit criticised.
- **Hindi is roughly six times worse than English** and was ten times worse on the clean
  corpus. Any bilingual claim carries that number.
- **Tesseract misreads digits on clean pages.** On the specimen complaint it reads the
  complainant's name correctly and gets the phone number and the case reference wrong.
  Those arrive as drafts for a human to fix, which is the argument for the human commit
  rather than an embarrassment.

All three compound accepted risk AR-6: redaction targeting depends on locating a value
in OCR text, so it is least reliable exactly where the documents are worst.

## Second full recheck, 2026-09-20 (afternoon)

Whole repo re-read, whole suite re-run, whole demo re-rehearsed, on a database and a
Docker installation rebuilt from nothing.

| step | result |
|---|---|
| migrations from an **empty** database | clean — a path never exercised before, because the volume always pre-existed. **8 at the time; 15 now** (0013 break-glass, 0014 export accounting, 0015 version signature are the newest) |
| `python tasks.py test` | **377 passed**, 162s then 137s |
| `python tasks.py demo` | 5 documents, 16-region derivative, 18 drafts |
| Officer: dashboard → case → workbench | 1 case of 3; both real OCR misreads flagged |
| Commit a suggested correction | verified by a person; machine reading kept, superseded; counts 4→3, flags 2→1 |
| Redaction preview → burn | 8 mentions / 16 regions, 5 outside the labelled lines; burn deduped |
| Redacted derivative | **Verified**, anchored #3 |
| Grantee: same URL, original version id | derivative only; v1 absent from the selector; no custody trail |
| Lapsed clearance: document named directly | "It does not exist, or you may not receive it — deliberately indistinguishable" |
| Sentinel, browser | **19/19 twice** (13:49:59, 13:50:13) |
| `verify-compose` | four containers, web green, telemetry off, **234 MiB**, torn down |

**Both fixes from the first rehearsal held**: a corrected draft is no longer counted as
awaiting review, and a redacted derivative is anchored at birth.

**One real bug found, fixed, committed (`253e0cc`, ADR 0023).** The image pixel cap ran
*after* `fitz.Pixmap()` had decoded the whole image. `MAX_BYTES` caps the upload at 25 MB
and does not bound the decoded size, so a 25 MB PNG decodes to gigabytes and exhausts the
worker's 256 MB limit — threat OPS-03. The cap is now applied to the dimensions the header
declares. The test that should have caught it was named
`test_an_enormous_image_is_refused_before_it_is_rasterised`, passed, and asserted nothing
about the ordering: it decoded the specimen itself to decide what to expect.

**`fitz.image_profile` is broken in PyMuPDF 1.26.7** — the binding passes a `bytes` to
`fz_recognize_image_format`, which rejects it on every input. Hence the hand-written
header parser. A control that cannot run is worse than none: it reads as present.

## Docker: the install on this machine is not trustworthy

Docker Desktop 4.91.0 on Windows 11 build 26200 failed to start for hours. Its Ingest
server creates `%LOCALAPPDATA%\Docker\run\sailor-ingest.sock`, then cannot rename it
aside, and aborts — leaving the socket behind, which is exactly what breaks the next
start. Error 1920, `ERROR_CANT_ACCESS_FILE`; even `fsutil reparsepoint query` failed,
with no Docker process running.

**Ruled out by experiment**: stale files, Docker's data and settings, the WSL distro,
driver state, the shell it is started from, and antivirus (Windows Defender only, no
third-party filter driver). It survived a reboot, a full wipe of all three Docker
directories and `wsl --unregister docker-desktop`.

What cleared it was the builder resetting Docker Desktop manually from its own dialog.
**Reinstall Docker Desktop before deploying** — `docker compose up` is the deployment path.

## Rehearsal record, 2026-09-20

Run twice, end to end, **using `python tasks.py …` exactly as the README says** — which
is what found the first fault, because every previous run had used
`.venv\Scripts\python.exe tasks.py` instead.

| step | result |
|---|---|
| `python tasks.py demo` | 5 documents, 16-region derivative, 18 drafts, **18s** |
| `python tasks.py up` | api + worker + web ready in **4s** |
| Officer: dashboard → case → workbench | flags the two real OCR misreads |
| Commit a suggested correction | human value verified; machine reading kept, superseded |
| Redaction preview → burn | 8 mentions / 16 regions; 5 outside the labelled lines |
| Grantee: same URL | redacted derivative only; no original, no custody trail |
| Lapsed clearance: same URL | "Not available", identical to a case that does not exist |
| Sentinel, browser and CLI | **19/19** |

**Rehearsal 1 found four faults; all are fixed and committed.**

1. **`python tasks.py` was broken for anyone but me.** The runner imported the
   application in whatever interpreter started it, and `python` on this machine is 3.10
   with none of the project's packages. It now hands over to the venv.
2. **A corrected draft stayed flagged.** After a person committed a suggested value, the
   machine's wrong reading was still counted as awaiting review — the screen asking them
   to resolve what they had just resolved. It is kept as evidence, marked superseded.
3. **Redacted derivatives were never anchored.** The worker's queue skips derivatives and
   nothing else wrote one, so the copy a grantee receives reported PENDING for ever.
   Anchored at birth now.
4. **The handover guard leaked through the environment**, so the test suite could not
   exercise it. The guard is the interpreter path, which cannot be inherited.

And two things that hid faults rather than being faults:

- **`tasks.py test` hid the names of failing tests.** `-r` replaces pytest's default
  report characters rather than adding to them, so `-rs` listed skips and dropped
  failures: a run could end "1 failed, 365 passed" and name nothing. Now `-rfEs`.
- **uvicorn's reloader on Windows kept the old process serving** after logging a reload,
  so an API change appeared not to take effect. Restart `tasks.py up` when in doubt.

**Known cosmetic noise:** inside an embedded browser pane, Next's hot-reload WebSocket
cannot connect and logs console errors. It is development-only — `next start`, the demo
path, has no such socket — and it is not the Content-Security-Policy, which was
widened for it and made no difference.

## Environment — verified, do not re-derive

- **Backups** (2026-12-18): `var/backups/` holds one file, `before-marathi.dump` - the live
  database just before the Marathi deploy, its rollback point. Older dumps, the dated full
  backups and the old-volume archives were deleted at the builder's request. There is no full
  (database + evidence) backup now: take one with `scripts/backup.sh` before relying on
  `tasks.py restore-drill`, which reads the newest full backup.
- Docker Desktop 29.8.0. Installs **per-user** to `%LOCALAPPDATA%\Programs\DockerDesktop`.
- WSL2 VM limits in `~/.wslconfig`: **10 GB, 6 cores, 4 GB swap** (2026-12-18; this machine has
  15.8 GB and 8 cores). The old 2 GB / 2-core cap was for a 7.8 GB machine with only Postgres in
  Docker; with the whole stack inside, it ran the VM out of memory and Docker Desktop's engine
  died three times. Previous file: `~/.wslconfig.bak-2026-12-18`. The OCR trainer is held to
  3 GB and 2 cores (docker-compose.yml) so it can never take the VM.
- **This stack is namespaced end to end**: compose project `ordin-build`, containers
  `ordin-build-*`, volume `ordin_build_pgdata`, postgres `127.0.0.1:5434`, api 8001,
  web 3001 — **in both paths**. The native dev loop used to run the web on 3000, which
  belongs to the second checkout; `tasks.py up` now passes the port explicitly.
- Python **3.11.9** in `.venv`. The machine also has 3.10 and 3.13; always use
  `.venv/Scripts/python.exe`.
- Tesseract 5.5.0 with `eng` and `hin`.
- `var/blobs/` holds document bytes for the dev loop. Gitignored; regenerated by
  `tasks.py demo`.

## WARNING — a divergent duplicate of this project exists

`D:\Legal Assistant` is the old path of this checkout. It was **copied, not moved**, and
a second session then built in it independently — slices 3–7 work, uncommitted, forked
from `91a46b5`.

**This tree is the project**, by the builder's decision. The other has been left
untouched; deleting it is the builder's call.

## Open questions

1. ~~**Time authority.**~~ **Answered 2026-12-18 (ADR 0048):** the database clock, read
   under the chain lock, never running backwards along the chain. A hash chain still
   proves order, not time (threat EVD-05); a time-stamping authority is the production path.
2. ~~**Is a redacted derivative itself processed** by the pipeline?~~ **Answered: never**
   (ADR 0047). The claim query excludes it and `Pipeline.process_version` refuses one
   handed to it directly (`tests/test_derivatives_not_processed.py`).
3. **Case state names are placeholders.** `registered / under_investigation / filed /
   in_trial / closed` are generic procedural stages, not confirmed Indian statutory ones
   (ADR 0008). Check against a source before they appear in public copy.
4. **The 1,631-case finding** cited in BOOTSTRAP slice 7 — citation still pending. It
   appears in no document, screen or fixture until supplied.
5. **Statutory citations.** ~~Nothing in this build cites a section number, and no
   extractor pattern matches one.~~ **Answered in part:**
   `domain/extraction.STATUTORY_REFERENCE` matches BNS / BNSS / BSA section numbers and
   `extract_statutory_references` runs in the pipeline. What is still open is the part
   that matters: **matching a reference is not citing one.** No statutory *deadline* is
   configured anywhere, because none of them has a source behind it, and
   `load_completeness_policy` refuses a deadline entry with no `source:` field. Do not
   let a UI put a period on the screen without one — a fabricated "6 days remaining"
   was removed from the case page on 2026-09-25 for exactly that reason.

## Surprising, and worth not rediscovering

- **Redaction left the victim's name in the narrative.** Field-only redaction burned
  "Victim Name: …" and nothing else; the surname two lines later reached the grantee.
  Every test passed because every test checked the labelled field. REDACT-05 now reads
  the derivative and looks everywhere.
- **A tamper test tampered nothing — again.** INTEG-01 first replaced a word in the raw
  PDF bytes; the text lives in a compressed stream, so nothing changed and the scenario
  went red for its own sake. It now flips a bit and asserts the bytes differ first.
- **uvicorn's reloader on Windows can keep the old process serving** after logging a
  reload. If an API change seems not to take, restart `tasks.py up`.
- **Docker Desktop failed to start after the machine restarted**: a stale
  `sailor-ingest.sock.stale` from an earlier crash blocked its own socket rename, and
  the socket placeholder could not be deleted. Moving
  `%LOCALAPPDATA%\Docker\run` aside (to `run.stale-<timestamp>`) and relaunching fixed
  it. The moved folder is safe to delete once Docker is healthy.

- **The "unexplained flake" was two test suites sharing one database.** Nearly every
  database test calls `seed()`, which `TRUNCATE ... CASCADE`s the case tables, so a
  second concurrent suite deletes the first's rows mid-test. It surfaces somewhere
  unrelated — a version that should have been found, a foreign key valid a moment
  earlier — and in a different test each run, which reads exactly like flakiness. The
  recorded hypothesis (transient state after a container restart) was wrong in the
  direction that stops you looking: it blamed the environment for something reproducible
  on demand. `tests/conftest.py` now refuses the second run and says why.
- **A hardening step broke an unrelated reliability guarantee.** Sanitisation went in
  front of version creation, and version identity was the digest of the stored bytes —
  so it depended on PyMuPDF serialising identically every time. It very nearly does.
  Migration 0008 records `source_sha256`, what arrived, and identity keys on that
  (ADR 0017). The general rule: anything upstream of content-addressed storage must be a
  pure function of its input, and if it cannot be, identity must not depend on it.
- **Sanitisation is deterministic but not a fixed point.** `sanitise(sanitise(x))`
  differs from `sanitise(x)` about one specimen in twenty-five, because mupdf compacts
  object numbering differently on a second save. An earlier test asserted the fixed
  point, passed most of the time, and failed once per full run in a different file each
  time — a test asserting a property the library never offered is worse than no test.
- **Two columns named `confidence` were on different scales.** Tesseract reports 0–100
  and it was stored raw, beside `extracted_field.confidence` holding 0–1. Nothing
  failed; the screen printed "mean confidence 9252.6%", which is the only reason anyone
  looked. Normalised at the boundary, with a test.
- **The pytest suite was running 11 of 15 Sentinel scenarios.** Three places imported
  the scenario modules by name and the test's list fell behind, so slice 5b's four
  scenarios only ever ran by hand — the newest and least proven. Registration is
  discovery now, with a test asserting it reaches every file.
- **A Sentinel scenario passed while proving nothing.** VERIFY-01 committed a row that a
  test fixture had inserted by hand rather than one the pipeline produced, because it
  reused whatever document it found. It now always runs the pipeline.
- **Next 16 writes `CLAUDE.md` and `AGENTS.md` into `web/` on first run.** A nested
  CLAUDE.md there would shadow the project's own instructions. Disabled with
  `agentRules: false` and gitignored.
- **Server Actions failed the origin check** in an embedded browser (`Origin: null`) and
  would fail behind a proxy or when reached by IP. Writes are plain form posts now
  (ADR 0018), which also makes every page work with JavaScript off.
- **A redirect built from `request.url` silently lost the session**, rewriting
  `127.0.0.1` to `localhost` so the cookie was not sent back. Redirects are relative.
- **The container images were broken for four slices** at one point, because the
  Dockerfile never learned about new packages. `verify-compose` is the only thing that
  catches it; run it at both gates, not just the second.
- **`verify-compose` was verifying the wrong things, three ways.** It probed the api on
  port 8000 while compose publishes 8001 — so for several sessions it was checking
  whatever answered there, which on this machine is the *other checkout*. It never
  confirmed the containers were running, so when a port clash stopped api and web from
  starting it still reported "web page green" against the native dev server on the same
  port. Both are fixed and the container check now runs first. A harness that can pass
  against something else entirely is worse than no harness.
- **The database identity guard rejected a correct database.** Its parser required the
  annotated `revision: str = "..."` spelling, and migration 0008 used the plain form
  Alembic also emits — so the guard did not know the revision existed and refused every
  test run. A tripwire that fires on correct behaviour gets disabled; there is now a test
  asserting the parser finds a revision in every migration file.
- **Generating Python with a shell heredoc corrupts escapes.** Hit twice more this
  session: `\b` became a backspace inside a regex, and `\\(` became `\(`. Use the Edit
  tool for anything containing escapes.

## Slices completed

- [x] **1a Skeleton** — postgres + two roles, /health, structured logs, Alembic, tasks.py
- [x] **1b Skeleton** — worker, web health page, Dockerfiles, four-container compose
- [x] **2 Domain model** — 12 tables, audit chain + REVOKE (mutation-tested), seed
- [x] **6a Fixture pack** — 10 documents, EN+HI, ground-truth sidecars with bboxes
- [x] **3a Policy + query-level authz** — evaluator, registry, filter, agreement test
- [x] **3b Session, PolicyDecision persistence, HTTP routes, Sentinel registry**
- [x] **4a Integrity** — BlobStore, LocalAnchorStore, verify() with five states
- [x] **5a Golden thread, headless** — OCR, extraction, sign, anchor, idempotent
- [x] **7 Destructive redaction + role-switch** — remove/rasterise/rebuild, VIC-01 closed
- [x] **11a OCR accuracy table** — CER by language, latency, caveats on the page
- [x] **5b Verification UI** — draft fields, scan, the human commit
- [x] **5b+ Span highlighting** — char offsets to rectangles via `ocr_word`
- [x] **8 Sentinel dashboard** — 15 scenarios, run live on every load
- [x] **4b Upload hardening** — sniffing, size cap, sanitisation, worker-side thread
- [x] **6b Corpus scale-up** — 48 documents, 10 degraded, clean-vs-degraded CER

Cut, and still cut: 11's extraction metric, 12 (selective disclosure).

**No longer cut: 10, the completeness engine.** `domain/completeness.py`,
`policies/completeness.v1.yaml`, `GET /cases/{id}/completeness` and
`tests/test_completeness.py` all exist and run. It reports and does not decide — an
unknown or unconfigured target state is refused with 400 rather than answered with
100%, which it used to do.

## Next concrete action

**Rehearse the narration, not the software.** The build is complete and rehearsed twice
end to end. What is unrehearsed is a person talking over it: `python tasks.py demo`,
`python tasks.py up`, then walk the eight steps in the rehearsal record above without
notes.
