"""Signed checkpoints of the audit chain (slice 12, A3).

Revision ID: 0018_audit_checkpoint

The worker signs the chain head (`seq`, `row_hash`) with the Ed25519 key, which is not
in this database. A history rewritten and re-chained before a checkpoint no longer
matches a signature only the key can remake. Append-only, like the chain it attests.
"""
import sqlalchemy as sa
from alembic import op

revision: str = "0018_audit_checkpoint"
down_revision: str = "0017_signature_ed25519"
branch_labels = None
depends_on = None

APP_ROLE = "ordin_app"


def upgrade() -> None:
    op.create_table(
        "audit_checkpoint",
        sa.Column("seq", sa.BigInteger(), primary_key=True),
        sa.Column("row_hash", sa.Text(), nullable=False),
        sa.Column("signed_at", sa.Text(), nullable=False),
        sa.Column("key_id", sa.String(16), nullable=False),
        sa.Column("signature", sa.Text(), nullable=False),
    )
    op.execute(f"GRANT SELECT, INSERT ON audit_checkpoint TO {APP_ROLE}")
    op.execute(f"REVOKE UPDATE, DELETE, TRUNCATE ON audit_checkpoint FROM {APP_ROLE}")


def downgrade() -> None:
    op.drop_table("audit_checkpoint")
