# Security checklist: before Ordin goes online

Phase E7. What a CERT-In-empanelled auditor, or a department's own security team, will ask,
and the honest answer today. Compared with the code on 2026-12-19.

**DONE** is enforced in code or configuration and can be checked where shown. **PARTLY** and
**OPEN** are not met yet. **SITE** can only be done by whoever runs the server. Nothing here is
a certificate. Ordin has had no independent security audit.

## Must be closed before real case data goes online

| # | Gap | State | What closes it |
|---|---|---|---|
| 1 | **Independent audit and penetration test** | OPEN | A CERT-In-empanelled auditor, then fixing what they find |
| 2 | **Logs kept for 180 days.** The CERT-In directions of 28 April 2022 ask for a rolling 180 days, within India. Production keeps at most 50 MB a container (`docker-compose.prod.yml`) and then overwrites. The audit chain in the database is separate, and is never deleted. | OPEN | Send container logs to a log store on the government network, with 180-day retention and alerts |
| 3 | **Supply chain** (AR-10). Python packages are locked by version and SHA-256 (`requirements.lock`); the web app has its own lock file; every base image is pinned by digest (2026-12-25). `python tasks.py audit` checks both against the public advisory databases. On 2026-12-25 it found and we updated Next.js (a critical advisory), Starlette/FastAPI, cryptography and Pillow; one Pillow advisory has no fixed version yet. | PARTLY | Run `tasks.py audit` on every build, in CI, and update what it finds |
| 4 | **Keys in hardware.** The master key and the signing key are environment variables on the server (AR-5). | OPEN | An HSM or key service, and per-officer Digital Signature Certificates |
| 5 | **An outside witness.** Whoever controls the server could rewrite the audit chain and its checkpoints together (AR-4). RFC 3161 time-stamps on the signed checkpoints are built (ADR 0061), off until an authority is set. | PARTLY | Choose a time-stamping authority, set `ORDIN_TSA_URL` and its CA file; later, send the newest stamp to the court or laboratory |
| 6 | **Malware scanning.** The scanner is a declared stub and never reports a file clean (AR-12). | OPEN | A real scanner behind the `MalwareScanner` interface |
| 7 | **Second factor for everyone.** Passkeys exist, and a second step can be required on an individual account. No rule makes it mandatory. | PARTLY | Require one for administrators first, then for all; single sign-on if the department has it |
| 8 | **Incident reporting.** The same CERT-In directions ask for specified incidents to be reported within six hours of noticing them. | SITE | A named contact, a rehearsed procedure, and out-of-hours cover |

## In place

| Control | Where to check it |
|---|---|
| Access decided inside every query, denied by default, each decision logged with its policy | `policies/`, `infra/authz_sql.py`, `tests/test_policy_sql_agreement.py` |
| Attack scenarios run against the real code paths | `python tasks.py sentinel` |
| Two people to dispose of a record or make an administrator; nobody administers themselves | ADR 0049 |
| Append-only, hash-chained audit that the application's database role cannot change, on one clock | ADR 0048, `infra/audit_log.py` |
| Evidence encrypted on disk; production refuses to start without a master key | `infra/crypto.py`, `api/config.py` |
| Production refuses to start on development secrets, or with explore mode on | `Settings.refuse_unsafe_production` |
| Passwords hashed with Argon2id, lockout after repeated failures, limits on sign-in and writes | ADR 0024, ADR 0021 |
| Session cookies HttpOnly and SameSite, and Secure outside development | `api/session.py`, `api/auth.py` |
| Containers run as a non-root user with all capabilities dropped; api and web are read-only | `docker-compose.prod.yml` |
| No document text, names or keys in logs; rejected input is never echoed back | invariant 12, `api/main.py` |
| No external network calls by default | invariant 11 |

## Done by whoever runs the server (SITE)

- [ ] Run it in the state data centre or a MeitY-empanelled cloud, in India. The empanelment
      covers the cloud, not Ordin.
- [ ] TLS at the reverse proxy, with HSTS, and only that proxy reachable (`docs/DEPLOYMENT.md`).
- [ ] The server's clock on NIC's or NPL's NTP servers. The audit chain takes its time from the
      database host, so this is what makes its times mean anything.
- [ ] Reachable only from the government network or a VPN, unless a wider audience is approved.
- [ ] Backups off the server, encrypted, with the master key kept somewhere else. Run
      `tasks.py restore-drill` on a schedule: a backup nobody has restored is a belief.
- [ ] Named people for administration (at least three, so one can be recovered), incident
      response and key custody.
- [ ] Operating system and container host patched on a schedule.

## Never claim

"Unhackable", "zero gaps", "CERT-In certified" or "blockchain-secured". The accepted risks are
written down in `docs/THREAT-MODEL.md`, and an auditor should be given that file first.
