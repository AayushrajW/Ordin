# 0056 - Exploring and switching posts belong to named accounts

**Status:** accepted · 2026-12-20 · amends 0037, 0043, 0055

## Context

With ORDIN_ADMIN_EXPLORE on, every administrative post explored every case and could step into
other posts. An account made an administrator from the Administration screen received both.

## Decision

- `app_user.may_explore` (migration 0036). Explore mode now needs the setting, an administrative
  post **and** this flag. The administrators present at the migration keep it.
- A trigger refuses the application's role when it tries to give the flag. `admin.py` gives it,
  by the owner's role, to the first administrator of an installation and to nobody after.
- The people of `showcase.py` now work at Bandra and Khar in the real Mumbai structure, and no
  screen calls anything a demonstration. Every page still carries the specimen notice.

## Consequences

Giving it to a second administrator is a deliberate act in the database. An officer later
posted at Bandra, or above it, sees the showcase cases beside their own.
