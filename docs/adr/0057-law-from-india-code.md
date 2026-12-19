# 0057 - Other central Acts and Maharashtra's own, from India Code

**Status:** accepted · 2026-12-20

## Context

The library held the three criminal laws of 2023. Police in Mumbai also work under special
Acts (information technology, narcotics, arms, children, atrocities, motor vehicles) and
under Maharashtra's own. Commercial law books belong to their publishers; Acts do not need them.

## Decision

- **One source: India Code**, the Legislative Department's site, read through its public data
  service. 19 central and 10 Maharashtra Acts, section by section, with its amendment notes.
- **Imported by hand, committed, never fetched at run time** (`scripts/law_import_indiacode.py`).
  It refuses a repealed Act, a missing section, a repeated number or a short answer.
- **Two official copies are compared.** Each section's words are looked for in the Act's PDF.
  Where they are not all there, the section is marked `pdf_match: false` and the screen says
  so and links the PDF. Ordin does not choose between two official texts.
- **BNS, BNSS and BSA stay on the Gazette's text.** India Code's web text of them has copying
  faults: BNSS 58 holds another section's words, and BNS 72 and BNSS 215 lack clauses.
- **Section numbers are text** (66C, 68-I, 22J-1), and each Act states its source, its date
  and whether amendments are in it.

## Consequences

- The comparison covers words, not figures: a PDF's footnote marks are figures too.
- India Code may be behind. "As India Code had it on this day" is all that is claimed.
- Not here because India Code has no section text for them: the ragging Act of 1999 and the
  depositors' Act of 1999 (PDF only); the dangerous activities Act of 1981 was not found there.
- Rules, notifications and schedules are not imported. The narcotics quantities are in a
  notification, so the library does not answer "is this a commercial quantity".
- References read in documents are still only to BNS, BNSS and BSA.
