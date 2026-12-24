# 0059 - The electronic-record certificate, drafted on a screen

**Status:** accepted · 2026-12-24 (phase E5 of `docs/PLAN-EVIDENCE-PLATFORM.md`)

## Context

`domain/certificate.py` drafted Part A of the certificate in the Schedule to the evidence Act
(form text from `config/law/bsa.json`, the Gazette's), but nothing could reach it.

## Decision

- `GET /versions/{id}/certificate` returns the draft, and `/certificate/{id}` shows it, printable,
  linked beside "Download original".
- **The same gate as the original itself:** readers of originals, the level rules applied, asked
  again after the check. The draft is of the file exactly as it arrived.
- **The original is re-read in full first;** nothing is drafted unless it verifies now. Not held,
  not anchored, altered or disposed: refused, and the screen says why without the API's words.
- Only the hash value and the SHA-256 tick are filled. Every statement about the device, its
  control and its working stays blank for the signer. Part B is never drafted.
- Each draft is an audit row, `certificate_drafted`. Nothing is stored or signed.

## Consequences

One version per draft. A draft covering several records exists in the domain but not on a
screen. Who may sign Part B is a question the Supreme Court left open (*Pune Bar Association*,
22 May 2026), so the screen says nothing about it.
