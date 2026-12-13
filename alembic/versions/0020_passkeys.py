"""Passkeys: fingerprint/face sign-in and an optional second step (ADR 0036).

Revision ID: 0020_passkeys

**No biometric is stored, here or anywhere in Ordin.** The phone or laptop checks the
fingerprint and proves it with a private key that never leaves the device; this table
holds only the matching public key, the credential id and a signature counter.

`auth_challenge` holds single-use, short-lived WebAuthn challenges. Consumed with
DELETE ... RETURNING, so a challenge cannot be replayed.

`app_user.require_second_factor`: when set, a correct password alone opens nothing -
the account must also present one of its passkeys. Set by the officer for themselves
or by an administrator, and only while the account has a passkey to present.
"""
import sqlalchemy as sa
from alembic import op

revision: str = "0020_passkeys"
down_revision: str = "0019_document_review"
branch_labels = None
depends_on = None

APP_ROLE = "ordin_app"


def upgrade() -> None:
    op.add_column("app_user", sa.Column("require_second_factor", sa.Boolean(),
                                        nullable=False, server_default=sa.false()))
    op.create_table(
        "passkey_credential",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("app_user.id", ondelete="CASCADE"), nullable=False),
        sa.Column("credential_id", sa.LargeBinary(), nullable=False, unique=True),
        sa.Column("public_key", sa.LargeBinary(), nullable=False),
        sa.Column("sign_count", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_passkey_credential_user", "passkey_credential", ["user_id"])
    op.create_table(
        "auth_challenge",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("purpose", sa.Text(), nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("app_user.id", ondelete="CASCADE"), nullable=True),
        sa.Column("challenge", sa.LargeBinary(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("purpose IN ('register', 'login', 'second_factor')", name="ck_challenge_purpose"),
    )
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON passkey_credential TO {APP_ROLE}")
    op.execute(f"GRANT SELECT, INSERT, DELETE ON auth_challenge TO {APP_ROLE}")


def downgrade() -> None:
    op.drop_table("auth_challenge")
    op.drop_table("passkey_credential")
    op.drop_column("app_user", "require_second_factor")
