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

FROM python:3.11-slim AS base

# Non-root. The worker is the process that parses attacker-supplied documents through
# memory-unsafe C parsers (threat DOC-10); running it as root with a writable mount is
# how a parser bug becomes a host compromise.
RUN useradd --create-home --uid 10001 ordin

WORKDIR /app

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1

COPY pyproject.toml ./
RUN pip install --upgrade pip && pip install .

# Application source. Add a directory here the moment the application imports it.
COPY api/ ./api/
COPY worker/ ./worker/
COPY domain/ ./domain/
COPY infra/ ./infra/
COPY sentinel/ ./sentinel/
COPY policies/ ./policies/
COPY alembic/ ./alembic/
COPY alembic.ini seed.py admin.py ./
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
RUN mkdir -p /app/var/blobs && chown -R ordin:ordin /app

USER ordin

CMD ["python", "-m", "uvicorn", "api.main:app", "--host", "0.0.0.0", "--port", "8000"]


# --- worker -------------------------------------------------------------------
# Adds OCR. hin+eng per CLAUDE.md; the language packs are ~15 MB each, well inside
# the "no multi-gigabyte download" limit.
#
# The api target deliberately does NOT get Tesseract. OCR runs in the worker, and an
# api that could run it would invite someone to call it synchronously on a request.
FROM base AS worker

USER root
RUN apt-get update \
    && apt-get install --no-install-recommends -y \
        tesseract-ocr tesseract-ocr-eng tesseract-ocr-hin \
    && rm -rf /var/lib/apt/lists/*
USER ordin

# Fails the build rather than the demo if a language pack is missing.
RUN tesseract --list-langs | grep -q '^hin$' && tesseract --list-langs | grep -q '^eng$'

CMD ["python", "-m", "worker.main"]
