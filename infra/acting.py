"""Who is really acting, while an administrator views the system as someone else
(explore mode only, ADR 0043).

Set for one request by `api/deps.require_subject`. `infra/audit_log.append_audit` and
`infra/decisions.record_decision` read it, so every row written while viewing names the
administrator - never the person being shown. A request runs in its own task, so the
value does not outlive it.
"""
from contextvars import ContextVar

acting_viewer: ContextVar[str | None] = ContextVar("acting_viewer", default=None)
