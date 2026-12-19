"""Turn the Gazette of India PDFs of the three criminal laws into config/law/*.json (phase E3).

    python scripts/law_import.py <folder holding bns.pdf, bnss.pdf, bsa.pdf>

The text is the Gazette's, as enacted on 25 December 2023. **Later amendments are not in
it**, and each JSON file says so, because a section shown without that caveat would be read
as current law. Sources are pinned by SHA-256: a different file stops the import.

Nothing here corrects, completes or paraphrases the law. Layout decides everything: body
text is 10 pt in one column, a section opens with its number in bold, and its title is the
8 pt note in the margin beside it. The PDFs drop some spaces between words; they are put
back only where the letters are measurably apart, never because a word "looks wrong".

**Hindi is linked, not imported.** The official Hindi PDFs (BPR&D, Ministry of Home Affairs)
draw their letters with no Unicode behind them, so text could only come from OCR, and one
misread word can change what a section says. Each act carries the official file's address.

It fails rather than guess: every section from 1 to the Act's last must be found exactly
once, in order, with text and a title.
"""
import hashlib
import json
import re
import sys
from pathlib import Path

ACTS = {
    "bns": {
        "code": "BNS", "title": "Bharatiya Nyaya Sanhita, 2023", "act_no": "45 of 2023", "sections": 358,
        "source_url": "https://www.mha.gov.in/files/documents/250883_english01042024.pdf",
        "hindi_url": "https://bprd.mha.gov.in/uploads/pdf/H2023-45.pdf",
        "sha256": "c9da896e7a16c481a46235789f74f545b7a9ed7f3a5c8049d0b1b9252c6731f4",
    },
    "bnss": {
        "code": "BNSS", "title": "Bharatiya Nagarik Suraksha Sanhita, 2023", "act_no": "46 of 2023", "sections": 531,
        "source_url": "https://www.mha.gov.in/files/documents/250884_2_english_01042024.pdf",
        "hindi_url": "https://bprd.mha.gov.in/uploads/pdf/H2023-46.pdf",
        "sha256": "5e60e2afe30d0fe7eca4f8126301146b76c86a444e690581f81eb564843517fe",
    },
    "bsa": {
        "code": "BSA", "title": "Bharatiya Sakshya Adhiniyam, 2023", "act_no": "47 of 2023", "sections": 170,
        "source_url": "https://www.mha.gov.in/files/documents/250882_english_01042024_0.pdf",
        "hindi_url": "https://bprd.mha.gov.in/uploads/pdf/H2023-47.pdf",
        "sha256": "13e2b6eb66add222c7262ccaa0b08d58e48ca22cdf0953f6541123ef039de239",
    },
}
BODY_LEFT, BODY_RIGHT = 112, 482
# A gap wider than this share of the type size is a space the PDF did not encode. Measured
# over all three Acts (2026-12-19): letters inside a word are at most 0.07 apart, the
# narrowest unencoded word break is 0.09, and nothing lies between.
GAP = 0.085


class ImportRefused(Exception):
    """The file is not the pinned one, or its sections could not all be accounted for."""


def line_text(line) -> tuple[str, float, bool]:
    """(text with measured spaces restored, type size, whether it opens in bold)."""
    out, previous, size, bold = [], None, 0.0, False
    for span in line["spans"]:
        size = max(size, span["size"])
        for ch in span["chars"]:
            c = ch["c"]
            if not out and not c.isspace():
                bold = "Bo" in span["font"]
            if previous is not None and out and not c.isspace() and not out[-1].isspace() \
                    and ch["bbox"][0] - previous > GAP * span["size"]:
                out.append(" ")
            out.append(c)
            previous = ch["bbox"][2]
    return "".join(out).strip(), size, bold


def read_lines(pdf):
    """(page, x, y, text, bold) for body lines and for margin notes, in reading order."""
    body, margin = [], []
    for number, page in enumerate(pdf):
        for block in page.get_text("rawdict")["blocks"]:
            for line in block.get("lines", []):
                text, size, bold = line_text(line)
                x0, y0, x1, _ = line["bbox"]
                if not text or set(text) <= {"_", " "} or y0 < 74:
                    continue
                if 7 <= size <= 8.6 and (x1 < BODY_LEFT + 4 or x0 > BODY_RIGHT - 2):
                    margin.append((number, x0, y0, text))
                elif size > 8.6 and x0 >= BODY_LEFT and x1 <= BODY_RIGHT + 6:
                    body.append((number, x0, y0, text, bold))
    key = lambda r: (r[0], round(r[2]), r[1])  # noqa: E731
    return sorted(body, key=key), sorted(margin, key=key)


CHAPTER = re.compile(r"^CHAPTER\s*([IVXLC]+)$")
SECTION = re.compile(r"^(\d{1,3})\.\s*(.*)$")
# What follows the last section: a schedule, or the printed rule above the signature.
END = re.compile(r"^(THE(FIRST|SECOND)?SCHEDULE|[\u2014_]{3,})$")


def title_for(margin, page, y, stop) -> str:
    """The margin note beside a section: the lines from its height down to the next section."""
    lines, last = [], None
    for p, _x, my, text in margin:
        if p != page or my < y - 8 or my >= stop - 4:
            continue
        if last is not None and my - last > 14:
            break
        lines.append(text)
        last = my
    # Every line-end hyphen in these notes is a real one ("non-cognizable"), so it stays.
    title = ""
    for piece in lines:
        title = title + piece if title.endswith("-") else f"{title} {piece}".strip()
    return title.rstrip(".").strip()


def parse(pdf, expected: int) -> list[dict]:
    body, margin = read_lines(pdf)
    sections, chapter, chapter_title, wanted, collecting = [], None, None, 1, False
    for page, x, y, text, bold in body:
        head = CHAPTER.match(text.replace(" ", " ").strip())
        if head:
            chapter, chapter_title, collecting = head.group(1), None, True
            continue
        if collecting and text.upper() == text and not SECTION.match(text):
            chapter_title = f"{chapter_title} {text}".strip() if chapter_title else text
            continue
        collecting = False
        if sections and wanted > expected and END.match(text.replace(" ", "")):
            break
        start = SECTION.match(text)
        if start and int(start.group(1)) == wanted and x > BODY_LEFT + 14 and bold:
            sections.append({"number": wanted, "title": "", "chapter": chapter, "chapter_title": chapter_title,
                             "paragraphs": [start.group(2).strip()], "_at": (page, y)})
            wanted += 1
            continue
        if not sections:
            continue
        paragraphs = sections[-1]["paragraphs"]
        if x > BODY_LEFT + 14 or not paragraphs[-1]:
            paragraphs.append(text)
        else:
            paragraphs[-1] = f"{paragraphs[-1]} {text}"
    if len(sections) != expected:
        raise ImportRefused(f"found sections up to {len(sections)}, expected {expected}")
    for i, s in enumerate(sections):
        page, y = s.pop("_at")
        following = sections[i + 1]["_at"] if i + 1 < len(sections) else (page + 1, 0)
        s["title"] = title_for(margin, page, y, following[1] if following[0] == page else 10_000)
        s["paragraphs"] = [p for p in s["paragraphs"] if p]
        if not s["paragraphs"]:
            raise ImportRefused(f"section {s['number']} has no text")
    return sections


def certificate(pdf) -> list[dict]:
    """The BSA's Schedule: the s.63(4)(c) certificate, Part A and Part B, line by line.

    A form rather than prose, so its printed lines are kept as lines. Columns on one
    printed line (the tick-box options) are joined with a wide gap."""
    body, _ = read_lines(pdf)
    start = next(i for i, b in enumerate(body) if b[3].replace(" ", "") == "THESCHEDULE")
    parts, current, at = [], None, None
    for page, _x, y, text, _bold in body[start + 1:]:
        if END.match(text.replace(" ", "")):
            break
        if text in ("PART A", "PART B"):
            current, at = {"part": text[-1], "lines": []}, None
            parts.append(current)
        elif current is not None:
            if at is not None and at[0] == page and abs(at[1] - y) < 3:
                current["lines"][-1] += "    " + text
            else:
                current["lines"].append(text)
            at = (page, y)
    if [p["part"] for p in parts] != ["A", "B"]:
        raise ImportRefused("the BSA Schedule is not Part A then Part B")
    return parts


def main(folder: str) -> int:
    import fitz

    out = Path(__file__).resolve().parents[1] / "config" / "law"
    out.mkdir(parents=True, exist_ok=True)
    for key, act in ACTS.items():
        raw = (Path(folder) / f"{key}.pdf").read_bytes()
        if hashlib.sha256(raw).hexdigest() != act["sha256"]:
            raise ImportRefused(f"{key}.pdf is not the pinned Gazette file")
        pdf = fitz.open(stream=raw, filetype="pdf")
        sections = parse(pdf, act["sections"])
        record = {
            "code": act["code"], "title": act["title"], "act_no": act["act_no"],
            "source": "Gazette of India, as published by the Ministry of Home Affairs",
            "source_url": act["source_url"], "source_sha256": act["sha256"], "hindi_url": act["hindi_url"],
            "text_as_of": "2023-12-25", "includes_amendments": False, "language": "en",
            "sections": sections,
        }
        if key == "bsa":
            record["schedule"] = {"title": "Certificate", "reference": "section 63(4)(c)", "parts": certificate(pdf)}
        (out / f"{key}.json").write_text(json.dumps(record, ensure_ascii=False, indent=1) + "\n",
                                         encoding="utf-8", newline="\n")
        untitled = [s["number"] for s in sections if not s["title"]]
        print(f"{act['code']}: {len(sections)} sections, {sum(len(p) for s in sections for p in s['paragraphs'])} "
              f"characters, without a title: {untitled or 'none'}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
