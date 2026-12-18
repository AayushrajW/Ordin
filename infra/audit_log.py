"""Appending to the audit chain.

`domain/audit.py` has computed the hashes since slice 2 and nothing in the running
system called it: the chain was verified by tests over rows the tests themselves
inserted. Slice 5b is the first action worth recording — a person taking
responsibility for a value — so this is where the application starts writing.

Two things here are load-bearing.

**The advisory lock.** Appending means reading the current head and committing to it.
Two concurrent appends that both read head *N* would both write `prev_row_hash = N`,
producing a fork that `verify_chain` reports as broken at the second row — a
correctness failure that looks exactly like tampering, which is the worst possible
false positive for this table. `pg_advisory_xact_lock` serialises appenders for the
remainder of the transaction. It is a Postgres primitive, not a scheme: CLAUDE.md
forbids inventing cryptography, and it would equally forbid inventing concurrency
control.

**The time is the database's** (ADR 0048). A row used to take its time from whichever
process wrote it - api, worker, a script - or from the caller, so two processes with
skewed clocks could stamp a later row of the chain with an earlier time. Now the time
is read from Postgres (`clock_timestamp()`) *after* the chain lock is taken, so chain
order and time order come from the same place and cannot disagree. A row is never
stamped before the row it follows: if the database host's clock steps back, the row
takes its predecessor's time and the step is logged (a count, never content).

**The timestamp is committed as a string.** The digest covers `utc_ts` in ISO-8601,
and the column is `timestamptz`, so the two must round-trip identically or every
verification fails. The value is read once and used for both, rather than left to a
column default, for that reason: a default would be committed to under one rendering
and read back under another.

Invariant 4 governs what may go in — `case_id, actor_id, action, object_type,
object_id, utc_ts` and nothing else. There is no parameter here for a note, and
adding one would be the change that puts a party name on the chain.
"""
import logging
from datetime import timezone

import sqlalchemy as sa

from domain.audit import GENESIS_HASH, AuditPayload, compute_row_hash
from domain.enums import AuditAction

# One arbitrary, stable key identifying "the audit chain" to Postgres. Any appender
# in any process takes the same lock; nothing else in the build takes an advisory lock.
_CHAIN_LOCK_KEY = 8_713_301
log = logging.getLogger("ordin.audit")


async def append_audit(
    conn,
    *,
    case_id: str,
    actor_id: str,
    action: AuditAction,
    object_type: str,
    object_id: str,
) -> str:
    """Append one row and return its hash. Never updates; the grant forbids it."""
    await conn.execute(sa.text("SELECT pg_advisory_xact_lock(:k)"), {"k": _CHAIN_LOCK_KEY})

    head = (
        await conn.execute(
            sa.text("SELECT row_hash, utc_ts, clock_timestamp() AS now "
                    "FROM audit_event ORDER BY seq DESC LIMIT 1")
        )
    ).mappings().first()
    prev = head["row_hash"] if head else GENESIS_HASH
    # The database clock, read under the lock (ADR 0048). timestamptz keeps
    # microseconds, so the ISO string the digest covers round-trips exactly.
    moment = (head["now"] if head else
              (await conn.execute(sa.text("SELECT clock_timestamp()"))).scalar_one())
    moment = moment.astimezone(timezone.utc)
    if head and moment < head["utc_ts"]:
        log.warning("database clock behind the audit head; row stamped with the head's time")
        moment = head["utc_ts"].astimezone(timezone.utc)
    # While an administrator views as someone, the row is theirs, not the person shown.
    from infra.acting import acting_viewer

    actor_id = acting_viewer.get() or actor_id
    payload = AuditPayload(
        case_id=str(case_id),
        actor_id=str(actor_id),
        action=action,
        object_type=object_type,
        object_id=str(object_id),
        utc_ts=moment.isoformat(),
    )
    row_hash = compute_row_hash(prev, payload)

    await conn.execute(
        sa.text(
            "INSERT INTO audit_event "
            "(case_id, actor_id, action, object_type, object_id, utc_ts, "
            " prev_row_hash, row_hash) "
            "VALUES (:c, :a, :act, :ot, :oi, :ts, :prev, :hash)"
        ),
        {
            "c": payload.case_id,
            "a": payload.actor_id,
            "act": payload.action.value,
            "ot": payload.object_type,
            "oi": payload.object_id,
            "ts": moment,
            "prev": prev,
            "hash": row_hash,
        },
    )
    return row_hash
