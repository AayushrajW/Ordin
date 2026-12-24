"""Time-stamps on audit checkpoints, from an authority outside the server (ADR 0061).

Revision ID: 0039_checkpoint_timestamp

One row per stamped checkpoint: the authority's address, the digest it stamped and its signed
token. Append-only for the application's role, like the checkpoints themselves.
"""
import sqlalchemy as sa
from alembic import op

revision: str = "0039_checkpoint_timestamp"
down_revision: str = "0038_disposal_two_people"
branch_labels = None
depends_on = None

APP_ROLE = "ordin_app"


def upgrade() -> None:
    op.create_table(
        "checkpoint_timestamp",
        sa.Column("seq", sa.BigInteger(), sa.ForeignKey("audit_checkpoint.seq"), primary_key=True),
        sa.Column("tsa_url", sa.Text(), nullable=False),
        sa.Column("imprint", sa.Text(), nullable=False),
        sa.Column("token", sa.LargeBinary(), nullable=False),
        sa.Column("gen_time", sa.DateTime(timezone=True), nullable=False),
        sa.Column("stored_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("imprint ~ '^[0-9a-f]{64}$'", name="ck_checkpoint_timestamp_imprint"),
    )
    op.execute(f"GRANT SELECT, INSERT ON checkpoint_timestamp TO {APP_ROLE}")
    op.execute(f"REVOKE UPDATE, DELETE, TRUNCATE ON checkpoint_timestamp FROM {APP_ROLE}")


def downgrade() -> None:
    op.drop_table("checkpoint_timestamp")
