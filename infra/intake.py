"""Upload hardening: what has to be true of bytes before they become evidence.

Slice 4b. Three checks, in order, all of them refusing rather than repairing where
repair would be a guess:

  **Size**, first and cheaply, because everything after it costs memory. A 200 MB
  upload on an 8 GB laptop is an outage, and the reliability invariant about an
  unbounded worker taking Postgres down with it (threat OPS-03) starts here.

  **Type, by content and never by name.** `.pdf` is a claim the uploader makes.
  The magic bytes are the only thing that decides, and a mismatch is a refusal — not
  a conversion, not a best guess.

  **Structure**, by rebuilding the document without the parts that execute. A PDF is
  a programmable container: JavaScript, launch actions, embedded files, additional
  actions on open and on page events, XFA forms. None of that is evidence, all of it
  reaches a viewer, and an evidence system that stores what it was handed is a
  delivery mechanism.

**PLAN said qpdf; this uses PyMuPDF.** Same operation — parse, drop the dangerous
constructs, write a clean file — with no new dependency and no second binary to
install on the demo machine. PyMuPDF is already here for redaction and its licence is
already recorded (ADR 0009). The substitution is ADR 0016.

**The sanitiser verifies its own output.** After rebuilding, it scans the result for
the same constructs it just removed, and raises if any survived. A sanitiser that
returns a document it has not re-checked is a sanitiser that eventually returns an
unsanitised one, quietly — and this build already learned that lesson three times
from controls that looked applied and did nothing.

What this does NOT do: scan for malware. That is `MalwareScanner`, a declared stub
(CLAUDE.md), and stripping active content is not the same claim. A PDF whose *pixels*
are a phishing page passes here, correctly — it carries no executable content.
"""
import asyncio
import hashlib
import html
import io
import logging
import multiprocessing
import re
import threading
import unicodedata
import struct
import zipfile
from pathlib import Path
from concurrent.futures import ProcessPoolExecutor
from concurrent.futures.process import BrokenProcessPool
from dataclasses import dataclass, field
from enum import StrEnum

from infra.blobstore import sha256_bytes

log = logging.getLogger("ordin.intake")

# 25 MB. A scanned 20-page complaint at 300 dpi is comfortably under this; anything
# above it on this hardware is a memory event rather than a document.
MAX_BYTES = 25 * 1024 * 1024

# A page count cap as well as a byte cap: a small, highly compressed file can still
# rasterise into gigabytes of pixmap ("decompression bomb").
MAX_PAGES = 200

PDF_MAGIC = b"%PDF-"

# Constructs that make a PDF do something rather than say something. Matched against
# the object tree as written, so this catches them wherever they are referenced from.
ACTIVE_CONSTRUCTS = (
    "/JavaScript",
    "/JS",
    "/Launch",
    "/EmbeddedFile",
    "/RichMedia",
    "/XFA",
    "/OpenAction",
    "/AA",
    "/SubmitForm",
    "/ImportData",
    "/GoToR",
    "/GoToE",
)

# A key whose value is literally `null` carries nothing. PyMuPDF removes a key by
# setting it to null and the key itself stays in the object, so a scan that did not
# account for this reported every sanitised file as still containing `/OpenAction` -
# and, because the sanitiser refuses to return a file it cannot verify, rejected
# every upload including clean ones. Stripping the null pairs before matching is what
# makes the self-check mean "still reachable" rather than "still mentioned".
_NULLED_KEY = re.compile(
    r"/(?:"
    + "|".join(name.lstrip("/") for name in ACTIVE_CONSTRUCTS)
    + r")\s+null(?![A-Za-z0-9])"
)


class RejectionCode(StrEnum):
    """Enumerated, because the reason is returned to a caller.

    Free text here would eventually carry a filename or a fragment of the document
    into a log or a response body (invariant 12).
    """

    EMPTY = "empty_upload"
    TOO_LARGE = "exceeds_size_limit"
    NOT_A_PDF = "content_is_not_pdf"
    UNREADABLE = "pdf_could_not_be_parsed"
    TOO_MANY_PAGES = "exceeds_page_limit"
    TOO_MANY_PIXELS = "exceeds_pixel_limit"
    ENCRYPTED = "encrypted_pdf"
    SANITISATION_FAILED = "active_content_survived_sanitisation"
    # Named so the officer is told what to do instead, not just "not a PDF".
    UNSUPPORTED_IMAGE = "unsupported_image_format"
    UNSUPPORTED_OFFICE = "unsupported_office_format"
    # The separate sanitiser process died or ran out of time on this file (E1).
    PARSER_STOPPED = "parser_stopped"


class UploadRejected(ValueError):
    def __init__(self, code: RejectionCode) -> None:
        super().__init__(code.value)
        self.code = code

    def __reduce__(self):
        # Sanitising runs in another process (`sanitise_off_loop`), so this crosses a
        # process boundary by pickling. The default rebuilds an exception from
        # `self.args` - the code's *string* - and `__init__` then failed on `.value`,
        # turning every rejection into an AttributeError in the caller.
        return (type(self), (self.code,))


@dataclass(frozen=True)
class Intake:
    """Sanitised bytes, and what had to be taken out to get them.

    `sha256` is the digest of the **sanitised** bytes, which is what gets stored,
    signed and anchored. Anchoring the digest of the file as uploaded would anchor
    something that is not the artefact the system holds.
    """

    data: bytes
    sha256: str
    pages: int
    original_sha256: str
    removed: list[str] = field(default_factory=list)

    @property
    def was_modified(self) -> bool:
        return self.sha256 != self.original_sha256


# Photographs are how documents actually arrive. Matched on content, never on the
# name or the browser's content-type, exactly as PDFs are.
IMAGE_MAGIC: tuple[tuple[bytes, str], ...] = (
    (b"\x89PNG\r\n\x1a\n", "png"),
    (b"\xff\xd8\xff", "jpeg"),
    (b"GIF87a", "gif"),
    (b"GIF89a", "gif"),
    (b"II*\x00", "tiff"),
    (b"MM\x00*", "tiff"),
    (b"BM", "bmp"),
)

# A 12-megapixel phone photo is ~12M. This is the image equivalent of a zip bomb:
# MAX_BYTES caps the upload at 25 MB and does not bound the DECODED size at all,
# because deflate reduces a uniform field to almost nothing. 25 MB of PNG is billions
# of pixels and gigabytes of pixmap. The cap is therefore applied to the dimensions
# the header DECLARES, before a decoder is handed the bytes - see
# `declared_pixel_size`. Measuring after decoding measures the damage instead of
# preventing it (threat OPS-03: an unbounded worker gets the OOM killer to take
# postgres down with it).
MAX_PIXELS = 80_000_000

# **The largest photo that is filed as-is.** A 48 MP phone photo is ~145 MB of RGB; the
# wrap-in-PDF path holds several copies at once and the api (where intake runs) was
# killed by the OOM killer mid-upload - found by deploying. Larger photos are filed
# scaled to this, the same ceiling OCR reads at (textsource.MAX_RASTER_PIXELS), with
# JPEGs decoded at reduced size from the start. A standard 12 MP phone photo is untouched.
# The digest of the photo as it arrived is still recorded as `original_sha256`.
MAX_FILED_PIXELS = 12_000_000

# The page is sized so one image pixel is one pixel at the OCR path's raster density.
# Fitting a photograph to A4 instead would throw away half the detail OCR needs.
IMAGE_PAGE_DPI = 200


def sniff(data: bytes) -> str:
    """Decide the type from the content. Returns "pdf" or an image kind; never guesses."""
    if not data:
        raise UploadRejected(RejectionCode.EMPTY)
    if len(data) > MAX_BYTES:
        raise UploadRejected(RejectionCode.TOO_LARGE)
    # The header is permitted a small offset: some generators emit a few junk bytes
    # first and every reader tolerates it.
    if PDF_MAGIC in data[:1024]:
        return "pdf"
    for magic, kind in IMAGE_MAGIC:
        if data.startswith(magic):
            return kind
    # Phone formats the PDF library cannot decode itself: iPhone HEIC/HEIF (and AVIF)
    # and WebP from messaging apps. Decoded with Pillow + pi-heif (decode-only).
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    if data[4:8] == b"ftyp" and data[8:12] in HEIF_BRANDS:
        return "heif"
    if data.startswith(OLE_MAGIC):
        # Legacy .doc / .xls / .ppt. Reading them needs an office suite.
        raise UploadRejected(RejectionCode.UNSUPPORTED_OFFICE)
    if data.startswith(b"PK\x03\x04"):
        return _sniff_zip(data)
    if _looks_like_text(data):
        return "text"
    raise UploadRejected(RejectionCode.NOT_A_PDF)


HEIF_BRANDS = {b"heic", b"heix", b"hevc", b"hevx", b"heim", b"heis", b"mif1", b"msf1", b"avif"}
OLE_MAGIC = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"

# The uncompressed size a .docx's document.xml may declare. A zip is the classic
# decompression bomb, and MAX_BYTES bounds only what arrived.
MAX_DOCX_XML = 20 * 1024 * 1024


def _sniff_zip(data: bytes) -> str:
    """A .docx is filed as its text; any other zip (xlsx, pptx, odt, archives) is not."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            names = set(z.namelist())
    except zipfile.BadZipFile:
        raise UploadRejected(RejectionCode.NOT_A_PDF) from None
    if "word/document.xml" in names:
        return "docx"
    if "[Content_Types].xml" in names or "mimetype" in names:
        raise UploadRejected(RejectionCode.UNSUPPORTED_OFFICE)
    raise UploadRejected(RejectionCode.NOT_A_PDF)


def _decode_text(data: bytes) -> str | None:
    """The text, if these bytes are text: UTF-8 (BOM optional) or BOM-marked UTF-16."""
    for bom, codec in ((b"\xff\xfe", "utf-16-le"), (b"\xfe\xff", "utf-16-be")):
        if data.startswith(bom):
            try:
                return data[2:].decode(codec)
            except UnicodeDecodeError:
                return None
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return None


def _looks_like_text(data: bytes) -> bool:
    text = _decode_text(data)
    if text is None or "\x00" in text:
        return False
    controls = sum(1 for ch in text if ord(ch) < 32 and ch not in "\t\n\r\f")
    return controls <= max(2, len(text) // 200)


def _fit(width: int, height: int) -> tuple[int, int]:
    """Dimensions scaled to fit MAX_FILED_PIXELS, aspect kept; unchanged if they fit."""
    if width * height <= MAX_FILED_PIXELS:
        return width, height
    factor = (MAX_FILED_PIXELS / (width * height)) ** 0.5
    return max(1, int(width * factor)), max(1, int(height * factor))


def png_from_photo(data: bytes) -> bytes:
    """Decode a HEIC/HEIF/AVIF or WebP photo to PNG, upright, with nothing else kept.

    The declared size is checked before a pixel is decoded - the same bomb rule as
    every other image (MAX_PIXELS) - and EXIF orientation is applied so a photo taken
    with the phone sideways is filed upright. Only pixels survive the re-encode: EXIF,
    location and maker notes are left behind, as they are for every photograph.
    """
    try:
        from PIL import Image, ImageOps
        import pi_heif
    except ImportError:
        raise UploadRejected(RejectionCode.UNSUPPORTED_IMAGE) from None
    pi_heif.register_heif_opener()
    Image.MAX_IMAGE_PIXELS = MAX_PIXELS
    try:
        with Image.open(io.BytesIO(data)) as image:
            width, height = image.size
            if width * height > MAX_PIXELS:
                raise UploadRejected(RejectionCode.TOO_MANY_PIXELS)
            target = _fit(width, height)
            if target != (width, height) and image.format == "JPEG":
                # Decode at 1/2, 1/4 or 1/8 scale inside the decoder: a 48 MP JPEG
                # never exists in memory at full size.
                image.draft("RGB", target)
            try:
                upright = ImageOps.exif_transpose(image).convert("RGB")
            except Exception:  # noqa: BLE001 - malformed EXIF: file the pixels unrotated
                upright = image.convert("RGB")
            fitted = _fit(*upright.size)
            if fitted != upright.size:
                upright = upright.resize(fitted, Image.LANCZOS)
            out = io.BytesIO()
            upright.save(out, format="PNG")
            return out.getvalue()
    except UploadRejected:
        raise
    except Image.DecompressionBombError:
        raise UploadRejected(RejectionCode.TOO_MANY_PIXELS) from None
    except Exception:  # noqa: BLE001 - a decoder failure is a refusal, never a guess
        raise UploadRejected(RejectionCode.UNREADABLE) from None


def docx_text(data: bytes) -> str:
    """The paragraph text of a .docx, read with a pattern rather than an XML parser.

    No parser means no entity-expansion attack to defend against; `html.unescape`
    turns the five XML entities and numeric references back into characters. Layout,
    tables-as-tables and pictures are not carried: what is filed is the words.
    """
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        info = z.getinfo("word/document.xml")
        if info.file_size > MAX_DOCX_XML:
            raise UploadRejected(RejectionCode.TOO_LARGE)
        with z.open(info) as handle:
            xml = handle.read(MAX_DOCX_XML + 1)
    if len(xml) > MAX_DOCX_XML:
        raise UploadRejected(RejectionCode.TOO_LARGE)
    source = xml.decode("utf-8", "replace")
    paragraphs = []
    for paragraph in re.split(r"</w:p>", source):
        pieces = re.findall(r"<w:t(?:\s[^>]*)?>([^<]*)</w:t>|<w:(tab|br)\b[^>]*/>", paragraph)
        line = "".join(text if text else ("\t" if kind == "tab" else "\n") for text, kind in pieces)
        paragraphs.append(html.unescape(line))
    return "\n".join(paragraphs).strip("\n") + "\n"


# Typesetting for text. A4, plain, nothing added that was not in the file - no header,
# no footer, no title: the page is the text that arrived.
TEXT_PAGE = (595.0, 842.0)
TEXT_MARGIN = 50.0
TEXT_SIZE = 10.5
TEXT_LEADING = 14.0
DEVANAGARI_FONT = Path(__file__).resolve().parents[1] / "fixtures" / "fonts" / "NotoSansDevanagari.ttf"


def _shaped_page(lines: list[tuple[str, bool]]):
    """The lines of one page that go beyond Latin-1, drawn by MuPDF's layout engine.

    It shapes scripts and falls back to a font that has the character, neither of which
    `insert_text` does: Hindi lost its conjuncts, and a rupee sign, a dash, a fraction or
    any other script came out as a dot or an empty box - on a typed record, a changed
    meaning that nothing reported.
    """
    import html

    import fitz

    css = (f"p{{font-family:nd,sans-serif;font-size:{TEXT_SIZE}pt;line-height:{TEXT_LEADING}pt;"
           "margin:0;white-space:pre}")
    archive = None
    if DEVANAGARI_FONT.exists():
        archive = fitz.Archive(str(DEVANAGARI_FONT.parent))
        css = f"@font-face{{font-family:nd;src:url({DEVANAGARI_FONT.name});}}" + css
    # One layout pass per page, not per line: fifteen milliseconds each adds up to
    # minutes on a long file. A line drawn elsewhere keeps its height here.
    body = "".join(f"<p>{html.escape(piece) if drawn and piece else '&#160;'}</p>" for piece, drawn in lines)
    scratch = fitz.open()
    page = scratch.new_page(width=TEXT_PAGE[0], height=TEXT_PAGE[1])
    # Wider than the text column: wrapping was decided on unshaped widths, and a second
    # wrap here would shift every line after it.
    page.insert_htmlbox(fitz.Rect(TEXT_MARGIN, TEXT_MARGIN - 2, TEXT_PAGE[0] - 10, TEXT_PAGE[1]),
                        body, css=css, archive=archive)
    # Grey is all black text needs, at half the bytes to render and compress.
    return page.get_pixmap(dpi=170, alpha=True, colorspace=fitz.csGRAY)


def pdf_from_text(text: str) -> bytes:
    """Typeset text into A4 pages, wrapping long lines; refuses beyond MAX_PAGES.

    A line our two fonts can set is set directly. Any other is drawn as a picture by the layout
    engine with the same characters beneath it, invisible, as the text layer.
    """
    import fitz

    latin = fitz.Font("helv")
    deva = fitz.Font(fontfile=str(DEVANAGARI_FONT)) if DEVANAGARI_FONT.exists() else None
    width = TEXT_PAGE[0] - 2 * TEXT_MARGIN
    per_page = int((TEXT_PAGE[1] - 2 * TEXT_MARGIN) // TEXT_LEADING)
    widths: dict[tuple[bool, str], float] = {}

    def advance(c: str, drawn: bool) -> float:
        """How much room a character takes: the widest it could be drawn. One no font
        here has gets a full em, so a line wraps early rather than running off the page."""
        key = (drawn, c)
        if key not in widths:
            sizes = [latin.glyph_advance(ord(c))] if ord(c) <= 0xFF else []
            if drawn and deva and deva.has_glyph(ord(c)):
                sizes.append(deva.glyph_advance(ord(c)))
            widths[key] = (max(sizes) if sizes else 1.0) * TEXT_SIZE
        return widths[key]

    def wrap(line: str, drawn: bool) -> list[str]:
        line = line.expandtabs(4).rstrip()
        if not line:
            return [""]
        out, current, used = [], "", 0.0
        for word in re.split(r"(\s+)", line):
            size = sum(advance(c, drawn) for c in word)
            if used + size <= width:
                current, used = current + word, used + size
                continue
            if current.strip():
                out.append(current.rstrip())
            current, used = "", 0.0
            for c in word.lstrip():
                step = advance(c, drawn)
                # Never inside a syllable: not before a vowel sign, nor after a virama
                # (combining class 9), which joins the letter that follows it.
                joined = unicodedata.category(c) in ("Mc", "Mn") or (
                    current and unicodedata.combining(current[-1]) == 9)
                if used + step > width and not joined:
                    out.append(current)
                    current, used = "", 0.0
                current, used = current + c, used + step
        out.append(current.rstrip())
        return out

    lines: list[tuple[str, bool, bool]] = []
    for raw in text.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        # A line with a dash or a rupee sign needs another font, not a picture: only a
        # script that must be shaped, or a character that font has not got, does.
        special = any(ord(c) > 0xFF for c in raw)
        drawn = special and not (deva and all(
            c.isspace() or (deva.has_glyph(ord(c)) and not "\u0900" <= c <= "\u097f") for c in raw))
        for piece in wrap(raw, special):
            lines.append((piece, drawn, special))
            if len(lines) > per_page * MAX_PAGES:
                raise UploadRejected(RejectionCode.TOO_MANY_PAGES)

    doc = fitz.open()
    for start in range(0, max(len(lines), 1), per_page):
        page = doc.new_page(width=TEXT_PAGE[0], height=TEXT_PAGE[1])
        if deva:
            page.insert_font(fontname="noto-deva", fontfile=str(DEVANAGARI_FONT))
        chunk = lines[start:start + per_page]
        if any(drawn and piece for piece, drawn, _ in chunk):
            # MuPDF holds an inserted picture uncompressed until the file is written, about
            # fifteen megabytes a page: enough long Hindi files to end the api process.
            picture = page.insert_image(page.rect, pixmap=_shaped_page([(piece, drawn) for piece, drawn, _ in chunk]))
            mask = doc.xref_get_key(picture, "SMask")
            for ref in (picture, int(mask[1].split()[0]) if mask[0] == "xref" else 0):
                if ref:
                    doc.update_stream(ref, doc.xref_stream(ref), compress=True)
        y = TEXT_MARGIN + TEXT_SIZE
        for piece, drawn, special in chunk:
            if piece:
                page.insert_text((TEXT_MARGIN, y), piece, fontsize=TEXT_SIZE,
                                 fontname="noto-deva" if special and deva else "helv",
                                 render_mode=3 if drawn else 0)
            y += TEXT_LEADING
    return doc.tobytes(garbage=3, deflate=True)


def declared_pixel_size(data: bytes) -> tuple[int, int] | None:
    """Width and height as the header declares them, decoding no pixels at all.

    Every format accepted by `sniff` is required by its own specification to state its
    dimensions in a fixed-position header (TIFF in the first IFD, tags 256 and 257),
    so this can always be answered for a well-formed file without allocating a pixmap.

    `None` means the dimensions could not be read. That is not an exotic-but-valid
    file: `sniff` has already matched a known image magic, so a header that will not
    give up its size is malformed, and the caller refuses it.

    Deliberately hand-written. `fitz.image_profile` is the obvious tool and is broken
    in PyMuPDF 1.26.7 - `fz_recognize_image_format` rejects the bytes object its own
    binding passes it, on every input - and a decompression-bomb control that cannot
    run is worse than none, because it reads as present.
    """
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        if len(data) >= 24 and data[12:16] == b"IHDR":
            return struct.unpack(">II", data[16:24])
        return None

    if data.startswith(b"GIF87a") or data.startswith(b"GIF89a"):
        # Logical screen descriptor, immediately after the 6-byte signature.
        return struct.unpack("<HH", data[6:10]) if len(data) >= 10 else None

    if data.startswith(b"BM"):
        if len(data) < 26:
            return None
        header_size = struct.unpack("<I", data[14:18])[0]
        if header_size >= 40:  # BITMAPINFOHEADER and every later variant
            width, height = struct.unpack("<ii", data[18:26])
        elif header_size == 12 and len(data) >= 22:  # BITMAPCOREHEADER
            width, height = struct.unpack("<hh", data[18:22])
        else:
            return None
        # A negative height is legal and means the rows are stored top-down.
        return abs(width), abs(height)

    if data.startswith(b"\xff\xd8\xff"):
        # Walk the marker segments to the frame header. The size is not at a fixed
        # offset in JPEG: any number of APPn/DQT/DRI segments may precede SOFn.
        i, n = 2, len(data)
        while i + 9 < n:
            if data[i] != 0xFF:
                i += 1
                continue
            marker = data[i + 1]
            if marker == 0xFF:  # fill byte
                i += 1
                continue
            if marker == 0x01 or 0xD0 <= marker <= 0xD8:  # standalone, no length
                i += 2
                continue
            if marker in (0xD9, 0xDA):  # end of image, or entropy-coded data begins
                return None
            length = struct.unpack(">H", data[i + 2:i + 4])[0]
            # SOF0-SOF15 carry the frame size. C4 (DHT), C8 (JPG) and CC (DAC) share
            # the range and do not.
            if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
                height, width = struct.unpack(">HH", data[i + 5:i + 9])
                return width, height
            if length < 2:
                return None
            i += 2 + length
        return None

    if data.startswith(b"II*\x00") or data.startswith(b"MM\x00*"):
        endian = "<" if data.startswith(b"II") else ">"
        if len(data) < 8:
            return None
        offset = struct.unpack(endian + "I", data[4:8])[0]
        if offset + 2 > len(data):
            return None
        entries = struct.unpack(endian + "H", data[offset:offset + 2])[0]
        width = height = None
        for index in range(entries):
            at = offset + 2 + index * 12
            if at + 12 > len(data):
                break
            tag, kind = struct.unpack(endian + "HH", data[at:at + 4])
            if tag not in (256, 257):
                continue
            if kind == 3:  # SHORT, in the first half of the value field
                value = struct.unpack(endian + "H", data[at + 8:at + 10])[0]
            elif kind == 4:  # LONG
                value = struct.unpack(endian + "I", data[at + 8:at + 12])[0]
            else:
                return None
            if tag == 256:
                width = value
            else:
                height = value
        return (width, height) if width and height else None

    return None


def pdf_from_image(data: bytes) -> bytes:
    """Wrap a photograph in a PDF page, re-encoding the pixels.

    **The pixels are decoded and re-encoded, never embedded as they arrived.** A photo
    taken on a phone carries EXIF: the camera, the owner's name on some devices, and
    GPS coordinates — which for a photographed complaint is the location of the place
    it was photographed, often a police station or a victim's home. Embedding the
    original JPEG would carry all of it into the evidence store inside the image
    stream, where nothing downstream would ever look. Decoding to a pixmap and writing
    PNG drops every marker segment; only the picture survives.

    The rest of the system then treats it as any other document: sanitised, versioned,
    OCR'd over the rendered page, extracted, redacted. Nothing downstream needs to know
    it began as a photograph.
    """
    import fitz

    # Before the decoder sees the bytes. `fitz.Pixmap(data)` allocates the whole
    # pixmap, so a cap tested afterwards has already paid the cost it exists to avoid.
    declared = declared_pixel_size(data)
    if declared is None or declared[0] <= 0 or declared[1] <= 0:
        # sniff() already matched a known image magic, so this is malformed rather
        # than merely unusual. Fail closed (invariant 2).
        raise UploadRejected(RejectionCode.UNREADABLE)
    if declared[0] * declared[1] > MAX_PIXELS:
        raise UploadRejected(RejectionCode.TOO_MANY_PIXELS)
    if declared[0] * declared[1] > MAX_FILED_PIXELS or data.startswith(b"\xff\xd8\xff"):
        # Too large to file as-is, or a JPEG - which is how phone cameras save, often
        # sideways with an EXIF orientation flag. Pillow scales it (JPEGs decoded small
        # from the start) and turns it upright; the result is wrapped below.
        data = png_from_photo(data)

    try:
        pixmap = fitz.Pixmap(data)
    except Exception as exc:  # noqa: BLE001
        raise UploadRejected(RejectionCode.UNREADABLE) from exc

    try:
        # Kept as well: the header is a claim, and this is the measurement. They
        # agree for every well-formed file, and the cheap check is not the last word.
        if pixmap.width * pixmap.height > MAX_PIXELS:
            raise UploadRejected(RejectionCode.TOO_MANY_PIXELS)
        if pixmap.alpha:
            # Flatten: a transparent region in evidence is a hole nobody can read, and
            # PDF viewers disagree about what shows through it.
            pixmap = fitz.Pixmap(pixmap, 0)
        clean = pixmap.tobytes("png")

        scale = 72.0 / IMAGE_PAGE_DPI
        width, height = pixmap.width * scale, pixmap.height * scale
        document = fitz.open()
        page = document.new_page(width=width, height=height)
        page.insert_image(fitz.Rect(0, 0, width, height), stream=clean)
        wrapped = document.tobytes(garbage=4, deflate=True)
        document.close()
        return wrapped
    finally:
        pixmap = None


def active_constructs(data: bytes) -> list[str]:
    """Every executable construct present, by name, deduplicated and sorted.

    Walks the object table rather than searching the raw bytes: object streams are
    compressed, so a grep over the file misses exactly the ones that were hidden.
    """
    import fitz

    try:
        with fitz.open(stream=data, filetype="pdf") as doc:
            return _constructs_in(doc)
    except Exception as exc:  # noqa: BLE001
        raise UploadRejected(RejectionCode.UNREADABLE) from exc


def _constructs_in(doc) -> list[str]:
    found: set[str] = set()
    for xref in range(1, doc.xref_length()):
        try:
            body = doc.xref_object(xref, compressed=False)
        except Exception:  # noqa: BLE001 - a broken object is not a finding
            continue
        body = _NULLED_KEY.sub("", body)
        for marker in ACTIVE_CONSTRUCTS:
            if marker in body:
                found.add(marker)
    return sorted(found)


# A PDF string is written in one of **two** syntaxes, and a writer chooses per value:
# hex `<48656c6c6f>` or literal `(Hello)`. mupdf picks between them depending on the
# bytes it is writing, so a random /ID comes out as hex most of the time and as a
# literal when it happens to be mostly printable.
#
# The first version of this pattern matched hex only. When mupdf wrote the second /ID
# element as a literal the substitution simply did not fire, the random identifier
# survived, and the "deterministic" sanitiser produced different bytes for the same
# input - roughly one document in thirty, with nothing in the output to say so. See
# ADR 0017; the intermittent failure was misdiagnosed for weeks as mupdf renumbering
# objects, which it never was.
_PDF_STRING = (
    rb"(?:<[0-9A-Fa-f\s]*>"                       # hex string
    rb"|\((?:\\.|\((?:\\.|[^()\\])*\)|[^()\\])*\))"  # literal, one nesting level
)
_TRAILER_ID = re.compile(
    rb"/ID\s*\[\s*" + _PDF_STRING + rb"\s*" + _PDF_STRING + rb"\s*\]", re.S
)
# Used only to answer "was there an /ID here that we failed to parse?". Deliberately
# loose, because the question is about the case the strict pattern missed.
_ANY_TRAILER_ID = re.compile(rb"/ID\s*\[", re.S)


_NEUTRAL_ID = b"0" * 32


def _fix_trailer_id(pdf: bytes) -> bytes:
    """Make the output a pure function of the document, and its own fixed point.

    **This is load-bearing, not tidiness.** mupdf writes a fresh random second half of
    the trailer `/ID` on every save, so sanitising one file twice produced different
    bytes and therefore a different digest. Storage here is content-addressed, so that
    meant re-uploading a document created a second version every single time — exactly
    what slice 5a's acceptance criterion forbids, broken by a hardening step that
    looked unrelated to it.

    The identifier is derived from the document with its own `/ID` zeroed, so
    sanitising an already-sanitised file reproduces it exactly. Deriving it from the
    *upload* instead would be deterministic but not idempotent, and the difference
    only shows up as a duplicate version much later.

    `xref_set_key` on the trailer does not survive the save, so the substitution is
    made on the bytes afterwards. It is one well-defined edit to a dictionary this
    function has just written itself. The edit can change the dictionary's length -
    a literal `/ID` is rewritten as hex - and that is safe because the trailer sits
    *after* the cross-reference table it describes, so no object offset moves and
    `startxref` still points where it did.

    **An /ID this cannot parse is a failure, not a no-op.** The original version
    returned the document unchanged when the pattern missed, which meant a random
    identifier survived and the output was silently non-deterministic. That is the
    failure mode this whole module's docstring warns about three times: a control
    that looks applied and does nothing. Invariant 2 - fail closed.
    """
    neutral, count = _TRAILER_ID.subn(
        b"/ID[<" + _NEUTRAL_ID + b"><" + _NEUTRAL_ID + b">]", pdf
    )
    if count == 0:
        # The trailer is at the end and is the only place a document mupdf just wrote
        # carries an /ID. Scoping the question there keeps an /ID inside some other
        # dictionary from being mistaken for one we missed.
        tail = pdf[pdf.rfind(b"trailer"):] if b"trailer" in pdf else pdf
        if _ANY_TRAILER_ID.search(tail):
            raise UploadRejected(RejectionCode.SANITISATION_FAILED)
        # No /ID at all: nothing to normalise, and the output is already stable.
        return pdf
    identifier = sha256_bytes(neutral)[:32].upper().encode("ascii")
    return _TRAILER_ID.sub(b"/ID[<" + identifier + b"><" + identifier + b">]", neutral)


def sanitise(data: bytes) -> Intake:
    """Sniff, strip, rebuild, and re-check. Fails closed at every step."""
    import fitz

    kind = sniff(data)
    original_sha256 = sha256_bytes(data)
    if kind == "text":
        # Text is typeset exactly as it arrived - markup shown, not interpreted - so
        # it can be read, hashed, anchored and redacted like any other document.
        data = pdf_from_text(_decode_text(data) or "")
    elif kind == "docx":
        data = pdf_from_text(docx_text(data))
    elif kind in ("heif", "webp"):
        data = pdf_from_image(png_from_photo(data))
    elif kind != "pdf":
        # A photograph becomes a one-page document before anything else looks at it,
        # with its EXIF left behind. `original_sha256` stays the digest of what
        # actually arrived, which is what migration 0008 records.
        data = pdf_from_image(data)

    try:
        doc = fitz.open(stream=data, filetype="pdf")
    except Exception as exc:  # noqa: BLE001
        raise UploadRejected(RejectionCode.UNREADABLE) from exc

    try:
        if doc.needs_pass or doc.is_encrypted:
            # Not decrypted with a guessed password. An encrypted document the system
            # cannot read is a refusal, not a puzzle.
            raise UploadRejected(RejectionCode.ENCRYPTED)
        if doc.page_count > MAX_PAGES:
            raise UploadRejected(RejectionCode.TOO_MANY_PAGES)

        removed = active_constructs(data)
        _strip(doc)

        # **Determinism, and it is load-bearing.** mupdf writes a fresh random second
        # half of the trailer /ID on every save, so sanitising the same file twice
        # produced different bytes and therefore a different digest. Storage here is
        # content-addressed, so that meant re-uploading one document created a second
        # version every time — the exact thing slice 5a's acceptance criterion forbids,
        # broken by a hardening step. Deriving /ID from the upload's own digest makes
        # the output a pure function of the input, which is what content-addressing
        # requires of anything upstream of it.
        # garbage=4 drops every object nothing references any more, which is what
        # actually removes the action objects the keys above stopped pointing at.
        # clean=True runs mupdf's own sanitiser over the content streams.
        cleaned = doc.tobytes(garbage=4, deflate=True, clean=True)
    finally:
        doc.close()

    cleaned = _fix_trailer_id(cleaned)

    survivors = active_constructs(cleaned)
    if survivors:
        # Refuse rather than store something described as sanitised. The caller gets
        # a code; the survivors are not echoed back, because the names of constructs
        # in a hostile file are the attacker's text.
        raise UploadRejected(RejectionCode.SANITISATION_FAILED)

    with __import__("fitz").open(stream=cleaned, filetype="pdf") as out:
        pages = out.page_count

    return Intake(
        data=cleaned,
        sha256=sha256_bytes(cleaned),
        pages=pages,
        original_sha256=original_sha256,
        removed=removed,
    )


def _strip(doc) -> None:
    """Take out everything in an open PDF that acts rather than says."""
    catalog = doc.pdf_catalog()
    for key in ("OpenAction", "AA", "Names", "AcroForm", "OCProperties"):
        try:
            doc.xref_set_key(catalog, key, "null")
        except Exception:  # noqa: BLE001 - absent keys are the normal case
            pass

    for page in doc:
        # Annotations and links are where per-object actions live. They carry no
        # evidentiary content in this system — the text and the pixels do — so
        # they go wholesale rather than being inspected one at a time.
        for annot in list(page.annots()):
            page.delete_annot(annot)
        for index in range(len(page.get_links()) - 1, -1, -1):
            page.delete_link(page.get_links()[index])
        try:
            doc.xref_set_key(page.xref, "AA", "null")
        except Exception:  # noqa: BLE001
            pass

    for name in list(
        doc.embfile_names() if hasattr(doc, "embfile_names") else []
    ):
        try:
            doc.embfile_del(name)
        except Exception:  # noqa: BLE001
            pass

    doc.set_metadata({})
    doc.del_xml_metadata()


# --- large PDFs, from a file to a file (E1, ADR 0050) ----------------------------------


def sanitise_file(source: str, target: str) -> int:
    """`sanitise` for a PDF too large to hold in memory: same stripping, same re-check,
    same refusals, file to file. Returns the page count. Call `sanitise_file_off_loop`."""
    import fitz

    try:
        doc = fitz.open(source, filetype="pdf")
    except Exception as exc:  # noqa: BLE001
        raise UploadRejected(RejectionCode.UNREADABLE) from exc
    try:
        if doc.needs_pass or doc.is_encrypted:
            raise UploadRejected(RejectionCode.ENCRYPTED)
        if doc.page_count > MAX_PAGES:
            raise UploadRejected(RejectionCode.TOO_MANY_PAGES)
        _strip(doc)
        doc.save(target, garbage=4, deflate=True, clean=True)
    finally:
        doc.close()
    _fix_trailer_id_in_file(target)
    with fitz.open(target, filetype="pdf") as out:
        if _constructs_in(out):
            raise UploadRejected(RejectionCode.SANITISATION_FAILED)
        return out.page_count


def _fix_trailer_id_in_file(path: str) -> None:
    """`_fix_trailer_id` on the trailer alone, for a file nothing should load whole. The
    identifier is the digest of the file with its own /ID zeroed, as there."""
    tail_bytes = 64 * 1024
    with open(path, "r+b") as handle:
        size = handle.seek(0, 2)
        start = max(0, size - tail_bytes)
        handle.seek(start)
        tail = handle.read()
        at = tail.rfind(b"trailer")
        if at < 0:
            raise UploadRejected(RejectionCode.SANITISATION_FAILED)
        start, trailer = start + at, tail[at:]
        neutral, count = _TRAILER_ID.subn(b"/ID[<" + _NEUTRAL_ID + b"><" + _NEUTRAL_ID + b">]", trailer)
        if count == 0:
            if _ANY_TRAILER_ID.search(trailer):
                raise UploadRejected(RejectionCode.SANITISATION_FAILED)
            return
        digest = hashlib.sha256()
        handle.seek(0)
        left = start
        while left:
            block = handle.read(min(left, 1 << 20))
            digest.update(block)
            left -= len(block)
        digest.update(neutral)
        identifier = digest.hexdigest()[:32].upper().encode("ascii")
        handle.seek(start)
        handle.write(_TRAILER_ID.sub(b"/ID[<" + identifier + b"><" + identifier + b">]", neutral))
        handle.truncate()


SANITISE_FILE_SECONDS = 600


def _sanitise_file_child(source: str, target: str, answer) -> None:
    try:
        # If memory runs out, this process is the one to go, not the worker waiting on it.
        with open("/proc/self/oom_score_adj", "w") as handle:
            handle.write("1000")
    except OSError:
        pass
    try:
        answer.send(("pages", sanitise_file(source, target)))
    except UploadRejected as refused:
        answer.send(("refused", refused.code.value))
    except Exception as exc:  # noqa: BLE001 - the type only, never a parser's message
        answer.send(("failed", type(exc).__name__))
    finally:
        answer.close()


def _run_sanitise_file(source: str, target: str) -> int:
    context = multiprocessing.get_context("spawn")
    receive, send = context.Pipe(duplex=False)
    child = context.Process(target=_sanitise_file_child, args=(source, target, send), daemon=True)
    child.start()
    send.close()
    try:
        # A child that dies closes its end, which ends the wait at once (EOFError).
        what, value = receive.recv() if receive.poll(SANITISE_FILE_SECONDS) else ("died", None)
    except EOFError:
        what, value = "died", None
    finally:
        receive.close()
        child.join(5)
        if child.is_alive():
            child.kill()
            child.join()
    if what == "pages":
        return value
    if what == "refused":
        raise UploadRejected(RejectionCode(value))
    log.warning("sanitiser process stopped", extra={"error_type": value or "died"})
    raise UploadRejected(RejectionCode.PARSER_STOPPED if what == "died" else RejectionCode.UNREADABLE)


async def sanitise_file_off_loop(source: str, target: str) -> int:
    """`sanitise_file` in a process of its own, used once and gone: whatever mupdf held
    for a large file is returned to the machine before OCR starts."""
    return await asyncio.to_thread(_run_sanitise_file, source, target)


# --- off the event loop ------------------------------------------------------------
#
# `sanitise` is CPU-bound: typesetting a Hindi text file of 70+ pages took about 15
# seconds, and called inline from `Pipeline.ingest` it held the api's event loop for
# all of it - every other request waited. PyMuPDF does not support multithreading, so
# the work goes to a separate PROCESS, never to a thread pool.
#
# Small (two workers: this runs beside postgres, the worker and the web container on
# one demo machine), created lazily (an api that never receives an upload never pays
# for it), and "spawn" everywhere so Windows and Linux behave identically - forking a
# process that holds an event loop and database connections is not something to rely
# on. `max_tasks_per_child` recycles a worker now and then, bounding whatever mupdf
# keeps between documents.
_POOL_WORKERS = 2
_TASKS_PER_CHILD = 50

_pool: ProcessPoolExecutor | None = None
_pool_proven = False
_pool_lock = threading.Lock()


def _new_pool() -> ProcessPoolExecutor:
    return ProcessPoolExecutor(
        max_workers=_POOL_WORKERS,
        mp_context=multiprocessing.get_context("spawn"),
        max_tasks_per_child=_TASKS_PER_CHILD,
    )


def _get_pool() -> ProcessPoolExecutor:
    global _pool, _pool_proven
    with _pool_lock:
        if _pool is None:
            _pool = _new_pool()
            _pool_proven = False
        return _pool


def _discard_pool(pool: ProcessPoolExecutor) -> None:
    global _pool
    with _pool_lock:
        if _pool is pool:
            _pool = None
    pool.shutdown(wait=False, cancel_futures=True)


async def sanitise_off_loop(data: bytes) -> Intake:
    """`sanitise`, in a worker process, awaited. Same result, same rejections.

    **Never skips sanitising.** Every path out of here either returns what `sanitise`
    returned or raises. If the pool cannot start - creating it fails, or it breaks
    before it has ever completed a task, which is how a worker that cannot spawn shows
    itself - the file is sanitised in-process, on the loop, exactly as before: slow is
    acceptable, unsanitised is not. Logged with the exception TYPE only (invariant 12).

    A pool that has worked and then breaks mid-task is different: the likeliest cause is
    the file itself crashing the parser, and re-running a file that kills its process
    inside the api would be worse. That upload is refused as unreadable; the pool is
    rebuilt for the next one.
    """
    global _pool_proven
    try:
        pool = _get_pool()
    except Exception as exc:  # noqa: BLE001 - any failure to start means: in-process
        log.warning("sanitise pool unavailable; sanitising in-process",
                    extra={"error_type": type(exc).__name__})
        return sanitise(data)

    loop = asyncio.get_running_loop()
    try:
        result = await loop.run_in_executor(pool, sanitise, data)
    except BrokenProcessPool as exc:
        proven = _pool_proven
        _discard_pool(pool)
        if not proven:
            log.warning("sanitise pool failed to start; sanitising in-process",
                        extra={"error_type": type(exc).__name__})
            return sanitise(data)
        log.warning("sanitise worker died; upload refused",
                    extra={"error_type": type(exc).__name__})
        raise UploadRejected(RejectionCode.UNREADABLE) from None
    except Exception:
        # A rejection (or any error) raised BY sanitise came back from a live worker:
        # the pool works.
        _pool_proven = True
        raise
    _pool_proven = True
    return result
