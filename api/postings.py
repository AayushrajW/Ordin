"""What a posting lets someone do beyond reading (slice 14): assign officers, set a
document's level, tag a case, and see a jurisdiction's counts.

Every route asks two questions in the same order: does `ordin.case_read` open this case
to you with originals (404 if not), and does your post hold the capability
(policies/capabilities, 403 naming it if not). Neither answer is written here.
"""
from __future__ import annotations

import logging
import uuid
from datetime import datetime, timezone

import sqlalchemy as sa
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from api.deps import policy as get_policy
from api.deps import require_capability, require_subject
from api.written import no_full_aadhaar
from domain.capabilities import OFFENCE_TAGS
from domain.capabilities import RANKS
from domain.enums import AuditAction
from domain.policy import Policy
from domain.subject import Subject
from infra.audit_log import append_audit
from infra.authz import capability_policy, classification_policy
from infra.notices import notify
from infra.disclosure import UNMASKED_SQL, unmask_params

log = logging.getLogger("ordin.api.postings")
router = APIRouter(tags=["postings"])
NOT_FOUND = HTTPException(status_code=404, detail="not_found")


async def _open_case(conn, policy: Policy, subject: Subject, case_id: str) -> None:
    """404 unless the read policy gives this subject the case's originals."""
    from api.documents import _case_disclosure, _require_original

    try:
        uuid.UUID(case_id)
    except ValueError:
        raise NOT_FOUND
    _require_original(
        await _case_disclosure(conn, policy, subject, case_id, datetime.now(timezone.utc))
    )


# --- assigning investigating officers ---------------------------------------------


class OfficerRequest(BaseModel):
    user_id: uuid.UUID


@router.get("/cases/{case_id}/officers")
async def case_officers(
    case_id: str, request: Request,
    subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy),
):
    """Who is on this case, and who in its station could be put on it."""
    async with request.app.state.engine.connect() as conn:
        await _open_case(conn, policy, subject, case_id)
        await require_capability(conn, subject, "case.assign", resource_id=case_id)
        await conn.commit()
        assigned = (await conn.execute(sa.text(
            "SELECT u.id, u.display_name, p.title, a.valid_from FROM case_assignment a "
            "JOIN app_user u ON u.id = a.user_id AND u.post_id = a.post_id AND u.is_active "
            "JOIN post p ON p.id = a.post_id "
            "WHERE a.case_id = :c AND a.scope = 'station' AND (a.valid_to IS NULL OR a.valid_to > now()) "
            "ORDER BY u.display_name"), {"c": case_id})).mappings().all()
        available = (await conn.execute(sa.text(
            "SELECT u.id, u.display_name, p.title, p.rank FROM app_user u JOIN post p ON p.id = u.post_id "
            "JOIN case_record c ON c.organization_id = p.organization_id "
            "                  AND c.jurisdiction_id = p.jurisdiction_id "
            "WHERE c.id = :c AND u.is_active AND p.kind = ANY(:kinds) "
            "  AND NOT p.is_administrative AND NOT p.is_reviewer "
            "ORDER BY u.display_name"),
            # Someone who can carry an investigation: designated on it, and able to move it.
            {"c": case_id, "kinds": capability_policy().kinds_with("case.designated", "case.move")},
        )).mappings().all()
        tags = (await conn.execute(sa.text("SELECT offence_tags FROM case_record WHERE id = :c"),
                                   {"c": case_id})).scalar_one() or []
    held = {str(r["id"]) for r in assigned}
    # Only those whose post meets what the case requires (policies/offence_rules, P8): an
    # IT Act case offers Inspectors and above, and says why.
    from infra.offence_rules import offence_rules

    rules = offence_rules()
    rule = rules.refusal(tags, None)
    available = [r for r in available if rules.refusal(tags, r["rank"]) is None]
    return {
        "requires": None if rule is None else {
            "rank": next(name for name, n in RANKS.items() if n == rule.min_rank).replace("_", " ").title(),
            "source": rule.source},
        "assigned": [{"user_id": str(r["id"]), "display_name": r["display_name"],
                      "title": r["title"], "since": r["valid_from"].isoformat()} for r in assigned],
        "available": [{"user_id": str(r["id"]), "display_name": r["display_name"], "title": r["title"]}
                      for r in available if str(r["id"]) not in held],
    }


@router.post("/cases/{case_id}/officers", status_code=201)
async def assign_officer(
    case_id: str, body: OfficerRequest, request: Request,
    subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy),
):
    """Put an officer of the station on the case. Same checks as an administrator's
    designation: the read policy must say it opens the case, or nothing is written."""
    from api.admin import _designate

    async with request.app.state.engine.begin() as conn:
        await _open_case(conn, policy, subject, case_id)
        await require_capability(conn, subject, "case.assign", resource_id=case_id)
        created = await _designate(conn, case_id=case_id, user_id=str(body.user_id),
                                   by=subject.user_id, policy=policy)
        if created:
            row = (await conn.execute(sa.text(
                "SELECT a.id, a.post_id FROM case_assignment a WHERE a.case_id = :c AND a.user_id = :u "
                "AND a.scope = 'station' ORDER BY a.valid_from DESC LIMIT 1"),
                {"c": case_id, "u": str(body.user_id)})).one()
            await notify(conn, kind="access_given", case_id=case_id, actor_id=subject.user_id,
                         object_id=str(row.id), post_ids=[str(row.post_id)], user_id=str(body.user_id))
    log.info("officer assigned", extra={"actor": subject.user_id, "case_id": case_id,
                                        "user_id": str(body.user_id)})
    return {"assigned": True, "already": not created}


@router.delete("/cases/{case_id}/officers/{user_id}")
async def unassign_officer(
    case_id: str, user_id: uuid.UUID, request: Request,
    subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy),
):
    """End a designation. The row stays, closed: it says who could see what, and when."""
    async with request.app.state.engine.begin() as conn:
        await _open_case(conn, policy, subject, case_id)
        await require_capability(conn, subject, "case.assign", resource_id=case_id)
        closed = (await conn.execute(sa.text(
            "UPDATE case_assignment SET valid_to = now() WHERE case_id = :c AND user_id = :u "
            "AND (valid_to IS NULL OR valid_to > now()) RETURNING id"),
            {"c": case_id, "u": str(user_id)})).scalars().all()
        if not closed:
            raise HTTPException(status_code=404, detail="no_live_assignment")
        await append_audit(conn, case_id=case_id, actor_id=subject.user_id,
                           action=AuditAction.ASSIGNMENT_CHANGED, object_type="app_user",
                           object_id=str(user_id))
    return {"ended": True}


# --- document levels ----------------------------------------------------------------


class LevelRequest(BaseModel):
    level: int = Field(ge=0, le=3)
    reason: str = Field(max_length=1000)

    @field_validator("reason")
    @classmethod
    def _written(cls, value: str) -> str:
        if len(value.strip()) < 10:
            raise ValueError("write the reason, at least 10 characters")
        return no_full_aadhaar(value.strip())


async def _change_level(conn, *, case_id: str, document_id: str, old: int, new: int,
                        reason: str, actor_id: str) -> None:
    await conn.execute(sa.text("UPDATE document SET level = :l WHERE id = :d"),
                       {"l": new, "d": document_id})
    await conn.execute(sa.text(
        "INSERT INTO document_level_change (id, document_id, from_level, to_level, reason, actor_id) "
        "VALUES (gen_random_uuid(), :d, :f, :t, :r, :u)"),
        {"d": document_id, "f": old, "t": new, "r": reason, "u": actor_id})
    # The chain carries the document's id and the act, never the reason (invariant 4).
    await append_audit(conn, case_id=case_id, actor_id=actor_id,
                       action=AuditAction.DOCUMENT_LEVEL_CHANGED, object_type="document",
                       object_id=document_id)


@router.post("/documents/{document_id}/level")
async def change_level(
    document_id: uuid.UUID, body: LevelRequest, request: Request,
    subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy),
):
    """Raise or lower one document's level, with a written reason that is kept.

    Never below the floor its class and case give it (policies/classification): a witness
    statement cannot be lowered to routine by anybody.
    """
    async with request.app.state.engine.begin() as conn:
        # The case first, in the order tagging takes them. Waiting on the document alone
        # would go on with the tags as they were before the wait, and the old floor.
        await conn.execute(sa.text(
            "SELECT 1 FROM case_record c JOIN document d ON d.case_id = c.id WHERE d.id = :d FOR SHARE OF c"),
            {"d": str(document_id)})
        row = (await conn.execute(sa.text(
            f"SELECT d.case_id, d.level, d.doc_class, c.offence_tags, {UNMASKED_SQL} AS open FROM document d "
            "JOIN case_record c ON c.id = d.case_id WHERE d.id = :d AND d.level <= :lvl "
            "FOR UPDATE OF d"), {"d": str(document_id), **unmask_params(subject), "lvl": subject.max_level})).mappings().one_or_none()
        if row is None:
            raise NOT_FOUND
        case_id, old = str(row["case_id"]), row["level"]
        await _open_case(conn, policy, subject, case_id)
        if body.level == old:
            raise HTTPException(status_code=409, detail="level_unchanged")
        await require_capability(
            conn, subject,
            "document.level.raise" if body.level > old else "document.level.lower",
            resource_id=case_id,
        )
        # Taking a document out of L3 shows its identity to everyone who reads L2, so it
        # is asked of somebody who has opened it, with a reason, and been reported.
        if body.level < old and not row["open"]:
            raise HTTPException(status_code=403, detail="identity_masked")
        floor = classification_policy().floor(row["doc_class"], row["offence_tags"])
        if body.level < floor:
            raise HTTPException(status_code=409, detail=f"below_floor:{floor}")
        await _change_level(conn, case_id=case_id, document_id=str(document_id), old=old,
                            new=body.level, reason=body.reason, actor_id=subject.user_id)
    return {"level": body.level, "was": old, "readable_by_you": body.level <= subject.max_level}


# --- what a case involves -------------------------------------------------------------


class TagsRequest(BaseModel):
    offence_tags: list[str] = Field(min_length=1, max_length=len(OFFENCE_TAGS))

    @field_validator("offence_tags")
    @classmethod
    def _known(cls, value: list[str]) -> list[str]:
        if set(value) - set(OFFENCE_TAGS):
            raise ValueError(f"must be among {OFFENCE_TAGS}")
        return sorted(set(value))


@router.post("/cases/{case_id}/offence-tags")
async def add_offence_tags(
    case_id: str, body: TagsRequest, request: Request,
    subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy),
):
    """Record what a case involves, raising every document it holds to the new floor.

    Adds only. Removing a protective tag would leave documents at L3 with nothing saying
    why, and is not something this build offers.
    """
    async with request.app.state.engine.begin() as conn:
        await _open_case(conn, policy, subject, case_id)
        await require_capability(conn, subject, "document.level.raise", resource_id=case_id)
        from infra.offence_rules import investigators_below

        # Tagging must not put the case in breach silently: whoever works it below the
        # rank the new tags require is taken off first, by the SHO (P8).
        current = (await conn.execute(sa.text("SELECT offence_tags FROM case_record WHERE id = :c FOR UPDATE"),
                                      {"c": case_id})).scalar_one() or []
        if await investigators_below(conn, case_id=case_id, tags=sorted(set(current) | set(body.offence_tags))):
            raise HTTPException(status_code=409, detail="rank_below_required")
        tags = (await conn.execute(sa.text(
            "UPDATE case_record SET offence_tags = ("
            "  SELECT array_agg(DISTINCT t ORDER BY t) FROM unnest(offence_tags || CAST(:t AS text[])) t) "
            "WHERE id = :c RETURNING offence_tags"),
            {"t": body.offence_tags, "c": case_id})).scalar_one()
        raised = 0
        for row in (await conn.execute(sa.text(
                "SELECT id, level, doc_class FROM document WHERE case_id = :c FOR UPDATE"),
                {"c": case_id})).mappings().all():
            floor = classification_policy().floor(row["doc_class"], tags)
            if row["level"] < floor:
                await _change_level(
                    conn, case_id=case_id, document_id=str(row["id"]), old=row["level"], new=floor,
                    reason="Raised with the case: tagged " + ", ".join(body.offence_tags),
                    actor_id=subject.user_id)
                raised += 1
    return {"offence_tags": list(tags), "documents_raised": raised}


# --- supervision ------------------------------------------------------------------


@router.get("/supervision/overview")
async def supervision_overview(request: Request, subject: Subject = Depends(require_subject)):
    """Counts for every station beneath this post's jurisdiction. No reference, no name.

    The aggregate is bounded by the post's own organization and jurisdiction inside the
    query (invariant 1). It includes sealed cases in the totals only, never apart: a DIG
    is told how many cases a station carries, not that one of them is sealed.
    """
    async with request.app.state.engine.connect() as conn:
        await require_capability(conn, subject, "supervision.counts",
                                 resource_type="jurisdiction", resource_id=subject.jurisdiction_id)
        await conn.commit()
        rows = (await conn.execute(sa.text(
            "SELECT j.id, j.name, j.level, "
            "  count(c.id) AS cases, "
            "  count(c.id) FILTER (WHERE c.state = 'registered') AS registered, "
            "  count(c.id) FILTER (WHERE c.state NOT IN ('registered', 'closed')) AS in_progress, "
            "  count(c.id) FILTER (WHERE c.state = 'closed') AS closed, "
            "  count(c.id) FILTER (WHERE c.state <> 'closed' AND NOT EXISTS ("
            "    SELECT 1 FROM case_assignment a JOIN app_user u ON u.id = a.user_id AND a.scope = 'station' "
            "      AND u.post_id = a.post_id AND u.is_active "
            "    WHERE a.case_id = c.id AND (a.valid_to IS NULL OR a.valid_to > now()))) AS unassigned "
            "FROM jurisdiction j LEFT JOIN case_record c "
            "  ON c.jurisdiction_id = j.id AND (c.organization_id = CAST(:org AS uuid) OR :all) "
            "WHERE (j.id = ANY(CAST(:scope AS uuid[])) OR :all) "
            "GROUP BY j.id, j.name, j.level ORDER BY j.name"),
            {"org": subject.organization_id, "scope": sorted(subject.jurisdiction_scope),
             "all": subject.exploring})).mappings().all()
    stations = [{"name": r["name"], "level": r["level"], "cases": r["cases"],
                 "registered": r["registered"], "in_progress": r["in_progress"],
                 "closed": r["closed"], "unassigned": r["unassigned"]}
                for r in rows if r["cases"] or r["level"] == "station"]
    return {
        "jurisdictions": stations,
        "totals": {k: sum(s[k] for s in stations)
                   for k in ("cases", "registered", "in_progress", "closed", "unassigned")},
        "note": "Counts only. Opening a case needs your post's read access or a grant for that case.",
    }
