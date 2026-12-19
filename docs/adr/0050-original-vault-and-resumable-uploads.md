# 0050 — The original vault, resumable uploads, and what is not read

**Status:** accepted · 2026-12-19 (phase E1 of `docs/PLAN-EVIDENCE-PLATFORM.md`, approved)

## Context

Ordin stored only the sanitised copy; the file as it arrived was hashed and thrown away.
Uploads stopped at 25 MB, held whole in memory, so video and large scans could not be filed.

## Decision

- **Every filing keeps its original, bit for bit**, in a vault under the blob root: 8 MiB
  chunks, each sealed with the existing envelope, and a manifest (chunk digests, size,
  whole-file SHA-256). No new cryptography. The address is the whole file's digest.
- **Uploads come in chunks and resume.** A session belongs to the person who began it;
  every call is authorized again; it ends after 24 hours and the worker removes its chunks.
  The file's name is cleared when the session ends.
- **The original has its own anchor**, `action = 'anchor_original'`: still exactly the seven
  fields of invariant 4. A version verifies only if the working copy *and* the original do.
- **A PDF over 25 MB is sanitised by the worker**, file to file, in a process used once.
  Limit **50 MB**, measured on the worker image under its 512 MB, scanned A4 at 300 dpi with
  three languages: peak **389 MB at 50 MB, 490 MB at 100 MB** (too close). Above it, and for
  video, audio and large non-PDFs, the original is kept, anchored and downloadable, and the
  version says it was not read. If memory does run out, Tesseract or the sanitiser is killed
  first; a document that stops the worker five times is given up on.
- **Progress is committed page by page** on its own connection. Time left is this document's
  own measured pace, after three pages, or null.

## Consequences

- A version filed before this has no original and says so; it still verifies. Filing the same
  bytes again does not fill it in: that anchor would claim a date it does not have.
- **Originals are not sanitised or scanned for malware** (AR-12). They leave only as an
  attachment, to readers of originals, checked in full first and recorded as an export.
- While a large PDF is sanitised its plaintext is on the worker's own disk, outside the
  evidence volume and its backups. It is deleted after; a crash leaves it up to 30 minutes.
- Checking integrity re-reads the whole original: seconds for a 2 GB file.
- A version awaiting its working copy carries the original's digest as `sha256`; the worker
  replaces it once, before anything is signed or anchored.
- Disposal destroys the original too, under a lock filings share, unless a live version needs it.
  One interrupted after its record committed is finished by the worker, at start and every ten
  minutes; the same for an upload that ended after its file was kept.
- The working copy is committed before it is read, so no copy is ever on disk unrecorded. A
  document that then stops the worker five times while being *read* is marked failed, like a
  small one, and is signed and anchored only once someone tries it again and it succeeds.
- Bytes that cannot be read just now are UNAVAILABLE, never MISMATCH; and a check that does not
  verify reads the record again, so a disposal that overtook it is reported as a disposal.
- The laboratory's report route still takes 25 MB.
