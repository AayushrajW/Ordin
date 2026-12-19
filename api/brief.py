"""The case, and one document, at a glance (ADR 0053).

Nothing here is generated or judged. Each figure is a query, each passage a slice of the
text with its position, and what could not be counted or read is said rather than left out.

The gates are those of the pages it summarises, in their order: the read policy first,
originals only, then levels and unopened identities inside each query. Where the case
protects somebody's identity every name is withheld from every part alike, and so is all
that could carry one: titles, descriptions, values and passages.

A draft value is never among the facts of a case. It is counted as waiting for a person.
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone

import sqlalchemy as sa
from anyio import to_thread
from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel

from api.ask import Officer, _who
from api.cases import _class_counts
from api.custody import _items
from api.deps import policy as get_policy
from api.deps import require_subject
from api.documents import ReadingOut, _require_original, _resolve_version, reading_of
from api.identity import safe_to_show
from api.people import names_protected
from api.postings import _open_case
from domain.brief import FIELD_KEYS, STATUTORY_KEY, KnownObject, bare_name, find_marks, is_system_key, key_passages
from domain.capabilities import MAX_LEVEL
from domain.completeness import assess, stages_ahead
from domain.custody import CustodyState
from domain.enums import CaseState
from domain.pii import FindingKind, KnownValue
from domain.policy import Policy
from domain.subject import Subject
from infra.disclosure import UNMASKED_SQL, readable_ocr_text, unmask_params
from infra.pipeline import MAX_STAGE_ATTEMPTS

log = logging.getLogger("ordin.api.brief")
router = APIRouter(tags=["brief"])

# Each list is capped, and every answer carries the full count beside it.
MOST_EVENTS = 30
MOST_WAITING = 20
MOST_FACTS = 40
# Past this many characters a text is not searched, and the answer says how many were left.
MOST_TEXT = 1_000_000


# --- the case -------------------------------------------------------------------------


class ClassCount(BaseModel):
    doc_class: str
    count: int


class Expected(BaseModel):
    doc_class: str
    label: str
    required: int
    present: int
    blocking: bool


class NextStage(BaseModel):
    """`percent` is `satisfied` of `total`, rounded, and nothing else."""

    target_state: str
    percent: int | None
    satisfied: int
    total: int
    present: list[Expected]
    missing: list[Expected]


class Completeness(BaseModel):
    # "level": the count covers every document, so a post that may not read every level is
    # not told it. Exactly where /cases/{id}/completeness refuses.
    withheld: str | None = None
    policy: str
    stages: list[NextStage] = []


class CasePerson(BaseModel):
    person_id: str
    role: str
    display_name: str | None


class SeizedObjects(BaseModel):
    total: int
    by_state: dict[str, int]
    # In the Malkhana with no room written down. None for a reader outside the organization
    # that keeps them, who is never told where an object is kept.
    no_place: int | None


class WaitingDocument(BaseModel):
    document_id: str
    version_id: str
    # None where the case protects an identity: files are named after people.
    title: str | None
    doc_class: str
    drafts: int
    review: str | None
    unread: bool
    failed: bool


class Waiting(BaseModel):
    drafts: int
    reviews_pending: int
    reviews_doubtful: int
    unread: int
    failed: int
    # Kept and anchored, of a kind this system does not read. Nothing to wait for.
    not_readable: int
    # Protected and not opened by this reader: in none of the figures above.
    not_opened: int
    documents: list[WaitingDocument]
    documents_total: int


class Event(BaseModel):
    kind: str  # registered | filed | seized | moved | stage
    at: datetime
    # A day somebody wrote down, with no time of day.
    day_only: bool
    detail: str | None
    doc_class: str | None
    document_id: str | None
    item_id: str | None


class VerifiedFact(BaseModel):
    document_id: str
    version_id: str
    field_id: str
    title: str | None
    doc_class: str
    field_key: str
    value: str | None
    verified_by: str | None
    verified_at: datetime | None


class StoryPart(BaseModel):
    document_id: str
    version_id: str
    title: str
    doc_class: str
    passages: list[str]


class CaseBrief(BaseModel):
    case_id: str
    reference: str
    state: str
    # None when no change of stage was ever recorded: never a guess.
    state_since: datetime | None
    offence_tags: list[str]
    names_withheld: bool
    documents: int
    by_class: list[ClassCount]
    completeness: Completeness
    people: list[CasePerson]
    officers: list[Officer]
    objects: SeizedObjects
    waiting: Waiting
    timeline: list[Event]
    timeline_total: int
    facts: list[VerifiedFact]
    facts_total: int
    # What the documents say, in their own words. Empty where names are withheld.
    story: list[StoryPart]
    story_documents: int


@router.get("/cases/{case_id}/brief")
async def case_brief(case_id: str, request: Request, subject: Subject = Depends(require_subject),
                     policy: Policy = Depends(get_policy)) -> CaseBrief:
    async with request.app.state.engine.connect() as conn:
        await _open_case(conn, policy, subject, case_id)
        await conn.commit()
        withheld = await names_protected(conn, case_id)
        scope = {"c": case_id, "named": not withheld, **unmask_params(subject)}
        case = (await conn.execute(sa.text(
            "SELECT reference, state, offence_tags, created_at, organization_id, "
            "  (SELECT max(a.utc_ts) FROM audit_event a WHERE a.case_id = CAST(c.id AS text) "
            "     AND a.action = 'case_state_changed') AS changed_at "
            "FROM case_record c WHERE id = :c"), scope)).mappings().one()
        state = CaseState(case["state"])
        by_class = (await conn.execute(sa.text(
            "SELECT doc_class, count(*) AS count FROM document d WHERE d.case_id = :c AND d.level <= :lvl "
            "GROUP BY doc_class ORDER BY count(*) DESC, doc_class"), scope)).mappings().all()
        people = (await conn.execute(sa.text(
            "SELECT id, role, CASE WHEN :named THEN display_name END AS display_name "
            "FROM party WHERE case_id = :c AND withdrawn_at IS NULL ORDER BY role, recorded_at NULLS FIRST, id"),
            scope)).mappings().all()
        timeline, timeline_total = await _timeline(conn, scope, state)
        story, story_documents = ([], 0) if withheld else await _story(conn, scope)
        facts, facts_total = await _facts(conn, scope, case["reference"], withheld)
        return CaseBrief(
            case_id=case_id, reference=case["reference"], state=state.value,
            state_since=case["changed_at"] or (case["created_at"] if state is CaseState.REGISTERED else None),
            offence_tags=list(case["offence_tags"] or []), names_withheld=withheld,
            documents=sum(r["count"] for r in by_class), by_class=[ClassCount(**r) for r in by_class],
            completeness=await _completeness(conn, case_id, state, subject, request.app.state.completeness),
            people=[CasePerson(person_id=str(p["id"]), role=p["role"], display_name=p["display_name"]) for p in people],
            officers=(await _who(conn, case_id)).officers,
            objects=await _objects(conn, case_id, subject, str(case["organization_id"])),
            waiting=await _waiting(conn, scope),
            timeline=timeline, timeline_total=timeline_total, facts=facts, facts_total=facts_total,
            story=story, story_documents=story_documents)


# Told in the order an investigation is: the complaint, what was said, what was found.
_STORY_ORDER = ("fir", "statement", "forensic_report", "charge_sheet", "court_order", "other")
MOST_STORY_DOCUMENTS = 8
STORY_PASSAGES = 3
STORY_TEXT = 20_000


async def _story(conn, scope: dict) -> tuple[list[StoryPart], int]:
    """The most telling sentences of each document, word for word, and how many documents there are
    to tell them. One text at a time, and only its beginning: this is a page's summary."""
    rows = (await conn.execute(sa.text(
        "SELECT DISTINCT ON (array_position(CAST(:order AS text[]), d.doc_class), d.id) "
        "  d.id AS document_id, d.title, d.doc_class, dv.id AS version_id, count(*) OVER () AS total "
        "FROM document d JOIN document_version dv ON dv.document_id = d.id JOIN ocr_text o ON o.version_id = dv.id "
        f"WHERE d.case_id = :c AND d.level <= :lvl AND {UNMASKED_SQL} AND d.doc_class = ANY(:order) "
        "  AND dv.derived_from_version_id IS NULL AND dv.lifecycle_state = 'active' "
        "ORDER BY array_position(CAST(:order AS text[]), d.doc_class), d.id, dv.version_no DESC"),
        {**scope, "order": list(_STORY_ORDER)})).mappings().all()
    story = []
    for r in rows[:MOST_STORY_DOCUMENTS]:
        text = (await conn.execute(sa.text("SELECT left(text, :n) FROM ocr_text WHERE version_id = :v"),
                                   {"n": STORY_TEXT, "v": r["version_id"]})).scalar_one()
        told = await to_thread.run_sync(
            lambda t: key_passages(t, find_marks(t, [], []), STORY_PASSAGES, accounts_only=True), text)
        passages = [text[p.start:p.end] + (" \u2026" if p.cut else "") for p in told]
        if passages:
            story.append(StoryPart(document_id=str(r["document_id"]), version_id=str(r["version_id"]), title=r["title"],
                                   doc_class=r["doc_class"], passages=passages))
    return story, len(rows)


async def _completeness(conn, case_id: str, state: CaseState, subject: Subject, policy) -> Completeness:
    """Every stage the case may move to next that has a checklist, met and unmet alike."""
    if subject.max_level < MAX_LEVEL:
        return Completeness(withheld="level", policy=policy.policy_id)
    counts = await _class_counts(conn, case_id)
    stages = []
    for target in stages_ahead(policy, state):
        report = assess(policy, target_state=target.value, counts=counts)
        stages.append(NextStage(
            target_state=target.value, percent=report.percent, satisfied=len(report.satisfied),
            total=len(report.satisfied) + len(report.shortfalls),
            present=[Expected(doc_class=r.doc_class, label=r.label, required=r.minimum,
                              present=counts.get(r.doc_class, 0), blocking=r.blocking) for r in report.satisfied],
            missing=[Expected(doc_class=s.doc_class, label=s.label, required=s.required, present=s.present,
                              blocking=s.blocking) for s in report.shortfalls]))
    return Completeness(policy=policy.policy_id, stages=stages)


async def _objects(conn, case_id: str, subject: Subject, keeper: str) -> SeizedObjects:
    items = await _items(conn, "i.case_id = :c", {"c": case_id}, reader_organization=subject.organization_id)
    by_state: dict[str, int] = {}
    for item in items:
        by_state[item["state"]] = by_state.get(item["state"], 0) + 1
    return SeizedObjects(
        total=len(items), by_state=by_state,
        no_place=sum(1 for i in items if i["state"] == CustodyState.IN_CUSTODY and i["place"] is None)
        if str(subject.organization_id) == keeper else None)


# A value the machine read that nobody has answered: the predicate of /summary, so the two
# agree wherever nothing protected is waiting to be opened.
_AWAITS_A_PERSON = (
    "f.status = 'draft' AND NOT EXISTS (SELECT 1 FROM extracted_field h WHERE h.version_id = f.version_id "
    "AND h.field_key = f.field_key AND h.source = 'human')"
)


async def _waiting(conn, scope: dict) -> Waiting:
    rows = (await conn.execute(sa.text(
        "WITH newest AS ("
        "  SELECT DISTINCT ON (d.id) d.id AS document_id, d.doc_class, d.title, dv.id AS version_id, "
        f"        dv.working_copy, {UNMASKED_SQL} AS open "
        "  FROM document d JOIN document_version dv ON dv.document_id = d.id "
        "  WHERE d.case_id = :c AND d.level <= :lvl AND dv.derived_from_version_id IS NULL "
        "    AND dv.lifecycle_state = 'active' ORDER BY d.id, dv.version_no DESC) "
        "SELECT n.document_id, n.version_id, n.doc_class, n.open, "
        "  CASE WHEN n.open AND :named THEN n.title END AS title, "
        "  CASE WHEN n.open THEN (SELECT count(*) FROM extracted_field f JOIN document_version v ON v.id = f.version_id "
        f"     WHERE v.document_id = n.document_id AND {_AWAITS_A_PERSON}) ELSE 0 END AS drafts, "
        "  CASE WHEN n.open THEN coalesce((SELECT r.decision FROM document_review r WHERE r.version_id = n.version_id "
        "     ORDER BY r.reviewed_at DESC LIMIT 1), 'pending') END AS review, "
        "  n.working_copy = 'none' AS not_readable, "
        "  EXISTS (SELECT 1 FROM ocr_text t WHERE t.version_id = n.version_id) AS was_read, "
        "  EXISTS (SELECT 1 FROM processing_job j WHERE j.document_version_id = n.version_id "
        "     AND j.status <> 'succeeded' AND j.attempts >= :cap) AS failed "
        "FROM newest n ORDER BY n.document_id"), {**scope, "cap": MAX_STAGE_ATTEMPTS})).mappings().all()

    documents = [WaitingDocument(
        document_id=str(r["document_id"]), version_id=str(r["version_id"]), title=r["title"], doc_class=r["doc_class"],
        drafts=r["drafts"], review=r["review"] if r["review"] in ("pending", "doubtful") else None,
        # Failed is said once, as failed: "not read yet" would promise that it will be.
        unread=not (r["was_read"] or r["failed"] or r["not_readable"]), failed=r["failed"]) for r in rows if r["open"]]
    waiting = [d for d in documents if d.drafts or d.review or d.unread or d.failed]
    # What cannot put itself right first, then what asks most of a person.
    waiting.sort(key=lambda d: (not d.failed, d.review != "doubtful", -d.drafts, not d.unread, d.document_id))
    return Waiting(
        drafts=sum(d.drafts for d in documents),
        reviews_pending=sum(d.review == "pending" for d in documents),
        reviews_doubtful=sum(d.review == "doubtful" for d in documents),
        unread=sum(d.unread for d in documents), failed=sum(d.failed for d in documents),
        not_readable=sum(1 for r in rows if r["open"] and r["not_readable"]),
        not_opened=sum(1 for r in rows if not r["open"]),
        documents=waiting[:MOST_WAITING], documents_total=len(waiting))


async def _timeline(conn, scope: dict, state: CaseState) -> tuple[list[Event], int]:
    """What happened, newest first, each from the record that holds it.

    The audit row of a change of stage says that it changed and not to what, so only the
    latest can name its stage: it is the one the case is in.
    """
    rows = (await conn.execute(sa.text(
        "WITH e AS ("
        "  SELECT 'registered' AS kind, c.created_at AS at, false AS day_only, CAST(NULL AS text) AS detail, "
        "         CAST(NULL AS text) AS doc_class, CAST(NULL AS uuid) AS document_id, CAST(NULL AS uuid) AS item_id "
        "    FROM case_record c WHERE c.id = :c "
        "  UNION ALL "
        f" SELECT 'filed', dv.created_at, false, CASE WHEN :named AND {UNMASKED_SQL} THEN d.title END, d.doc_class, d.id, NULL "
        "    FROM document_version dv JOIN document d ON d.id = dv.document_id "
        "    WHERE d.case_id = :c AND d.level <= :lvl AND dv.derived_from_version_id IS NULL "
        "  UNION ALL "
        "  SELECT 'seized', CAST(i.seized_on AS timestamp) AT TIME ZONE 'Asia/Kolkata', true, "
        "         CASE WHEN :named THEN i.description END, NULL, NULL, i.id FROM custody_item i WHERE i.case_id = :c "
        "  UNION ALL "
        "  SELECT 'moved', m.at, false, m.kind, NULL, NULL, i.id "
        "    FROM custody_movement m JOIN custody_item i ON i.id = m.item_id WHERE i.case_id = :c "
        "  UNION ALL "
        "  SELECT 'stage', a.utc_ts, false, NULL, NULL, NULL, NULL FROM audit_event a "
        "    WHERE a.case_id = CAST(:c AS text) AND a.action = 'case_state_changed') "
        "SELECT *, count(*) OVER () AS total FROM e ORDER BY at DESC, kind, document_id, item_id LIMIT :most"),
        {**scope, "most": MOST_EVENTS})).mappings().all()
    events, named_stage = [], False
    for r in rows:
        detail = r["detail"]
        if r["kind"] == "stage" and not named_stage:
            detail, named_stage = state.value, True
        events.append(Event(kind=r["kind"], at=r["at"], day_only=r["day_only"], detail=detail, doc_class=r["doc_class"],
                            document_id=str(r["document_id"]) if r["document_id"] else None,
                            item_id=str(r["item_id"]) if r["item_id"] else None))
    return events, rows[0]["total"] if rows else 0


async def _facts(conn, scope: dict, reference: str, withheld: bool) -> tuple[list[VerifiedFact], int]:
    """Dates and references a person confirmed, on the newest original of each document."""
    keys = sorted(k for k in FIELD_KEYS if k.startswith("date_") or k == "case_reference")
    rows = (await conn.execute(sa.text(
        "WITH newest AS ("
        "  SELECT DISTINCT ON (d.id) d.id AS document_id, d.doc_class, d.title, dv.id AS version_id "
        "  FROM document d JOIN document_version dv ON dv.document_id = d.id "
        f" WHERE d.case_id = :c AND d.level <= :lvl AND {UNMASKED_SQL} AND dv.derived_from_version_id IS NULL "
        "    AND dv.lifecycle_state = 'active' ORDER BY d.id, dv.version_no DESC), "
        "said AS ("
        # One value per key: a person's own, where there is one, over the machine's they confirmed.
        "  SELECT DISTINCT ON (f.version_id, f.field_key) n.*, f.id AS field_id, f.field_key, f.value, f.verified_at, "
        "         u.display_name AS verified_by "
        "  FROM extracted_field f JOIN newest n ON n.version_id = f.version_id LEFT JOIN app_user u ON u.id = f.verified_by "
        "  WHERE f.status = 'verified' AND (f.field_key = ANY(:keys) OR f.field_key ~ :statutory) "
        "  ORDER BY f.version_id, f.field_key, (f.source = 'human') DESC) "
        "SELECT document_id, version_id, field_id, CASE WHEN :named THEN title END AS title, doc_class, field_key, value, "
        "       verified_at, verified_by, count(*) OVER () AS total "
        "FROM said ORDER BY field_key, verified_at, field_id LIMIT :most"),
        {**scope, "keys": keys, "statutory": f"^{STATUTORY_KEY}_[0-9]+$", "most": MOST_FACTS})).mappings().all()
    facts = [VerifiedFact(
        **{k: str(r[k]) for k in ("document_id", "version_id", "field_id")},
        **{k: r[k] for k in ("title", "doc_class", "field_key", "verified_by", "verified_at")},
        value=r["value"] if not withheld or safe_to_show(r["field_key"], r["value"], case_reference=reference) else None)
        for r in rows]
    return facts, rows[0]["total"] if rows else 0


NAME_ROLES = {"complainant_name": "complainant", "victim_name": "victim", "witness_name": "witness",
              "accused_name": "accused"}


# --- one document ---------------------------------------------------------------------


class BriefField(BaseModel):
    field_id: str
    field_key: str
    value: str | None
    status: str
    source: str
    # The pattern's own, always 1.0 when it matched. What can be doubted is the reading:
    # `ocr_confidence` is the lowest among the words the value stands on.
    confidence: float | None
    ocr_confidence: float | None
    # Counted from 0, as the page viewer does. None when it cannot be told.
    page: int | None
    char_start: int | None
    char_end: int | None
    # A machine reading a person has since answered with a value of their own.
    superseded: bool


class SectionMention(BaseModel):
    written: str
    times: int
    char_start: int
    page: int | None
    # Set only when the law library holds that section. A number it lacks is a misreading.
    code: str | None
    number: int | None


class PersonMention(BaseModel):
    # None: named on the page and not recorded on the case.
    person_id: str | None
    role: str
    display_name: str
    times: int
    char_start: int
    page: int | None


class Why(BaseModel):
    kind: str  # person | object | section | reference | date | account
    # The words in the passage that gave the reason, and where they stand in the text.
    written: str
    char_start: int
    char_end: int
    display_name: str | None = None
    role: str | None = None
    item: str | None = None


class KeyPassage(BaseModel):
    text: str
    char_start: int
    char_end: int
    page: int | None
    cut: bool
    why: list[Why]


class DocumentBrief(BaseModel):
    version_id: str
    document_id: str
    case_id: str
    doc_class: str
    level: int
    version_no: int
    lifecycle_state: str
    is_derivative: bool
    filed_at: datetime
    filed_by: str | None
    page_count: int | None
    reading: ReadingOut
    # There is text. False means nothing below was looked for, not that nothing was found.
    was_read: bool
    failed: bool
    requires_manual_entry: bool
    # "names": the case protects somebody's identity.
    withheld: str | None
    fields: list[BriefField]
    policy: str
    usually_found: int
    # Each entry is a set of keys of which any one would have done.
    not_found: list[list[str]]
    people: list[PersonMention]
    sections: list[SectionMention]
    passages: list[KeyPassage]
    characters_not_searched: int


@router.get("/versions/{version_id}/brief")
async def document_brief(version_id: str, request: Request, subject: Subject = Depends(require_subject),
                         policy: Policy = Depends(get_policy)) -> DocumentBrief:
    async with request.app.state.engine.connect() as conn:
        document_id, case_id, disclosure = await _resolve_version(
            conn, policy, subject, version_id, datetime.now(timezone.utc))
        await conn.commit()
        _require_original(disclosure)
        withheld = await names_protected(conn, case_id)
        v = (await conn.execute(sa.text(
            "SELECT d.doc_class, d.level, dv.version_no, dv.lifecycle_state, dv.created_at, dv.working_copy, "
            "  dv.not_read_reason, dv.derived_from_version_id IS NOT NULL AS is_derivative, c.reference, "
            "  (SELECT u.display_name FROM audit_event a JOIN app_user u ON u.id::text = a.actor_id "
            "    WHERE a.action = 'document_uploaded' AND a.object_id = dv.id::text ORDER BY a.seq LIMIT 1) AS filed_by, "
            "  (SELECT p.pages_total FROM version_progress p WHERE p.version_id = dv.id) AS page_count, "
            "  coalesce((SELECT t.requires_manual_entry FROM ocr_text t WHERE t.version_id = dv.id), false) AS manual, "
            "  EXISTS (SELECT 1 FROM processing_job j WHERE j.document_version_id = dv.id AND j.status <> 'succeeded' "
            "    AND j.attempts >= :cap) AS failed "
            "FROM document_version dv JOIN document d ON d.id = dv.document_id JOIN case_record c ON c.id = d.case_id "
            "WHERE dv.id = :v"), {"v": version_id, "cap": MAX_STAGE_ATTEMPTS})).mappings().one()
        fields = (await conn.execute(sa.text(
            "SELECT f.id, f.field_key, f.value, f.status, f.source, f.confidence, f.source_span_start, f.source_span_end, "
            "  (SELECT min(w.confidence) FROM ocr_word w WHERE w.version_id = f.version_id "
            "     AND w.char_start < f.source_span_end AND w.char_end > f.source_span_start) AS ocr_confidence "
            "FROM extracted_field f WHERE f.version_id = :v ORDER BY f.field_key, f.source"), {"v": version_id})).mappings().all()
        pages = (await conn.execute(sa.text(
            "SELECT page_no, min(char_start) AS first, max(char_end) AS last FROM ocr_word WHERE version_id = :v "
            "GROUP BY page_no ORDER BY page_no"), {"v": version_id})).all()
        text = await readable_ocr_text(conn, version_id=version_id, disclosure=disclosure)
        people, objects = {}, {}
        # Where names are withheld they are not read out of the database either.
        if text and not withheld:
            people = {str(p["id"]): p for p in (await conn.execute(sa.text(
                "SELECT id, role, display_name FROM party WHERE case_id = :c AND withdrawn_at IS NULL "
                "ORDER BY role, display_name, id"), {"c": case_id})).mappings()}
            objects = {str(i["id"]): i for i in (await conn.execute(sa.text(
                "SELECT id, description, register_no, seal_no FROM custody_item WHERE case_id = :c ORDER BY id"),
                {"c": case_id})).mappings()}

            # A name the form itself gives is a person too, whether or not the case holds them.
            held = {bare_name(p["display_name"]) for p in people.values()}
            for f in fields:
                if f["field_key"] in NAME_ROLES and bare_name(f["value"]) not in held | {()}:
                    held.add(bare_name(f["value"]))
                    people[f"field:{f['id']}"] = {"display_name": f["value"], "role": NAME_ROLES[f["field_key"]]}

    def page_at(start: int | None) -> int | None:
        return None if start is None else next((p for p, first, last in pages if first <= start < last), None)

    read = (text or "")[:MOST_TEXT]
    marks, passages = await to_thread.run_sync(
        _look, read, [KnownValue(i, p["display_name"], FindingKind.NAME) for i, p in people.items()],
        [KnownObject(i, o["description"], o["register_no"], o["seal_no"]) for i, o in objects.items()])
    if withheld:
        # Verbatim text can name anybody, so there is none of it.
        passages = []

    law, sections = request.app.state.law, {}
    for m in marks:
        if m.kind != "section":
            continue
        if m.key in sections:
            sections[m.key].times += 1
            continue
        held = law.resolve(m.key) is not None
        code, number = m.key.split()
        sections[m.key] = SectionMention(
            written=" ".join(read[m.start:m.end].split()), times=1, char_start=m.start, page=page_at(m.start),
            code=code if held else None, number=int(number) if held else None)

    mentions: dict[str, PersonMention] = {}
    for m in marks:
        if m.kind != "person":
            continue
        if m.key in mentions:
            mentions[m.key].times += 1
        else:
            mentions[m.key] = PersonMention(person_id=None if m.key.startswith("field:") else m.key, role=people[m.key]["role"], times=1, char_start=m.start,
                                            display_name=people[m.key]["display_name"], page=page_at(m.start))

    def why(m) -> Why:
        person, item = people.get(m.key) if m.kind == "person" else None, objects.get(m.key) if m.kind == "object" else None
        return Why(kind=m.kind, written=read[m.start:m.end], char_start=m.start, char_end=m.end,
                   display_name=person["display_name"] if person else None, role=person["role"] if person else None,
                   item=item["description"] if item else None)

    by_person = {f["field_key"] for f in fields if f["source"] == "human"}
    usual = request.app.state.document_brief
    looked = text is not None
    return DocumentBrief(
        version_id=version_id, document_id=document_id, case_id=case_id, doc_class=v["doc_class"], level=v["level"],
        version_no=v["version_no"], lifecycle_state=v["lifecycle_state"], is_derivative=v["is_derivative"],
        filed_at=v["created_at"], filed_by=v["filed_by"], page_count=v["page_count"],
        reading=reading_of(v["working_copy"], v["not_read_reason"]), was_read=looked, failed=v["failed"],
        requires_manual_entry=v["manual"], withheld="names" if withheld else None,
        fields=[BriefField(
            field_id=str(f["id"]),
            # A key somebody typed can itself be a name, and so can what stands after a date.
            field_key=f["field_key"] if not withheld or is_system_key(f["field_key"]) else "other",
            value=f["value"] if not withheld or safe_to_show(f["field_key"], f["value"], case_reference=v["reference"]) else None,
            status=f["status"], source=f["source"], confidence=f["confidence"],
            ocr_confidence=f["ocr_confidence"], page=page_at(f["source_span_start"]),
            char_start=f["source_span_start"], char_end=f["source_span_end"],
            superseded=f["source"] != "human" and f["field_key"] in by_person) for f in fields],
        policy=f"{usual.policy_id} v{usual.version}", usually_found=len(usual.usually_found[v["doc_class"]]),
        not_found=usual.not_found(v["doc_class"], [f["field_key"] for f in fields]) if looked else [],
        people=list(mentions.values()), sections=list(sections.values()),
        passages=[KeyPassage(text=read[p.start:p.end], char_start=p.start, char_end=p.end, page=page_at(p.start),
                             cut=p.cut, why=[why(m) for m in p.marks]) for p in passages],
        characters_not_searched=max(0, len(text or "") - MOST_TEXT))


def _look(text: str, people: list[KnownValue], objects: list[KnownObject]):
    marks = find_marks(text, people, objects)
    return marks, key_passages(text, marks)
