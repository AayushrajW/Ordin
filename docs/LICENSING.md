# What Ordin is made of, and on what terms

For the buyer's legal team, and for the decision in phase E8. Collected on 2026-12-19 from
each package's own metadata, direct and indirect. It is an engineer's inventory, **not
legal advice**: have counsel confirm it before a sale.

## Must be settled before Ordin is sold or hosted for a customer

| Component | Licence | Why it matters |
|---|---|---|
| **PyMuPDF 1.26.7** (reading, rebuilding, typesetting and redacting PDFs) | AGPL-3.0, or a commercial licence from Artifex | The AGPL reaches software offered over a network: Ordin's own source would have to be offered on the same terms. **Decided 2026-12-19: replace it** (pypdfium2, pikepdf, Pillow, a HarfBuzz shaper). Used in `api/bundles.py`, `api/documents.py`, `api/reviews.py`, `infra/intake.py`, `infra/redact.py`, `infra/textsource.py`, `infra/ocr_training.py`, `scripts/ocr_train.py` and Sentinel. |

## Allowed in a sold product, with conditions

| Component | Licence | What to do |
|---|---|---|
| **pi-heif 1.4.0** (iPhone HEIC photos) | BSD-3-Clause, but it bundles libheif and libde265 under the LGPL-3.0 | Ship their licence texts, and keep them replaceable (they are separate library files, which is). HEIC also uses HEVC video coding, which is patented in some countries: ask counsel, or drop HEIC and accept JPEG. |
| **sharp / libvips** (installed by Next.js as an optional image resizer) | Apache-2.0, with libvips under LGPL-3.0 | Ordin does not use Next.js image resizing. Leave it out of the web image, and the question goes away. |
| **certifi** (root certificates) | MPL-2.0 | Unmodified use is fine; changes to its own files would have to be published. |
| **caniuse-lite** (browser data, build time) | CC-BY-4.0 | Credit it in the notices. |
| **Inter, Fraunces, Noto Sans Devanagari** (fonts) | SIL OFL 1.1 | Ship the licence text. The fonts may not be sold by themselves. |

## Permissive: keep the copyright notices

- **Python (MIT, BSD, Apache-2.0, PSF or similar):** FastAPI, Starlette, Uvicorn, SQLAlchemy,
  Alembic, asyncpg, Pydantic, PyYAML, httpx, argon2-cffi, cryptography, pyOpenSSL, Pillow,
  webauthn, cbor2, and what they bring with them.
- **Web (MIT, ISC, BSD, Apache-2.0):** Next.js, React. Tailwind CSS, PostCSS, Autoprefixer and
  TypeScript are used to build and are not shipped.
- **OCR:** Tesseract 5 and its English, Hindi and Marathi models, and the tessdata_best models
  in the optional trainer: Apache-2.0.
- **Database:** PostgreSQL 16, under the PostgreSQL Licence.
- **Planned (phase E4):** IndicTrans2, MIT. Confirm the licence of the exact model files when
  they are pinned.

## The container images

The images are built on Debian (`python:3.11-slim`) and Alpine (`node:22-alpine`,
`postgres:16-alpine`). Like every Linux image they carry GPL and LGPL system tools. Those
are separate programs and do not affect Ordin's own licence, but whoever distributes the
images must be able to offer those tools' source, which the distributions publish.

## The law library

The text of the BNS, BNSS and BSA is the Gazette of India's (`config/law`, pinned by
SHA-256 in `scripts/law_import.py`). Counsel should confirm the terms for reproducing
Acts of Parliament in a commercial product.

## Still to do (phase E8)

- [ ] Replace PyMuPDF.
- [ ] Leave `sharp` out of the web image.
- [ ] Decide on HEIC.
- [ ] Generate a notices file with every licence text, as part of the build.
- [ ] Choose the licence Ordin itself is sold under. The repository has none today.
