# 0058 - A sample installation anybody can load

**Status:** accepted · 2026-12-21

## Context

A clone of the repository started empty. The builder wants others to open it with the people,
cases and documents of their own machine, and offered the `.env` with it. That file holds the
administrator's sign-in, the database passwords and the master key.

## Decision

- **`sample/`** is a copy of the development installation, whose people and cases are invented.
  `sample.py build` removes every address, password hash, passkey, recovery code and signed
  checkpoint before it is written.
- **No key is published.** The documents are stored in it unencrypted and sealed under the
  loading machine's own master key. Each machine keeps the `.env` that `setup` made for it.
- **`python tasks.py sample` fills an empty Ordin only.** One that holds a case or a document,
  or is in production, is refused and left as it was.

## Consequences

- Signatures made on the first machine read "cannot be checked here", as after a key rotation.
- `build` must never be pointed at a backup that holds a real record. Nothing can check that.
