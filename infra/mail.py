"""Alerts by e-mail - only when a mail server is configured (slice 14 P8, ADR 0042).

Off by default: Ordin runs offline, and nothing leaves the machine unless an operator sets
`ORDIN_SMTP_HOST`. When it is set, the worker mails each new notice to the e-mail address
of every active holder of the post it was addressed to.

**The e-mail says nothing of the case.** No reference, no name, no kind of event - only
that there is an alert and where to read it. A mailbox is outside Ordin's access control,
and a message on a phone's lock screen is read by whoever holds the phone.

Uses Python's own `smtplib`: no dependency.
"""
from __future__ import annotations

import logging
import smtplib
import ssl
from email.message import EmailMessage
from typing import Protocol

import sqlalchemy as sa

log = logging.getLogger("ordin.mail")

SUBJECT = "Ordin: you have a new alert"
BODY = ("There is a new alert for your post in Ordin.\n\n"
        "Sign in to read it. For the safety of the people in a case, this message says nothing "
        "about it.\n")
BATCH = 50


class MailProvider(Protocol):
    maturity: str

    def send(self, to: str, subject: str, body: str) -> None: ...


class NoMail:
    """The default: nothing is sent, and notices stay unmailed."""

    maturity = "mvp"
    production_adapter = "SmtpMailProvider configured by the operator"
    enabled = False

    def send(self, to: str, subject: str, body: str) -> None:  # pragma: no cover - never called
        raise RuntimeError("no mail server is configured")


class SmtpMailProvider:
    maturity = "mvp"
    production_adapter = "the department's mail relay, with DKIM and a monitored sender"
    enabled = True

    def __init__(self, *, host: str, port: int, sender: str, user: str = "", password: str = "",
                 starttls: bool = True, timeout: float = 10.0):
        self.host, self.port, self.sender = host, port, sender
        self.user, self.password, self.starttls, self.timeout = user, password, starttls, timeout

    def send(self, to: str, subject: str, body: str) -> None:
        message = EmailMessage()
        message["From"], message["To"], message["Subject"] = self.sender, to, subject
        message.set_content(body)
        with smtplib.SMTP(self.host, self.port, timeout=self.timeout) as smtp:
            if self.starttls:
                smtp.starttls(context=ssl.create_default_context())
            if self.user:
                smtp.login(self.user, self.password)
            smtp.send_message(message)


def mail_provider(settings) -> MailProvider:
    host = (settings.ordin_smtp_host or "").strip()
    if not host:
        return NoMail()
    return SmtpMailProvider(host=host, port=settings.ordin_smtp_port, sender=settings.ordin_smtp_from,
                            user=settings.ordin_smtp_user,
                            password=settings.ordin_smtp_password.get_secret_value(),
                            starttls=settings.ordin_smtp_starttls)


# Who a notice is for, as the Alerts page decides it (api/identity.py, MINE): the holders
# of the post it names - or, named to nobody, the administrators of the case's
# organization - never the person who acted, and a named person only while they hold
# that post.
_RECIPIENTS = (
    "SELECT DISTINCT u.email FROM notice n JOIN app_user u ON u.is_active AND u.email IS NOT NULL "
    "  AND u.id <> n.actor_id "
    "LEFT JOIN post p ON p.id = u.post_id LEFT JOIN case_record c ON c.id = n.case_id "
    "WHERE n.id = :n AND ("
    "  (n.recipient_post_id IS NOT NULL AND u.post_id = n.recipient_post_id "
    "     AND (n.recipient_user_id IS NULL OR u.id = n.recipient_user_id)) "
    "  OR (n.recipient_post_id IS NULL AND p.is_administrative AND p.organization_id = c.organization_id))")


async def send_pending_notices(conn, mailer) -> int:
    """Mail the oldest unmailed, unread notices, one at a time, each committed on its own:
    a failure later in the batch never sends an earlier one twice. Returns how many were
    mailed. A notice whose recipients have no address, or whose mail is refused, is
    stamped and not retried for ever; the error type is logged, never the address."""
    import asyncio

    if not getattr(mailer, "enabled", True):
        return 0
    ids = (await conn.execute(sa.text(
        "SELECT n.id FROM notice n WHERE n.emailed_at IS NULL AND n.seen_at IS NULL "
        "ORDER BY n.created_at LIMIT :b"), {"b": BATCH})).scalars().all()
    await conn.commit()
    sent = 0
    for notice_id in ids:
        claimed = (await conn.execute(sa.text(
            "SELECT id FROM notice WHERE id = :n AND emailed_at IS NULL FOR UPDATE SKIP LOCKED"),
            {"n": notice_id})).scalar_one_or_none()
        if claimed is None:
            await conn.commit()
            continue
        addresses = (await conn.execute(sa.text(_RECIPIENTS), {"n": notice_id})).scalars().all()
        delivered = 0
        for address in addresses:
            try:
                # Off the event loop: an SMTP exchange can take seconds.
                await asyncio.to_thread(mailer.send, address, SUBJECT, BODY)
                delivered += 1
            except Exception as exc:  # noqa: BLE001
                log.warning("alert mail refused", extra={"error_type": type(exc).__name__})
        await conn.execute(sa.text("UPDATE notice SET emailed_at = now() WHERE id = :i"), {"i": notice_id})
        await conn.commit()
        if delivered:
            sent += 1
    if sent:
        log.info("alerts mailed", extra={"notices": sent})
    return sent
