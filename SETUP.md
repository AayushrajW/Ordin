# Setting up Ordin on a new machine

From a fresh clone to a working system you can sign in to. About fifteen minutes, most
of it the first Docker build. Every command runs from the repository folder.

---

## 1. Install the prerequisites

| | Version | Needed for |
|---|---|---|
| [Git](https://git-scm.com/downloads) | any | cloning |
| [Docker Desktop](https://docs.docker.com/get-docker/) | recent, **running** | all four containers |
| [Python](https://www.python.org/downloads/) | **3.11** | `tasks.py`, which drives everything |

That is all the working system needs: OCR (Tesseract) and the web tier (Node) are built
inside the containers. Give Docker at least **4 GB of memory** (Docker Desktop →
Settings → Resources); the containers are capped at about 1.4 GB together.

Optional, only for running the test suite and `sentinel` on the host:
[Tesseract 5](https://github.com/tesseract-ocr/tesseract) with the `eng` and `hin`
language packs, and Node 20+.

## 2. Clone

```bash
git clone https://github.com/AayushrajW/Ordin.git
cd Ordin
```

**Clone, do not copy a folder from another machine.** `.env`, `var/` and the generated
corpus are deliberately not in the repository: `.env` holds that machine's encryption
key, and the documents in `var/` cannot be read without it. See
[docs/HANDOVER.md](docs/HANDOVER.md) for why.

## 3. Set up

Windows (PowerShell):

```powershell
py -3.11 tasks.py setup
```

macOS / Linux:

```bash
python3.11 tasks.py setup
```

This creates `.venv`, installs the Python dependencies, generates the specimen
documents, and writes **`.env`** with fresh secrets and a fresh encryption key. It is
safe to run again; it never overwrites an existing `.env`.

From here on, `python` below means the interpreter you used above.

## 4. Choose the administrator

Open `.env` and set the administrator's sign-in. `setup` writes a demo one
(`admin@gmail.com` / `admin`), which is accepted only on a development machine:

```ini
ORDIN_ADMIN_EMAIL=you@your-department.example
ORDIN_ADMIN_PASSWORD=at-least-twelve-characters
ORDIN_ADMIN_NAME=Your Name
```

If ports **3001**, **8001** or **5434** are already in use on this machine, change
`ORDIN_WEB_PORT`, `ORDIN_API_PORT` or `POSTGRES_PORT` in `.env` too.

## 5. Describe your organizations (optional)

`config/structure.yaml` lists the organizations (police, prosecution), the jurisdictions
(stations) and the posts people can be placed in. It ships with Mumbai
police stations, grouped into divisions, zones and regions for illustration (not the
official map). Edit it to match yours, or keep it to try the system. Re-running
`start` adds anything new and never removes anything.

## 6. Start

```bash
python tasks.py start
```

The first run builds the images (several minutes). It then migrates the database,
applies `config/structure.yaml`, creates the administrator from `.env`, and starts the
four containers in the background. It deletes nothing and is safe to run again.

Open **http://localhost:3001** and sign in as the administrator. (Use `localhost`, not
`127.0.0.1`: browsers allow fingerprint sign-in only on a name, never a bare IP.)

**To see it with something in it,** run `python tasks.py sample` instead, while Ordin is still empty. It
loads practice people, cases and documents, all invented, then starts Ordin. Put your administrator in
`.env` first (step 4), and `ORDIN_ADMIN_EXPLORE=true` to step into the practice roles. See
[sample/README.md](sample/README.md).

## 7. First use

1. **An officer requests an account** at `/signup` (name, email, password).
2. **The administrator places them**: Administration → *Awaiting placement* → choose
   their post (it names the station) and clearance → **Place**.
3. **The administrator registers a case**: Administration → *Register a case*, and
   designates the officer on it. A designation only holds within the case's own
   organization and station; across organizations, issue a **grant** instead.
4. **The officer signs in**, opens the case, and uploads a PDF or a photo of a page.
   Within a few seconds the worker reads it, proposes fields, signs and anchors it.
5. **The officer reviews each field** on the document page (*Confirm*, *Edit* or
   *Reject*). Nothing machine-read is ever marked verified without a person.
6. **Optional: fingerprint sign-in.** In Settings, *Fingerprint & passkeys* → *Add
   passkey* registers the phone or laptop you are on (fingerprint, face or PIN). You can
   then sign in with it, or turn on *Require fingerprint after my password*; the
   administrator can require it for any account that has a passkey. The fingerprint
   never leaves the device. When deployed, set `ORDIN_WEBAUTHN_RP_ID` and
   `ORDIN_WEBAUTHN_ORIGIN` in `.env` to your HTTPS domain.
7. **Someone else checks each document is genuine**: Review, in the sidebar. Another
   officer on the case, or an *Evidence Examiner* (a reviewer post in
   `config/structure.yaml`; place someone in it like any post), examines the page and
   records accepted, doubtful or rejected. Nobody reviews what they uploaded.
8. **The case moves through its stages** from the *Case stage* panel on the case page.
   A move the filing checklist blocks names the documents still missing; documents
   not yet accepted in review are flagged, but do not block.

An administrator reads no case, by design. A grantee (for example a prosecutor) sees
only redacted copies, and only until the grant expires or is revoked.

## 8. Check it is healthy

```bash
python tasks.py doctor     # what is missing or wrong, and what to do about it
```

In the app, **System health** shows the database, migrations and worker live.

Optional, needs the host Tesseract from step 1:

```bash
python tasks.py test       # the full suite, in its own database (ordin_test)
python tasks.py sentinel   # 28 security claims, each able to go red
```

Neither touches the system's records.

---

## Day to day

| | |
|---|---|
| Stop (keeps every record) | `python tasks.py down` |
| Start again | `python tasks.py start` |
| Update to the latest code | `git pull`, then `python tasks.py start` |
| Back up | `sh scripts/backup.sh "/absolute/path/to/backups"` (database, then documents) |
| Prove a backup restores (touches nothing live) | `python tasks.py restore-drill` |
| Check nobody rewrote the audit history | `python tasks.py verify-audit` |
| Restore for real (overwrites the database) | `sh scripts/restore.sh <backup folder>` |

**Back up `.env` separately and keep it secret.** Without its `ORDIN_MASTER_KEY`, the
stored documents cannot be decrypted, and its `ORDIN_SIGNING_KEY` is what signs every
document and audit checkpoint. There is no recovery from a lost key.

## Commands that delete data

`python tasks.py fresh` wipes the database and the stored documents. `python tasks.py
demo` wipes them and loads the specimen case file instead. Neither is needed to run the
system; take a backup first if you use them.

## If something goes wrong

| Symptom | Likely cause |
|---|---|
| An officer forgot their password | Administration → their row → *Temporary password*; give it to them in person. They choose their own at sign-in |
| An officer lost the phone their fingerprint is required on | They use a backup code (Settings → *Backup codes*, made beforehand), or the administrator turns *Require fingerprint* off |
| Uploads queue up behind a long scan | Run more workers: `docker compose up -d --scale worker=2` |
| `start` says Docker is not running | Start Docker Desktop and wait until it says running |
| A port is already in use | Change the port in `.env` (step 4), then `start` again |
| Sign-in refuses a new officer | They have no post yet; the administrator places them |
| An officer sees no cases | They are not designated on any case and hold no grant |
| A document says *Processing stopped* | Press **Retry processing** on that page |
| Anything else | `python tasks.py doctor`, then `docker compose logs api worker` |

For a deployment on a server rather than a laptop (TLS, production secrets, the
hardened container settings), follow [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
