"""Outgoing e-mail, optional (slice 13). Standard library `smtplib`, no dependency.

Ordin runs offline by default and works without e-mail: an administrator issues a
temporary password instead. When ORDIN_SMTP_HOST is set, "forgot password" e-mails a
single-use reset link. Logs say only that a message was or was not sent - never the
recipient's address and never the link (invariant 12).
"""
from __future__ import annotations

import logging
import smtplib
import ssl
from dataclasses import dataclass, field
from email.message import EmailMessage

log = logging.getLogger("ordin.mailer")


@dataclass
class OutgoingMail:
    to: str
    subject: str
    body: str


class Mailer:
    maturity = "mvp"
    production_adapter = "the agency's own mail relay"

    def send(self, mail: OutgoingMail) -> bool:  # pragma: no cover - interface
        raise NotImplementedError


@dataclass
class SmtpMailer(Mailer):
    host: str
    port: int
    sender: str
    username: str = ""
    password: str = ""
    starttls: bool = True

    def send(self, mail: OutgoingMail) -> bool:
        message = EmailMessage()
        message["From"], message["To"], message["Subject"] = self.sender, mail.to, mail.subject
        # 7-bit, not quoted-printable: QP turned "=" into "=3D" and soft-wrapped the reset
        # link, which plain-text mail viewers then showed broken (found by deploying).
        message.set_content(mail.body, cte="7bit" if mail.body.isascii() else "8bit")
        try:
            with smtplib.SMTP(self.host, self.port, timeout=15) as smtp:
                if self.starttls:
                    smtp.starttls(context=ssl.create_default_context())
                if self.username:
                    smtp.login(self.username, self.password)
                smtp.send_message(message)
            return True
        except Exception as exc:  # noqa: BLE001 - the type only; a message may carry the address
            log.warning("mail not sent", extra={"error_type": type(exc).__name__})
            return False


@dataclass
class CapturingMailer(Mailer):
    """For tests: keeps what would have been sent."""

    sent: list[OutgoingMail] = field(default_factory=list)

    def send(self, mail: OutgoingMail) -> bool:
        self.sent.append(mail)
        return True


def build_mailer(settings) -> Mailer | None:
    if not settings.ordin_smtp_host.strip():
        return None
    return SmtpMailer(
        host=settings.ordin_smtp_host.strip(), port=settings.ordin_smtp_port,
        sender=settings.ordin_smtp_from, username=settings.ordin_smtp_username,
        password=settings.ordin_smtp_password.get_secret_value(), starttls=settings.ordin_smtp_starttls,
    )
