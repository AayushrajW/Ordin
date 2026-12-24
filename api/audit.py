"""The auditor's view of the access logs (slice 14 P8, ADR 0042).

An auditor post (`audit.read`) reads, for cases at or beneath its jurisdiction and in its
own organization:

  - the audit chain: who did what to which case, and when - the actor's name and post,
    the action, the case reference, the kind of object. Never the object's id, which
    would let a reader walk from a log line to a document;
  - the policy decisions on those cases: who asked, for what, which policy and rule
    decided, allow or deny. Never a purpose, a reason, or anything a person typed.

The area is a predicate in each query - counts included - not a filter afterwards
(invariant 1). The auditor reaches no case: there is no `case_read` rule for it.
"""
from __future__ import annotations

from datetime import datetime

import sqlalchemy as sa
from fastapi import APIRouter, Depends, Query, Request

from api.deps import require_capability, require_subject
from domain.subject import Subject

router = APIRouter(tags=["audit"])

# Cases in the auditor's area: its organization, and a station at or beneath its post.
# Explore mode (development only, ADR 0043): every area of every organization.
_IN_AREA = ("(:all OR (c.organization_id = CAST(:o AS uuid) "
            "AND CAST(c.jurisdiction_id AS text) = ANY(CAST(:area AS text[]))))")


def _filters(case_reference: str | None, action: str | None, since: datetime | None,
             until: datetime | None, time_col: str) -> tuple[str, dict]:
    clauses, params = [], {}
    if case_reference:
        clauses.append("c.reference ILIKE :ref")
        params["ref"] = f"%{case_reference.strip()[:60]}%"
    if action:
        clauses.append("{action} = :action")
        params["action"] = action.strip()[:60]
    if since:
        clauses.append(f"{time_col} >= :since")
        params["since"] = since
    if until:
        clauses.append(f"{time_col} < :until")
        params["until"] = until
    return "".join(f" AND {c}" for c in clauses), params



async def _witness(conn, settings, points) -> dict:
    """The outside witness (ADR 0061): which authority, how far its stamps reach, and whether every
    stored stamp still names its checkpoint. The newest stamp's signature is checked when the
    authority's certificate is configured; the others by digest, which is what a rewrite breaks."""
    from urllib.parse import urlparse

    from infra.checkpoints import checkpoint_payload
    from infra.timestamps import check_stamp

    rows = (await conn.execute(sa.text(
        "SELECT seq, token, gen_time FROM checkpoint_timestamp ORDER BY seq"))).mappings().all()
    by_seq = {p.seq: p for p in points}
    problem, signature = False, None
    for i, row in enumerate(rows):
        point = by_seq.get(row["seq"])
        if point is None:
            problem = bool(points)  # unsigned here: nothing to compare against, not a finding
            continue
        newest = i == len(rows) - 1
        checked = check_stamp(row["seq"], checkpoint_payload(seq=point.seq, row_hash=point.row_hash,
                                                             signed_at=point.signed_at, key_id=point.key_id),
                              bytes(row["token"]), settings.ordin_tsa_ca_file if newest else "")
        problem = problem or not checked.ok
        if newest:
            signature = checked.signature_checked
    last = rows[-1] if rows else None
    return {"configured": bool(settings.ordin_tsa_url),
            "authority": urlparse(settings.ordin_tsa_url).hostname if settings.ordin_tsa_url else None,
            "stamped": len(rows), "through_seq": last["seq"] if last else None,
            "last_at": last["gen_time"].isoformat() if last else None,
            "signature_checked": signature, "problem": problem}

@router.get("/audit")
async def audit_log(
    request: Request,
    case_reference: str | None = Query(default=None, max_length=60),
    action: str | None = Query(default=None, max_length=60),
    since: datetime | None = None,
    until: datetime | None = None,
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0, le=100_000),
    subject: Subject = Depends(require_subject),
):
    """The access logs of this auditor's area, newest first."""
    from infra.checkpoints import Checkpoint, verify_checkpoints
    from infra.signing import LocalEd25519Signer

    async with request.app.state.engine.connect() as conn:
        await require_capability(conn, subject, "audit.read", resource_type="audit",
                                 resource_id=subject.jurisdiction_id)
        await conn.commit()
        scope = {"o": subject.organization_id, "area": sorted(subject.jurisdiction_scope),
                 "all": subject.exploring}

        extra, params = _filters(case_reference, action, since, until, "e.utc_ts")
        extra = extra.replace("{action}", "e.action")
        base = ("FROM audit_event e JOIN case_record c ON CAST(c.id AS text) = e.case_id "
                "LEFT JOIN app_user u ON CAST(u.id AS text) = e.actor_id LEFT JOIN post p ON p.id = u.post_id "
                f"WHERE {_IN_AREA}{extra}")
        total = (await conn.execute(sa.text(f"SELECT count(*) {base}"), {**scope, **params})).scalar_one()
        events = (await conn.execute(sa.text(
            "SELECT e.seq, e.utc_ts, e.action, e.object_type, c.reference, u.display_name AS actor, "
            f"p.title AS post {base} ORDER BY e.seq DESC LIMIT :lim OFFSET :off"),
            {**scope, **params, "lim": limit, "off": offset})).mappings().all()

        dextra, dparams = _filters(case_reference, action, since, until, "d.decided_at")
        dextra = dextra.replace("{action}", "d.action")
        dbase = ("FROM policy_decision d JOIN case_record c ON CAST(c.id AS text) = d.resource_id "
                 "LEFT JOIN app_user u ON u.id = d.subject_user_id LEFT JOIN post p ON p.id = d.subject_post_id "
                 f"WHERE d.resource_type = 'case' AND {_IN_AREA}{dextra}")
        total_decisions = (await conn.execute(sa.text(f"SELECT count(*) {dbase}"), {**scope, **dparams})).scalar_one()
        decisions = (await conn.execute(sa.text(
            "SELECT d.seq, d.decided_at, d.action, d.effect, d.policy_id, d.policy_version, d.rule_id, "
            f"       c.reference, u.display_name AS actor, p.title AS post {dbase} "
            "ORDER BY d.seq DESC LIMIT :lim OFFSET :off"),
            {**scope, **dparams, "lim": limit, "off": offset})).mappings().all()

        key = request.app.state.settings.ordin_signing_key.get_secret_value().strip()
        if key:
            # Only the rows the checkpoints sign: the cost follows the checkpoints, not the
            # length of the whole chain (P8 review).
            points = [Checkpoint(seq=r["seq"], row_hash=r["row_hash"], signed_at=r["signed_at"],
                                 key_id=r["key_id"], signature=r["signature"])
                      for r in (await conn.execute(sa.text(
                          "SELECT seq, row_hash, signed_at, key_id, signature FROM audit_checkpoint"))).mappings()]
            signed = {r[0]: r[1] for r in await conn.execute(sa.text(
                "SELECT seq, row_hash FROM audit_event WHERE seq = ANY(:s)"), {"s": [p.seq for p in points]})}
            report = verify_checkpoints(signed, points, LocalEd25519Signer(key).public_key_b64)
            chain = "intact" if not report.problems else "altered"
        else:
            chain = "unsigned"
            points = []
        witness = await _witness(conn, request.app.state.settings, points)
        if witness["problem"]:
            chain = "altered"

    return {
        "chain": chain,
        "witness": {k: v for k, v in witness.items() if k != "problem"},
        "total_events": total,
        "total_decisions": total_decisions,
        "events": [{"seq": r["seq"], "at": r["utc_ts"].isoformat(), "action": r["action"],
                    "object_type": r["object_type"], "case_reference": r["reference"],
                    "actor": r["actor"], "post": r["post"]} for r in events],
        "decisions": [{"seq": r["seq"], "at": r["decided_at"].isoformat(), "action": r["action"],
                       "effect": r["effect"], "policy": f"{r['policy_id']} v{r['policy_version']}",
                       "rule": r["rule_id"], "case_reference": r["reference"], "actor": r["actor"],
                       "post": r["post"]} for r in decisions],
    }
