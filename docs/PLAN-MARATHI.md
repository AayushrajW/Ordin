# Marathi: interface, OCR, and a fine-tuning path

**State:** done 2026-12-18 (Parts 1-3 built; review findings fixed; fine-tune run on the synthetic specimens only)

## Context

Ordin runs in Mumbai first, and Marathi is the working language of Maharashtra police.
Today the interface offers English, Hindi or "bilingual" (English with Hindi beneath),
and OCR reads every page with `eng+hin`.

The builder's decisions (2026-12-18):
- **Interface: five choices.** English · हिंदी · मराठी · English + हिंदी · English + मराठी,
  chosen per person in Settings.
- **OCR (option B):** read every page with English, Hindi and Marathi together. There is
  no language choice at upload.
- **OCR (option C):** also build a fine-tuning pipeline, so the Marathi model can be
  trained on the department's own pages once checked samples exist.

The premium redesign is finished and checked in the browser. It is committed first, on
its own, once the running suite and Sentinel are green.

## Part 1: OCR reads Marathi

- `docker/python.Dockerfile`:
  - Add `tesseract-ocr-mar`. This is the official Tesseract model, from the same source
    as `hin`. Licence Apache 2.0, about 15 MB on disk, and it costs RAM only while a page
    is being read.
  - Extend the build-time check that the language packs are present.
  - Alternative considered: no other engine. The stack is decided.
- `infra/textsource.TesseractOcr`: the default becomes `eng+hin+mar`, English first.
  This keeps ADR 0033: the primary model must read Latin digits.
- Measure before deciding: the time per page, and whether English and Hindi accuracy
  holds, on the existing specimens.
  - If adding `mar` makes the Hindi specimen worse, record that in ADR 0045 with the
    numbers, then come back to you. Don't decide it quietly.
- Marathi specimen corpus in `fixtures/generate.py`, using the vendored Noto Sans
  Devanagari, which includes ळ:
  - `complaint-00xx-mr` and `witness-00xx-mr`;
  - fictional names and station codes;
  - `SPECIMEN — NOT A REAL RECORD` on every page;
  - generated as files with known ground truth, like the Hindi pair.
- Field extraction (`domain/extraction.py`) learns the Marathi labels on police forms,
  such as गु.र.नं. (crime register number), दिनांक and तक्रारदार.
  - Devanagari digits ०–९ are turned into Latin digits before references and dates are
    matched.
  - These are words for document labels, not statute, so no section numbers are
    involved.
  - Every new label is pinned by a test against the Marathi specimen.
- Tests:
  - `tests/test_ocr_language_order.py` gains a Marathi specimen case, and the English
    specimen is still read exactly.
  - Extraction tests for the Marathi labels.
  - Reprocessing a page stays idempotent.

## Part 2: The interface in five choices

- `web/app/lib/i18n.ts`:
  - `Language = "en" | "hi" | "mr" | "en-hi" | "en-mr"`.
  - The stored cookie value `bilingual` is still read, as `en-hi`, so nobody's setting
    breaks.
  - Small helpers:
    - `regional(lang)` returns `"hi" | "mr" | null`;
    - `primary(lang)` gives the language shown first;
    - `pick({en, hi, mr}, lang)` picks the text. When Marathi text is missing it falls
      back to Hindi and then English, and a test catches every missing entry.
- Every Hindi string gets a Marathi one. The pattern is the same everywhere:
  - `{ en, hi }` becomes `{ en, hi, mr }` in `DICTIONARY`, in the `<Bi>` component
    (`components/ui.tsx`) and in the inline `lang === "hi"` branches. There are about 190
    such sites.
  - Representative files: `Shell.tsx`, `DashboardView.tsx`, `cases/[caseId]/page.tsx`,
    `alerts/page.tsx`, `welcome/page.tsx`, `login/page.tsx`, `lib/actions.ts`.
  - The work is mechanical, so it is split across agents by file group, the same way as
    the redesign.
- Settings (`app/settings/page.tsx`, `actions/settings/route.ts`) offers the five choices.
  The route accepts only those five values; anything else falls back to English.
- `<html lang>` follows the choice, so screen readers and fonts pick the right language.
- The voice assistant speaks Marathi with an `mr-IN` voice where the device has one, and
  otherwise says plainly that no Marathi voice is installed. It never reads English text
  in a Marathi voice.
- **Honesty:** the Marathi wording is my translation, written in plain police usage.
  `docs/I18N-REVIEW.md` lists every Marathi term for review by a Marathi-speaking
  officer. Nowhere does it claim the terms are official or approved.
- Tests:
  - an i18n completeness test: every key and every `<Bi>` has `mr`;
  - the settings route refuses unknown languages;
  - `test_honest_copy` runs over the Marathi strings too.

## Part 3: The fine-tuning pipeline (plan mode, because it handles document text)

**Training data comes only from what officers have already confirmed.** A field marked
`verified` by a human has its exact text and, through `source_span`, its OCR word
boxes. Those are already stored (`infra/textsource.Word`, used by
`infra/redaction_service`). Cropping those boxes from the page raster gives the
image-plus-true-text pairs that Tesseract training needs. Draft fields and AI output
never become training data (invariant 9).

Safeguards:
- **What may be used:** documents at levels L0 and L1 only, never sealed and never
  disposed. L2 and L3, where identities live, are excluded inside the selection query
  (invariant 1).
- **Who decides:** a new capability, `ocr.training_build`, declared in a new
  `capabilities.v8.yaml`. Version v8 grants it to no post, so nothing is used until a
  department chooses to.
- **Where the data lives:** a separate store (`var/ocr-training/`, outside the blob
  store) that nothing downloads. There is no API route that returns crops.
- **Audit:** building the set writes an audit row with the counts and the policy ID,
  never the text (invariant 12).
- **Deleting the set:** it can be wiped with one command, which is audited.
- **Risk:** a trained model can memorise some of its training text. This is recorded as
  an accepted risk in the threat model, and the model file is treated as being at the
  level of the data it was trained on.

Mechanics:
- `worker` gains an idempotent stage `ocr_training_extract`. Its key is the document
  version plus the field, and it writes `line.png` + `line.gt.txt` pairs.
- `tasks.py ocr-train --lang mar` fine-tunes the official `mar` model on those pairs,
  using tesstrain, the official training Makefile.
  - tesstrain: Apache 2.0. It needs Tesseract's training tools (`lstmtraining`). I'll
    check whether Debian's package ships them; if not, they are built from source in a
    separate image.
  - It runs in an optional `trainer` compose profile, off by default, so the four
    running containers stay four.
  - Its RAM cost is during training only, about 1–2 GB; nothing runs while it is off.
  - This is a dependency, so it is stated here for your approval.
- **Evaluation before use.** `tasks.py ocr-eval` reports the character error rate of the
  stock model and of the fine-tuned one, on a held-out split and on the specimens.
  - A fine-tuned model is installed only by an explicit command, and only if it beats
    the stock model.
  - Every stage records which model version read a page (`provider`/`model` already
    exist), so a re-read can be traced to it.
- Honest status:
  - The pipeline declares `maturity: mvp`.
  - Until real verified pages exist, the only thing it can be shown on is the synthetic
    corpus. It will say exactly that, and no accuracy gains will be claimed.

## Files

- New:
  - `docs/adr/0045-marathi.md`
  - `docs/adr/0046-ocr-fine-tuning.md`
  - `docs/I18N-REVIEW.md`
  - `policies/capabilities.v8.yaml`
  - `worker/ocr_training.py`
  - `docker/trainer.Dockerfile`
  - tests: `test_marathi_ocr.py`, `test_i18n_marathi.py`, `test_ocr_training.py`
  - a Sentinel scenario: no L2 or L3 text, and no draft field, ever reaches the
    training set
- Changed:
  - `docker/python.Dockerfile`, `infra/textsource.py`, `domain/extraction.py`
  - `fixtures/generate.py`, `tasks.py`, `docker-compose.yml` (the profile)
  - `web/app/lib/i18n.ts`, `components/ui.tsx`, Settings, and every page that has Hindi
  - `CLAUDE.md`: in the stack section, OCR becomes "eng+hin+mar"

## Verification

1. Tests are written first and seen failing, then made green. Then the full suite and
   Sentinel.
2. OCR:
   - rebuild the worker;
   - upload the Marathi specimens through the app;
   - check that the fields are proposed and that the time per page is within the
     measured budget.
3. Browser, on a copy of the live data:
   - each of the five language choices on the home, case, document, Malkhana and
     Settings pages, on desktop and phone;
   - text must not overflow, the `lang` attribute must be correct, and the Devanagari
     must render properly.
4. Fine-tuning, on the specimen corpus:
   - build the set as a post granted the capability, and see a non-granted post refused;
   - confirm that no L2 or L3 crop is in it;
   - train for a few iterations, and confirm `ocr-eval` reports both error rates.
5. An adversarial review workflow over the authz, data-handling and logging of Part 3.
   Every confirmed finding is fixed with a test.
6. Back up the live database, then `tasks.py start`, then commit and push.
