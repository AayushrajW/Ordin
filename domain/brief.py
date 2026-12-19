"""What to show of a document at a glance: exact passages, chosen by rule (ADR 0053).

Nothing is written here. A passage is a slice of the text as it was read, with its
position, picked because it holds something already on record (a person, a seized object)
or something with a fixed shape (a date, a reference, a section), and it says which. The
text is untrusted: it is searched and cut, never interpreted.

Pure: no framework, no database, no network.
"""
import re
from bisect import bisect_right
from dataclasses import dataclass
from pathlib import Path

import yaml

from domain.extraction import EXTRACTORS, STATUTORY_REFERENCE
from domain.pii import HONORIFICS, FindingKind, KnownValue, detect, edit_distance, tokenize, tolerance

MOST_PASSAGES = 8
LONGEST_PASSAGE = 400
STATUTORY_KEY = "statutory_reference"
FIELD_KEYS = frozenset(e.key for e in EXTRACTORS) | {STATUTORY_KEY}


# --- what is usually found, per class -------------------------------------------------


class BriefPolicyError(Exception):
    """The file is unusable. Raised at load, never while answering."""


@dataclass(frozen=True)
class BriefPolicy:
    policy_id: str
    version: int
    # doc_class -> groups; one key of a group is enough.
    usually_found: dict[str, tuple[tuple[str, ...], ...]]

    def not_found(self, doc_class: str, found_keys) -> list[list[str]]:
        found = {base_key(k) for k in found_keys}
        return [list(g) for g in self.usually_found.get(doc_class, ()) if not found & set(g)]


def base_key(field_key: str) -> str:
    """`statutory_reference_3` is a `statutory_reference`; any other key is itself."""
    return STATUTORY_KEY if re.fullmatch(STATUTORY_KEY + r"_\d+", field_key) else field_key


def is_system_key(field_key: str) -> bool:
    """A key the extractors make. One a person typed can itself hold a name."""
    return base_key(field_key) in FIELD_KEYS


def load_brief_policy(path: Path | str, *, classes) -> BriefPolicy:
    raw = yaml.safe_load(Path(path).read_text(encoding="utf-8"))
    if not isinstance(raw, dict) or not all(k in raw for k in ("policy_id", "version", "maturity", "usually_found")):
        raise BriefPolicyError("the policy file is incomplete")
    listed = raw["usually_found"]
    if not isinstance(listed, dict) or set(listed) != set(classes):
        raise BriefPolicyError("usually_found must name every document class and no other")
    table = {}
    for doc_class, entries in listed.items():
        groups = tuple(tuple(e) if isinstance(e, list) else (e,) for e in entries or [])
        unknown = {k for g in groups for k in g} - FIELD_KEYS
        if unknown or not all(groups):
            raise BriefPolicyError(f"{doc_class}: no extractor produces {sorted(map(str, unknown))}")
        table[doc_class] = groups
    return BriefPolicy(raw["policy_id"], int(raw["version"]), table)


# --- what to look for -----------------------------------------------------------------


@dataclass(frozen=True)
class KnownObject:
    item_id: str
    description: str
    register_no: str | None = None
    seal_no: str | None = None


@dataclass(frozen=True)
class Mark:
    """Something in the text worth a reader's eye. `key` says which person, object or date."""

    kind: str  # person | object | section | reference | date | account
    key: str
    start: int
    end: int


# A passage is worth the sum of what it adds, so people and objects come first.
WEIGHT = {"person": 3, "object": 3, "section": 2, "reference": 1, "date": 1, "account": 1}

_D = "[0-9०-९]"
_MONTH = (
    r"(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?"
    r"|Nov(?:ember)?|Dec(?:ember)?"
    r"|जनवरी|जानेवारी|फ़रवरी|फरवरी|फेब्रुवारी|मार्च|अप्रैल|एप्रिल|मई|मे|जून|जुलाई|जुलै|अगस्त|ऑगस्ट|सितंबर|सितम्बर|सप्टेंबर"
    r"|अक्टूबर|अक्तूबर|ऑक्टोबर|नवंबर|नवम्बर|नोव्हेंबर|दिसंबर|दिसम्बर|डिसेंबर)"
)
_DATE = re.compile(
    rf"(?<![\w/.\-])(?:{_D}{{4}}-{_D}{{1,2}}-{_D}{{1,2}}"
    rf"|(?P<d>{_D}{{1,2}})(?P<sep>[-/.])(?P<m>{_D}{{1,2}})(?P=sep)(?:{_D}{{4}}|{_D}{{2}})"
    rf"|{_D}{{1,2}}(?:st|nd|rd|th)?\s+(?:of\s+)?{_MONTH}\.?,?\s+{_D}{{4}}"
    rf"|{_MONTH}\.?\s+{_D}{{1,2}}(?:st|nd|rd|th)?,?\s+{_D}{{4}})(?![\w/\-])",
    re.IGNORECASE,
)
# A register or file number as offices write them: MUM-COL/2026/0001, FSL/2026/881.
_REFERENCE = re.compile(r"(?<![\w/\-])(?=[^\s]*[0-9])[A-Z][A-Z0-9\-]*(?:/[A-Z0-9\-]+){1,4}(?![\w/\-])")


def _is_date(m: re.Match) -> bool:
    return m["d"] is None or (1 <= int(m["d"]) <= 31 and 1 <= int(m["m"]) <= 12)


def _object_patterns(item: KnownObject) -> list[re.Pattern]:
    """Its register number, its seal number, and the first words of its description.

    One word is not looked for: "phone" stands on most forms and names no object.
    """
    wanted = [v.strip() for v in (item.register_no, item.seal_no) if v and len(v.strip()) >= 3]
    name = re.split(r"[,;(.]", item.description, maxsplit=1)[0].strip()
    if len(name.split()) >= 2:
        wanted.append(name)
    return [re.compile(r"(?<![\w\-/])" + r"\s+".join(map(re.escape, w.split())) + r"(?![\w\-/])", re.IGNORECASE)
            for w in wanted]


def bare_name(value: str) -> tuple[str, ...]:
    """A name to compare by: without "Ms" or "Shri", spacing or case."""
    return tuple(t.folded for t in tokenize(value or "") if t.folded not in HONORIFICS)


def find_people(text: str, people: list[KnownValue]) -> list[Mark]:
    """Where each person is named, found as redaction finds them (domain/pii.detect).

    `detect` compares every word with every name, which is seconds for a long charge sheet
    and several people. Every match it makes begins at or holds a word close to a part of
    the name, so only the words around such a word are given to it. Each distinct word is
    compared once. The answer is the same; tests/test_brief_rules.py holds it to that.
    """
    tokens = tokenize(text)
    where: dict[str, list[int]] = {}
    for i, token in enumerate(tokens):
        where.setdefault(token.folded, []).append(i)
    marks = []
    # One person at a time: two who share a surname would otherwise merge into one.
    for person in people:
        known = KnownValue(person.source, person.value, FindingKind.NAME)
        parts = [t.folded for t in tokenize(person.value) if t.folded not in HONORIFICS]
        near = sorted(i for word, at in where.items()
                      if any(edit_distance(word, p, tolerance(p)) <= tolerance(p) for p in parts) for i in at)
        spans: list[list[int]] = []
        for i in near:
            first, last = max(0, i - len(parts)), min(len(tokens) - 1, i + len(parts))
            if spans and first <= spans[-1][1] + 1:
                spans[-1][1] = last
            else:
                spans.append([first, last])
        for first, last in spans:
            offset = tokens[first].start
            marks += [Mark("person", person.source, offset + f.start, offset + f.end)
                      for f in detect(text[offset:tokens[last].end], [known], patterns=False)]
    return marks


def find_marks(text: str, people: list[KnownValue], objects: list[KnownObject]) -> list[Mark]:
    """Everything worth showing, in reading order."""
    marks = find_people(text, people)
    for item in objects:
        spans = {m.span() for p in _object_patterns(item) for m in p.finditer(text)}
        marks += [Mark("object", item.item_id, *s) for s in spans]
    for m in STATUTORY_REFERENCE.finditer(text):
        marks.append(Mark("section", f"{m['code']} {m['number']}", *m.span()))
    marks += [Mark("date", _plain(m.group()), *m.span()) for m in _DATE.finditer(text) if _is_date(m)]
    marks += [Mark("reference", _plain(m.group()), *m.span()) for m in _REFERENCE.finditer(text)]
    return sorted(marks, key=lambda m: (m.start, m.end, m.kind, m.key))


def _plain(written: str) -> str:
    return " ".join(written.split()).lower()


# --- where a sentence begins and ends -------------------------------------------------


# An account is told in sentences: several words and a full stop. A heading, a stamp or a
# table row has no full stop, and a form line is shown as the value it holds.
_TOLD = re.compile(r"[.!?।॥][\"')\]”’]*$")
_BREAK = re.compile(r"[ \t]*\n[ \t]*\n\s*|(?<=[.!?।॥])[\"')\]”’]*\s+|\n")
# "Name: value". Lines of a form are each their own sentence; other line ends are only
# where the page was narrow.
_FORM_LINE = re.compile(r"[ \t]*[^\W\d_a-z][^\n:]{0,39}:(?![0-9०-९])[ \t]*\S")
_ABBREVIATION = re.compile(
    r"(?:^|[\s(.\"'])(?:[^\W\d_]|mr|mrs|ms|dr|smt|shri|sri|km|adv|insp|sec|no|nos|rs|st|vs|art|cl|p[ip]|approx"
    r"|क्र|नं|रु|रू|श्री|सौ|डॉ|गु|कु|पो|नि|कि)\.$", re.IGNORECASE)


def sentences(text: str, marks: list[Mark] = ()) -> list[tuple[int, int]]:
    """Spans of `text`, in order, trimmed of white space. Never cuts through a mark."""
    covered: list[list[int]] = []
    for m in sorted(marks, key=lambda m: (m.start, m.end)):
        if covered and m.start < covered[-1][1]:
            covered[-1][1] = max(covered[-1][1], m.end)
        else:
            covered.append([m.start, m.end])
    starts = [c[0] for c in covered]

    def inside_a_mark(at: int) -> bool:
        i = bisect_right(starts, at) - 1
        return i >= 0 and covered[i][0] < at < covered[i][1]

    found, begin, width = [], 0, _page_width(text)
    for b in _BREAK.finditer(text):
        if inside_a_mark(b.start()) or inside_a_mark(b.end()):
            continue
        gap = b.group()
        if gap.count("\n") < 2 and _ABBREVIATION.search(text[max(0, b.start() - 12):b.start()]):
            continue
        # A full stop at the end of a line ends the sentence; any other line end is the page's.
        ended = _TOLD.search(text[max(0, b.start() - 4):b.start()]) is not None
        line = text[text.rfind("\n", 0, b.start()) + 1:b.start()].strip()
        wrapped = len(line) >= _FULL_LINE * width and not _HEADING.match(text, b.end())
        if gap == "\n" and not ended and wrapped and not (_FORM_LINE.match(text, text.rfind("\n", 0, b.start()) + 1)
                                or _FORM_LINE.match(text, b.end())):
            continue
        found.append((begin, b.start() if gap.isspace() else b.end()))
        begin = b.end()
    found.append((begin, len(text)))
    trimmed = []
    for start, end in found:
        body = text[start:end]
        start += len(body) - len(body.lstrip())
        end -= len(body) - len(body.rstrip())
        if start < end:
            trimmed.append((start, end))
    return trimmed


SHORTEST_ACCOUNT = 5


# "2. Incident Summary", "3. WITNESS STATEMENT": what follows is a new thing.
_HEADING = re.compile(r"[ \t]*[0-9०-९]{1,2}[.)][ \t]+[^\W\d_a-z]")
# A line the page was too narrow for is nearly as long as the longest; a table cell, a
# heading or a stamp is not.
_FULL_LINE = 0.6


def _page_width(text: str) -> int:
    lengths = sorted(len(line.strip()) for line in text.split("\n") if line.strip())
    return lengths[int(len(lengths) * 0.9)] if len(lengths) > 1 else 0


def _is_form_line(text: str, start: int) -> bool:
    return _FORM_LINE.match(text, start) is not None


def is_account(text: str, start: int, end: int) -> bool:
    body = text[start:end]
    capitals = sum(c.isupper() for c in body)
    return (not _is_form_line(text, start) and _TOLD.search(body) is not None
            and len(body.split()) >= SHORTEST_ACCOUNT and "[" not in body[:1] and "+" not in body[:1]
            and capitals * 3 <= sum(c.isalpha() for c in body))


# --- choosing -------------------------------------------------------------------------


@dataclass(frozen=True)
class Passage:
    start: int
    end: int
    # Part of a longer sentence, so a screen can say so instead of seeming to quote it whole.
    cut: bool
    marks: tuple[Mark, ...]


def _windows(text: str, start: int, end: int, marks: list[Mark]) -> list[Passage]:
    """A sentence, or for one too long to show, the stretches of it that hold the marks."""
    if end - start <= LONGEST_PASSAGE:
        return [Passage(start, end, False, tuple(marks))]
    windows, rest = [], list(marks)
    while rest:
        a = max(start, rest[0].start - 80)
        if a > start:
            a = next((i + 1 for i in range(a, rest[0].start) if text[i].isspace()), rest[0].start)
        b = min(end, max(a + LONGEST_PASSAGE, rest[0].end))
        if b < end:
            b = next((i for i in range(b, rest[0].end, -1) if text[i].isspace()), b)
        held = tuple(m for m in marks if a <= m.start and m.end <= b)
        windows.append(Passage(a, b, True, held))
        rest = [m for m in rest if m not in held]
    return windows


def key_passages(text: str, marks: list[Mark], limit: int = MOST_PASSAGES, *, accounts_only: bool = False) -> list[Passage]:
    """At most `limit` passages, in reading order. The same text and records, the same answer.

    What the document tells counts even where it names nobody on record: without that, the
    summary of a complaint was its reference number. Each step takes the passage that adds
    most not yet shown (WEIGHT), then the one that holds most, then the earliest. Once everything has been shown, only a passage holding
    two different things is still worth the space.
    """
    candidates, at = [], 0
    for start, end in sentences(text, marks):
        held = []
        while at < len(marks) and marks[at].start < end:
            if marks[at].start >= start and marks[at].end <= end:
                held.append(marks[at])
            at += 1
        if is_account(text, start, end):
            # Its first word stands for the sentence, so a long one is still cut to size.
            first = next(i for i in range(start, end + 1) if i == end or text[i].isspace())
            held.insert(0, Mark("account", str(start), start, first))
        elif not any(m.kind == "object" or (m.kind == "person" and not _is_form_line(text, start)) for m in held):
            # A heading, a table cell or a form line: its dates and sections are listed as
            # what they are, and alone here they say nothing.
            continue
        if held:
            candidates += _windows(text, start, end, held)

    if accounts_only:
        candidates = [c for c in candidates if any(m.kind == "account" for m in c.marks)]
    facts = [{(m.kind, m.key) for m in c.marks} for c in candidates]
    # A sentence long enough to tell something, over a line of a timeline.
    told = [min(3, len(text[c.start:c.end].split()) // 10) if any(m.kind == "account" for m in c.marks) else 0
            for c in candidates]
    total = [sum(WEIGHT[kind] for kind, _ in f) + t for f, t in zip(facts, told)]
    shown: set[tuple[str, str]] = set()
    left, chosen = set(range(len(candidates))), []
    while left and len(chosen) < limit:
        worth = {i: sum(WEIGHT[kind] for kind, key in facts[i] if (kind, key) not in shown) for i in left}
        worth = {i: w + told[i] if w else 0 for i, w in worth.items()}
        best = max(left, key=lambda i: (worth[i], total[i], -i))
        left.remove(best)
        if worth[best] == 0 and len(facts[best]) < 2:
            break
        chosen.append(best)
        shown |= facts[best]
    return [candidates[i] for i in sorted(chosen)]
