"""The law library over HTTP (phase E3): the text of the law, to anyone signed in.

Public law, the same for every post, so there is no case here and nothing to authorise
beyond being signed in. Each answer carries which text it is, its date and whether amendments
are in it, so a screen cannot show a section without being able to say so. Nothing here says
whether a section applies: Ordin gives no legal advice (CLAUDE.md, Non-goals).
"""
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel

from api.deps import require_subject
from domain.law import Act, LawLibrary
from domain.subject import Subject

router = APIRouter(tags=["law"])


class ActOut(BaseModel):
    code: str
    title: str
    act_no: str
    section_count: int
    source: str
    source_url: str
    pdf_url: str | None
    hindi_url: str | None
    marathi_url: str | None
    text_as_of: str
    includes_amendments: bool
    level: str


class SectionHeading(BaseModel):
    number: str
    title: str


class ChapterOut(BaseModel):
    chapter: str
    title: str
    sections: list[SectionHeading]


class ActContents(BaseModel):
    act: ActOut
    chapters: list[ChapterOut]


class SectionOut(BaseModel):
    act: ActOut
    number: str
    title: str
    chapter: str
    chapter_title: str
    paragraphs: list[str]
    footnotes: list[str]
    pdf_match: bool  # False: the source's web text and its PDF do not agree on this section
    previous: str | None
    next: str | None


class HitOut(BaseModel):
    code: str
    number: str
    title: str
    snippet: str


def _library(request: Request) -> LawLibrary:
    return request.app.state.law


def _act_out(act: Act) -> ActOut:
    return ActOut(code=act.code, title=act.title, act_no=act.act_no, section_count=len(act.sections),
                  source=act.source, source_url=act.source_url, pdf_url=act.pdf_url, hindi_url=act.hindi_url,
                  marathi_url=act.marathi_url, text_as_of=act.text_as_of,
                  includes_amendments=act.includes_amendments, level=act.level)


@router.get("/law")
async def acts(request: Request, _: Subject = Depends(require_subject)) -> list[ActOut]:
    return [_act_out(a) for a in _library(request).acts()]


@router.get("/law/search")
async def search(request: Request, q: str = Query(default="", max_length=128),
                 code: str | None = Query(default=None, max_length=8),
                 _: Subject = Depends(require_subject)) -> list[HitOut]:
    return [HitOut(code=h.code, number=h.number, title=h.title, snippet=h.snippet)
            for h in _library(request).search(q, code=code)]


@router.get("/law/{code}")
async def contents(code: str, request: Request, _: Subject = Depends(require_subject)) -> ActContents:
    act = _library(request).act(code)
    if act is None:
        raise HTTPException(status_code=404, detail="no_such_act")
    chapters: list[ChapterOut] = []
    for s in act.sections:
        if not chapters or chapters[-1].chapter != s.chapter:
            chapters.append(ChapterOut(chapter=s.chapter, title=s.chapter_title, sections=[]))
        chapters[-1].sections.append(SectionHeading(number=s.number, title=s.title))
    return ActContents(act=_act_out(act), chapters=chapters)


@router.get("/law/{code}/{number}")
async def section(code: str, number: str, request: Request, _: Subject = Depends(require_subject)) -> SectionOut:
    library = _library(request)
    found = library.section(code, number)
    if found is None:
        raise HTTPException(status_code=404, detail="no_such_section")
    previous, following = library.neighbours(code, number)
    return SectionOut(act=_act_out(library.act(code)), number=found.number, title=found.title,
                      chapter=found.chapter, chapter_title=found.chapter_title, paragraphs=list(found.paragraphs),
                      footnotes=list(found.footnotes), pdf_match=found.pdf_match, previous=previous, next=following)
