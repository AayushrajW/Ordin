"""Getting text out of a document, with char offsets that point back at pixels.

Two implementations behind one interface, and the distinction between them is an
honesty requirement rather than a design preference (docs/adr/0012):

  `TesseractOcr`        rasterises the page and runs Tesseract on the image. This is
                        OCR. Its output is what slice 11a may measure a character
                        error rate against.

  `EmbeddedTextLayer`   reads a text layer the originating system authored. This is
                        NOT OCR, is recorded as `method='embedded_text_layer'`, and
                        must be excluded from any accuracy figure. Comparing it to the
                        text it was generated from would score ~100% and mean nothing.

**A missing Tesseract is a failed stage, not a silent fallback to the text layer.**
That substitution would produce perfect text and a perfect score on a machine where
OCR is not installed, which is the most flattering possible way to be wrong.

Every word carries a character span into the assembled text and a rectangle on the
page. That mapping is the thing slice 5b needs to highlight a field's source span in
the scan, and the thing slice 7 needs to know where to redact.
"""
import logging
import shutil
import subprocess
from abc import ABC, abstractmethod
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

import fitz

log = logging.getLogger("ordin.textsource")

RASTER_DPI = 200

# **A ceiling on the image OCR reads, per page.** A photograph is filed as a one-page
# PDF sized so one image pixel is one pixel at RASTER_DPI, so a 35-megapixel phone scan
# came back as a 35-megapixel raster: Tesseract exceeded the worker's memory limit, was
# killed, and the job was recorded as `text_source_unavailable`. Twelve megapixels is
# an A4 page at about 340 dpi - more than OCR needs - and the stored evidence is never
# touched: only the temporary raster is smaller, and word boxes are scaled by the
# density actually used. tests/test_ocr_raster_cap.py.
MAX_RASTER_PIXELS = 12_000_000
MIN_RASTER_DPI = 72


def raster_dpi(width_pt: float, height_pt: float) -> int:
    """The density to read a page at: RASTER_DPI, unless that exceeds the ceiling."""
    if width_pt <= 0 or height_pt <= 0:
        return RASTER_DPI
    square_inches = (width_pt / 72.0) * (height_pt / 72.0)
    if square_inches * RASTER_DPI * RASTER_DPI <= MAX_RASTER_PIXELS:
        return RASTER_DPI
    return max(MIN_RASTER_DPI, int((MAX_RASTER_PIXELS / square_inches) ** 0.5))

# **Confidence is 0..1 everywhere in this system.** Tesseract reports 0..100 and the
# figure was stored raw, so `ocr_text.mean_confidence` held 92.5 while
# `extracted_field.confidence` held 1.0 — two columns with the same name, the same
# type and different scales. The screen rendered "mean confidence 9252.6%", which is
# how it was noticed; the real cost is that any future comparison or threshold across
# the two would have been wrong and would not have looked wrong.
CONFIDENCE_SCALE = 100.0

# Below this mean confidence the page goes to a human rather than being trusted.
# Slice 5a's spec: "Low OCR confidence or handwriting -> requires_manual_entry".
MANUAL_ENTRY_CONFIDENCE_THRESHOLD = 0.70


@dataclass(frozen=True)
class Word:
    text: str
    char_start: int
    char_end: int
    x0: float
    y0: float
    x1: float
    y1: float
    confidence: float | None
    page_no: int = 0


@dataclass
class TextResult:
    text: str
    words: list[Word] = field(default_factory=list)
    method: str = "tesseract_ocr"
    provider: str = ""
    model: str = ""
    maturity: str = "mvp"
    mean_confidence: float | None = None
    requires_manual_entry: bool = False


class TextSourceUnavailable(RuntimeError):
    """The engine is not installed. A failed stage, never a fallback."""


def _break_line(chunks: list[str]) -> int:
    """End the current line. Returns how many characters that added (0 or 1).

    Words are appended followed by a separator, so at a line boundary the separator
    that is already there is *converted* to a newline rather than a newline being
    added. That keeps every character offset recorded so far exact. Adding one instead
    would shift every later span by one per line, and a span off by a few characters
    aims the redaction at the wrong pixels.
    """
    if chunks and chunks[-1] == " ":
        chunks[-1] = "\n"
        return 0
    chunks.append("\n")
    return 1


OnPage = Callable[[int, int], None]


def _run_expendable(command: list[str], *, timeout: int) -> subprocess.CompletedProcess:
    """Run Tesseract so that, if memory runs out, it is the process killed and not the
    worker waiting for it. Measured (ADR 0050): a page of pure noise needs more than the
    worker's limit, and what died was the worker - with no record of the attempt."""
    with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                          encoding="utf-8") as child:
        try:
            Path(f"/proc/{child.pid}/oom_score_adj").write_text("1000")
        except OSError:
            pass  # not Linux, or it has already finished
        try:
            out, err = child.communicate(timeout=timeout)
        except BaseException:
            child.kill()
            raise
    return subprocess.CompletedProcess(command, child.returncode, out, err)


class TextSource(ABC):
    method: str
    maturity = "mvp"

    @abstractmethod
    def extract(self, pdf_bytes: bytes, on_page: OnPage | None = None) -> TextResult:
        """`on_page(done, total)` is told before the first page and after every page."""


class TesseractOcr(TextSource):
    """Real OCR: rasterise, then read pixels."""

    method = "tesseract_ocr"
    production_adapter = "a managed OCR service, or Tesseract with a tuned model set"

    # **English first.** Tesseract treats the first language as primary, and with
    # `hin+eng` the Hindi model read the Latin digit "1" as nothing or as "4": on the
    # specimen complaint the reference, the date, the address number and the phone
    # number all came back wrong at word confidence 0 - precisely the values the
    # extractors propose. `eng+hin` is the same two models (CLAUDE.md's language
    # set) and reads the Hindi specimen no worse. ADR 0033;
    # tests/test_ocr_language_order.py. Marathi was added third (ADR 0045): Maharashtra
    # police write in it, and on the specimens it cost ~5-10% per page and no accuracy.
    # The model in use is recorded on every OCR row, so a fine-tuned one (ADR 0046) is
    # traceable.
    def __init__(self, languages: str = "eng+hin+mar", dpi: int = RASTER_DPI,
                 tessdata_dir: str | None = None, model_tag: str | None = None) -> None:
        self.languages = languages
        self.dpi = dpi
        # A fine-tuned model set, installed only if it beat the stock one (ADR 0046).
        # Its tag is recorded on every page read with it.
        self.tessdata_dir = tessdata_dir
        self.model_tag = model_tag

    @staticmethod
    def available() -> bool:
        return shutil.which("tesseract") is not None

    def _binary(self) -> str:
        path = shutil.which("tesseract")
        if not path:
            raise TextSourceUnavailable(
                "tesseract is not installed. The OCR stage fails rather than falling "
                "back to the embedded text layer, which would produce perfect text "
                "and a meaningless accuracy figure (docs/adr/0012)."
            )
        return path

    @classmethod
    def usable_languages(cls, wanted: str = "eng+hin+mar") -> str:
        """The wanted models that are installed, in order, English first.

        A native install with only eng and hin (older setups) reads with those rather
        than failing every page on the missing `mar`; compose images always have all
        three (docker/python.Dockerfile checks at build)."""
        try:
            out = subprocess.run([cls()._binary(), "--list-langs"], capture_output=True,
                                 text=True, timeout=30)
            have = set((out.stdout or "").split())
        except Exception:  # noqa: BLE001
            return wanted
        chosen = [lang for lang in wanted.split("+") if lang in have]
        if chosen != wanted.split("+"):
            log.warning("ocr language model missing", extra={"wanted": wanted, "using": "+".join(chosen) or "-"})
        return "+".join(chosen) or wanted

    def _tessdata(self) -> str | None:
        """The fine-tuned set if it is still there; after a purge, the stock models."""
        if self.tessdata_dir and Path(self.tessdata_dir).is_dir():
            return self.tessdata_dir
        return None

    def _version(self) -> str:
        out = subprocess.run(
            [self._binary(), "--version"], capture_output=True, text=True, timeout=30
        )
        first = (out.stdout or out.stderr or "").splitlines()
        return first[0].strip() if first else "tesseract"

    def extract(self, pdf_bytes: bytes, on_page: OnPage | None = None) -> TextResult:
        binary = self._binary()
        import tempfile

        words: list[Word] = []
        chunks: list[str] = []
        cursor = 0
        confidences: list[float] = []

        with fitz.open(stream=pdf_bytes, filetype="pdf") as doc, tempfile.TemporaryDirectory() as tmp:
            if on_page:
                on_page(0, doc.page_count)
            for page_no, page in enumerate(doc):
                image_path = Path(tmp) / f"p{page_no}.png"
                # The configured density, capped for an oversized page (see
                # MAX_RASTER_PIXELS); boxes below are scaled by whatever was used.
                dpi = min(self.dpi, raster_dpi(page.rect.width, page.rect.height))
                page.get_pixmap(dpi=dpi).save(str(image_path))

                result = _run_expendable(
                    [binary, str(image_path), "stdout",
                     *(["--tessdata-dir", tessdata] if (tessdata := self._tessdata()) else []),
                     "-l", self.languages, "--psm", "6", "tsv"], timeout=180)
                # One page's raster at a time: 200 kept would fill the worker's disk.
                image_path.unlink(missing_ok=True)
                if result.returncode != 0:
                    raise TextSourceUnavailable(
                        f"tesseract exited {result.returncode} on page {page_no}"
                    )

                scale = 72.0 / dpi  # back to PDF points, so boxes match the page
                # Tesseract reports block, paragraph and line numbers, and they
                # matter. Assembling every word into one long line makes every
                # `Label: value` pattern fail, because the value can never reach a
                # line ending - which is exactly what happened the first time.
                previous_line: tuple[int, int, int] | None = None
                for row in (result.stdout or "").splitlines()[1:]:
                    parts = row.split("\t")
                    if len(parts) < 12:
                        continue
                    text = parts[11].strip()
                    if not text:
                        continue
                    try:
                        block, paragraph, line_no = (int(parts[i]) for i in (2, 3, 4))
                        left, top, width, height = (int(parts[i]) for i in (6, 7, 8, 9))
                        confidence = float(parts[10])
                    except ValueError:
                        continue
                    if confidence < 0:
                        continue
                    # Normalised at the boundary, so nothing downstream has to know
                    # that this engine counts to a hundred.
                    confidence /= CONFIDENCE_SCALE

                    here = (block, paragraph, line_no)
                    if previous_line is not None and here != previous_line:
                        cursor += _break_line(chunks)
                    previous_line = here

                    start = cursor
                    chunks.append(text)
                    cursor += len(text)
                    words.append(
                        Word(
                            text=text,
                            char_start=start,
                            char_end=cursor,
                            x0=left * scale,
                            y0=top * scale,
                            x1=(left + width) * scale,
                            y1=(top + height) * scale,
                            confidence=confidence,
                            page_no=page_no,
                        )
                    )
                    chunks.append(" ")
                    cursor += 1
                    confidences.append(confidence)

                chunks.append("\n")
                cursor += 1
                if on_page:
                    on_page(page_no + 1, doc.page_count)

        mean = sum(confidences) / len(confidences) if confidences else None
        return TextResult(
            text="".join(chunks),
            words=words,
            method=self.method,
            provider="tesseract",
            # Engine version AND language models, so a page read by a fine-tuned model
            # (ADR 0046) can always be told from one read by the stock set.
            model=f"{self._version()} [{self.languages}"
                  f"{' ft:' + self.model_tag if self.model_tag and self._tessdata() else ''}]",
            mean_confidence=mean,
            # No text at all also routes to a human: a blank result is not a
            # confident answer that the page is blank.
            requires_manual_entry=(mean is None or mean < MANUAL_ENTRY_CONFIDENCE_THRESHOLD),
        )


class EmbeddedTextLayer(TextSource):
    """Reads a text layer the originating system authored. **This is not OCR.**

    Legitimate when a PDF genuinely carries authored text - reading it beats OCR-ing a
    render of it. Recorded as its own method so no accuracy figure can be computed
    from it by accident.
    """

    method = "embedded_text_layer"
    production_adapter = "unchanged"

    def extract(self, pdf_bytes: bytes, on_page: OnPage | None = None) -> TextResult:
        words: list[Word] = []
        chunks: list[str] = []
        cursor = 0

        with fitz.open(stream=pdf_bytes, filetype="pdf") as doc:
            if on_page:
                on_page(0, doc.page_count)
            for page_no, page in enumerate(doc):
                previous_line: tuple[int, int] | None = None
                # get_text("words") yields (x0,y0,x1,y1, text, block, line, word).
                for w in page.get_text("words"):
                    x0, y0, x1, y1, text = w[0], w[1], w[2], w[3], w[4]
                    if not text.strip():
                        continue
                    here = (w[5], w[6])
                    if previous_line is not None and here != previous_line:
                        cursor += _break_line(chunks)
                    previous_line = here
                    start = cursor
                    chunks.append(text)
                    cursor += len(text)
                    words.append(
                        Word(text=text, char_start=start, char_end=cursor,
                             x0=x0, y0=y0, x1=x1, y1=y1,
                             confidence=None, page_no=page_no)
                    )
                    chunks.append(" ")
                    cursor += 1
                chunks.append("\n")
                cursor += 1
                if on_page:
                    on_page(page_no + 1, doc.page_count)

        return TextResult(
            text="".join(chunks),
            words=words,
            method=self.method,
            provider="pymupdf",
            model="text-layer",
            mean_confidence=None,
            # No confidence to threshold on: authored text is either there or not.
            requires_manual_entry=not words,
        )
