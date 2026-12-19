"""The law library: BNS, BNSS and BSA, section by section, in the Gazette's own words.

Read-only reference text (phase E3 of docs/PLAN-EVIDENCE-PLATFORM.md). It answers "what does
BNS 103 say", never "does BNS 103 apply": Ordin gives no legal advice. Every act carries the
date of its text and that amendments are not in it, so no screen can show a section without
being able to say so.

`scripts/law_import.py` makes the files from the pinned Gazette PDFs. Pure: no framework,
no database, no network.
"""
import json
import re
from dataclasses import dataclass
from pathlib import Path

SECTION_COUNT = {"BNS": 358, "BNSS": 531, "BSA": 170}
SNIPPET = 160

_REFERENCE = re.compile(
    r"^\s*(BNSS|BNS|BSA)\s*(?:\u00a7|s(?:ec(?:tion)?)?\.?)?\s*(\d{1,3})(?:\s*\([0-9a-z]+\))*\s*$", re.IGNORECASE)


class LawUnavailable(Exception):
    """The library's files are missing, unreadable or incomplete."""


@dataclass(frozen=True)
class Section:
    number: int
    title: str
    chapter: str
    chapter_title: str
    paragraphs: tuple[str, ...]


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
    hindi_url: str
    text_as_of: str
    includes_amendments: bool
    sections: tuple[Section, ...]
    certificate: tuple[CertificatePart, ...] = ()


@dataclass(frozen=True)
class Hit:
    code: str
    number: int
    title: str
    snippet: str


def parse_reference(text: str) -> tuple[str, int] | None:
    """"BNSS s. 173(1)" -> ("BNSS", 173). None unless the text is exactly one reference."""
    m = _REFERENCE.match(text or "")
    return (m.group(1).upper(), int(m.group(2))) if m else None


def _act(raw: dict) -> Act:
    sections = tuple(
        Section(int(s["number"]), s["title"], s["chapter"], s["chapter_title"] or "", tuple(s["paragraphs"]))
        for s in raw["sections"])
    code = raw["code"]
    if [s.number for s in sections] != list(range(1, SECTION_COUNT[code] + 1)):
        raise LawUnavailable(f"{code}: sections are missing or out of order")
    if not all(s.title and s.paragraphs for s in sections):
        raise LawUnavailable(f"{code}: a section has no title or no text")
    parts = raw.get("schedule", {}).get("parts", ())
    return Act(code, raw["title"], raw["act_no"], raw["source"], raw["source_url"], raw["source_sha256"], raw["hindi_url"],
               raw["text_as_of"], bool(raw["includes_amendments"]), sections,
               tuple(CertificatePart(p["part"], tuple(p["lines"])) for p in parts))


class LawLibrary:
    def __init__(self, acts: dict[str, Act]) -> None:
        self._acts = acts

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

    def section(self, code: str, number: int) -> Section | None:
        act = self.act(code)
        return act.sections[number - 1] if act and 1 <= number <= len(act.sections) else None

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
