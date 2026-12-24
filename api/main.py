"""FastAPI application factory.

Slice 1 deliberately creates no domain layer. There are no business rules yet, and
an empty `domain/` package invites someone to put a framework import in it. When
slice 2 adds entities they go in `domain/`, importing no framework, per CLAUDE.md.

This module is wiring only: configuration, logging, routing, health.
"""
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import create_async_engine

from pathlib import Path

from api.admin import router as admin_router
from api.ask import router as ask_router
from api.auth import router as auth_router
from api.cases import router as cases_router
from api.config import Settings
from api.documents import router as documents_router
from api.export import router as export_router
from api.health import build_report
from api.logging import CorrelationIdMiddleware, configure_logging
from api.originals import router as originals_router
from api.disposals import router as disposals_router
from api.search import router as search_router
from api.sentinel_routes import router as sentinel_router
from api.diary import router as diary_router
from api.identity import router as identity_router
from api.people import router as people_router
from api.brief import router as brief_router
from api.postings import router as postings_router
from api.transfers import router as transfers_router
from api.custody import router as custody_router
from api.bundles import router as bundles_router
from api.audit import router as audit_router
from api.law import router as law_router  # noqa: E402
from api.ocr_training import router as ocr_training_router  # noqa: E402
from api.reviews import router as reviews_router
from api.passkeys import router as passkeys_router
from api.account import router as account_router
from api.security import SecurityMiddleware
from api.session import router as session_router
from api.uploads import router as uploads_router
from domain.completeness import load_completeness_policy
from domain.policy import latest_policy_path, load_policy
from infra.blobstore import LocalBlobStore
from infra.crypto import EnvironmentMasterKey

log = logging.getLogger("ordin.api")


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()
    # Before anything else. A deployment running on the template session secret starts,
    # serves traffic and looks correct, which is exactly why this raises rather than
    # warns (threat SESS-01).
    settings.refuse_unsafe_production()
    configure_logging(settings.ordin_log_level)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # pool_pre_ping so a connection dropped while the laptop slept is
        # replaced rather than surfacing as a spurious unhealthy report.
        app.state.engine = create_async_engine(
            settings.app_dsn,
            pool_size=5,
            max_overflow=2,
            pool_pre_ping=True,
        )
        log.info(
            "api starting",
            extra={"env": settings.ordin_env, "database": settings.redacted_dsn},
        )
        try:
            yield
        finally:
            await app.state.engine.dispose()
            log.info("api stopped")

    app = FastAPI(
        title="Ordin",
        version=settings.version,
        lifespan=lifespan,
        docs_url="/docs" if settings.ordin_env == "dev" else None,
        redoc_url=None,
    )
    app.add_middleware(CorrelationIdMiddleware)
    # Outermost of the two, so a refused request still carries the hardened headers
    # and a correlation id is never allocated for traffic that was rate-limited.
    app.add_middleware(SecurityMiddleware)
    app.state.settings = settings
    # Loaded once at startup, and deliberately NOT lazily per request: a malformed
    # policy must stop the process rather than deny every request at runtime while
    # looking like an outage (domain/policy.py raises PolicyError at load).
    policies = Path(__file__).resolve().parents[1] / "policies"
    # `latest_policy_path` rather than a literal filename: old versions stay on disk
    # so a decision recorded under them can still be explained, and the tests resolve
    # the current one through the same function, so a version bump cannot leave the
    # suite asserting against a policy nothing runs.
    app.state.policy = load_policy(latest_policy_path(policies, "case_read"))
    # Administrative capability is decided by policy too, for the same reason and
    # with the same failure mode: a bad file stops the process rather than denying
    # every request while looking like an outage.
    app.state.admin_policy = load_policy(latest_policy_path(policies, "admin"))
    # "May you declare an exception to a seal" is a separate question from "does the
    # exception count", so it is a separate policy (ADR 0029). Merging them would let
    # the rule that admits a grantee to a case also let that grantee past a seal.
    app.state.break_glass_policy = load_policy(latest_policy_path(policies, "break_glass"))
    # Who may review documents for authenticity (slice 12) - a separate question from
    # who may read a case, so a reviewer post gains no case read from it.
    app.state.review_policy = load_policy(latest_policy_path(policies, "review"))
    app.state.disposal_policy = load_policy(latest_policy_path(policies, "disposal"))
    # Procedural configuration rather than authorization, but loaded the same way
    # and for the same reason: a malformed file stops the process instead of
    # quietly reporting every case complete.
    app.state.completeness = load_completeness_policy(policies / "completeness.v1.yaml")
    # Which values a document of each class usually holds (ADR 0053). Configuration, not law.
    from api.documents import DOC_CLASSES
    from domain.brief import load_brief_policy

    app.state.document_brief = load_brief_policy(
        latest_policy_path(policies, "document_brief"), classes=DOC_CLASSES)
    # The law library (phase E3). A file with a missing section stops the process: an
    # incomplete Act shown as a whole one is worse than no library.
    from domain.law import LawLibrary

    app.state.law = LawLibrary.load(policies.parent / "config" / "law")
    # What the worker signs with, held here to publish its public key and to verify
    # stored signatures (slice 12, A2). The HMAC stand-in is kept for signatures made
    # before a signing key existed, which only it can check.
    from infra.esign import SimulatedESignProvider
    from infra.signing import build_signer

    app.state.signer = build_signer(settings)
    from infra.mailer import build_mailer

    app.state.mailer = build_mailer(settings)
    app.state.legacy_signer = SimulatedESignProvider(settings.ordin_session_secret.get_secret_value())
    # One store, constructed once. A relative root resolves against the project
    # root so the api and the worker address the same bytes without either owning
    # the path (the worker builds its own store from the same setting).
    blob_root = Path(settings.ordin_blob_root)
    if not blob_root.is_absolute():
        blob_root = Path(__file__).resolve().parents[1] / blob_root
    app.state.blobs = LocalBlobStore(
        blob_root,
        master=EnvironmentMasterKey.from_setting(
            settings.ordin_master_key.get_secret_value()
        ),
    )

    # The vault of originals sits beside the blobs, under the same root and key (ADR 0050);
    # `api.documents.vault_of` finds it there unless one is configured here.
    app.state.vault = None

    # **No OCR engine here, on purpose.** docker/python.Dockerfile gives the api image
    # no Tesseract, because an api that could run OCR invites somebody to call it
    # synchronously on a request. The upload route validates and versions; the worker
    # runs the thread (worker/intake_queue.py).

    # **A 422 must not hand the submitted value back.** FastAPI's default validation
    # response includes an `input` key holding the offending value verbatim, which for
    # this application means: the plaintext password on a short-password signup, the
    # written justification on a malformed break-glass, and the text of an extracted
    # field on a bad manual entry. Invariant 12 forbids returning document content or
    # credentials to a caller, and a value echoed in a response body also lands in
    # proxy logs, browser history and any browser's network tab.
    #
    # Registered once, for every route, rather than per-model: the leak is a property
    # of the default error shape, so anything added later inherits the fix instead of
    # having to remember it. `loc`, `msg` and `type` stay - they say WHICH field was
    # wrong and why, which is the whole point of a 422.
    @app.exception_handler(RequestValidationError)
    async def _validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
        # `jsonable_encoder`, because `ctx` is not always JSON. A field_validator that
        # raises ValueError - `BreakGlassRequest.justification` and
        # `DisposeRequest.basis` both do - puts the exception OBJECT in `ctx["error"]`,
        # and serialising that raises TypeError inside the handler, turning a 422 into a
        # 500 on exactly the routes with the most careful validation. FastAPI's own
        # handler encodes for this reason; dropping `input` was never a reason to stop.
        scrubbed = [
            {k: v for k, v in error.items() if k not in ("input", "url")}
            for error in exc.errors()
        ]
        return JSONResponse(status_code=422, content={"detail": jsonable_encoder(scrubbed)})

    app.include_router(admin_router)
    app.include_router(auth_router)
    app.include_router(session_router)
    app.include_router(cases_router)
    app.include_router(documents_router)
    app.include_router(uploads_router)
    app.include_router(originals_router)
    app.include_router(export_router)
    app.include_router(search_router)
    app.include_router(sentinel_router)
    app.include_router(reviews_router)
    app.include_router(postings_router)
    app.include_router(identity_router)
    app.include_router(diary_router)
    app.include_router(transfers_router)
    app.include_router(custody_router)
    app.include_router(ask_router)
    app.include_router(people_router)
    app.include_router(brief_router)
    app.include_router(bundles_router)
    app.include_router(audit_router)
    app.include_router(ocr_training_router)
    app.include_router(law_router)
    app.include_router(passkeys_router)
    app.include_router(account_router)
    app.include_router(disposals_router)

    @app.get("/health")
    async def health() -> JSONResponse:
        engine = getattr(app.state, "engine", None)
        if engine is None:
            # Requested outside the lifespan (a bare ASGI test client does this).
            engine = create_async_engine(settings.app_dsn, pool_pre_ping=True)
            try:
                report = await build_report(engine, settings.version, mail="configured" if settings.ordin_smtp_host.strip() else "off")
            finally:
                await engine.dispose()
        else:
            report = await build_report(engine, settings.version, mail="configured" if settings.ordin_smtp_host.strip() else "off")

        # Fail closed: anything short of every dependency up is 503.
        status_code = 200 if report.is_healthy else 503
        return JSONResponse(status_code=status_code, content=report.model_dump(mode="json"))

    return app


app = create_app()
