"""Ask about this case: fixed questions, answered from the case's own records (phase E2).

Nothing here is generated. Each question is a query that begins where every case route does:
the read policy decides first, the answer is for a reader of originals only, and a document
above the reader's level or not opened to them is left out by the query, never afterwards.

`POST /ask` only says which question a sentence is. The sentence can name somebody, so it
travels in a body, is never stored, and is never logged.
"""
import logging
from datetime import datetime, timezone

import sqlalchemy as sa
from anyio import to_thread
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.dialects.postgresql import ARRAY

from api.custody import _items
from api.deps import policy as get_policy
from api.deps import require_subject
from api.postings import _open_case
from domain.ask import Question, match
from domain.capabilities import MAX_LEVEL
from domain.case import ALLOWED_TRANSITIONS
from domain.completeness import assess
from domain.enums import CaseState
from domain.pii import FindingKind, KnownValue, detect
from domain.policy import Policy
from domain.subject import Subject
from infra.authz import classification_policy
from infra.disclosure import UNMASKED_SQL, unmask_params

log = logging.getLogger("ordin.api.ask")
router = APIRouter(tags=["ask"])

# One answer reads at most this many documents, and says how many it did not.
MOST_DOCUMENTS = 200


class Asked(BaseModel):
    text: str = Field(min_length=1, max_length=300)


class Matched(BaseModel):
    question: Question | None


class Officer(BaseModel):
    display_name: str
    title: str
    since: datetime


class Stage(BaseModel):
    target_state: str
    percent: int | None
    satisfied: int
    missing: list[dict]


class Item(BaseModel):
    item_id: str
    description: str
    register_no: str | None
    state: str
    place: dict | None
    last_party: str | None


class Mention(BaseModel):
    document_id: str
    title: str
    times: int


class Person(BaseModel):
    role: str
    display_name: str
    documents: list[Mention]


class Answer(BaseModel):
    question: Question
    # Why there is no answer for this reader, or None. `level`: counting would disclose
    # documents above their post. `names`: the case may protect somebody's identity.
    withheld: str | None = None
    policy: str | None = None
    officers: list[Officer] = []
    stages: list[Stage] = []
    items: list[Item] = []
    people: list[Person] = []
    # What the search for names did not cover, so silence is never read as absence.
    searched: int = 0
    unread: int = 0
    not_opened: int = 0
    not_reached: int = 0


@router.post("/cases/{case_id}/ask")
async def ask(case_id: str, body: Asked, request: Request,
              subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy)) -> Matched:
    """Which question this is, or none. Reads and keeps nothing of the sentence."""
    async with request.app.state.engine.connect() as conn:
        await _open_case(conn, policy, subject, case_id)
        await conn.commit()
    return Matched(question=match(body.text))


@router.get("/cases/{case_id}/answers/{question}")
async def answer(case_id: str, question: Question, request: Request,
                 subject: Subject = Depends(require_subject), policy: Policy = Depends(get_policy)) -> Answer:
    if question is Question.INTEGRITY:
        # Answered by the integrity record, which verifies each version as it is opened.
        raise HTTPException(status_code=404, detail="not_found")
    async with request.app.state.engine.connect() as conn:
        await _open_case(conn, policy, subject, case_id)
        await conn.commit()
        if question is Question.WHO:
            return await _who(conn, case_id)
        if question is Question.MISSING:
            return await _missing(conn, case_id, subject, request.app.state.completeness)
        if question is Question.WHERE:
            return await _where(conn, case_id, subject)
        return await _people(conn, case_id, subject)


async def _who(conn, case_id: str) -> Answer:
    rows = (await conn.execute(sa.text(
        "SELECT u.display_name, p.title, a.valid_from AS since FROM case_assignment a "
        "JOIN app_user u ON u.id = a.user_id AND u.post_id = a.post_id AND u.is_active "
        "JOIN post p ON p.id = a.post_id "
        "WHERE a.case_id = :c AND a.scope = 'station' AND (a.valid_to IS NULL OR a.valid_to > now()) "
        "ORDER BY a.valid_from, u.display_name"), {"c": case_id})).mappings().all()
    return Answer(question=Question.WHO, officers=[Officer(**r) for r in rows])


async def _missing(conn, case_id: str, subject: Subject, completeness) -> Answer:
    if subject.max_level < MAX_LEVEL:
        return Answer(question=Question.MISSING, withheld="level")
    from api.cases import _class_counts

    state = CaseState((await conn.execute(
        sa.text("SELECT state FROM case_record WHERE id = :c"), {"c": case_id})).scalar_one())
    counts = await _class_counts(conn, case_id)
    stages = []
    for target in sorted(ALLOWED_TRANSITIONS.get(state, frozenset()), key=list(CaseState).index):
        if not completeness.knows(target.value):
            continue
        report = assess(completeness, target_state=target.value, counts=counts)
        stages.append(Stage(
            target_state=target.value, percent=report.percent, satisfied=len(report.satisfied),
            missing=[{"doc_class": s.doc_class, "label": s.label, "required": s.required,
                      "present": s.present, "blocking": s.blocking} for s in report.shortfalls]))
    return Answer(question=Question.MISSING, policy=completeness.policy_id, stages=stages)


async def _where(conn, case_id: str, subject: Subject) -> Answer:
    items = await _items(conn, "i.case_id = :c", {"c": case_id}, reader_organization=subject.organization_id)
    return Answer(question=Question.WHERE, items=[
        Item(item_id=i["item_id"], description=i["description"], register_no=i["register_no"], state=i["state"],
             place=i["place"], last_party=next(
                 (m["party"] for m in reversed(i["movements"]) if m["kind"] in ("sent_out", "released")), None)
             if i["state"] in ("out", "released") else None)
        for i in items])


async def _people(conn, case_id: str, subject: Subject) -> Answer:
    """The people recorded on the case, and the documents whose read text names them.

    A name is found the way redaction finds it (domain/pii), so it survives a misread
    letter. A document nobody has read yet, or not opened by this reader, is counted as not
    searched: "not mentioned" must never mean "not looked at".
    """
    # As autocomplete does (api/cases.suggest_parties): where somebody's identity is
    # protected the names are the protected thing, and this page states no reason.
    protected = (await conn.execute(sa.text(
        "SELECT c.offence_tags && :tags OR EXISTS (SELECT 1 FROM document d WHERE d.case_id = c.id AND d.level >= 3) "
        "FROM case_record c WHERE c.id = :c").bindparams(sa.bindparam("tags", type_=ARRAY(sa.Text()))),
        {"c": case_id, "tags": sorted(classification_policy().protected_tags)})).scalar_one()
    if protected:
        return Answer(question=Question.PEOPLE, withheld="names")

    parties = (await conn.execute(sa.text(
        "SELECT id, role, display_name FROM party WHERE case_id = :c ORDER BY role, display_name"),
        {"c": case_id})).mappings().all()
    documents = (await conn.execute(sa.text(
        "SELECT DISTINCT ON (d.title, d.id) d.id, d.title, v.id AS version_id, "
        f"       {UNMASKED_SQL} AS open, EXISTS (SELECT 1 FROM ocr_text t WHERE t.version_id = v.id) AS was_read "
        "FROM document d JOIN document_version v ON v.document_id = d.id "
        "WHERE d.case_id = :c AND d.level <= :lvl "
        "  AND v.derived_from_version_id IS NULL AND v.lifecycle_state = 'active' "
        "ORDER BY d.title, d.id, v.version_no DESC"), {"c": case_id, **unmask_params(subject)})).mappings().all()

    can_search = [d for d in documents if d["open"] and d["was_read"]]
    known = [KnownValue(str(p["id"]), p["display_name"], FindingKind.NAME) for p in parties]
    found: dict[str, list[Mention]] = {str(p["id"]): [] for p in parties}
    for d in can_search[:MOST_DOCUMENTS] if known else []:
        # One text at a time: a long file's text is megabytes, and the API is small.
        text = (await conn.execute(sa.text("SELECT text FROM ocr_text WHERE version_id = :v"),
                                   {"v": d["version_id"]})).scalar_one_or_none() or ""
        for person, times in (await to_thread.run_sync(_count_mentions, text, known)).items():
            found[person].append(Mention(document_id=str(d["id"]), title=d["title"], times=times))
    return Answer(
        question=Question.PEOPLE,
        people=[Person(role=p["role"], display_name=p["display_name"], documents=found[str(p["id"])])
                for p in parties],
        searched=min(len(can_search), MOST_DOCUMENTS),
        unread=sum(1 for d in documents if d["open"] and not d["was_read"]),
        not_opened=sum(1 for d in documents if not d["open"]),
        not_reached=max(0, len(can_search) - MOST_DOCUMENTS))


def _count_mentions(text: str, known: list[KnownValue]) -> dict[str, int]:
    """Person id -> mentions. One person at a time: two who share a surname would otherwise
    be merged into one finding, and one of them would go uncounted."""
    counts = {k.source: len(detect(text, [k], patterns=False)) for k in known}
    return {person: n for person, n in counts.items() if n}
