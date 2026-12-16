# Slice 14 — Postings, roles and document classification

Requested by the builder on 2026-12-14 (role and clearance specification). **Decided 2026-12-14:** adopt the supervisory rules (amend CLAUDE.md); cite the
statutory sources marked *unverified*; build P1-P3 first, then show the builder.
**P1-P3 built** (ADR 0037; `tests/test_postings.py` is the acceptance test), plus the
administrator's explore mode for development. 
**P4-P5 built** too (ADR 0038; `tests/test_identity_and_diary.py`), with roles assignable
on screen and the supervisor alert for break-glass brought forward from P8.
Limits to carry forward: a grantee can receive a
*redacted copy* of an L2 document, never its original; the IT Act rank rule (P8) is not
enforced yet although the tag is recorded. Touches
authorization everywhere, so it is planned first and built in phases, each with its tests
and Sentinel scenarios, each leaving the system working.

## Decisions required

1. **CLAUDE.md conflict.** CLAUDE.md: "Case designation is decisive. Seniority does not
   imply access to a case you are not assigned to." The specification gives the SHO every
   case in the station and SDPO/ACP, SP/DCP read across their jurisdiction. If accepted,
   it becomes an explicit, logged policy rule tied to the *posting* (not rank in general),
   and CLAUDE.md is amended to say so.
2. **Statutory sources** (CLAUDE.md: never guess; cite in a comment). Proposed, to confirm:
   IT Act 2000 s.78 (Inspector rank); BNSS 2023 s.192 / CrPC s.172 (case diary);
   BNS 2023 s.72, POCSO Act 2012 s.23, JJ Act 2015 s.74 (identity disclosure); informant
   privilege - source unknown; FIRs online - Youth Bar Association of India v. Union of
   India (2016).

## Phases

| Phase | What | Key acceptance tests |
|---|---|---|
| P1 Posting capabilities | `post.kind` (writer, io, sho, malkhana, sdpo, sp, dig, fsl, prosecutor, court, unit_admin, auditor, records_officer) and `post.rank`; a versioned capability policy per kind; designations attach to the **post**, so a transfer moves access with the posting | a transferred officer loses the old station's cases and the new holder of the post gains them |
| P2 Supervisory scope (if decision 1 = yes) | SHO: all cases in the station, assigns IOs. SDPO/SP: read across their jurisdiction. DIG+: aggregate counts only, no case or document route | DIG sees counts but every case and document answers 404; SHO assigns an IO from the screen |
| P3 Document classification | `document.level` L0-L3, set at upload, raised only with a logged reason; who may see each level is policy | an L2 case diary never reaches a Writer or a grantee |
| P4 L3 protected identity | identity fields on L3 documents and every L3 case (POCSO, sexual offence, juvenile, informant) masked by default everywhere - screen, text, search, export; "Unmask" requires a written reason, logs it and alerts the supervisor | a search for a masked name finds nothing; every unmask is an audit row with its reason |
| P5 Case diary and locks | case-diary entries (Writer/IO write); SHO approves a lock; a locked entry can only be superseded by a new version, never edited | a Writer cannot change a locked entry; the old text survives the new version |
| P6 Malkhana custody register | physical items, seals, movements (in, out to FSL, out to court, returned); Malkhana in-charge writes custody entries and reads no case content | the in-charge sees item and movement metadata only — **done 2026-12-16**, `tests/test_custody.py`, Sentinel CUST-01, ADR 0040 |
| P7 External routes | FSL examiner sees only items dispatched to them; PP access opens automatically when the case reaches *chargesheet filed*; Court gets a read-only shared bundle | FSL cannot see an item not dispatched to them; PP has nothing before the chargesheet stage — **done 2026-12-16**, `tests/test_external_routes.py`, Sentinel PROS-01/LAB-01/COURT-01, ADR 0041 |
| P8 Deletion, break-glass, auditor, offence rules | disposal only by the administrator or a granted records-officer post; break-glass alerts the supervisor (in-app, and e-mail when configured); Auditor reads access logs, never documents; IT Act cases refuse an IO below Inspector | an IO cannot dispose; an IT Act case cannot be assigned to a Sub-Inspector — **done 2026-12-17**, `tests/test_offence_and_audit.py`, Sentinel ITACT-01/AUD-01/DISP-02, ADR 0042 |

Each phase: migration, policy file, tests first, UI, Sentinel scenarios, full suite green,
deployed and walked through on the production overlay.
