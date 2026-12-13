# 0036 — Passkeys: fingerprint sign-in and an optional second step

**Status:** accepted · 2026-12-14 (builder: build both; officer or administrator may require it)

## Context

Officers sign in with a password only. The builder asked for fingerprint sign-in,
optionally as a second step. A server that stored fingerprints would hold the most
sensitive data in the system and could never change it after a leak.

## Decision

WebAuthn passkeys, verified with `py_webauthn`. The device checks the fingerprint (user
verification *required*) and signs a single-use, five-minute challenge; Ordin stores only
the public key, credential id and signature counter (`passkey_credential`, migration
0020). Two uses: sign in with a passkey alone, or - when `require_second_factor` is set
by the officer or an administrator - a correct password returns a challenge instead of a
session, answerable only by one of that account's own passkeys. Requiring it is refused
while the account has no passkey, and its last passkey cannot be removed while required.

## Consequences

No biometric data exists anywhere in Ordin. Passkeys need a domain origin: `localhost`
locally, an HTTPS hostname when deployed, never a bare IP (`ORDIN_WEBAUTHN_RP_ID`,
`ORDIN_WEBAUTHN_ORIGIN`). Suspension, lockout and the session rate limit apply to passkey
sign-in as to passwords. Lost-device recovery is the administrator turning the
requirement off; there is no recovery code yet.
