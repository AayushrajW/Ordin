# Images for the api and worker services.
#
# One file, two targets. They shared an image until slice 5a, when the worker gained
# Tesseract and the api did not - the split ADR 0009 anticipated. A build target keeps
# the shared layers shared while letting the worker carry ~50 MB of OCR that the api
# has no use for.
#
# **Every source directory the application imports must be listed below.** That sounds
# obvious and it is exactly what broke: this file was written at slice 1b, when only
# api/ and worker/ existed, and kept working right up until slice 3a introduced
# domain/. The container then failed at import with "No module named 'domain'" while
# the dev loop - which runs from the source tree, not the image - stayed green for
# four slices. `tasks.py verify-compose` is the only thing that looks at this, which
# is why ADR 0006 schedules it rather than leaving it to chance.
#
# Base is pinned to 3.11 to match the native dev interpreter (ADR 0007). Pinning by
# digest rather than tag is recorded as accepted risk AR-10.

# Pinned by digest (SECURITY-CHECKLIST item 3): a tag can be moved to other bytes; a digest
# cannot. To update: `docker buildx imagetools inspect <image:tag>`, then rebuild and run the suite.
FROM python:3.11-slim@sha256:460ebf263e489b10d56154d7e3f4380623a3dbbb28c1c71d49a0a9766864801d AS base

# Non-root. The worker is the process that parses attacker-supplied documents through
# memory-unsafe C parsers (threat DOC-10); running it as root with a writable mount is
# how a parser bug becomes a host compromise.
RUN useradd --create-home --uid 10001 ordin

WORKDIR /app

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1

# Exact versions, each checked against its SHA-256 (scripts/lock_dependencies.py). Installing
# from pyproject.toml's ranges shipped 20 packages the tests had never run on.
COPY requirements.lock ./
RUN pip install --no-deps --only-binary :all: --require-hashes -r requirements.lock

# Application source. Add a directory here the moment the application imports it.
COPY api/ ./api/
COPY worker/ ./worker/
COPY domain/ ./domain/
COPY infra/ ./infra/
COPY sentinel/ ./sentinel/
COPY policies/ ./policies/
COPY alembic/ ./alembic/
COPY alembic.ini seed.py admin.py ./
# The OCR fine-tuning tool (ADR 0046), run by the optional `trainer` service.
COPY scripts/ocr_train.py ./scripts/
# The organization structure and the first-administrator bootstrap run inside the api at
# start (docker-compose.yml). A deployment publishes no database port, so nothing on the
# host can reach the database to do either - this was found by deploying the overlay.
# Edit config/structure.yaml before building to describe your own stations and posts.
COPY config/ ./config/

# **The specimen corpus is generated here, not copied.** Sentinel's redaction,
# verification and audit scenarios upload documents from `fixtures/corpus/`, which is
# gitignored because `tasks.py fixtures` regenerates it. The image never had it, so six
# live scenarios raised FileNotFoundError in the containers and the Sentinel page
# reported six claims "not holding" that had never been tested. Generation is seeded
# and offline (PyMuPDF and the bundled OFL font), so every build yields the same bytes.
COPY fixtures/generate.py fixtures/scale.py ./fixtures/
COPY fixtures/fonts/ ./fixtures/fonts/
RUN python -m fixtures.scale \
    && test -f fixtures/corpus/complaint-0001.pdf \
    && test -f fixtures/corpus/complaint-0001.json \
    && test -f fixtures/corpus/statement-0011.pdf

# The blob root is `var/blobs` under the project root (api/config.py), and a named
# volume mounted there takes the ownership of the directory it lands on. This made
# `/app/data/blobs`, which nothing reads, so a fresh volume was root-owned and the
# non-root process could not write a single upload into it.
# ocr-training: the fine-tuning set's volume (ADR 0046) mounts here, so it must exist and
# belong to `ordin`, or a fresh named volume is root-owned and unwritable.
RUN mkdir -p /app/var/blobs /app/var/ocr-training && chown -R ordin:ordin /app

USER ordin

CMD ["python", "-m", "uvicorn", "api.main:app", "--host", "0.0.0.0", "--port", "8000"]


# --- worker -------------------------------------------------------------------
# Adds OCR: eng+hin+mar (CLAUDE.md, ADR 0045). The language packs are ~15 MB each. The
# same package also ships Tesseract's training tools (lstmtraining, lstmeval,
# combine_tessdata), which the optional fine-tuning uses (ADR 0046); nothing extra.
#
# The api target deliberately does NOT get Tesseract. OCR runs in the worker, and an
# api that could run it would invite someone to call it synchronously on a request.
FROM base AS worker

USER root
RUN apt-get update \
    && apt-get install --no-install-recommends -y \
        tesseract-ocr tesseract-ocr-eng tesseract-ocr-hin tesseract-ocr-mar \
    && rm -rf /var/lib/apt/lists/*
USER ordin

# Fails the build rather than the demo if a language pack is missing.
RUN tesseract --list-langs | grep -q '^hin$' && tesseract --list-langs | grep -q '^eng$' \
    && tesseract --list-langs | grep -q '^mar$' && command -v lstmtraining

CMD ["python", "-m", "worker.main"]

# --- trainer ------------------------------------------------------------------
# Fine-tuning OCR (ADR 0046), run only on demand by the `trainer` compose profile.
# Tesseract fine-tunes only from float ("best") models; the packaged ones are integer
# ("fast"). So the trainer alone carries the official tessdata_best models, release
# 4.1.0, Apache-2.0, pinned by SHA-256 (downloads approved by the builder 2026-12-18).
# A changed file fails the build.
FROM worker AS trainer

USER root
COPY scripts/fetch_tessdata_best.py /tmp/fetch_tessdata_best.py
RUN python /tmp/fetch_tessdata_best.py /opt/tessdata_best && rm /tmp/fetch_tessdata_best.py
USER ordin
ENV ORDIN_TESSDATA_BEST=/opt/tessdata_best

ENTRYPOINT ["python", "-m", "scripts.ocr_train"]
