# Plan — interface redesign, and removing the hackathon framing

Requested by the builder on 2026-12-17: "make over the whole design of the project; also
remove anything about SIH." Decisions:

- **Look: calm institutional.** Light, clean and official: white and soft-grey surfaces,
  deep navy, one accent colour, generous spacing, large readable type, clear tables.
- **Navigation: both.** A navy top bar carries what is needed everywhere: the brand,
  search, alerts, language and the account. A light left sidebar carries the sections,
  and collapses to a menu on phones.
- **SIH: drop everything that came from it.** This covers every mention of SIH, Smart
  India Hackathon, the problem statement, the team name, "judges" and "the demo for
  judges", and the hackathon-born hard limits in CLAUDE.md. The product rules that stand
  on their own stay:
  - the security and reliability invariants;
  - the honesty rules;
  - the decided stack;
  - the synthetic-data marking, which is about specimen data, not the hackathon.

## Part A — the hackathon framing (code comments, docs, config)

1. CLAUDE.md:
   - Rewrite the header as a product description.
   - Delete "Cost and hardware constraints — hard limits".
   - Reword invariant 11 and the AGPL note without hackathon wording, keeping their
     substance.
2. README, BOOTSTRAP, docs/PLAN*, STATUS, DEPLOYMENT, THREAT-MODEL, ADRs and module
   briefs. ADRs are records, so only the hackathon framing in them is reworded; the
   decisions stay.
3. Code comments and copy in Python, tests, sentinel, tasks.py and pyproject.toml. Every
   "judge" means a hackathon judge unless it is about a court.

## Part B — the redesign

1. **Design tokens** (`web/tailwind.config.ts`):
   - a navy primary;
   - one accent (`accent`, replacing `brass` everywhere);
   - cool neutrals;
   - status colours kept for meaning only;
   - one sans type family for headings and text (no serif);
   - a slightly larger base size;
   - quieter shadows.
2. **Component classes** (`web/app/globals.css`): surface, panel, table, button, chip,
   field, page header and tabs restyled once. The pages inherit them.
3. **Shell** (`web/app/components/Shell.tsx`):
   - a navy top bar with brand, search, alerts, language and account;
   - a light sidebar with section groups;
   - the page header restyled;
   - the specimen banner and the view-as banner keep their meaning;
   - the phone layout is a menu button that opens the sidebar.
4. **Pages.** Every page is checked against the new system and one-off styles are brought
   into line, without moving behaviour: dark panels inside light pages, serif titles,
   hard-coded colours, inconsistent spacing.
5. **Check.**
   - typecheck and the honest-copy test;
   - every page screenshotted in the browser on desktop and phone, for each kind of post
     (officer, SHO, administrator, Malkhana, lab, court, auditor);
   - the full suite and Sentinel.

## Order and state

1. Part A runs first, in parallel with Part B's tokens. It touches no web file, except the
   few web comments the redesign rewrites anyway.
2. Part B steps 1–3, then step 4 page group by page group, then step 5.
3. Commit when everything is green. Then back up the live database and update the live app.

**State:** done 2026-12-17. Parts A and B complete; every page checked in the browser on desktop and phone, in English and Hindi, as each kind of post; full suite and Sentinel green.
