# 0044 — Bundled fonts: Inter and Fraunces

**Status:** accepted · 2026-12-17 (builder: "Yes, bundle fonts")

## Context

The builder asked for a premium interface after studying four reference sites. System
fonts alone (Segoe UI, Georgia) could not carry the editorial type that design needs,
and a font CDN is an external call on every page (invariant 11).

## Decision

- `@fontsource-variable/inter` (text) and `@fontsource-variable/fraunces` (headlines,
  with its italic), version 5.3.2, both **SIL Open Font Licence 1.1**. Imported in
  `web/app/layout.tsx`; Next.js bundles the files and Ordin serves them itself.
- Purpose: legibility in long reading (Inter) and an authoritative, warm display face
  (Fraunces). RAM cost on the server: none; each browser downloads only the subsets a
  page uses, then caches them.
- Alternative considered: system fonts only, which is still the fallback in every stack.
- Production replacement: none needed. A department that standardises on its own
  typeface changes the two imports and `tailwind.config.ts`.

## Consequences

The web image grows by the font files (a few MB across all subsets). The offline
deployment is unaffected.
