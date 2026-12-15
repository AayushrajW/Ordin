# Deploying Ordin

Two targets, because they answer different questions.

**On-premise** is the real one. A police or prosecution deployment does not put case
evidence on somebody else's computer, and every design decision in this project — no
external network on the demo path, OCR that runs locally, an anchor store rather than a
ledger — assumes a machine the agency controls.

**A cloud host** exists so there is a link a judge can open. Its limits are stated
below rather than discovered.

---

## Quick reference: a production `.env`

Verified end to end on 2026-12-14 by deploying the overlay onto empty volumes and
running signup, placement, case registration, uploads of every accepted file type,
review, backup and restore drill through it. Every value below is required; the overlay
refuses to start without it.

```ini
ORDIN_ENV=production                        # set by the overlay; shown for clarity
POSTGRES_DB=ordin
POSTGRES_OWNER_USER=ordin_owner
POSTGRES_OWNER_PASSWORD=<random, step 2>
ORDIN_APP_USER=ordin_app
ORDIN_APP_PASSWORD=<random, step 2>
ORDIN_SESSION_SECRET=<random, step 1>
ORDIN_MASTER_KEY=<python tasks.py newkey>
ORDIN_SIGNING_KEY=<python tasks.py newkey>
ORDIN_WEBAUTHN_RP_ID=ordin.example.gov.in   # your domain, no scheme or port
ORDIN_WEBAUTHN_ORIGIN=https://ordin.example.gov.in
ORDIN_ADMIN_EMAIL=<first administrator>     # step 5
ORDIN_ADMIN_PASSWORD=<at least 12 characters>
```

Optional - e-mailed password reset links. Without these, "Forgot password?" tells people
to ask the administrator, who issues a one-time temporary password from Administration:

```ini
ORDIN_SMTP_HOST=smtp.example.gov.in
ORDIN_SMTP_PORT=587
ORDIN_SMTP_USERNAME=ordin
ORDIN_SMTP_PASSWORD=<the relay's password>
ORDIN_SMTP_FROM=Ordin <no-reply@example.gov.in>
ORDIN_PUBLIC_URL=https://ordin.example.gov.in   # used in the e-mailed link
```

More documents than one worker keeps up with (it reads one at a time, up to 180 s a
page): run several - the queue hands each document to exactly one of them.

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --scale worker=3
```

Each worker can use up to 512 MB; size the host accordingly.

`python tasks.py newkey` prints both keys. Generate everything on the server, never
reuse the laptop `.env`: its database passwords are the `dev_*_local_only` defaults,
which the production guard now refuses.

## Before either: the five things that must be true

### 1. Generate the session secret

```bash
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

This signs the session token from which **every access decision is resolved**. A known
value is not a weak password: it mints a session as any account, including an
administrative one, without touching the database (threat SESS-01).

`Settings.refuse_unsafe_production` refuses to start when `ORDIN_ENV` is not `dev` and
this is unset, shorter than 32 characters, or still the template value. It raises rather
than warns, because a deployment running on a placeholder **starts, serves traffic and
looks correct**.

### 2. Generate the database passwords

```bash
python -c "import secrets; print(secrets.token_urlsafe(32))"   # twice
```

`POSTGRES_OWNER_PASSWORD` owns the schema and runs Alembic. `ORDIN_APP_PASSWORD` is the
restricted role the application connects as, which owns nothing — that separation is
what makes the audit table's `REVOKE` binding, because **a table owner is not subject to
`REVOKE` on its own table** (ADR 0001). Collapsing them to one role makes invariant 10
void and green at the same time.

### 3. Generate the master key

```bash
python tasks.py newkey
```

`ORDIN_MASTER_KEY` wraps the per-blob data keys (ADR 0028), so it decrypts every stored
document. Without it, blobs are written in plaintext. `refuse_unsafe_production` refuses
to start when it is empty, and both compose files refuse to start the api and the worker
without it. **Losing it loses every encrypted document**: back it up separately from the
blob volume, because a backup holding both is a backup that is also a breach.

The api and the worker mount the same blob volume (`ordin_blobs` in production) at
`/app/var/blobs`. `python tasks.py verify-compose` checks that each sees what the other
writes, and that both hold a key.

### 4. Put them in the environment, not in a file in the repository

`.env` is gitignored, and `.env.example` carries no values. On a server, prefer the
environment your process manager provides. If you must use a file, `chmod 600` it and
keep it outside the checkout.

### 5. Create the first administrator, and describe your stations

Set `ORDIN_ADMIN_EMAIL` and `ORDIN_ADMIN_PASSWORD` before the first start. The api
creates that administrator at start **only if no administrator exists yet**, and never
touches it again - so a restart does not undo a later change, and you may remove the
password from the environment once you have signed in.

It also applies `config/structure.yaml` - your organizations, stations (jurisdictions)
and posts, including any reviewer posts - on every start, additively. **Edit that file
before building the images**: it is baked into the api image, and it ships with Mumbai
police stations grouped into divisions, zones and regions for illustration only - not the
official map.

Every post needs a `kind`, which decides what its holder may reach and do
(`policies/capabilities.v1.yaml`), and a station needs a `parent` before an SDPO or SP
post above it can read its cases. Leave `ORDIN_ADMIN_EXPLORE` unset: the api refuses to
start with it on.

(This used to say `python tasks.py admin` on the host. That cannot work: the production
overlay publishes no database port, so nothing on the host can reach the database. Found
by deploying, and moved inside the api container.)

---

## On-premise

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

The overlay changes five things, each for a stated reason — read the comments in
`docker-compose.prod.yml`, they are the documentation. In summary:

- `ORDIN_ENV=production`, so the config guard binds and the credential-free **specimen
  switcher 404s**. In a deployment it would be a complete authentication bypass sitting
  next to a working authentication system.
- **The api and the database publish no ports at all.** Only the web tier is published,
  and only to loopback.
- `read_only` root filesystems, `no-new-privileges`, all capabilities dropped. This
  narrows accepted risk AR-11.
- `restart: always`, because `unless-stopped` does not survive a host reboot.
- Log rotation, because the first thing that fails when a disk fills is postgres.

Migrations run on boot: the api's command is `alembic upgrade head` followed by uvicorn,
so a container that starts has a schema at head or does not start.

### Put a reverse proxy in front

The web tier binds to `127.0.0.1:3001` over plain HTTP. **Do not publish that.** A
session cookie sent over plain HTTP is a session anyone on the path can take, and the
cookie's `Secure` flag is set automatically outside dev — which means over plain HTTP the
browser will not send it at all, and nothing works. TLS is not optional here; it is
load-bearing.

Caddy is the shortest correct answer:

```
ordin.example.gov.in {
    reverse_proxy 127.0.0.1:3001
}
```

That obtains and renews a certificate by itself. nginx with certbot is equally fine, with
two settings it does not default to: `client_max_body_size 30m;` (nginx refuses bodies
over 1 MB, which is most scans) and `proxy_set_header Host $host;` (the cross-site guard
compares the browser's Origin with the Host it sees).

Open the site at the same address you put in `ORDIN_WEBAUTHN_ORIGIN`, or fingerprint
sign-in will be refused by the browser.

### Verify it

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps            # four up, api healthy
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs api | grep -E "structure|administrator"
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec api python -m infra.checkpoints
```

The last one verifies the audit chain's signed checkpoints, inside the container (the
host cannot reach a production database). `python tasks.py sentinel` runs the security
scenarios on a development machine's test database, not against a deployment.

Then sign in and confirm the specimen switcher is gone: `https://your-host/specimen`
must redirect to the login page, and `POST /session` at the API must 404.

---

## Backups

`docker compose down -v` destroys the database **and** the blob store. There is no undo
and no second copy. AR-18 recorded the absence of backups as accepted; this is the
minimum that stops being true.

```bash
./scripts/backup.sh /var/backups/ordin
```

It dumps Postgres and tars the blob volume **in that order**, into one timestamped
directory, because a blob store newer than its database is recoverable and a database
newer than its blobs references bytes that do not exist.

The script finds the production blob volume (`ordin_blobs`) by itself. Then prove the
backup restores - into a throwaway container, touching nothing live:

```bash
python tasks.py restore-drill /var/backups/ordin/<the new folder>
```

Back up `.env` (or wherever the secrets live) separately: without `ORDIN_MASTER_KEY` the
blobs cannot be decrypted, and a backup holding both is a backup that is also a breach.

Restoring for real overwrites the database:

```bash
./scripts/restore.sh /var/backups/ordin/2026-09-20T14-00-00
```

---

## A cloud host, and its limits

`render.yaml` is a Render blueprint covering all four services. It will work, and three
things about it are worth knowing before you rely on it for a demo.

**The worker cannot be free.** Render background workers are a paid instance type, and
the worker is what runs OCR, extraction, signing and anchoring. Without it, an upload is
accepted, queued, and never processed — the document sits there with no fields. That is
the honest failure, not a hidden one, but it will look broken to somebody who does not
know.

**Free web services sleep.** After inactivity the instance spins down, and the next
request waits for a cold start. On an image carrying Tesseract and its language data
that is tens of seconds. For a judge clicking a link at an unknown moment, that is the
difference between a working demo and a blank tab.

**The image is large.** Tesseract with `hin+eng` plus PyMuPDF is several hundred
megabytes. Build times are minutes, not seconds.

**And the thesis argues against it.** "No cloud, no model, no telemetry — OCR,
extraction and verification run offline" is on the front page of this product. A hosted
instance is a convenience for review, not the deployment story. Say that out loud rather
than letting someone infer that the cloud version is the real one.

---

## What this does not cover

Stated here rather than left for someone to assume.

- **Secret management.** Environment variables, not a vault. Rotating the session secret
  invalidates every live session, which is correct behaviour and needs saying.
- **High availability.** One of everything. A restart is an outage.
- **Monitoring and alerting.** `/health` is a truthful endpoint; nothing watches it.
- **Malware scanning** remains a named stub (AR-12). Ordin proves the bytes are the bytes
  that arrived — an authenticity claim, never a safety claim.
- **An independent witness** for the anchor chain (AR-4). The party asserting integrity
  still controls every input to the assertion.
