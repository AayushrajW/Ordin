# Paused 2026-12-20, to continue Thursday 2026-12-24

Nothing here is live. `main` and the running system are at `82e517e`, migration 0031.

| Branch | Holds |
|---|---|
| `evidence-platform` | **Continue here.** Everything below, merged; types are clean |
| `e1-large-evidence` | E1 alone, with the six review fixes |
| `e3-law-library` | E2 and E3 alone, finished |

## State

- **E1, large uploads:** code finished. The database-free tests pass. The database tests have
  not been run to the end since the six fixes. Before the fixes, half the merged suite passed
  and the other half had reached 74% with no failure. A real 2 GB upload was never tried.
- **E2, E3** (people, case questions, evidence locations, labels, law library): finished,
  each with passing tests. Not yet seen in a browser.
- **Summaries:** part-way. `api/brief.py`, `domain/brief.py`, `CaseBrief.tsx` and tests
  exist, unverified. Left: `DocumentBrief.tsx`, ADR 0053, putting both on their pages, a review.
- **Hindi and Marathi:** part-way. Shared labels, dates and the checker
  (`scripts/untranslated.mjs`) are begun. The screens themselves are still to do (about 35);
  `tests/test_every_screen_is_translated.py` fails until they are.

## Next, in order

1. One full suite on this branch, then Sentinel. Skip separate runs for E1.
2. Finish the summaries, then the translation, one group of screens at a time.
3. Browser check in three languages on a copy of the data; back up; `python tasks.py start`.

Helpers are in `var/handover-2026-12-20/` (not in git): the settings wrapper for tests in a
worktree, the type-check config, live package versions, and the two job scripts. The scripts
name a temporary folder that may be gone: make a new worktree of this branch and change the path.
An uploader somebody else wrote on 2026-12-19 is in `var/replaced-upload-2026-12-19/`.
