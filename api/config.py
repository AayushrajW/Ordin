"""Configuration.

Passwords are `SecretStr`, not `str`, and that is load-bearing rather than
decorative: a plain string finds its way into a log line, a traceback, a Pydantic
validation error or a `repr()` of the settings object eventually, and security
invariant 12 forbids exactly that. `SecretStr` renders as `**********` everywhere
except an explicit `.get_secret_value()`, so leaking one becomes a deliberate act.
"""
from urllib.parse import quote

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
        # So that assigning a plain string to a SecretStr field in a test coerces
        # rather than silently replacing the type.
        validate_assignment=True,
    )

    # --- postgres ---
    postgres_host: str = "127.0.0.1"
    postgres_port: int = 5432
    postgres_db: str = "ordin"

    # Owns the schema, runs Alembic. Never used by the running application.
    postgres_owner_user: str = "ordin_owner"
    postgres_owner_password: SecretStr = SecretStr("")

    # The restricted role the api and worker actually connect as (docs/adr/0001).
    ordin_app_user: str = "ordin_app"
    ordin_app_password: SecretStr = SecretStr("")

    # --- api ---
    ordin_env: str = "dev"
    ordin_log_level: str = "INFO"
    ordin_api_host: str = "127.0.0.1"
    ordin_api_port: int = 8000

    # Signs the session token (ADR 0002). SecretStr so it cannot reach a log or a
    # repr; a compose or settings default here would be invisible to the guard hook
    # and would ship in a public repository (threat SESS-01).
    ordin_session_secret: SecretStr = SecretStr("")

    # Where `LocalBlobStore` keeps content-addressed bytes. A relative path is
    # resolved against the project root by whoever constructs the store, so the api
    # and the worker agree on one location without either of them owning it.
    ordin_blob_root: str = "var/blobs"

    # Large originals (E1, ADR 0050). What may be uploaded and kept, in pieces.
    ordin_upload_max_bytes: int = 2 * 1024 * 1024 * 1024
    ordin_upload_max_open: int = 5
    ordin_upload_ttl_hours: int = 24
    # Never accept an upload that would leave the disk with less than this.
    ordin_upload_min_free_bytes: int = 2 * 1024 * 1024 * 1024
    # The largest PDF the worker makes a working copy of and reads. Above it the original
    # is kept and anchored, not read. Measured against the worker's 512 MB (ADR 0050):
    # raise it only together with that limit.
    ordin_parse_max_bytes: int = 50 * 1024 * 1024

    # Wraps the per-blob data keys (infra/crypto.py). Base64, 32 bytes decoded.
    # Empty means blobs are written in plaintext, which is what a development
    # checkout does; `refuse_unsafe_production` makes a deployment configure one.
    #
    # SecretStr for the same reason as the session secret: a plain string reaches a
    # log, a traceback or a repr eventually, and this one decrypts every document.
    ordin_master_key: SecretStr = SecretStr("")
    # Ed25519 seed for LocalEd25519Signer (slice 12, A2). Empty in a development
    # checkout means the declared HMAC stand-in signs instead; a deployment refuses it.
    ordin_signing_key: SecretStr = SecretStr("")
    # Alerts by e-mail (P8, ADR 0042). Empty host means no mail at all - the default, so
    # nothing leaves the machine unless an operator sets one.
    ordin_smtp_host: str = ""
    ordin_smtp_port: int = 587
    ordin_smtp_from: str = "ordin@localhost"
    ordin_smtp_user: str = ""
    ordin_smtp_password: SecretStr = SecretStr("")
    ordin_smtp_starttls: bool = True
    # An outside witness (ADR 0061): an RFC 3161 time-stamping authority's address. Empty means
    # no stamps and no call at all - the default, so nothing leaves the machine (invariant 11).
    # The CA file is the authority's root certificate, to check the signature on its stamps.
    ordin_tsa_url: str = ""
    ordin_tsa_ca_file: str = ""
    # Record SHA3-512 beside SHA-256 on new versions (slice 12, A1). A deployment
    # choice, on by default; SHA-256 - the anchored digest - is never optional.
    ordin_second_digest: bool = True
    # Passkeys (ADR 0036). Browsers allow WebAuthn only on a domain - "localhost" or a
    # real HTTPS hostname, never a bare IP - and only from the exact origin listed.
    # Several origins may be given, comma-separated.
    ordin_webauthn_rp_id: str = "localhost"
    ordin_webauthn_origin: str = "http://localhost:3001"
    # **Development only.** The administrator gets every post's access, to see the whole
    # product (ADR 0037). `refuse_unsafe_production` refuses to start with it on.
    ordin_admin_explore: bool = False
    # Optional e-mail (slice 13). Empty host = no e-mail: "forgot password" then tells
    # the person to ask their administrator for a temporary password.
    ordin_smtp_host: str = ""
    ordin_smtp_port: int = 587
    ordin_smtp_username: str = ""
    ordin_smtp_password: SecretStr = SecretStr("")
    ordin_smtp_from: str = "Ordin <no-reply@localhost>"
    ordin_smtp_starttls: bool = True
    # The address people open; used in e-mailed links.
    ordin_public_url: str = "http://localhost:3001"

    # --- derived ---
    def _dsn(self, user: str, password: SecretStr) -> str:
        return (
            f"postgresql+asyncpg://{quote(user)}:{quote(password.get_secret_value())}"
            f"@{self.postgres_host}:{self.postgres_port}/{quote(self.postgres_db)}"
        )

    @property
    def app_dsn(self) -> str:
        """What the application connects with. Owns nothing."""
        return self._dsn(self.ordin_app_user, self.ordin_app_password)

    @property
    def owner_dsn(self) -> str:
        """What Alembic connects with. Owns everything."""
        return self._dsn(self.postgres_owner_user, self.postgres_owner_password)

    @property
    def redacted_dsn(self) -> str:
        """Safe to log. The only DSN form that should ever reach an output stream."""
        return (
            f"postgresql+asyncpg://{self.ordin_app_user}:***"
            f"@{self.postgres_host}:{self.postgres_port}/{self.postgres_db}"
        )

    version: str = Field(default="0.1.0", exclude=True)

    @property
    def is_production(self) -> bool:
        return self.ordin_env.lower() not in ("dev", "development", "test")

    def refuse_unsafe_production(self) -> None:
        """Stop the process rather than run a deployment on development values.

        Every one of these is a configuration mistake that produces a system which
        **starts, serves traffic and looks correct**. That is what makes them worth a
        hard failure: a warning in a log nobody reads is how a placeholder session
        secret reaches a pilot.

        `ORDIN_SESSION_SECRET` is the sharpest. It signs the session token from which
        every access decision is resolved, so a known value is not a weak password — it
        is the ability to mint a session as any account, including an administrative
        one, without touching the database (threat SESS-01).

        Called from `create_app`, so there is no code path that constructs a production
        application without passing this.
        """
        if not self.is_production:
            return

        placeholders = {"", "change_me_session_secret", "changeme", "secret", "dev"}
        problems: list[str] = []

        def reveal(value) -> str:
            """The secret's text, whether it is a SecretStr or already a plain string.

            `model_copy(update=...)` bypasses validation, so a Settings built that way
            can hold a bare str where a SecretStr is declared. A security guard that
            raises AttributeError on the wrong type reports a traceback instead of the
            real problem, which is the least useful moment for that to happen.
            """
            return value.get_secret_value() if hasattr(value, "get_secret_value") else str(value)

        secret = reveal(self.ordin_session_secret)
        if secret.strip().lower() in placeholders:
            problems.append(
                "ORDIN_SESSION_SECRET is unset or still the template value. It signs "
                "every session token, so a known value mints a session as any account."
            )
        elif len(secret) < 32:
            problems.append(
                "ORDIN_SESSION_SECRET is shorter than 32 characters. Generate one with "
                "`python -c \"import secrets; print(secrets.token_urlsafe(48))\"`."
            )

        if not reveal(self.ordin_signing_key).strip():
            problems.append(
                "ORDIN_SIGNING_KEY is unset, so documents would be signed with the "
                "development HMAC stand-in. Generate one with `python tasks.py newkey`."
            )

        if not reveal(self.ordin_master_key).strip():
            problems.append(
                "ORDIN_MASTER_KEY is unset, so document bytes are written to disk in "
                "plaintext. Generate one with `python tasks.py newkey`."
            )

        for name, value in (
            ("ORDIN_APP_PASSWORD", self.ordin_app_password),
            ("POSTGRES_OWNER_PASSWORD", self.postgres_owner_password),
        ):
            text = reveal(value)
            # `dev_*_local_only` are the laptop defaults `tasks.py setup` writes - fine on
            # loopback, a known value anywhere else.
            if not text or text.startswith(("change_me", "dev_")):
                problems.append(f"{name} is unset, the template value, or the development default.")

        if self.ordin_admin_explore:
            problems.append(
                "ORDIN_ADMIN_EXPLORE is on. It lets the administrator read every case; it "
                "exists for exploring a development machine. Remove it."
            )

        if problems:
            raise RuntimeError(
                "refusing to start with ORDIN_ENV="
                f"{self.ordin_env!r} and development configuration:\n  - "
                + "\n  - ".join(problems)
                + "\n\nSet these in the environment. See docs/DEPLOYMENT.md."
            )
