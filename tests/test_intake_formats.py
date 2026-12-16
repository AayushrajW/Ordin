"""Text and Word documents are filed; formats that cannot be read are refused by name.

Measured on the live stack (2026-12-12): PDF, PNG, JPEG, BMP and TIFF went through
the whole pipeline, while XML, TXT, CSV, JSON, HTML and .docx were all refused as
"neither a PDF nor a supported image" - and so were iPhone HEIC and WhatsApp WebP
photos, with nothing to say why or what to do instead.

Text arrives as text: it is typeset, exactly as received, into a PDF that the rest of
the pipeline reads like any other. A .docx is a zip whose words are in
word/document.xml; its paragraph text is typeset the same way (layout and pictures are
not carried). In both cases the digest of the file as it arrived is kept as
`original_sha256`, as it already is for a photograph, so the original can be matched.
"""
import io
import zipfile

import fitz
import pytest

from infra.blobstore import sha256_bytes
from infra.intake import RejectionCode, UploadRejected, sanitise

STATEMENT = (
    "Complaint Record\n"
    "Reference: MUM-COL/2026/7001\n"
    "Complainant Name: Rohan Kulkarni\n"
    "Complainant Phone: 0900000777\n"
)


def _text_of(pdf: bytes) -> str:
    with fitz.open(stream=pdf, filetype="pdf") as doc:
        return "\n".join(page.get_text() for page in doc)


def _docx(paragraphs: list[str]) -> bytes:
    body = "".join(f"<w:p><w:r><w:t>{p}</w:t></w:r></w:p>" for p in paragraphs)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", "<Types/>")
        z.writestr(
            "word/document.xml",
            '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/'
            f'wordprocessingml/2006/main"><w:body>{body}</w:body></w:document>',
        )
    return buf.getvalue()


@pytest.mark.parametrize(
    "payload",
    [
        STATEMENT.encode(),
        f"<?xml version='1.0'?><record><body>{STATEMENT}</body></record>".encode(),
        b"field,value\nComplainant Name,Rohan Kulkarni\n",
        b'{"complainant": "Rohan Kulkarni"}',
        b"<html><body><p>Complainant Name: Rohan Kulkarni</p></body></html>",
    ],
    ids=["txt", "xml", "csv", "json", "html"],
)
def test_text_is_typeset_exactly_as_it_arrived(payload):
    intake = sanitise(payload)
    assert intake.pages >= 1
    assert intake.original_sha256 == sha256_bytes(payload)
    rendered = _text_of(intake.data)
    assert "Rohan Kulkarni" in rendered


def test_text_keeps_its_markup_rather_than_interpreting_it():
    """An XML or HTML file is shown as the text that arrived, tags included."""
    rendered = _text_of(sanitise(b"<record><name>Rohan</name></record>").data)
    assert "<name>Rohan</name>" in rendered


def test_long_text_runs_onto_further_pages():
    payload = ("Line of a long statement.\n" * 400).encode()
    assert sanitise(payload).pages > 1


def test_devanagari_text_is_typeset_with_a_face_that_has_it():
    rendered = _text_of(sanitise("शिकायतकर्ता का नाम: मीरा जोशी\n".encode()).data)
    assert "मीरा" in rendered


def test_a_word_document_is_filed_as_its_paragraph_text():
    intake = sanitise(_docx(["Complainant Name: Rohan Kulkarni", "Phone: 0900000777"]))
    rendered = _text_of(intake.data)
    assert "Complainant Name: Rohan Kulkarni" in rendered
    assert "<w:t>" not in rendered


def test_a_word_document_that_expands_enormously_is_refused():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", "<Types/>")
        z.writestr("word/document.xml", "<w:t>" + "A" * (60 * 1024 * 1024) + "</w:t>")
    with pytest.raises(UploadRejected) as refused:
        sanitise(buf.getvalue())
    assert refused.value.code is RejectionCode.TOO_LARGE


def test_binary_that_is_not_text_is_still_refused():
    with pytest.raises(UploadRejected) as refused:
        sanitise(b"MZ\x90\x00\x03\x00\x00\x00" + bytes(range(256)) * 4)
    assert refused.value.code is RejectionCode.NOT_A_PDF


def test_a_corrupt_heic_is_refused_as_unreadable_not_guessed():
    """A HEIC header with nothing decodable behind it."""
    with pytest.raises(UploadRejected) as refused:
        sanitise(b"\x00\x00\x00\x18ftypheic\x00\x00\x00\x00mif1heic" + b"\x00" * 32)
    assert refused.value.code in (RejectionCode.UNREADABLE, RejectionCode.UNSUPPORTED_IMAGE)


def test_other_office_formats_are_refused_by_name():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("[Content_Types].xml", "<Types/>")
        z.writestr("xl/workbook.xml", "<workbook/>")
    for payload in (buf.getvalue(), b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\x00" * 512):
        with pytest.raises(UploadRejected) as refused:
            sanitise(payload)
        assert refused.value.code is RejectionCode.UNSUPPORTED_OFFICE


MEDIA = __import__("pathlib").Path(__file__).resolve().parent / "media"


def test_an_iphone_heic_photo_is_filed_upright_and_readable():
    """A real HEIC from a phone held sideways (EXIF orientation 6). It must be decoded,
    turned the right way up, and become a one-page PDF whose page is portrait."""
    data = (MEDIA / "complaint-rotated.heic").read_bytes()
    intake = sanitise(data)
    assert intake.original_sha256 == sha256_bytes(data)
    with fitz.open(stream=intake.data, filetype="pdf") as doc:
        assert doc.page_count == 1
        page = doc[0]
        assert page.rect.height > page.rect.width, "the photo was filed sideways"


def test_a_webp_photo_is_filed():
    intake = sanitise((MEDIA / "complaint.webp").read_bytes())
    assert intake.pages == 1


def test_a_heic_that_declares_too_many_pixels_is_refused_before_decoding(monkeypatch):
    import infra.intake as intake_module

    monkeypatch.setattr(intake_module, "MAX_PIXELS", 1000)
    with pytest.raises(UploadRejected) as refused:
        sanitise((MEDIA / "complaint-rotated.heic").read_bytes())
    assert refused.value.code is RejectionCode.TOO_MANY_PIXELS


def test_a_photo_larger_than_the_filing_ceiling_is_filed_scaled_down(monkeypatch):
    """A 48 MP phone photo killed the api (256 MB) while being decoded. Photos are filed
    at most MAX_FILED_PIXELS - the ceiling OCR already reads at - and JPEGs are decoded
    at reduced size from the start. The original's digest is still recorded."""
    import infra.intake as intake_module

    monkeypatch.setattr(intake_module, "MAX_FILED_PIXELS", 200_000)
    for name in ("complaint-rotated.heic", "complaint.webp"):
        data = (MEDIA / name).read_bytes()
        intake = sanitise(data)
        assert intake.original_sha256 == sha256_bytes(data)
        with fitz.open(stream=intake.data, filetype="pdf") as doc:
            image = doc.extract_image(doc[0].get_images()[0][0])
            assert image["width"] * image["height"] <= 200_000, name


def test_a_large_jpeg_is_scaled_down_and_turned_upright(monkeypatch):
    import infra.intake as intake_module
    from PIL import Image

    page = Image.open(MEDIA / "complaint.webp").convert("RGB")
    sideways = page.rotate(90, expand=True)
    exif = Image.Exif()
    exif[0x0112] = 6
    buf = __import__("io").BytesIO()
    sideways.save(buf, format="JPEG", quality=85, exif=exif.tobytes())
    monkeypatch.setattr(intake_module, "MAX_FILED_PIXELS", 300_000)
    with fitz.open(stream=sanitise(buf.getvalue()).data, filetype="pdf") as doc:
        info = doc.extract_image(doc[0].get_images()[0][0])
        assert info["width"] * info["height"] <= 300_000
        assert info["height"] > info["width"], "a sideways JPEG was filed sideways"
