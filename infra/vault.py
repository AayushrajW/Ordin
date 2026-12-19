"""The original vault: every upload kept bit for bit (phase E1, ADR 0050).

`infra/blobstore.py` holds the *working copy* - sanitised, parsed, OCR'd, shown. This
holds the file **as it arrived**. Nothing here parses it, re-compresses it or looks
inside it; its SHA-256 is the one an officer's own copy of the file will give.

## Format

    <blob root>/vault/ab/cd/<sha256 of the whole file>/
        00000000.chunk  00000001.chunk  ...      fixed-size pieces of the file
        manifest.json                            size, whole-file SHA-256, chunk SHA-256s

Under the blob root, so the same volume and the same backup cover it. With a master key,
**each chunk is one ordinary envelope** (`infra.crypto.seal`) and so is the manifest.
There is no new cryptography and no streaming construction: what binds the chunks to
each other, in order, is the manifest plus the whole-file digest, which is the address.
So a missing, swapped, truncated, altered or substituted chunk cannot verify.

Nothing here holds more than one chunk in memory (and its ciphertext while sealing).

Chunks of an unfinished upload wait under `<blob root>/uploads/<id>/` in the same format,
so finishing a 2 GB upload is a rename and never a second copy.
"""
import hashlib
import json
import os
import shutil
import uuid
from abc import ABC, abstractmethod
from collections.abc import Iterable, Iterator
from dataclasses import dataclass, field
from pathlib import Path

import sqlalchemy as sa

from infra.blobstore import BlobStore, LocalBlobStore
from infra.crypto import DecryptionFailed, MasterKey, is_sealed, seal, unseal

CHUNK_BYTES = 8 * 1024 * 1024
MANIFEST = "manifest.json"
_HEX = set("0123456789abcdef")


class VaultDamaged(Exception):
    """What is held is not what was stored. Carries no path, name or digest."""


def is_digest(value: str) -> bool:
    return len(value) == 64 and set(value) <= _HEX


def _damaged_digest(address: str) -> str:
    """A digest that cannot equal the address, for an original that will not read back.

    The same rule as `LocalBlobStore.digest_of_stored`: None means "not here", which
    `verify()` calls UNAVAILABLE; an original that is here and wrong must be MISMATCH.
    """
    return hashlib.sha256(b"ordin-vault-damaged:" + address.encode("ascii")).hexdigest()


@dataclass(frozen=True)
class Manifest:
    size: int
    chunk_size: int
    sha256: str
    chunks: tuple[str, ...]
    sealed: bool

    def to_bytes(self) -> bytes:
        return json.dumps({"format": 1, "size": self.size, "chunk_size": self.chunk_size,
                           "sha256": self.sha256, "chunks": list(self.chunks),
                           "sealed": self.sealed}, sort_keys=True).encode("ascii")

    @classmethod
    def from_bytes(cls, raw: bytes) -> "Manifest":
        try:
            d = json.loads(raw)
            found = cls(size=int(d["size"]), chunk_size=int(d["chunk_size"]), sha256=str(d["sha256"]),
                        chunks=tuple(str(c) for c in d["chunks"]), sealed=bool(d["sealed"]))
        except Exception:  # noqa: BLE001 - any malformed manifest is damage
            raise VaultDamaged("manifest unreadable") from None
        if found.chunk_size <= 0 or found.size < 0 or len(found.chunks) != chunk_count(found.size, found.chunk_size):
            raise VaultDamaged("manifest inconsistent")
        return found


def chunk_count(size: int, chunk_size: int) -> int:
    return (size + chunk_size - 1) // chunk_size


def chunk_length(size: int, chunk_size: int, index: int) -> int:
    """How long chunk `index` must be: full, except the last."""
    return min(chunk_size, size - index * chunk_size)


@dataclass
class HeldOriginal:
    """A complete original, checked, readable by piece. `keep` puts it in the vault."""

    sha256: str
    sha3_512: str
    size: int
    _reader: "_Reader" = field(repr=False)
    _keep: object = field(default=None, repr=False)

    def stream(self) -> Iterator[bytes]:
        return self._reader.stream()

    def read(self, offset: int, length: int) -> bytes:
        return self._reader.read(offset, length)

    def keep(self) -> None:
        if self._keep is not None:
            self._keep()


class _Reader:
    """Chunks in a directory, read back and checked one at a time against a manifest."""

    def __init__(self, directory: Path, manifest: Manifest, master: MasterKey | None) -> None:
        self.directory, self.manifest, self.master = directory, manifest, master

    def chunk(self, index: int) -> bytes:
        try:
            raw = (self.directory / f"{index:08d}.chunk").read_bytes()
        except OSError:
            raise VaultDamaged("chunk missing") from None
        if self.manifest.sealed:
            if self.master is None:
                raise VaultDamaged("sealed and no master key is configured")
            try:
                raw = unseal(raw, self.master)
            except DecryptionFailed:
                raise VaultDamaged("chunk will not open") from None
        m = self.manifest
        if (len(raw) != chunk_length(m.size, m.chunk_size, index)
                or hashlib.sha256(raw).hexdigest() != m.chunks[index]):
            raise VaultDamaged("chunk altered")
        return raw

    def stream(self) -> Iterator[bytes]:
        """Plaintext chunks in order. Raises at the first that is wrong, and at the end
        if the whole is not the file the manifest names."""
        whole = hashlib.sha256()
        for index in range(len(self.manifest.chunks)):
            block = self.chunk(index)
            whole.update(block)
            yield block
        if whole.hexdigest() != self.manifest.sha256:
            raise VaultDamaged("whole-file digest differs")

    def read(self, offset: int, length: int) -> bytes:
        size, step = self.manifest.size, self.manifest.chunk_size
        end = min(size, offset + length)
        out = bytearray()
        while offset < end:
            index = offset // step
            start = offset - index * step
            piece = self.chunk(index)[start:start + (end - offset)]
            out += piece
            offset += len(piece)
        return bytes(out)


class OriginalVault(ABC):
    """The seam. A local directory today; an object store with object lock later."""

    maturity = "mvp"
    production_adapter = "an S3-compatible object store with object lock and server-side encryption"

    @abstractmethod
    def put_stream(self, blocks: Iterable[bytes]) -> str:
        """Keep these bytes; return their SHA-256. Idempotent."""

    @abstractmethod
    def open_stream(self, address: str) -> Iterator[bytes] | None:
        """Plaintext chunks, each checked as it is read; None if there is no such original.
        Raises `VaultDamaged` rather than yield a wrong byte."""

    @abstractmethod
    def exists(self, address: str) -> bool: ...

    @abstractmethod
    def digests_of_stored(self, address: str, *, second: bool = True) -> tuple[str, str | None] | None:
        """SHA-256 (and SHA3-512) recomputed from what is on disk now. None if absent;
        a digest that cannot match when anything about it is wrong."""

    def digest_of_stored(self, address: str) -> str | None:
        found = self.digests_of_stored(address, second=False)
        return found[0] if found else None

    @abstractmethod
    def delete(self, address: str) -> bool:
        """Destroy the original. For a recorded disposal only (`destroy_unshared`)."""


class LocalVault(OriginalVault):
    def __init__(self, root: Path | str, master: MasterKey | None = None, *,
                 chunk_size: int = CHUNK_BYTES) -> None:
        self.root = Path(root)
        self.master = master
        self.chunk_size = chunk_size

    # --- paths ---

    def _home(self, address: str) -> Path:
        if not is_digest(address):
            raise ValueError("address must be a sha256 hex digest")
        return self.root / "vault" / address[:2] / address[2:4] / address

    def _staging(self, staging_id: str) -> Path:
        # A UUID and nothing else: this value reaches a path.
        return self.root / "uploads" / str(uuid.UUID(str(staging_id)))

    # --- writing: pieces first, then one rename ---

    @staticmethod
    def _write(path: Path, data: bytes) -> None:
        with open(path, "wb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())

    def stage_chunk(self, staging_id: str, index: int, data: bytes) -> Path:
        """Write one piece under a temporary name. `place_chunk` makes it the piece."""
        directory = self._staging(staging_id)
        directory.mkdir(parents=True, exist_ok=True)
        temporary = directory / f"{index:08d}.{uuid.uuid4().hex}.partial"
        self._write(temporary, seal(data, self.master) if self.master else data)
        return temporary

    @staticmethod
    def place_chunk(temporary: Path) -> None:
        temporary.replace(temporary.with_name(f"{temporary.name[:8]}.chunk"))

    def check_staged(self, staging_id: str, chunks: list[str], size: int,
                     chunk_size: int) -> HeldOriginal:
        """Re-read every piece against its digest and compute the whole file's. Raises
        `VaultDamaged` if any piece is missing or is not what was received."""
        directory = self._staging(staging_id)
        whole, second = hashlib.sha256(), hashlib.sha3_512()
        draft = Manifest(size, chunk_size, "", tuple(chunks), self.master is not None)
        if len(chunks) != chunk_count(size, chunk_size):
            raise VaultDamaged("pieces missing")
        reader = _Reader(directory, draft, self.master)
        for index in range(len(chunks)):
            block = reader.chunk(index)
            whole.update(block)
            second.update(block)
        manifest = Manifest(size, chunk_size, whole.hexdigest(), tuple(chunks), draft.sealed)
        return HeldOriginal(manifest.sha256, second.hexdigest(), size, _Reader(directory, manifest, self.master),
                            lambda: self._finalise(directory, manifest))

    def _finalise(self, directory: Path, manifest: Manifest) -> None:
        """One rename makes it an original. Already held means already kept: nothing is
        rewritten, so a damaged original is never quietly repaired by a re-upload."""
        home = self._home(manifest.sha256)
        if home.exists():
            shutil.rmtree(directory, ignore_errors=True)
            return
        for stray in directory.glob("*.partial"):
            stray.unlink(missing_ok=True)
        raw = manifest.to_bytes()
        self._write(directory / MANIFEST, seal(raw, self.master) if self.master else raw)
        home.parent.mkdir(parents=True, exist_ok=True)
        try:
            os.rename(directory, home)
        except OSError:
            if not home.exists():  # not "someone else finished first": a real failure
                raise
            shutil.rmtree(directory, ignore_errors=True)

    def discard(self, staging_id: str) -> None:
        shutil.rmtree(self._staging(staging_id), ignore_errors=True)

    def staged(self) -> list[tuple[str, float]]:
        """Unfinished uploads on disk: (id, last change). For the worker's cleanup."""
        base = self.root / "uploads"
        return [(d.name, d.stat().st_mtime) for d in base.iterdir() if d.is_dir()] if base.is_dir() else []

    def put_stream(self, blocks: Iterable[bytes]) -> str:
        staging_id = str(uuid.uuid4())
        chunks: list[str] = []
        size = 0
        pending = bytearray()

        def flush(piece: bytes) -> None:
            nonlocal size
            self.place_chunk(self.stage_chunk(staging_id, len(chunks), piece))
            chunks.append(hashlib.sha256(piece).hexdigest())
            size += len(piece)

        try:
            for block in blocks:
                view = memoryview(block)
                while view:
                    take = min(len(view), self.chunk_size - len(pending))
                    pending += view[:take]
                    view = view[take:]
                    if len(pending) == self.chunk_size:
                        flush(bytes(pending))
                        pending.clear()
            if pending:
                flush(bytes(pending))
            self._staging(staging_id).mkdir(parents=True, exist_ok=True)
            held = self.check_staged(staging_id, chunks, size, self.chunk_size)
            held.keep()
            return held.sha256
        except BaseException:
            self.discard(staging_id)
            raise

    def put(self, data: bytes) -> str:
        return self.put_stream([data])

    # --- reading ---

    def _reader(self, address: str) -> _Reader | None:
        home = self._home(address)
        if not home.is_dir():
            return None
        try:
            raw = (home / MANIFEST).read_bytes()
            if is_sealed(raw):
                if self.master is None:
                    raise VaultDamaged("sealed and no master key is configured")
                raw = unseal(raw, self.master)
        except (OSError, DecryptionFailed):
            raise VaultDamaged("manifest unreadable") from None
        manifest = Manifest.from_bytes(raw)
        if manifest.sha256 != address:
            raise VaultDamaged("manifest names another file")
        return _Reader(home, manifest, self.master)

    def open_stream(self, address: str) -> Iterator[bytes] | None:
        reader = self._reader(address)
        return reader.stream() if reader else None

    def held(self, address: str) -> HeldOriginal | None:
        """An original already in the vault, in the shape an upload has."""
        reader = self._reader(address)
        if reader is None:
            return None
        digests = self.digests_of_stored(address)
        if digests is None or digests[0] != address:
            raise VaultDamaged("stored original altered")
        return HeldOriginal(address, digests[1], reader.manifest.size, reader)

    def exists(self, address: str) -> bool:
        return self._home(address).is_dir()

    def digests_of_stored(self, address: str, *, second: bool = True) -> tuple[str, str | None] | None:
        try:
            reader = self._reader(address)
            if reader is None:
                return None
            whole, other = hashlib.sha256(), hashlib.sha3_512()
            for block in reader.stream():
                whole.update(block)
                if second:
                    other.update(block)
        except VaultDamaged:
            wrong = _damaged_digest(address)
            return wrong, (wrong * 2 if second else None)
        return whole.hexdigest(), (other.hexdigest() if second else None)

    def write_to(self, address: str, path: Path) -> None:
        """The plaintext, to a file: for the parser, which needs one."""
        blocks = self.open_stream(address)
        if blocks is None:
            raise FileNotFoundError("original missing")
        with open(path, "wb") as handle:
            for block in blocks:
                handle.write(block)

    def delete(self, address: str) -> bool:
        home = self._home(address)
        if not home.is_dir():
            return False
        # Renamed first, so a crash half-way leaves debris and never half an original.
        doomed = home.with_name(f"{address}.{uuid.uuid4().hex}.destroyed")
        os.rename(home, doomed)
        shutil.rmtree(doomed)
        return True


def vault_beside(blobs: BlobStore) -> LocalVault:
    """The vault sharing a blob store's root and key."""
    if not isinstance(blobs, LocalBlobStore):
        raise TypeError("a vault must be configured explicitly for this blob store")
    return LocalVault(blobs.root, blobs.master)


# --- what may be destroyed, and when -------------------------------------------------

_ADDRESS_LOCK = 8_713_303


async def lock_address(conn, address: str) -> None:
    """Held to the end of the transaction by whoever files or destroys this content, so a
    disposal cannot delete bytes a filing has just relied on."""
    await conn.execute(sa.text("SELECT pg_advisory_xact_lock(hashtextextended(:a, :k))"),
                       {"a": address, "k": _ADDRESS_LOCK})


async def destroy_unshared(engine, blobs: BlobStore, vault: OriginalVault, *, sha256: str | None,
                           vault_sha256: str | None) -> bool:
    """Destroy a working copy and an original unless a live version still needs them.

    Called after the record of the disposal has committed, in its own transaction: the
    count and the deletion happen under the address lock. Returns whether anything went.
    """
    gone = False
    async with engine.begin() as conn:
        for column, address, store in (("vault_sha256", vault_sha256, vault), ("sha256", sha256, blobs)):
            if not address:
                continue
            await lock_address(conn, address)
            needed = (await conn.execute(sa.text(
                f"SELECT count(*) FROM document_version WHERE {column} = :h AND lifecycle_state <> 'disposed'"),
                {"h": address})).scalar_one()
            if not needed:
                gone = store.delete(address) or gone
    return gone
