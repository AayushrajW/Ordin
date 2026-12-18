"""Synthetic fixture corpus.

Produces 8-12 fictional documents as PDFs, each with a ground-truth sidecar. Run with
`python tasks.py fixtures`.

**Everything here is visibly synthetic**, per CLAUDE.md: fictional names, fictional
station codes, and `SPECIMEN - NOT A REAL RECORD` stamped on every page. Nothing here
cites a statutory section, because CLAUDE.md forbids guessing them and a fixture is
exactly where an invented section number would quietly become "the one we showed
everyone".

## Why a sidecar

The PDFs are the boring half. The sidecar is what two later slices consume:

  slice 11a  OCR character error rate. `pages[].text` is the exact string placed on
             the page *before* rendering. Tesseract never sees it, so comparing its
             output against it measures OCR, not agreement with ourselves. (The
             extraction metric was cut for exactly that reason - PLAN R9.)

  slice 7    Destructive redaction. `identifying_fields[].bbox` gives coordinates for
             every name, address and phone number on the page, so redaction has a
             target and its acceptance test has something to assert is gone.

## Why PyMuPDF renders them

The same library that will later redact these documents also draws them, so slice 7
is exercising a real round trip rather than a happy-path fixture built by a different
toolchain. It is AGPL-3.0 - see docs/adr/0009.

## Determinism

No randomness and no timestamps. Regenerating produces byte-identical sidecars, so an
OCR baseline measured in slice 11a does not move underneath you between runs.
"""
import json
from dataclasses import dataclass, field as dc_field
from pathlib import Path

import fitz

SPECIMEN_MARK = "SPECIMEN - NOT A REAL RECORD"

ROOT = Path(__file__).resolve().parent
DEVANAGARI_FONT = ROOT / "fonts" / "NotoSansDevanagari.ttf"
DEFAULT_OUT = ROOT / "corpus"

PAGE_W, PAGE_H = 595, 842  # A4 at 72 dpi
MARGIN = 56
LINE = 18


@dataclass(frozen=True)
class Field:
    """One identifying value, and what it is. The bbox is filled in at render time."""

    label: str
    value: str


@dataclass(frozen=True)
class Doc:
    slug: str
    title: str
    language: str  # "eng" | "hin" | "mar"
    station: str
    reference: str
    body: list[str]
    fields: list[Field] = dc_field(default_factory=list)


# The stations are real Mumbai police stations, for a recognisable setting. Everything
# else is fictional - people, addresses, phone numbers and case numbers - and every page
# says SPECIMEN - NOT A REAL RECORD. The reference format is invented and deliberately
# does not resemble a real NCRB or state police numbering scheme.
CORPUS: list[Doc] = [
    Doc(
        slug="complaint-0001", title="Complaint Record", language="eng",
        station="Colaba Police Station", reference="MUM-COL/2026/0001",
        fields=[
            Field("date_of_incident", "12 January 2026"),
            Field("complainant_name", "Anjali Bhosle"),
            Field("complainant_address", "14 Marigold Lane, Colaba"),
            Field("complainant_phone", "0900000101"),
        ],
        body=[
            "The complainant attended the station and stated the following.",
            "On the evening in question she was followed from the bus stand",
            "to her residence by a person she did not recognise.",
            "She reported the matter the same night.",
            "The duty officer recorded the statement and issued a receipt.",
        ],
    ),
    Doc(
        slug="complaint-0002", title="Complaint Record", language="eng",
        station="Cuffe Parade Police Station", reference="MUM-CFP/2026/0002",
        fields=[
            Field("date_of_incident", "14 January 2026"),
            Field("complainant_name", "Farida Sheikh"),
            Field("complainant_address", "8 Tamarind Road, Cuffe Parade"),
            Field("complainant_phone", "0900000102"),
        ],
        body=[
            "The complainant reported repeated unwanted contact by telephone",
            "over a period of several weeks.",
            "Call records were produced and retained with this file.",
            "The complainant declined immediate medical examination.",
        ],
    ),
    Doc(
        slug="witness-0003", title="Witness Statement", language="eng",
        station="Colaba Police Station", reference="MUM-COL/2026/0001",
        fields=[
            Field("date_of_incident", "16 January 2026"),
            Field("witness_name", "Prakash Iyer"),
            Field("witness_address", "22 Canal Street, Colaba"),
        ],
        body=[
            "The witness states that he was closing his shop at the time.",
            "He observed a person waiting near the bus stand for some minutes.",
            "He did not see the person's face clearly.",
            "He is willing to attend if required.",
        ],
    ),
    Doc(
        slug="witness-0004", title="Witness Statement", language="eng",
        station="Colaba Police Station", reference="MUM-COL/2026/0003",
        fields=[
            Field("date_of_incident", "18 January 2026"),
            Field("witness_name", "Leela Menon"),
            Field("witness_phone", "0900000104"),
        ],
        body=[
            "The witness states she was travelling on the same route.",
            "She recalls the complainant appearing distressed.",
            "She offered assistance and accompanied her to the station.",
        ],
    ),
    Doc(
        slug="medical-0005", title="Medical Examination Record", language="eng",
        station="Mumbai Civic Hospital", reference="MUM-COL/2026/0003",
        fields=[
            Field("date_of_incident", "21 January 2026"),
            Field("victim_name", "Sunita Kale"),
            Field("victim_address", "3 Peepal Colony, Colaba"),
        ],
        body=[
            "Examination conducted on referral from the investigating officer.",
            "Consent was recorded before examination.",
            "Findings have been sealed and forwarded separately.",
            "This record contains no clinical detail.",
        ],
    ),
    Doc(
        slug="seizure-0006", title="Seizure Memo", language="eng",
        station="Colaba Police Station", reference="MUM-COL/2026/0001",
        fields=[
            Field("date_of_incident", "24 January 2026"),
            Field("officer_name", "SI Kavya Raut"),
            Field("witness_name", "Prakash Iyer"),
        ],
        body=[
            "One mobile handset was taken into custody at the place of report.",
            "The item was sealed in the presence of the witness named above.",
            "A copy of this memo was handed to the complainant.",
        ],
    ),
    Doc(
        slug="transfer-0007", title="Case Transfer Note", language="eng",
        station="Cuffe Parade Police Station", reference="MUM-CFP/2026/0002",
        fields=[
            Field("date_of_incident", "27 January 2026"),
            Field("officer_name", "SHO Rahul Desai"),
        ],
        body=[
            "This case is transferred to the North station for further handling,",
            "the place of occurrence falling within that jurisdiction.",
            "All documents on record are forwarded with this note.",
        ],
    ),
    Doc(
        slug="complaint-0008-hi", title="शिकायत अभिलेख", language="hin",
        station="कोलाबा पुलिस थाना", reference="MUM-COL/2026/0008",
        fields=[
            Field("date_of_incident", "30 January 2026"),
            Field("complainant_name", "मीरा जोशी"),
            Field("complainant_address", "११ गुलमोहर मार्ग, व्रनासपुर उत्तर"),
        ],
        body=[
            "शिकायतकर्ता थाने पर उपस्थित हुईं और निम्नलिखित कथन दिया।",
            "उन्होंने बताया कि बाजार से लौटते समय एक व्यक्ति ने पीछा किया।",
            "उन्होंने उसी दिन इसकी सूचना दी।",
            "ड्यूटी अधिकारी ने कथन अभिलिखित किया।",
        ],
    ),
    Doc(
        slug="witness-0009-hi", title="साक्षी कथन", language="hin",
        station="कोलाबा पुलिस थाना", reference="MUM-COL/2026/0008",
        fields=[
            Field("date_of_incident", "02 February 2026"),
            Field("witness_name", "रमेश गुप्ता"),
        ],
        body=[
            "साक्षी ने बताया कि वह उस समय अपनी दुकान पर था।",
            "उसने एक व्यक्ति को कुछ देर प्रतीक्षा करते देखा।",
            "वह आवश्यकता होने पर उपस्थित होने को तैयार है।",
        ],
    ),
    # Marathi (ADR 0045). Maharashtra police write their forms in Marathi, so these
    # carry Marathi LABELS too (MARATHI_LABELS), which is what the Marathi extractors
    # are proven against. Names, addresses and numbers are fictional.
    Doc(
        slug="complaint-0012-mr", title="तक्रार अभिलेख", language="mar",
        station="कुलाबा पोलीस ठाणे", reference="MUM-COL/2026/0012",
        fields=[
            Field("date_of_incident", "12 February 2026"),
            Field("complainant_name", "सुनीता पाटील"),
            Field("complainant_address", "१४ चाफा गल्ली, वरुणगाव"),
        ],
        body=[
            "तक्रारदार पोलीस ठाण्यात हजर झाल्या आणि पुढील जबाब दिला.",
            "त्यांनी सांगितले की बाजारातून परत येताना एका व्यक्तीने पाठलाग केला.",
            "त्यांनी त्याच दिवशी याची माहिती दिली.",
            "ठाणे अंमलदाराने जबाब नोंदवला.",
        ],
    ),
    Doc(
        slug="witness-0013-mr", title="साक्षीदाराचा जबाब", language="mar",
        station="कुलाबा पोलीस ठाणे", reference="MUM-COL/2026/0012",
        fields=[
            Field("date_of_incident", "14 February 2026"),
            Field("witness_name", "गणेश शिंदे"),
        ],
        body=[
            "साक्षीदाराने सांगितले की तो त्या वेळी आपल्या दुकानात होता.",
            "त्याने एका व्यक्तीला काही वेळ थांबलेले पाहिले.",
            "गरज पडल्यास तो हजर राहण्यास तयार आहे.",
        ],
    ),
    # The document the redaction engine is proven against. Every identifying value
    # recurs in the narrative - full name, surname alone, given name alone, the phone
    # number and the street address - because that is how statements are written, and
    # a redaction that only covers the labelled lines leaves all of it standing.
    Doc(
        slug="statement-0011", title="Victim Statement", language="eng",
        station="Colaba Police Station", reference="MUM-COL/2026/0001",
        fields=[
            Field("date_of_incident", "05 February 2026"),
            Field("victim_name", "Rukmini Deshmukh"),
            Field("victim_phone", "0900000111"),
            Field("victim_address", "27 Banyan Cross, Colaba"),
        ],
        body=[
            "The statement of Ms Rukmini Deshmukh was recorded at her request.",
            "Ms Deshmukh stated that she had been followed on three occasions.",
            "She asked to be contacted only on 0900000111, not at 27 Banyan Cross.",
            "Rukmini identified the vehicle as a grey two-wheeler.",
            "The statement was read over to her and she agreed it was correct.",
        ],
    ),
    Doc(
        slug="property-0010", title="Property Register Extract", language="eng",
        station="Colaba Police Station", reference="MUM-COL/2026/0001",
        fields=[
            Field("date_of_incident", "09 February 2026"),
            Field("officer_name", "SI Kavya Raut"),
        ],
        body=[
            "Extract from the station property register for the item seized.",
            "The entry number and date of deposit are recorded against the item.",
            "No movement of the item has been recorded since deposit.",
        ],
    ),
]


# The labels a Marathi form prints beside each blank (ADR 0045), the same words
# domain/extraction.py reads. Keys are the field keys.
MARATHI_LABELS = {
    "complainant_name": "तक्रारदाराचे नाव", "complainant_address": "तक्रारदाराचा पत्ता",
    "complainant_phone": "तक्रारदाराचा दूरध्वनी", "victim_name": "पीडिताचे नाव",
    "victim_address": "पीडिताचा पत्ता", "victim_phone": "पीडिताचा दूरध्वनी",
    "witness_name": "साक्षीदाराचे नाव", "witness_address": "साक्षीदाराचा पत्ता",
    "witness_phone": "साक्षीदाराचा दूरध्वनी", "officer_name": "अधिकारी नाव",
    "date_of_incident": "घटनेचा दिनांक", "date_of_report": "तक्रारीचा दिनांक",
}


def _font_for(language: str) -> tuple[str, str | None]:
    """(fontname, fontfile). Devanagari needs the vendored OFL face."""
    if language in ("hin", "mar"):
        if not DEVANAGARI_FONT.exists():
            raise FileNotFoundError(
                f"{DEVANAGARI_FONT} is missing. The Hindi and Marathi fixtures need it, and a "
                f"Windows system font is not an option: it is proprietary and absent "
                f"from the Linux container."
            )
        return "noto-deva", str(DEVANAGARI_FONT)
    return "helv", None


def _shaped(text: str, size: int, fontfile: str) -> tuple["fitz.Pixmap", float]:
    """Devanagari shaped by MuPDF's layout engine, as a picture cropped to its ink, and
    that picture's width in points. Deterministic: same text, same pixels.

    The picture is exactly `size * 1.7` points tall and is drawn from `y - 1.2 * size`, so
    a box covering that band and its width covers every stroke - vowel signs above the
    line included. A box computed from unshaped glyph widths did not.
    """
    import html

    font = Path(fontfile)
    height = size * 1.7
    scratch = fitz.open()
    page = scratch.new_page(width=PAGE_W, height=height)
    page.insert_htmlbox(
        fitz.Rect(0, 0, PAGE_W, height),
        f"<p>{html.escape(text)}</p>",
        css=(f"@font-face{{font-family:nd;src:url({font.name});}}"
             f"p{{font-family:nd;font-size:{size}pt;margin:0;white-space:pre}}"),
        archive=fitz.Archive(str(font.parent)))
    full = page.get_pixmap(dpi=300, alpha=True)
    # The rightmost column holding any ink.
    stride, n, samples = full.stride, full.n, full.samples
    right = 0
    for row in range(full.height):
        base = row * stride
        for col in range(full.width - 1, right, -1):
            if samples[base + col * n + n - 1]:
                right = col
                break
    width = (right + 2) * 72 / 300
    return page.get_pixmap(dpi=300, alpha=True, clip=fitz.Rect(0, 0, width, height)), width


def _render(doc: Doc, out_dir: Path) -> Path:
    fontname, fontfile = _font_for(doc.language)
    pdf = fitz.open()
    page = pdf.new_page(width=PAGE_W, height=PAGE_H)

    # Measuring needs a Font object: fitz.get_text_length() only understands the
    # built-in base-14 names and raises on an embedded face.
    if fontfile:
        page.insert_font(fontname=fontname, fontfile=fontfile)
        measure = {False: fitz.Font(fontfile=fontfile), True: fitz.Font(fontfile=fontfile)}
        names = {False: fontname, True: fontname}
    else:
        measure = {False: fitz.Font("helv"), True: fitz.Font("hebo")}
        names = {False: "helv", True: "hebo"}

    truth: list[str] = []
    boxes: list[dict] = []
    y = MARGIN

    def write(text: str, size: int = 10, bold: bool = False, value_from: int | None = None) -> fitz.Rect:
        """Place one line and return the rectangle its value occupies: the text after
        `value_from`, or the whole line."""
        nonlocal y
        name = names[bold]
        rect = None
        if fontfile and any("\u0900" <= c <= "\u097f" for c in text):
            # insert_text places one glyph per character and cannot join Devanagari, so
            # the page read "शकिायत" for "शिकायत" - and OCR, reading the page, agreed. Each
            # part is drawn shaped as a picture, with its exact characters beneath it,
            # invisible and fitted to the picture's width, so a box over the picture
            # removes both the ink and the text.
            parts = [text] if value_from is None else [text[:value_from], text[value_from:]]
            x = MARGIN
            for k, part in enumerate(parts):
                picture, width = _shaped(part.rstrip(), size, fontfile)
                top = y - size * 1.2
                page.insert_image(fitz.Rect(x, top, x + width, top + size * 1.7), pixmap=picture)
                natural = measure[bold].text_length(part.rstrip(), fontsize=size) or 1
                page.insert_text(fitz.Point(x, y), part, fontname=name, render_mode=3,
                                 fontsize=min(size, size * width / natural))
                rect = fitz.Rect(x - 1, top, x + width + 1, top + size * 1.7)
                x += width + size * 0.3
        else:
            page.insert_text(fitz.Point(MARGIN, y), text, fontname=name, fontsize=size)
            start = MARGIN + (measure[bold].text_length(text[:value_from], fontsize=size) if value_from else 0)
            rect = fitz.Rect(start, y - size, MARGIN + measure[bold].text_length(text, fontsize=size), y + size * 0.3)
        truth.append(text)
        y += LINE
        return rect

    # Header. The specimen mark goes first so it is impossible to crop off the top
    # without the document obviously missing its first line.
    write(SPECIMEN_MARK, size=11, bold=True)
    y += 6
    write(doc.title, size=14, bold=True)
    write(doc.station, size=10)
    write(f"{'गु.र.नं.' if doc.language == 'mar' else 'Reference'}: {doc.reference}", size=10)
    y += 10

    for label_value in doc.fields:
        label = (MARATHI_LABELS[label_value.label] if doc.language == "mar"
                 else label_value.label.replace("_", " ").title())
        prefix = f"{label}: "
        rect = write(f"{prefix}{label_value.value}", size=10, value_from=len(prefix))
        # The bbox covers the VALUE only, not the label - redaction must remove the
        # name, not the word "Victim Name".
        boxes.append(
            {
                "label": label_value.label,
                "value": label_value.value,
                "page": 0,
                "bbox": [round(rect.x0, 2), round(rect.y0, 2), round(rect.x1, 2), round(rect.y1, 2)],
            }
        )

    y += 10
    for line in doc.body:
        write(line, size=10)

    # And again at the foot, so a single-page crop cannot remove it either.
    y = PAGE_H - MARGIN
    write(SPECIMEN_MARK, size=9, bold=True)

    path = out_dir / f"{doc.slug}.pdf"
    pdf.save(path)
    pdf.close()

    sidecar = {
        "slug": doc.slug,
        "title": doc.title,
        "language": doc.language,
        "station": doc.station,
        "reference": doc.reference,
        "specimen": True,
        "pages": [{"number": 0, "text": "\n".join(truth)}],
        "identifying_fields": boxes,
    }
    path.with_suffix(".json").write_text(
        json.dumps(sidecar, ensure_ascii=False, indent=2, sort_keys=True),
        encoding="utf-8",
    )
    return path


def generate_corpus(out_dir: Path | str = DEFAULT_OUT) -> list[Path]:
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    for stale in list(out.glob("*.pdf")) + list(out.glob("*.json")):
        stale.unlink()
    return [_render(doc, out) for doc in CORPUS]


if __name__ == "__main__":
    written = generate_corpus()
    languages = {d.language for d in CORPUS}
    print(f"  {len(written)} documents -> {DEFAULT_OUT}")
    print(f"  languages: {', '.join(sorted(languages))}")
    print(f"  every page marked: {SPECIMEN_MARK}")
