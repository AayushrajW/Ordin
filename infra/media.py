"""What kind of file an original is, by its content and never its name (E1, ADR 0050).

Video and audio are recognised so they can be *kept*: nothing here, or anywhere, parses
them. Anything this cannot name is refused.
"""
import codecs
import struct
from collections.abc import Iterable

from infra.intake import (
    HEIF_BRANDS,
    IMAGE_MAGIC,
    OLE_MAGIC,
    PDF_MAGIC,
    RejectionCode,
    UploadRejected,
)

HEAD_BYTES = 4096
MEDIA_KINDS = frozenset({"mp4", "mov", "mkv", "webm", "avi", "mp3", "wav", "m4a", "ogg"})

_MP4_BRANDS = {b"isom", b"iso2", b"iso3", b"iso4", b"iso5", b"iso6", b"mp41", b"mp42", b"avc1",
               b"dash", b"MSNV", b"M4V ", b"M4VH", b"M4VP", b"mmp4", b"3gp4", b"3gp5", b"3gp6",
               b"3g2a", b"f4v "}
_MPEG1_L3 = (0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320)
_MPEG2_L3 = (0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160)
_RATES = {3: (44100, 48000, 32000), 2: (22050, 24000, 16000), 0: (11025, 12000, 8000)}


def _mp3_frame(data: bytes, at: int) -> int | None:
    """The length of the MPEG layer III frame starting here, or None if there is none."""
    if len(data) < at + 4 or data[at] != 0xFF or data[at + 1] & 0xE6 != 0xE2:
        return None
    version = (data[at + 1] >> 3) & 3
    bitrate, rate = data[at + 2] >> 4, (data[at + 2] >> 2) & 3
    if version == 1 or bitrate in (0, 15) or rate == 3:
        return None
    kbps = (_MPEG1_L3 if version == 3 else _MPEG2_L3)[bitrate]
    per = 144_000 if version == 3 else 72_000
    return per * kbps // _RATES[version][rate] + ((data[at + 2] >> 1) & 1)


def media_kind(head: bytes) -> str | None:
    """The video or audio kind these first bytes announce, or None."""
    if head[4:8] == b"ftyp":
        brand = head[8:12]
        if brand == b"qt  ":
            return "mov"
        if brand in (b"M4A ", b"M4B "):
            return "m4a"
        return "mp4" if brand in _MP4_BRANDS else None
    if head[4:8] in (b"moov", b"mdat", b"wide") and struct.unpack(">I", head[:4])[0] in range(8, 2**31):
        return "mov"  # QuickTime from before `ftyp` existed
    if head.startswith(b"\x1a\x45\xdf\xa3"):
        if b"webm" in head[:64]:
            return "webm"
        return "mkv" if b"matroska" in head[:64] else None
    if head.startswith(b"RIFF"):
        return {b"AVI ": "avi", b"WAVE": "wav"}.get(head[8:12])
    if head.startswith(b"OggS"):
        return "ogg"
    if head.startswith(b"ID3") and len(head) > 10 and head[3] < 0xFF and all(b < 0x80 for b in head[6:10]):
        return "mp3"
    length = _mp3_frame(head, 0)
    # Two frames in a row: one sync word alone is eleven set bits, which is nothing.
    if length and _mp3_frame(head, length) is not None:
        return "mp3"
    return None


# Counted one at a time by `str.count`, which runs in C: a generator over the characters
# held the interpreter for most of a second per 8 MiB.
_CONTROLS = [chr(c) for c in range(1, 32) if chr(c) not in "\t\n\r\f"]


def reads_as_text(blocks: Iterable[bytes]) -> bool:
    """`intake._looks_like_text`, over a stream: the same rule, one block in memory."""
    decoder = None
    controls = total = 0
    for block in blocks:
        if decoder is None:
            codec = {b"\xff\xfe": "utf-16-le", b"\xfe\xff": "utf-16-be"}.get(block[:2], "utf-8-sig")
            decoder = codecs.getincrementaldecoder(codec)()
            block = block[2:] if codec.startswith("utf-16") else block
        try:
            text = decoder.decode(block)
        except UnicodeDecodeError:
            return False
        if "\x00" in text:
            return False
        total += len(text)
        controls += sum(text.count(ch) for ch in _CONTROLS)
    return decoder is not None and controls <= max(2, total // 200)


def known_head(head: bytes) -> str | None:
    """The kind when the first bytes settle it; "zip" and None need more of the file."""
    media = media_kind(head)
    if media:
        return media
    if PDF_MAGIC in head[:1024]:
        return "pdf"
    for magic, kind in IMAGE_MAGIC:
        if head.startswith(magic):
            return kind
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "webp"
    if head[4:8] == b"ftyp" and head[8:12] in HEIF_BRANDS:
        return "heif"
    if head.startswith(OLE_MAGIC):
        raise UploadRejected(RejectionCode.UNSUPPORTED_OFFICE)
    return "zip" if head.startswith(b"PK\x03\x04") else None


def refuse_first_chunk(data: bytes) -> None:
    """Say no after the first piece, not after the last, when it is already plain."""
    if known_head(data[:HEAD_BYTES]) is None and not reads_as_text([data]):
        raise UploadRejected(RejectionCode.NOT_A_PDF)


_MAX_DIRECTORY = 4 * 1024 * 1024


def _is_docx(held) -> bool:
    """Whether a large zip is a Word document, from its directory alone. Read by hand:
    `zipfile` loads whatever directory size the file claims."""
    tail = held.read(max(0, held.size - 65_557), 65_557)
    at = tail.rfind(b"PK\x05\x06")
    if at < 0 or len(tail) < at + 22:
        return False
    size, offset = struct.unpack("<II", tail[at + 12:at + 20])
    return size <= _MAX_DIRECTORY and b"word/document.xml" in held.read(offset, size)


def kind_of(held) -> str:
    """The kind of a complete original, reading it a chunk at a time. Raises
    `UploadRejected` for anything Ordin does not keep."""
    if not held.size:
        raise UploadRejected(RejectionCode.EMPTY)
    kind = known_head(held.read(0, HEAD_BYTES))
    if kind == "zip":
        if _is_docx(held):
            return "docx"
        raise UploadRejected(RejectionCode.UNSUPPORTED_OFFICE)
    if kind is None:
        if reads_as_text(held.stream()):
            return "text"
        raise UploadRejected(RejectionCode.NOT_A_PDF)
    return kind
