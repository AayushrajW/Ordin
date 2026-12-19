"""The law library (phase E3, ADR 0057): the Gazette's text of BNS, BNSS and BSA, and India
Code's text of other central Acts and Maharashtra's own.

It shows the law's own words and says which text they are. It never interprets, never says
a section applies, and never presents the enacted text as the current one.
"""
import json
import re
from pathlib import Path

import pytest

from domain.law import LawLibrary, LawUnavailable, parse_reference

ROOT = Path(__file__).resolve().parents[1]
GAZETTE = ("BNS", "BNSS", "BSA")


@pytest.fixture(scope="module")
def library() -> LawLibrary:
    return LawLibrary.load(ROOT / "config" / "law")


def words(section) -> str:
    return " ".join(section.paragraphs)


@pytest.mark.parametrize("code, count", [("BNS", 358), ("BNSS", 531), ("BSA", 170)])
def test_every_section_is_there_once_in_order_with_a_title_and_text(library, code, count):
    act = library.act(code)
    assert [s.number for s in act.sections] == [str(n) for n in range(1, count + 1)]
    assert all(s.title and s.paragraphs and s.chapter for s in act.sections)


@pytest.mark.parametrize("code, number, title, phrase", [
    ("BNS", 103, "Punishment for murder", "Whoever commits murder shall be punished with death or imprisonment for life"),
    ("BNSS", 105, "Recording of search and seizure through audio-video electronic means", "preferably mobile phone"),
    ("BNSS", 173, "Information in cognizable cases", "on being signed within three days by the person giving it"),
    ("BNSS", 176, "Procedure for investigation", "punishable for seven years or more"),
    ("BSA", 63, "Admissibility of electronic records", "a certificate doing any of the following things"),
])
def test_the_sections_ordin_relies_on_read_as_the_gazette_prints_them(library, code, number, title, phrase):
    section = library.section(code, number)
    assert section.title == title and phrase in words(section)


def test_what_follows_the_last_section_is_not_part_of_it(library):
    """A schedule or the signature run into the last section would be shown as law it is not."""
    for act in (library.act(c) for c in GAZETTE):
        last = words(act.sections[-1])
        assert "SCHEDULE" not in last and "Joint Secretary" not in last


def test_the_certificate_is_the_schedules_own_form(library):
    a, b = library.act("BSA").certificate
    assert (a.part, b.part) == ("A", "B")
    text = "\n".join(a.lines)
    assert "(To be filled by the Party)" in text and "(To be filled by the Expert)" in "\n".join(b.lines)
    for algorithm in ("SHA1:", "SHA256:", "MD5:"):
        assert algorithm in text
    assert library.act("BNS").certificate == ()


def test_every_act_says_which_text_it_is(library):
    for act in library.acts():
        assert len(act.source_sha256) == 64
        if act.code in GAZETTE:
            assert act.level == "criminal" and act.includes_amendments is False and act.text_as_of == "2023-12-25"
            assert act.source_url.startswith("https://www.mha.gov.in/") and act.pdf_url is None
        else:
            assert act.level in ("central", "maharashtra") and act.includes_amendments is True
            assert act.source_url.startswith("https://indiacode.gov.in/items/")
            assert act.pdf_url.startswith("https://indiacode.gov.in/server/api/core/bitstreams/") and act.text_as_of >= "2026-12-20"
    # Linked rather than imported: the Hindi PDFs hold no readable text, and law is not OCR'd.
    assert [library.act(c).hindi_url.rsplit("/", 1)[1] for c in GAZETTE] == ["H2023-45.pdf", "H2023-46.pdf", "H2023-47.pdf"]


def test_the_acts_mumbai_police_use_are_here(library):
    central = {a.code for a in library.acts() if a.level == "central"}
    state = {a.code for a in library.acts() if a.level == "maharashtra"}
    assert {"IT", "POCSO", "JJ", "NDPS", "ARMS", "MV", "SCST", "PC", "UAPA", "BBE"} <= central
    assert {"MPA", "MCOCA", "MPROH", "MGAMB"} <= state


@pytest.mark.parametrize("code, number, title, phrase", [
    ("IT", "66C", "Punishment for identity theft", "password or any other unique identification feature"),
    ("IT", "78", "Power to investigate offences", "not below the rank of \u00b9 [Inspector]"),
    ("POCSO", "4", "Punishment for penetrative sexual assault", "not be less than \u00b2[ten years]"),
    ("MPA", "37", "Power to prohibit certain acts for prevention of disorder", "carrying of arms, cudgels, swords"),
    ("MCOCA", "18", "Certain confessions made to police officer to be taken into consideration", "rank of the Superintendent of Police"),
])
def test_sections_with_letters_and_amendments_read_as_india_code_has_them(library, code, number, title, phrase):
    section = library.section(code, number)
    assert section.title == title and phrase in words(section) and section.pdf_match


def test_where_the_two_official_copies_differ_the_section_says_so(library):
    """The web page gives five years for lending without a licence and the PDF gives seven.
    Ordin does not choose; it must not look as if there were nothing to choose."""
    assert library.section("MML", "39").pdf_match is False
    assert all(s.pdf_match for c in GAZETTE for s in library.act(c).sections)
    differ = sum(not s.pdf_match for a in library.acts() for s in a.sections)
    assert 0 < differ < 200


def test_a_section_struck_down_says_so_in_its_notes(library):
    assert any("struck down by Supreme Court" in n for n in library.section("IT", "66A").footnotes)


def test_no_web_markup_is_left_in_the_law(library):
    for act in library.acts():
        for s in act.sections:
            for p in (s.title, *s.paragraphs, *s.footnotes):
                assert p.strip() and not re.search(r"[<>]|&#?\w+;|\ufffd", p), (act.code, s.number, p[:80])


def test_the_sections_either_side_are_the_ones_printed_there(library):
    assert library.neighbours("IT", "66C") == ("66B", "66D")
    assert library.neighbours("BNS", "1") == (None, "2") and library.neighbours("BNS", 358) == ("357", None)
    assert library.neighbours("BNS", 999) == (None, None)


@pytest.mark.parametrize("text, expected", [
    ("BNS 103", ("BNS", "103")), ("bnss s. 173", ("BNSS", "173")), ("BSA Section 63", ("BSA", "63")),
    ("BNSS \u00a7 230", ("BNSS", "230")), ("BNS 103(1)", ("BNS", "103")), ("IPC 302", None), ("103", None),
    ("BNS 103 and 104", None), ("", None),
    ("IT 66C", ("IT", "66C")), ("66C IT Act", ("IT", "66C")), ("section 37 of the MPA", ("MPA", "37")),
    ("ndps s. 68-I", ("NDPS", "68-I")), ("MPA 22J-1", ("MPA", "22J-1")), ("section 20 of it was read", None),
    ("IT 66(1)", ("IT", "66")), ("42 mv", ("MV", "42")),
])
def test_a_reference_is_parsed_only_when_it_is_exactly_one(text, expected):
    assert parse_reference(text) == expected


def test_a_reference_to_a_section_that_does_not_exist_finds_nothing(library):
    """OCR can misread a number. A link to a section the Act lacks would lend it authority."""
    assert library.resolve("BNS 999") is None and library.resolve("BSA 0") is None
    assert library.resolve("BNS 103").title == "Punishment for murder"


def test_search_puts_the_named_section_first_then_titles_then_text(library):
    assert [(h.code, h.number) for h in library.search("BNS 103")][:1] == [("BNS", "103")]
    hits = library.search("murder")
    in_title = ["murder" in h.title.lower() for h in hits]
    assert in_title[0] and in_title == sorted(in_title, reverse=True)
    assert all("murder" in (h.title + words(library.section(h.code, h.number))).lower() for h in hits)


def test_search_needs_every_word_and_can_be_kept_to_one_act(library):
    hits = library.search("electronic seizure", code="BNSS")
    assert hits and {h.code for h in hits} == {"BNSS"}
    assert library.search("zebra crossing murder") == []
    assert library.search("   ") == [] and library.search("a") == []
    assert len(library.search("court", limit=5)) == 5


def test_a_file_with_a_missing_section_stops_the_library(tmp_path):
    """A gap shown as a complete Act is worse than no library."""
    for path in (ROOT / "config" / "law").glob("*.json"):
        data = json.loads(path.read_text(encoding="utf-8"))
        if data["code"] == "BSA":
            del data["sections"][62]
        (tmp_path / path.name).write_text(json.dumps(data), encoding="utf-8")
    with pytest.raises(LawUnavailable):
        LawLibrary.load(tmp_path)
    with pytest.raises(LawUnavailable):
        LawLibrary.load(tmp_path / "nowhere")
