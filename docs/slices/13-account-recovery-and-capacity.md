# Slice 13 — Account recovery, email, backup codes, capacity

Asked for by the builder on 2026-12-14 ("build password reset and the rest"), after the
deployment check found these gaps. Touches authentication, so written down first.

| Step | What | Acceptance test |
|---|---|---|
| R1 | An officer changes their own password in Settings (current password required); all their other sessions end | the old password stops working; a wrong current password changes nothing |
| R2 | The administrator issues a one-time temporary password from the accounts table; it must be replaced at the next sign-in before anything else opens | a temporary-password session reaches only the change-password page |
| R3 | "Forgot password" by email, only when SMTP is configured (stdlib `smtplib`, no dependency): a single-use reset link, 30 minutes, stored hashed. The same answer whether or not the address exists | an unknown address and a known one get identical responses; a used or expired link is refused |
| R4 | Backup codes for an account that requires its fingerprint: ten one-time codes, shown once, stored hashed, accepted in place of the passkey at the second step | a code works once; a regenerated set invalidates the old one |
| R5 | Workers can be scaled (`--scale worker=N`); the queue already uses `FOR UPDATE SKIP LOCKED` | two workers process two documents at once without duplicate work |

Sessions end on a password change by recording `password_changed_at` and refusing any
session token issued before it - the token carries its issue time already, or gains one.
