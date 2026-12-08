# 0032 — The interface makes no statutory, compliance or integration claim

**Status:** accepted · 2026-12-07

## Context

A sweep of the web app found roughly sixty places where the interface asserted
something the build does not do. The masthead on every page read "CCTNS INTEGRATED
EVIDENCE VAULT · BSA § 63 COMPLIANT". The sign-in page carried "Government of India ·
Ministry of Home Affairs" over "Direct interoperability with CCTNS & ICJS" and
"admissible in high courts". A settings panel reported a paired CDAC/NIC hardware
token, an "Ordin Master HSM Key", quantum resistance and periodic synchronisation with
SCRB master nodes. One page rendered a government form under `Section 63(4)(c)`, naming
a real police station and a real court. A strip reading "Official Record Under BSA § 63"
was burned into the raster of every page rendered through `/versions/{id}/page.png` —
the one of these that cannot be separated from the document it marks.

Alongside them were fabricated figures presented in the same style as real ones: a
hardcoded `100%` "Cryptographic Integrity" on a page that calls no integrity endpoint,
a completeness fallback of the string `"75%"`, "6 days to filing", and a redacted-copy
count that reported `1` when the true value was zero.

The section numbers were guessed, and demonstrably: `doc_fir` read "BNS § 154" in
English beside "धारा 154 बी.एन.एस.एस." in Hindi — two different statutes for one label,
citing the penal code for a procedural provision using the superseded CrPC number.
Every integration claim was also false by construction: no code in this build calls
an external system, and invariant 11 forbids it on the demo path. (Nothing *enforces*
that at the network layer — the compose services sit on the default bridge — so the
accurate statement is "makes no external call", not "runs with networking disabled".)

## Decision

UI copy, generated PDF content and fixture text state only what the code does.

1. **No compliance, certification or admissibility claim.** Admissibility is a finding a
   court makes; no system labels its own output admissible. Where a standard is
   relevant, "aligned to" — never "certified" or "compliant".
2. **No integration claim.** Named government systems (CCTNS, ICJS, SCRB, NIC, CDAC)
   appear nowhere as something this build talks to.
3. **No statute as masthead or authority**, and no government body named as the
   operator of a student prototype.
4. **Document class names carry no section numbers.** "First Information Report" and
   "Charge Sheet" are what officers call these and need no citation. CLAUDE.md requires
   a statutory reference to cite a source and never to be guessed; with no legal
   reviewer, naming the document and stopping is the honest option. Replacing a guess
   with another guess is not a fix.
5. **Every figure comes from data on the page.** An unknown renders as `—`, not as a
   plausible number.
6. **A stand-in is named in the copy, with its maturity**, as it already is in code:
   the settings panel reports `SimulatedESignProvider` (maturity mvp) and
   `EnvironmentMasterKey`, each with its declared `production_adapter`.

The "BSA § 63 Certificate" page became an unlabelled **Evidence Integrity Record** —
the same real per-version `/versions/{id}/integrity` verdicts, with no masthead, court,
form number or section — and its route moved from `/certificate` to `/integrity`.

## Consequences

The screens are plainer, and a judge reading them learns what is actually built: that
verification returns one of five states, that access is re-decided per request by a
named policy, that the signer is an HMAC. The honest version is the more persuasive one;
the fabricated lines were discrediting the controls that are real.

`tests/test_honest_copy.py` enforces it: a denylist over every rendered string in
`web/app` and the copy `api/documents.py` burns into page rasters, one test per file.
A second pass on 2026-12-08 found survivors the first list could not see — a bare
"§ 63" tick on every exhibit row, "DSC", "Confirm & eSign", Hindi-only "विधिक",
"अनुपालन" and "समय-सीमा", and "lawfully disposed" as a verdict label — so the list
gained patterns for a bare section sign, those abbreviations and the Hindi terms, and
now checks every occurrence on a line rather than the first. The watermark strip's
first replacement, "SPECIMEN - NOT A REAL RECORD", was itself unconditional over any
uploaded PDF; it now says what every render is: a watermarked display copy, not the
stored original.
Comments are exempt, because the ones recording what was removed have to quote it, and a
line is exempt where a negation precedes the term — the first run failed on "It makes no
claim about admissibility" and "not a Digital Signature Certificate", which are the two
most valuable sentences in the interface. Both exemptions have their own tests, as does
the masthead the list was written for.

The guard is dumb by design and its limit is worth stating: it catches recurrence of
these phrasings, not a new false claim phrased differently. "Approved by the Supreme
Court" would pass. The naming hook still covers class names only, so this class of
defect — recorded as **EVD-11** in `docs/THREAT-MODEL.md`, which EVD-07 anticipated
before it was found — is reduced rather than closed.

Document names no longer tell an officer which provision they are filing under. That is
the right trade for now: a wrong citation in a police tool is worse than no citation,
and the correct ones can be added once somebody with standing to confirm them has.
