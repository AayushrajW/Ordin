"""The original vault (E1, ADR 0050): bit for bit, in pieces, and nothing altered verifies."""
import errno
import hashlib
import json
import os
from pathlib import Path

import pytest

from infra.crypto import MAGIC, EnvironmentMasterKey
from infra.media import kind_of, media_kind, reads_as_text
from infra.intake import RejectionCode, UploadRejected
from infra.vault import LocalVault, VaultDamaged, VaultUnavailable

CHUNK = 1024
DATA = os.urandom(CHUNK * 3 + 17)
DIGEST = hashlib.sha256(DATA).hexdigest()


@pytest.fixture(params=[None, EnvironmentMasterKey(b"k" * 32)], ids=["plain", "sealed"])
def vault(request, tmp_path):
    return LocalVault(tmp_path, request.param, chunk_size=CHUNK)


def home(vault, address=DIGEST):
    return vault.root / "vault" / address[:2] / address[2:4] / address


def test_round_trip_is_bit_for_bit_and_addressed_by_the_files_own_digest(vault):
    assert vault.put(DATA) == DIGEST
    blocks = list(vault.open_stream(DIGEST))
    assert b"".join(blocks) == DATA
    assert max(map(len, blocks)) == CHUNK, "more than one chunk was held at once"
    assert vault.digest_of_stored(DIGEST) == DIGEST
    assert vault.digests_of_stored(DIGEST) == (DIGEST, hashlib.sha3_512(DATA).hexdigest())
    assert not list((vault.root / "uploads").iterdir()), "staging was left behind"


def test_however_the_stream_is_cut_the_result_is_the_same(vault):
    assert vault.put_stream([DATA[:5], b"", DATA[5:2000], DATA[2000:]]) == DIGEST
    assert b"".join(vault.open_stream(DIGEST)) == DATA


@pytest.mark.parametrize("size", [0, 1, CHUNK - 1, CHUNK, CHUNK * 2])
def test_edge_sizes(vault, size):
    data = DATA[:size]
    address = vault.put(data)
    assert address == hashlib.sha256(data).hexdigest() == vault.digest_of_stored(address)
    assert b"".join(vault.open_stream(address)) == data


def test_each_chunk_and_the_manifest_are_sealed_when_there_is_a_key(tmp_path):
    vault = LocalVault(tmp_path, EnvironmentMasterKey(b"k" * 32), chunk_size=CHUNK)
    vault.put(b"SPECIMEN NAME " * 200)
    files = [p for p in (tmp_path / "vault").rglob("*") if p.is_file()]
    assert len(files) == 4
    for path in files:
        raw = path.read_bytes()
        assert raw.startswith(MAGIC) and b"SPECIMEN" not in raw


def _swap(h):
    a, b = h / "00000000.chunk", h / "00000001.chunk"
    x, y = a.read_bytes(), b.read_bytes()
    a.write_bytes(y), b.write_bytes(x)


def _flip(h):
    p = h / "00000002.chunk"
    raw = bytearray(p.read_bytes())
    raw[-1] ^= 1
    p.write_bytes(bytes(raw))


@pytest.mark.parametrize("damage", [
    pytest.param(lambda h: (h / "00000001.chunk").unlink(), id="missing"),
    pytest.param(_swap, id="swapped"),
    pytest.param(lambda h: (h / "00000003.chunk").write_bytes((h / "00000003.chunk").read_bytes()[:-1]),
                 id="truncated"),
    pytest.param(_flip, id="altered"),
    pytest.param(lambda h: (h / "manifest.json").unlink(), id="no-manifest"),
    pytest.param(lambda h: (h / "manifest.json").write_bytes(b"{}"), id="bad-manifest"),
])
def test_damage_never_verifies_and_never_looks_absent(vault, damage):
    vault.put(DATA)
    damage(home(vault))
    found = vault.digest_of_stored(DIGEST)
    assert found is not None and found != DIGEST
    with pytest.raises(VaultDamaged):
        list(vault.open_stream(DIGEST))


def test_a_rewritten_chunk_and_matching_manifest_still_fail_the_whole_digest(tmp_path):
    """No key, and an attacker who edits the manifest too: the address still catches it."""
    vault = LocalVault(tmp_path, chunk_size=CHUNK)
    vault.put(DATA)
    forged = b"x" * CHUNK
    (home(vault) / "00000000.chunk").write_bytes(forged)
    manifest = json.loads((home(vault) / "manifest.json").read_bytes())
    manifest["chunks"][0] = hashlib.sha256(forged).hexdigest()
    (home(vault) / "manifest.json").write_bytes(json.dumps(manifest).encode())
    assert vault.digest_of_stored(DIGEST) != DIGEST
    with pytest.raises(VaultDamaged):
        list(vault.open_stream(DIGEST))


def test_the_wrong_key_is_damage_and_absence_is_absence(tmp_path):
    LocalVault(tmp_path, EnvironmentMasterKey(b"k" * 32), chunk_size=CHUNK).put(DATA)
    for other in (EnvironmentMasterKey(b"z" * 32), None):
        assert LocalVault(tmp_path, other, chunk_size=CHUNK).digest_of_stored(DIGEST) not in (None, DIGEST)
    assert LocalVault(tmp_path).digest_of_stored("ab" * 32) is None
    assert LocalVault(tmp_path).open_stream("ab" * 32) is None


def test_keeping_twice_rewrites_nothing_and_never_repairs(vault):
    vault.put(DATA)
    _flip(home(vault))
    assert vault.put(DATA) == DIGEST
    assert vault.digest_of_stored(DIGEST) != DIGEST, "a re-upload quietly erased the evidence of damage"


def test_an_interrupted_write_leaves_no_original(vault):
    def broken():
        yield DATA[:CHUNK * 2]
        raise OSError("disk full")

    with pytest.raises(OSError):
        vault.put_stream(broken())
    assert not vault.exists(DIGEST) and not list((vault.root / "uploads").iterdir())


def _reading_hits(monkeypatch, name, act):
    """The moment `name` is about to be read, `act` happens."""
    real = Path.read_bytes

    def read(self):
        if self.name == name:
            act()
        return real(self)

    monkeypatch.setattr(Path, "read_bytes", read)


@pytest.mark.parametrize("name", ["manifest.json", "00000002.chunk"])
def test_an_original_destroyed_while_it_is_read_is_absent_not_altered(vault, monkeypatch, name):
    vault.put(DATA)
    _reading_hits(monkeypatch, name, lambda: vault.delete(DIGEST))
    assert vault.digest_of_stored(DIGEST) is None


@pytest.mark.parametrize("name", ["manifest.json", "00000002.chunk"])
@pytest.mark.parametrize("code", [errno.EIO, errno.EMFILE, errno.EACCES])
def test_a_store_that_cannot_be_read_is_unavailable_and_accuses_nobody(vault, monkeypatch, name, code):
    vault.put(DATA)

    def fail():
        raise OSError(code, "not now")

    _reading_hits(monkeypatch, name, fail)
    assert vault.digest_of_stored(DIGEST) is None
    with pytest.raises(VaultUnavailable):
        list(vault.open_stream(DIGEST))
    with pytest.raises(VaultUnavailable):
        vault.held(DIGEST)
    monkeypatch.undo()
    assert vault.digest_of_stored(DIGEST) == DIGEST


def test_a_deletion_that_stopped_half_way_is_finished_later(vault, monkeypatch):
    vault.put(DATA)

    def stopped(path, *_, **__):
        (path / "00000000.chunk").unlink()
        raise OSError("the container was restarted")

    with monkeypatch.context() as m:
        m.setattr("infra.vault.shutil.rmtree", stopped)
        with pytest.raises(OSError):
            vault.delete(DIGEST)
    assert not vault.exists(DIGEST) and [p for p in vault.root.rglob("*.chunk")]
    vault.finish_deletions()
    assert not [p for p in vault.root.rglob("*") if p.is_file()]
    vault.finish_deletions()


def test_delete_destroys_all_of_it(vault):
    vault.put(DATA)
    assert vault.delete(DIGEST) is True and vault.delete(DIGEST) is False
    assert not [p for p in (vault.root / "vault").rglob("*") if p.is_file()]
    assert vault.digest_of_stored(DIGEST) is None


def test_an_address_or_staging_id_never_becomes_a_path(vault):
    for bad in ("../" * 22, "AB" * 32, ""):
        with pytest.raises(ValueError):
            vault.exists(bad)
    with pytest.raises(ValueError):
        vault.discard("../../vault")


# --- what kind of file it is -----------------------------------------------------------

MP3 = (b"\xff\xfb\x90\x00" + b"\x00" * 413) * 3
MEDIA = {
    "mp4": b"\x00\x00\x00\x18ftypisom" + b"\x00" * 40, "mov": b"\x00\x00\x00\x14ftypqt  " + b"\x00" * 40,
    "m4a": b"\x00\x00\x00\x18ftypM4A " + b"\x00" * 40, "avi": b"RIFF\x10\x00\x00\x00AVI LIST" + b"\x00" * 40,
    "wav": b"RIFF\x10\x00\x00\x00WAVEfmt " + b"\x00" * 40, "ogg": b"OggS" + b"\x00" * 60, "mp3": MP3,
    "webm": b"\x1a\x45\xdf\xa3\x9f\x42\x82\x84webm" + b"\x00" * 40,
    "mkv": b"\x1a\x45\xdf\xa3\xa3\x42\x82\x88matroska" + b"\x00" * 40,
}


@pytest.mark.parametrize("kind", MEDIA)
def test_video_and_audio_are_known_by_content(kind):
    assert media_kind(MEDIA[kind]) == kind


@pytest.mark.parametrize("data", [
    b"%PDF-1.7", b"\xff\xd8\xff\xe0" + b"\x00" * 600, b"RIFF\x10\x00\x00\x00WEBPVP8 ", b"plain text",
    b"\x00\x00\x00\x18ftypheic" + b"\x00" * 40, b"\xff\xfe" + "utf sixteen".encode("utf-16-le"),
    b"\xff\xfb\x90\x00" + b"\x01" * 600, b"MZ\x90\x00" + b"\x00" * 60,
])
def test_other_files_are_not_mistaken_for_media(data):
    assert media_kind(data) is None


def kind(vault, data):
    return kind_of(vault.held(vault.put(data)))


def test_kind_of_a_stored_original(vault):
    import io
    import zipfile

    def zipped(*names):
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w") as z:
            for name in names:
                z.writestr(name, "specimen " * 400)
        return out.getvalue()

    hindi = ("यह एक नमूना है। " * 300).encode()
    assert kind(vault, hindi) == "text", "a character cut by a chunk boundary is still text"
    assert kind(vault, b"%PDF-1.7\n" + DATA) == "pdf"
    assert kind(vault, zipped("[Content_Types].xml", "word/document.xml")) == "docx"
    for data, code in ((zipped("xl/workbook.xml"), RejectionCode.UNSUPPORTED_OFFICE),
                       (b"MZ" + DATA, RejectionCode.NOT_A_PDF), (b"", RejectionCode.EMPTY)):
        with pytest.raises(UploadRejected) as refused:
            kind(vault, data)
        assert refused.value.code is code
    assert not reads_as_text([b"abc\x00def"])


def test_the_text_rule_is_unchanged_by_how_it_counts():
    """The same answer as the rule small files are judged by, at its edges."""
    from infra.intake import _looks_like_text

    for controls in (0, 2, 3, 5, 6):
        for char in ("\x01", "\x0b", "\x1f", "\t", "\r", "\x7f", "\x85"):
            for body in ("a" * 1000, "यह " * 333, ""):
                text = body + char * controls
                for data in (text.encode(), b"\xff\xfe" + text.encode("utf-16-le")):
                    if data:
                        assert reads_as_text([data]) is _looks_like_text(data), (char, controls, body[:3])


def test_a_whole_chunk_of_text_is_judged_quickly():
    import time

    line = "2026-12-19,SPECIMEN,0000000000,12\r\n"
    for text in (line, "यह एक नमूना है।\n"):
        block = (text * (8 * 1024 * 1024 // len(text.encode()))).encode()
        before = time.perf_counter()
        assert reads_as_text([block])
        # Counting a character at a time took 0.7 s of interpreter time for this.
        assert time.perf_counter() - before < 0.35
