"""Account recovery: password change and reset, forced change, backup codes (slice 13).

Revision ID: 0021_account_recovery

`password_changed_at` ends every session issued before it: a session token now carries
its issue time, and one older than the last password change is refused. That is what
makes "change your password" actually throw out whoever had it.

`must_change_password` is set when an administrator issues a temporary password: until
it is replaced, the account can open nothing but the change-password step.

`password_reset` holds e-mailed reset links - SHA-256 of the token only, single use,
thirty minutes. `recovery_code` holds backup codes for an account that requires its
fingerprint: HMAC of each code only, single use.
"""
import sqlalchemy as sa
from alembic import op

revision: str = "0021_account_recovery"
down_revision: str = "0020_passkeys"
branch_labels = None
depends_on = None

APP_ROLE = "ordin_app"


def upgrade() -> None:
    op.add_column("app_user", sa.Column("password_changed_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("app_user", sa.Column("must_change_password", sa.Boolean(), nullable=False,
                                        server_default=sa.false()))
    op.create_table(
        "password_reset",
        sa.Column("token_hash", sa.LargeBinary(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("app_user.id", ondelete="CASCADE"), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "recovery_code",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("app_user.id", ondelete="CASCADE"), nullable=False),
        sa.Column("code_hash", sa.LargeBinary(), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_recovery_code_user", "recovery_code", ["user_id"])
    op.execute(f"GRANT SELECT, INSERT, DELETE ON password_reset TO {APP_ROLE}")
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON recovery_code TO {APP_ROLE}")


def downgrade() -> None:
    op.drop_table("recovery_code")
    op.drop_table("password_reset")
    op.drop_column("app_user", "must_change_password")
    op.drop_column("app_user", "password_changed_at")
