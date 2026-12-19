"""Bring central and Maharashtra Acts from India Code into config/law/*.json (ADR 0057).

India Code (indiacode.gov.in, Legislative Department) publishes each Act twice: as web text,
section by section, and as one PDF. The web text is what is kept, in its own words, with its
footnotes. The PDF is the check: a section whose words are not also in the PDF is marked
`pdf_match: false`, and the screen says so. Nothing is corrected here and no difference is
resolved, because choosing between two official texts is not Ordin's to do.

Nothing here runs with Ordin. It is run by hand, its output is reviewed and committed:

    python scripts/law_import_indiacode.py [--cache FOLDER] [CODE ...]
"""
import argparse
import collections
import datetime
import hashlib
import html
import json
import re
import sys
import time
from pathlib import Path

import fitz
import httpx

SITE = "https://indiacode.gov.in"
API = f"{SITE}/server/api"
OUT = Path(__file__).resolve().parents[1] / "config" / "law"

# code -> (India Code item, level of law, the fewest sections it can have). The number is a
# floor seen on 2026-12-20: a shorter answer means a partial download, not a shorter Act.
ACTS = {
    "IT": ("d41fe391-b9c0-40b1-afdc-ad034c7ac62f", "central", 125),
    "POCSO": ("60dad1b9-bbf1-4310-8fa1-62643beab7a6", "central", 47),
    "JJ": ("bfa75673-9ac9-4ce8-b5cf-836472c94203", "central", 112),
    "NDPS": ("fe1456eb-e02e-41f2-8338-f134677bbe99", "central", 129),
    "ARMS": ("78a46eb4-21bf-49ee-bd08-6b8e8655631c", "central", 48),
    "MV": ("2bbbcc40-38f1-4b15-ae94-646b85db4ee7", "central", 257),
    "DV": ("4311e86f-7d98-40b6-8a80-2195278207cb", "central", 37),
    "DOWRY": ("8dc8e1b4-7147-45ea-9e82-5911aa3816d4", "central", 13),
    "SCST": ("f9c8fb04-363a-4779-b628-0d9f9bb997e0", "central", 26),
    "PC": ("5b300920-4878-4e39-8d87-fa87d4953f09", "central", 35),
    "CPI": ("09c34f52-648d-40c9-8f00-a78efe6bfe9e", "central", 10),
    "UAPA": ("fa986084-35d9-4391-a7e1-9561c880d8bb", "central", 67),
    "ITPA": ("7c9c8305-5b02-4711-8f96-ed0f636f0cb4", "central", 32),
    "ESA": ("854690c0-b96d-41c0-82d7-b8a6dd97ff46", "central", 7),
    "PMLA": ("3babfe62-c9c8-49b3-8247-052834d2dfa4", "central", 81),
    "BBE": ("3dbdd310-11a1-44e3-861e-84e3487a4385", "central", 16),
    "DPDP": ("c058fa9f-eaf0-4ca3-98f1-3443b087bca9", "central", 44),
    "RTI": ("37520cf3-5c3f-4c0b-aa4a-5985e6f522bf", "central", 31),
    "PHR": ("d6e9c3c9-5ac2-413f-90a9-0f49c462c648", "central", 45),
    "MPA": ("38a742ea-5ead-4e7e-9923-2b513dd3cbb4", "maharashtra", 214),
    "MCOCA": ("b5ceee8e-5b8d-4407-a9dd-beaf183fdee3", "maharashtra", 30),
    "MPROH": ("c7a8d1ac-3f73-42d1-b93e-40a28d5e3b56", "maharashtra", 183),
    "MGAMB": ("fc4c394d-2a10-4bb3-a712-314722e48e19", "maharashtra", 17),
    "MBM": ("64612cbf-11ff-4ca5-b267-ee9c6bf2ab8c", "maharashtra", 13),
    "MMED": ("c9ba1f75-638c-4ed6-954c-60f5c5ccb890", "maharashtra", 9),
    "MAPA": ("cfbc5275-0053-4aae-a379-28308623fbfa", "maharashtra", 23),
    "MWP": ("323b25a0-fa61-4531-9a24-3dbafdb1129d", "maharashtra", 19),
    "MML": ("ef43b238-a83c-4178-bd50-27fc42c2d012", "maharashtra", 57),
    "MDEF": ("d64c9f0c-7d0c-47e7-bb46-18fbec7231ea", "maharashtra", 9),
}
NUMBER = re.compile(r"\d{1,3}(?:-?[A-Z]{1,2})?(?:-\d)?")
INLINE = r"</?(?:i|b|em|strong|u|a|span|center|sup|sub|font)\b[^>]*>"
RAISED = str.maketrans("0123456789", "⁰¹²³⁴⁵⁶⁷⁸⁹")


class Refused(Exception):
    """The source is not what this importer was written against. Look before importing."""


def meta(item: dict) -> dict[str, str]:
    return {k: v[0]["value"] for k, v in item["metadata"].items() if v}


def text(markup: str) -> str:
    """One paragraph's words. Raised figures are footnote marks and stay raised, so that
    "¹[7]" cannot be read as "17"."""
    markup = re.sub(r"<sup>\s*(\d+)\s*\.?\s*</sup>", lambda m: m[1].translate(RAISED), markup)
    plain = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", re.sub(INLINE, "", markup)))).strip()
    plain = re.sub(r"&(\d{2,4});", lambda m: chr(int(m[1])), plain)  # "&59;" for "&#59;" in one Act
    # The same mark, typed on the line: "not less than 2[ten years]". Left alone after a word
    # that takes a number, where it may be the number.
    return re.sub(r"(?<!section )(?<!sections )(?<!clause )(?<!rule )(?<!Act )(?<![\w.,\-/])(\d{1,2})(?=\[)",
                  lambda m: m[1].translate(RAISED), plain)


def paragraphs(markup: str) -> list[str]:
    out = []
    for piece in re.split(r"(<table\b.*?</table>)", markup or "", flags=re.S | re.I):
        if piece.lower().startswith("<table"):
            for row in re.findall(r"<tr\b.*?</tr>", piece, flags=re.S | re.I):
                cells = [text(re.sub(r"<(?:br|hr|/?p)\b[^>]*>", " ", c, flags=re.I))
                         for c in re.findall(r"<t[dh]\b[^>]*>(.*?)</t[dh]>", row, flags=re.S | re.I)]
                out.append(" | ".join(cells))
        else:
            out += [text(p) for p in re.split(r"<(?:br|hr)\b[^>]*>|</p>|</tr>|</center>", piece, flags=re.I)]
    return [p for p in out if p.strip(" |")]


def letters(s: str) -> str:
    return "".join(re.findall(r"[a-z]+", html.unescape(s).lower()))


def printed(pdf: bytes, title: str) -> tuple[str, str]:
    """The PDF's letters, twice: without footnotes and page headings, and with everything.
    A paragraph over a page break is whole only in the first; a footnote only in the second."""
    sizes, pages, everything = collections.Counter(), [], []
    for page in fitz.open(stream=pdf, filetype="pdf"):
        everything.append(page.get_text())
        lines = []
        for block in page.get_text("dict")["blocks"]:
            for line in block.get("lines", []):
                words = "".join(s["text"] for s in line["spans"])
                if words.strip():
                    size = round(max(s["size"] for s in line["spans"] if s["text"].strip()), 1)
                    sizes[round(size)] += len(words)
                    lines.append((size, words, line["spans"]))
        pages.append(lines)
    body, kept = sizes.most_common(1)[0][0], []
    name = letters(title)
    for lines in pages:
        for at, (size, words, spans) in enumerate(lines):
            low = letters(words)
            heading = at < 5 and (low == name or re.fullmatch(r"(mah|bom)?[ivxl]{0,8}(of)?", low)
                                  or low.startswith(name) and len(low) < len(name) + 12)
            if heading or low == "indiacode" or size < body - 0.9:
                continue
            kept.append("".join(s["text"] for s in spans if s["size"] > body * 0.75))
    return letters(" ".join(kept)), letters(" ".join(everything))


class IndiaCode:
    def __init__(self, cache: Path | None) -> None:
        self._cache, self._http = cache, httpx.Client(timeout=90, follow_redirects=True)

    def _read(self, key: str, url: str, params: dict | None = None) -> bytes:
        at = self._cache / key if self._cache else None
        if at and at.exists():
            return at.read_bytes()
        for attempt in range(4):
            answer = self._http.get(url, params=params)
            if answer.status_code not in (429, 502, 503):
                break
            time.sleep(3 * (attempt + 1))
        answer.raise_for_status()
        time.sleep(0.25)  # a public service, shared with everyone who reads the law
        if at:
            at.parent.mkdir(parents=True, exist_ok=True)
            at.write_bytes(answer.content)
        return answer.content

    def act(self, item: str) -> dict:
        return json.loads(self._read(f"{item}.json", f"{API}/core/items/{item}"))

    def files(self, item: str) -> list[dict]:
        found = json.loads(self._read(f"{item}.files.json", f"{API}/core/items/{item}/bundles",
                                      {"embed": "bitstreams", "size": 20}))
        return [f for b in found["_embedded"]["bundles"] if b["name"] == "ORIGINAL"
                for f in b["_embedded"]["bitstreams"]["_embedded"]["bitstreams"]]

    def pdf(self, file: str) -> bytes:
        content = self._read(f"{file}.pdf", f"{API}/core/bitstreams/{file}/content")
        if content[:4] != b"%PDF":
            raise Refused(f"{file} is not a PDF")
        return content

    def sections(self, item: str, act_id: str) -> list[dict[str, str]]:
        found, page = {}, 0
        while True:
            answer = json.loads(self._read(
                f"{item}.sections.{page}.json", f"{API}/discover/search/objects",
                {"query": f'dc.identifier.act_id:"{act_id}" AND dc.identifier.collection:SECTION',
                 "size": 100, "page": page, "dsoType": "ITEM", "sort": "dc.date.accessioned,ASC"}
            ))["_embedded"]["searchResult"]
            for o in answer["_embedded"].get("objects", []):
                one = o["_embedded"]["indexableObject"]
                found[one["uuid"]] = meta(one)
            page += 1
            if page >= answer["page"]["totalPages"]:
                break
        if len(found) != answer["page"]["totalElements"]:
            raise Refused(f"{act_id}: {len(found)} sections of {answer['page']['totalElements']}")
        return sorted(found.values(), key=lambda m: int(m["dc.identifier.order_number"]))


def build(source: IndiaCode, code: str, today: str) -> dict:
    item, level, floor = ACTS[code]
    act = meta(source.act(item))
    if act.get("dc.identifier.repealed") == "true":
        raise Refused(f"{code}: India Code lists it as repealed")
    title = act["dc.title"].strip().rstrip(".").replace(" - ", " ")
    files = {f["name"]: f["uuid"] for f in source.files(item)}
    english = [n for n in files if re.match(r"(?i)a\d{4}-\d+|the[ _]", n)]
    if len(english) != 1:
        raise Refused(f"{code}: cannot tell which file is the English Act: {sorted(files)}")
    pdf = source.pdf(files[english[0]])
    body, whole = printed(pdf, title)
    out, seen = [], set()
    for s in source.sections(item, act["dc.identifier.act_id"]):
        number = re.sub(r"[()\s]", "", s["dc.identifier.section_number"])
        if not NUMBER.fullmatch(number) or number in seen:
            raise Refused(f"{code}: section number {number!r}")
        seen.add(number)
        paras = paragraphs(s.get("dc.identifier.section_page_note", ""))
        if not paras:
            raise Refused(f"{code} {number}: no text")
        words = [w for p in paras for w in [letters(p)] if w]
        out.append({
            "number": number, "title": text(s["dc.title"]).strip("[]. ") or "Omitted", "paragraphs": paras,
            "footnotes": paragraphs(s.get("dc.identifier.section_footnote", "")),
            "pdf_match": all(w in body or w in whole for w in words)})
    if len(out) < floor:
        raise Refused(f"{code}: {len(out)} sections, expected at least {floor}")
    firsts = [int(re.match(r"\d+", s["number"])[0]) for s in out]
    if firsts != sorted(firsts) or set(firsts) != set(range(1, firsts[-1] + 1)):
        raise Refused(f"{code}: sections are missing or out of order")
    # Not /bitstreams/.../download, the address the site's own pages use: it answers 403 from outside them.
    link = lambda n: f"{API}/core/bitstreams/{files[n]}/content"  # noqa: E731
    hindi = [n for n in files if re.match(r"(?i)h+_?\d{4}-?\d+", n)]
    marathi = [n for n in files if re.search("[ऀ-ॿ]", n)]
    return {
        "code": code, "title": title, "act_no": f"{act['dc.identifier.act_number']} of {act['dc.date.act_year']}",
        "level": level, "source": "India Code, Legislative Department, Government of India",
        "source_url": f"{SITE}/items/{item}", "pdf_url": link(english[0]),
        "source_sha256": hashlib.sha256(pdf).hexdigest(),
        "hindi_url": link(hindi[0]) if hindi else None, "marathi_url": link(marathi[0]) if marathi else None,
        "text_as_of": today, "includes_amendments": True, "language": "en", "sections": out}


def main() -> int:
    ask = argparse.ArgumentParser()
    ask.add_argument("codes", nargs="*")
    ask.add_argument("--cache", type=Path)
    ask.add_argument("--date", default=datetime.date.today().isoformat(), help="the day the text was fetched")
    args = ask.parse_args()
    source = IndiaCode(args.cache)
    made = {code: build(source, code, args.date) for code in (args.codes or ACTS)}  # all, then write
    for code, act in made.items():
        (OUT / f"{code.lower()}.json").write_text(json.dumps(act, ensure_ascii=False, indent=1) + "\n",
                                                  encoding="utf-8", newline="\n")
        odd = [s["number"] for s in act["sections"] if not s["pdf_match"]]
        print(f"{code:6}{act['title'][:58]:60}{len(act['sections']):4} sections, {len(odd)} differ from the PDF: "
              + " ".join(odd[:25]))
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    raise SystemExit(main())
