"""The OCR fine-tuning set: what was asked for and what went into it (ADR 0046).

Revision ID: 0029_ocr_training

- `ocr_training_build`: one request, by a person whose post holds `ocr.training_build`,
  picked up by the worker. Counts and status only.
- `ocr_training_sample`: one line crop that went into the set - which field of which
  version, and the file name it was written under. **No text and no hash of the text**:
  a hash of a short name is a lookup table away from the name. The pixels and the true
  text live in files under `var/ocr-training/`, outside the blob store, that nothing
  serves.

The idempotency key is the verified field and the moment it was verified, so building
twice adds nothing, while a value an officer corrects later is a new sample.
"""
import sqlalchemy as sa
from alembic import op

revision: str = "0029_ocr_training"
down_revision: str = "0028_post_rank_code"
branch_labels = None
depends_on = None

APP_ROLE = "ordin_app"


def upgrade() -> None:
    op.create_table(
        "ocr_training_build",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("kind", sa.Text(), nullable=False, server_default="build"),
        sa.Column("requested_by", sa.Uuid(), sa.ForeignKey("app_user.id"), nullable=False),
        sa.Column("requested_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("policy_id", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False, server_default="pending"),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("samples_added", sa.Integer(), nullable=True),
        sa.Column("skipped", sa.Integer(), nullable=True),
        sa.Column("error_type", sa.Text(), nullable=True),
        sa.CheckConstraint("kind IN ('build', 'purge')", name="ck_ocr_training_kind"),
        sa.CheckConstraint("status IN ('pending', 'done', 'failed')", name="ck_ocr_training_status"),
    )
    op.create_index("ix_ocr_training_build_pending", "ocr_training_build", ["status", "requested_at"])
    op.execute(f"GRANT SELECT, INSERT ON ocr_training_build TO {APP_ROLE}")
    op.execute(f"REVOKE UPDATE, DELETE, TRUNCATE ON ocr_training_build FROM {APP_ROLE}")
    # The worker closes a request; nothing else about it ever changes.
    op.execute(f"GRANT UPDATE (status, finished_at, samples_added, skipped, error_type) "
               f"ON ocr_training_build TO {APP_ROLE}")

    op.create_table(
        "ocr_training_sample",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("build_id", sa.Uuid(), sa.ForeignKey("ocr_training_build.id"), nullable=False),
        sa.Column("field_id", sa.Uuid(), sa.ForeignKey("extracted_field.id"), nullable=False),
        sa.Column("verified_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("version_id", sa.Uuid(), sa.ForeignKey("document_version.id"), nullable=False),
        sa.Column("file_stem", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("purged_at", sa.DateTime(timezone=True), nullable=True),
    )
    # Once per verified value among the samples still held: a purged one may be built again.
    op.create_index("uq_ocr_training_sample_once", "ocr_training_sample", ["field_id", "verified_at"],
                    unique=True, postgresql_where=sa.text("purged_at IS NULL"))
    op.execute(f"GRANT SELECT, INSERT ON ocr_training_sample TO {APP_ROLE}")
    op.execute(f"REVOKE UPDATE, DELETE, TRUNCATE ON ocr_training_sample FROM {APP_ROLE}")
    # A purge removes the files and stamps the rows: the record that a sample existed stays.
    op.execute(f"GRANT UPDATE (purged_at) ON ocr_training_sample TO {APP_ROLE}")


def downgrade() -> None:
    op.drop_table("ocr_training_sample")
    op.drop_table("ocr_training_build")
