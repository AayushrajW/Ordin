"""Which of the questions Ordin can answer about a case somebody has typed (phase E2).

A fixed list, matched by words: no model, nothing generated. Every answer is read from the
case's own records by a query written for it (api/ask.py). What matches nothing is said to
match nothing, and two that match equally are not guessed between.
"""
import re
import unicodedata
from enum import StrEnum


class Question(StrEnum):
    WHO = "who"              # who is on the case
    MISSING = "missing"      # what the checklist still wants
    WHERE = "where"          # where each seized object is
    PEOPLE = "people"        # which documents mention which person
    INTEGRITY = "integrity"  # does every version still match its anchor


# What nobody may read an answer into. A question about guilt, outcome or which law applies
# is not answered, whatever else is in the sentence (CLAUDE.md, non-goals).
_NEVER = ("guilty", "guilt", "innocent", "convict", "bail", "punish", "sentence", "advice", "advise",
          "दोषी", "जमानत", "जामीन", "सज़ा", "सजा", "शिक्षा", "सलाह", "सल्ला")

_WORDS: dict[Question, tuple[str, ...]] = {
    Question.WHO: ("officer", "assigned", "investigating", "handling", "posted", "designated",
                   "अधिकारी", "अन्वेषक", "नियुक्त", "तपास", "जांच", "नेमणूक"),
    Question.MISSING: ("missing", "complete", "incomplete", "needed", "required", "checklist", "remaining", "percent",
                       "percentage", "pending", "lacking",
                       "कमी", "बाकी", "अधूरा", "आवश्यक", "पूर्ण", "अपूर्ण", "उरले", "प्रतिशत", "टक्के"),
    Question.WHERE: ("seized", "malkhana", "shelf", "rack", "room", "kept", "stored", "weapon", "item", "object",
                     "property", "custody", "laboratory", "lab",
                     "मालखाना", "जब्त", "जप्त", "रखा", "ठेवले", "ठेवला", "वस्तु", "वस्तू", "मुद्देमाल", "प्रयोगशाला", "प्रयोगशाळा"),
    Question.PEOPLE: ("mention", "name", "named", "person", "people", "victim", "accused", "witness", "complainant",
                      "suspect",
                      "उल्लेख", "नाम", "नाव", "व्यक्ति", "व्यक्ती", "पीड़ित", "पीडित", "आरोपी", "गवाह", "साक्षीदार",
                      "शिकायतकर्ता", "तक्रारदार"),
    Question.INTEGRITY: ("tampered", "altered", "changed", "integrity", "verify", "verified", "anchor", "anchored",
                         "hash", "genuine", "original",
                         "छेड़छाड़", "छेडछाड", "अखंडता", "बदला", "बदलले", "सत्यापित", "पडताळणी"),
}


def _fold(text: str) -> str:
    # One spelling for a letter and its dot, however it was typed (ड़ is one character or two).
    return unicodedata.normalize("NFC", text).casefold()


def _tokens(text: str) -> set[str]:
    # \w leaves out Devanagari vowel signs, which are marks, so the block is named.
    words = {w for w in re.findall(r"[\w\u0900-\u0963]+", _fold(text))}
    return words | {w[:-1] for w in words if w.isascii() and len(w) > 4 and w.endswith("s")}


def match(text: str) -> Question | None:
    """The one question this text asks, or None."""
    words = _tokens(text)
    if words & {_fold(w) for w in _NEVER}:
        return None
    scores = {q: len(words & {_fold(w) for w in known}) for q, known in _WORDS.items()}
    best = max(scores.values())
    found = [q for q, n in scores.items() if n == best]
    return found[0] if best and len(found) == 1 else None
