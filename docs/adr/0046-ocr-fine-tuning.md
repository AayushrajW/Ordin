# 0046 — Fine-tuning OCR on what officers have confirmed

**Status:** accepted · 2026-12-18 (builder chose OCR options B and C: "plan b and plan c")

## Context

Tesseract's published Marathi and Hindi models were trained on printed web text, not on
police forms, stamps or carbon copies. The builder asked for OCR to be "trained" for
Marathi. Training from scratch needs hundreds of hand-checked pages, which do not exist
yet. Fine-tuning the published model on a department's own pages is the practical path,
once there are checked pages to learn from.

## Decision

- **Ground truth is only what a named person confirmed.** A `verified` field has a span
  into the OCR text and therefore word boxes (`ocr_word`). Its true text is the verified
  value, which is the human correction where the officer fixed a misreading.
  - Cropping those boxes from the page raster gives `line.png` + `line.gt.txt`.
  - Draft fields never become training data (invariant 9).
- **Eligibility is decided inside the selection query** (invariant 1):
  - document level L0 or L1 only;
  - case `access_class` normal, never sealed;
  - document not disposed.
  - L2 and L3, where identities live, are never selected.
- **Who:** capability `ocr.training_build` (`policies/capabilities.v8.yaml`), granted to
  no post, so a department must choose to.
  - The set lives in `var/ocr-training/`, outside the blob store, and no route returns
    its contents.
  - Building it and purging it each write an audit row, with counts only.
- **Engine:** Tesseract's own training tools (`lstmtraining`, `lstmeval`,
  `combine_tessdata`), which the worker image already ships with Tesseract 5.5. There
  is no tesstrain and no new dependency.
  - `tasks.py ocr-train`, `ocr-eval`, `ocr-install` and `ocr-status` run on demand in an
    optional `trainer` service (compose profile, worker image, no network), so the running
    stack stays four containers.
  - A fine-tuned model is installed only by an explicit command, and only if its
    character error rate beats the stock model's on held-out lines.

## Consequences

- A fine-tuned model can memorise some of its training text, so the model file is
  treated as being at the level of its data. This is accepted risk AR-20 in the threat
  model.
- Maturity is `mvp`. Until real verified pages exist the pipeline can only be shown on
  the synthetic corpus, and no accuracy gain is claimed.

## Found when it first ran (2026-12-18)

- **Packaged models cannot be fine-tuned.** Debian's `tesseract-ocr-*` and the Windows
  installer ship integer ("fast") models, and `lstmtraining` refuses them. The trainer
  image therefore carries the official float ("best") `mar` and `hin` models, release
  4.1.0, pinned by SHA-256 (`scripts/fetch_tessdata_best.py`; downloads approved by the
  builder). The result is converted back to an integer model, so it is compared like for
  like with the model the worker reads with.
- **`lstmeval` loops on lines its model cannot encode.** Given English lines to evaluate a
  Marathi model, it wrote 5 GB of the same error. Unbounded and outside any cap, that took
  Docker Desktop's VM down. Lines are now filtered against the model's own unicharset, and
  tool output is never held whole: the last lines are kept, and a flood or overrun is
  stopped (`scripts/ocr_train._run`).
- **Bounded.** The trainer runs with 3 GB and 2 cores, and `--max_image_MB 512` keeps
  lstmtraining's image cache under that. The WSL VM it runs in is 10 GB / 6 cores
  (`~/.wslconfig`).
- **Proven on synthetic lines only.** 90 Devanagari specimen lines: stock CER 2.6% and
  fine-tuned 0.0% on 9 held out. A one-font synthetic set is learned perfectly, so this
  proves the pipeline runs and nothing about accuracy. That model was not installed, and
  the set was emptied afterwards.
