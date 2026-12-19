"""Gathering the facts `domain.integrity` decides on, for one version.

One place, because three asked the same question in three copies (the integrity route,
export, review) and E1 gave the question a second half: the original in the vault has a
digest and an anchor of its own, and a version verifies only if both do (ADR 0050).
"""
import asyncio
from dataclasses import dataclass, replace

import sqlalchemy as sa

from domain.enums import WorkingCopy
from domain.integrity import (
    AnchorFacts,
    OriginalFacts,
    Verification,
    VerificationState,
    VersionFacts,
    verify_original,
    verify_version,
)
from infra.anchor import ANCHOR_ORIGINAL

NOT_KEPT = "filed before original files were kept: only the working copy is held"
DERIVATIVE = "a redacted copy: it has no original file of its own"


async def version_record(conn, version_id: str) -> dict:
    """Everything about a version that checking it needs. The caller has already decided
    that the version may be seen."""
    return dict((await conn.execute(sa.text(
        "SELECT dv.id, dv.document_id, dv.version_no, dv.sha256, dv.sha3_512, dv.lifecycle_state, "
        "       dv.working_copy, dv.not_read_reason, dv.vault_sha256, dv.original_size, dv.original_kind, "
        "       dv.derived_from_version_id IS NOT NULL AS is_derivative, d.title, d.case_id, "
        "       a.content_sha256 AS anchored, a.seq, a.utc_ts AS anchored_at, "
        "       o.content_sha256 AS original_anchored, o.seq AS original_seq, o.utc_ts AS original_anchored_at, "
        "       EXISTS (SELECT 1 FROM disposition x WHERE x.version_id = dv.id) AS disposed "
        "FROM document_version dv JOIN document d ON d.id = dv.document_id "
        "LEFT JOIN anchor_record a ON a.version_id = dv.id AND a.action <> :original "
        "LEFT JOIN anchor_record o ON o.version_id = dv.id AND o.action = :original "
        "WHERE dv.id = :v"), {"v": version_id, "original": ANCHOR_ORIGINAL})).mappings().one())


@dataclass(frozen=True)
class Checked:
    verdict: Verification
    original: dict
    """What may be said about the original: kept or not, its digest, anchor and state."""


def _original_facts(row: dict, live: tuple | None) -> OriginalFacts:
    return OriginalFacts(
        recorded_sha256=row["vault_sha256"],
        anchor=AnchorFacts(row["original_anchored"]) if row["original_anchored"] else None,
        live_sha256=live[0] if live else None)


async def check_original(row: dict, vault) -> Verification:
    """The original alone, re-read in full. For the route that hands it over."""
    live = await asyncio.to_thread(vault.digests_of_stored, row["vault_sha256"], second=False)
    return verify_original(str(row["id"]), _original_facts(row, live))


async def check_version(row: dict, blobs, vault) -> Checked:
    """Re-read every stored byte of a version and decide. In a thread: an original can be
    gigabytes, and hashing it must not hold up every other request."""
    disposed = row["lifecycle_state"] == "disposed"
    has_original = row["vault_sha256"] is not None
    unread = row["working_copy"] != WorkingCopy.READY
    original_live = working_live = None
    if not disposed:
        if has_original:
            original_live = await asyncio.to_thread(
                vault.digests_of_stored, row["vault_sha256"], second=unread and row["sha3_512"] is not None)
        # With no working copy, the version's own digest IS the original's.
        working_live = original_live if unread else await asyncio.to_thread(
            blobs.digests_of_stored, row["sha256"])
    facts = _original_facts(row, original_live) if has_original else None
    verdict = verify_version(VersionFacts(
        version_id=str(row["id"]),
        lifecycle_state=row["lifecycle_state"],
        recorded_sha256=row["sha256"],
        anchor=AnchorFacts(row["anchored"]) if row["anchored"] else None,
        live_sha256=working_live[0] if working_live else None,
        disposition_recorded=bool(row["disposed"]),
        recorded_sha3_512=row["sha3_512"],
        live_sha3_512=working_live[1] if working_live else None,
        original=facts,
    ))
    if not has_original:
        note = DERIVATIVE if row["is_derivative"] else NOT_KEPT
        if verdict.state is VerificationState.VERIFIED and not row["is_derivative"]:
            verdict = replace(verdict, detail=f"{verdict.detail}; {NOT_KEPT}")
        return Checked(verdict, {"kept": False, "note": note})
    return Checked(verdict, {
        "kept": not disposed,
        "state": (verdict if disposed else verify_original(str(row["id"]), facts)).state.value,
        "sha256": row["vault_sha256"],
        "size": row["original_size"],
        "kind": row["original_kind"],
        "anchor_seq": row["original_seq"],
        "anchored_at": row["original_anchored_at"],
        "note": None,
    })
