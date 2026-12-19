"""The law library: the criminal laws, other central Acts and Maharashtra's own, by section.

Read-only reference text (phase E3 of docs/PLAN-EVIDENCE-PLATFORM.md). It answers "what does
BNS 103 say", never "does BNS 103 apply": Ordin gives no legal advice. Every act carries the
date of its text and whether amendments are in it, so no screen can show a section without
being able to say so.

BNS, BNSS and BSA come from the pinned Gazette PDFs (`scripts/law_import.py`), the rest from
India Code (`scripts/law_import_indiacode.py`, ADR 0057), whose web text and PDF do not always
agree: `pdf_match` is False where they do not. Pure: no framework, no database, no network.
"""
import json
import re
from dataclasses import dataclass
from pathlib import Path

# How many sections each file must hold: a gap shown as a complete Act is worse than no
# library. The codes of the three 2023 laws are their usual ones; the others are Ordin's.
SECTION_COUNT = {
    "BNS": 358, "BNSS": 531, "BSA": 170,
    "IT": 125, "POCSO": 47, "JJ": 112, "NDPS": 129, "ARMS": 48, "MV": 257, "DV": 37, "DOWRY": 13, "SCST": 26,
    "PC": 35, "CPI": 10, "UAPA": 67, "ITPA": 32, "ESA": 7, "PMLA": 81, "BBE": 16, "DPDP": 44, "RTI": 31, "PHR": 45,
    "MPA": 214, "MCOCA": 30, "MPROH": 183, "MGAMB": 17, "MBM": 13, "MMED": 9, "MAPA": 23, "MWP": 19, "MML": 57,
    "MDEF": 9,
}
SNIPPET = 160

_CODE = r"(?P<code>" + "|".join(sorted(SECTION_COUNT, key=len, reverse=True)) + r")\b(?:\s+act\b)?"
_MARK = r"(?:\u00a7|s(?:ec(?:tion)?)?\b\.?)?"
# 103, 66C, 68-I, 22J-1; a sub-section may follow and is not part of the number.
_NUMBER = r"(?P<number>\d{1,3}(?:-?[a-z]{1,2}\b)?(?:-\d)?)(?:\s*\([0-9a-z]+\))*"
_REFERENCES = (
    re.compile(rf"^\s*{_CODE}\s*{_MARK}\s*{_NUMBER}\s*$", re.IGNORECASE),             # BNS s. 103
    re.compile(rf"^\s*{_MARK}\s*{_NUMBER}\s*,?\s*(?:of\s+)?(?:the\s+)?{_CODE}\s*$", re.IGNORECASE),  # 66C IT Act
)


class LawUnavailable(Exception):
    """The library's files are missing, unreadable or incomplete."""


@dataclass(frozen=True)
class Section:
    number: str
    title: str
    chapter: str
    chapter_title: str
    paragraphs: tuple[str, ...]
    footnotes: tuple[str, ...] = ()
    pdf_match: bool = True


@dataclass(frozen=True)
class CertificatePart:
    part: str
    lines: tuple[str, ...]


@dataclass(frozen=True)
class Act:
    code: str
    title: str
    act_no: str
    source: str
    source_url: str
    source_sha256: str
    hindi_url: str | None
    text_as_of: str
    includes_amendments: bool
    sections: tuple[Section, ...]
    level: str  # criminal | central | maharashtra: how the screen groups them
    pdf_url: str | None = None
    marathi_url: str | None = None
    certificate: tuple[CertificatePart, ...] = ()


@dataclass(frozen=True)
class Hit:
    code: str
    number: str
    title: str
    snippet: str


def parse_reference(text: str) -> tuple[str, str] | None:
    """"BNSS s. 173(1)" -> ("BNSS", "173"). None unless the text is exactly one reference."""
    m = next((m for r in _REFERENCES if (m := r.match(text or ""))), None)
    return (m["code"].upper(), m["number"].upper()) if m else None


def _key(number: str) -> str:
    """68-I and 68I are one section, written two ways."""
    return str(number).upper().replace("-", "")


def _act(raw: dict) -> Act:
    sections = tuple(
        Section(str(s["number"]), s["title"], s.get("chapter") or "", s.get("chapter_title") or "",
                tuple(s["paragraphs"]), tuple(s.get("footnotes", ())), bool(s.get("pdf_match", True)))
        for s in raw["sections"])
    code = raw["code"]
    whole = [int(re.match(r"\d+", s.number)[0]) for s in sections]
    if (len(sections) != SECTION_COUNT[code] or whole != sorted(whole) or set(whole) != set(range(1, whole[-1] + 1))
            or len({_key(s.number) for s in sections}) != len(sections)):
        raise LawUnavailable(f"{code}: sections are missing or out of order")
    if not all(s.title and s.paragraphs for s in sections):
        raise LawUnavailable(f"{code}: a section has no title or no text")
    parts = raw.get("schedule", {}).get("parts", ())
    return Act(code, raw["title"], raw["act_no"], raw["source"], raw["source_url"], raw["source_sha256"],
               raw.get("hindi_url"), raw["text_as_of"], bool(raw["includes_amendments"]), sections,
               raw.get("level", "criminal"), raw.get("pdf_url"), raw.get("marathi_url"),
               tuple(CertificatePart(p["part"], tuple(p["lines"])) for p in parts))


class LawLibrary:
    def __init__(self, acts: dict[str, Act]) -> None:
        self._acts = acts
        self._at = {code: {_key(s.number): i for i, s in enumerate(act.sections)} for code, act in acts.items()}

    @classmethod
    def load(cls, folder: Path | str) -> "LawLibrary":
        acts = {}
        for code in SECTION_COUNT:
            path = Path(folder) / f"{code.lower()}.json"
            try:
                acts[code] = _act(json.loads(path.read_text(encoding="utf-8")))
            except (OSError, ValueError, KeyError, TypeError) as exc:
                raise LawUnavailable(f"{path.name}: {type(exc).__name__}") from exc
        return cls(acts)

    def acts(self) -> tuple[Act, ...]:
        return tuple(self._acts.values())

    def act(self, code: str) -> Act | None:
        return self._acts.get((code or "").upper())

    def section(self, code: str, number: str | int) -> Section | None:
        act = self.act(code)
        at = self._at[act.code].get(_key(number)) if act else None
        return act.sections[at] if at is not None else None

    def neighbours(self, code: str, number: str | int) -> tuple[str | None, str | None]:
        """The numbers of the sections printed before and after this one."""
        act = self.act(code)
        at = self._at[act.code].get(_key(number)) if act else None
        if at is None:
            return None, None
        return (act.sections[at - 1].number if at else None,
                act.sections[at + 1].number if at + 1 < len(act.sections) else None)

    def resolve(self, reference: str) -> Section | None:
        """The section a written reference names, or None - including a number the Act lacks."""
        parsed = parse_reference(reference)
        return self.section(*parsed) if parsed else None

    def search(self, query: str, *, code: str | None = None, limit: int = 50) -> list[Hit]:
        """Sections holding every word of the query: a named section first, then title matches."""
        named = parse_reference(query)
        if named and self.section(*named) and (code is None or code.upper() == named[0]):
            s = self.section(*named)
            return [Hit(named[0], s.number, s.title, s.paragraphs[0][:SNIPPET])]
        terms = [t for t in re.findall(r"\w+", (query or "").lower()) if len(t) > 1]
        if not terms:
            return []
        in_title, in_text = [], []
        for act in self._acts.values():
            if code is not None and act.code != code.upper():
                continue
            for s in act.sections:
                title, body = s.title.lower(), " ".join(s.paragraphs)
                low = body.lower()
                if not all(t in title or t in low for t in terms):
                    continue
                at = min((i for t in terms if (i := low.find(t)) >= 0), default=0)
                begin = max(0, at - 60)
                snippet = ("\u2026" if begin else "") + body[begin:begin + SNIPPET].strip() + (
                    "\u2026" if begin + SNIPPET < len(body) else "")
                full = all(t in title for t in terms)
                (in_title if full else in_text).append(Hit(act.code, s.number, s.title, snippet))
        return (in_title + in_text)[:limit]
