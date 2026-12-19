"""The original vault, resumable uploads and per-page progress (phase E1, ADR 0050).

Revision ID: 0032_original_vault

- `document_version` gains what is known of the original: its address in the vault (the
  same digest as `source_sha256`), size and kind - all NULL on a version filed before E1
  and on a redacted derivative, which has no original of its own - and whether there is a
  working copy to read: `ready`, `pending` (a large PDF the worker has yet to make one
  from) or `none`, with an enumerated reason. Until a pending copy exists, and for good
  when there is none, `sha256` is the original's own digest.
- `anchor_record` is unique per version **and action**, so an original has an anchor of
  its own. Its columns are unchanged: exactly the seven of invariant 4.
- `upload_session`, `upload_chunk`: an upload in progress. The file's name is cleared when
  the upload ends, and its chunk rows are deleted: that is why DELETE is granted there.
- `version_progress`: where the worker is with a version, page by page. Counts and times.
"""
import sqlalchemy as sa
from alembic import op

revision: str = "0032_original_vault"
down_revision: str = "0031_admin_account_proposals"
branch_labels = None
depends_on = None

APP_ROLE = "ordin_app"
HEX = "~ '^[0-9a-f]{64}$'"


def upgrade() -> None:
    op.add_column("document_version", sa.Column("vault_sha256", sa.Text(), nullable=True))
    op.add_column("document_version", sa.Column("original_size", sa.BigInteger(), nullable=True))
    op.add_column("document_version", sa.Column("original_kind", sa.Text(), nullable=True))
    op.add_column("document_version", sa.Column("working_copy", sa.Text(), nullable=False, server_default="ready"))
    op.add_column("document_version", sa.Column("not_read_reason", sa.Text(), nullable=True))
    op.create_check_constraint("ck_version_vault_is_source", "document_version",
                               "vault_sha256 IS NULL OR vault_sha256 = source_sha256")
    op.create_check_constraint("ck_version_derivative_has_no_original", "document_version",
                               "derived_from_version_id IS NULL OR vault_sha256 IS NULL")
    op.create_check_constraint("ck_version_working_copy", "document_version",
                               "working_copy IN ('ready', 'pending', 'none') "
                               "AND (working_copy = 'ready' OR vault_sha256 IS NOT NULL) "
                               "AND (working_copy = 'none') = (not_read_reason IS NOT NULL)")
    op.create_index("ix_document_version_vault", "document_version", ["vault_sha256"])

    op.drop_constraint("anchor_record_version_id_key", "anchor_record", type_="unique")
    op.create_unique_constraint("uq_anchor_version_action", "anchor_record", ["version_id", "action"])

    op.drop_constraint("ck_export_scope", "export_record", type_="check")
    op.create_check_constraint("ck_export_scope", "export_record", "scope IN ('version', 'case', 'original')")

    op.create_table(
        "upload_session",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("case_id", sa.Uuid(), sa.ForeignKey("case_record.id"), nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("app_user.id"), nullable=False),
        sa.Column("filename", sa.Text(), nullable=True),
        sa.Column("size", sa.BigInteger(), nullable=False),
        sa.Column("chunk_size", sa.Integer(), nullable=False),
        sa.Column("doc_class", sa.Text(), nullable=False),
        sa.Column("level", sa.SmallInteger(), nullable=True),
        sa.Column("status", sa.Text(), nullable=False, server_default="open"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        # Set once every chunk has been checked, before the file moves into the vault: a
        # crash between the two is then recoverable, and cleanable.
        sa.Column("content_sha256", sa.Text(), nullable=True),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("refusal", sa.Text(), nullable=True),
        sa.Column("version_id", sa.Uuid(), sa.ForeignKey("document_version.id"), nullable=True),
        sa.Column("duplicate", sa.Boolean(), nullable=True),
        sa.CheckConstraint("size > 0 AND chunk_size > 0", name="ck_upload_size"),
        sa.CheckConstraint("status IN ('open', 'completed', 'cancelled', 'refused', 'expired')",
                           name="ck_upload_status"),
        sa.CheckConstraint("status = 'open' OR filename IS NULL", name="ck_upload_name_cleared"),
        sa.CheckConstraint(f"content_sha256 IS NULL OR content_sha256 {HEX}", name="ck_upload_digest"),
        sa.CheckConstraint("status <> 'completed' OR version_id IS NOT NULL", name="ck_upload_completed"),
    )
    op.create_index("ix_upload_session_open", "upload_session", ["user_id", "expires_at"],
                    postgresql_where=sa.text("status = 'open'"))
    op.execute(f"REVOKE ALL ON upload_session FROM {APP_ROLE}")
    op.execute(f"GRANT SELECT, INSERT ON upload_session TO {APP_ROLE}")
    op.execute("GRANT UPDATE (status, filename, content_sha256, finished_at, refusal, version_id, duplicate) "
               f"ON upload_session TO {APP_ROLE}")

    op.create_table(
        "upload_chunk",
        sa.Column("session_id", sa.Uuid(), sa.ForeignKey("upload_session.id"), primary_key=True),
        sa.Column("idx", sa.Integer(), primary_key=True),
        sa.Column("sha256", sa.Text(), nullable=False),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint(f"idx >= 0 AND sha256 {HEX}", name="ck_upload_chunk"),
    )
    op.execute(f"REVOKE ALL ON upload_chunk FROM {APP_ROLE}")
    op.execute(f"GRANT SELECT, INSERT, DELETE ON upload_chunk TO {APP_ROLE}")

    op.create_table(
        "version_progress",
        sa.Column("version_id", sa.Uuid(), sa.ForeignKey("document_version.id"), primary_key=True),
        sa.Column("stage", sa.Text(), nullable=False),
        sa.Column("pages_done", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("pages_total", sa.Integer(), nullable=True),
        # How many times the worker began this version without reaching the end. A worker
        # killed mid-document rolls back its transaction, so nothing else would remember.
        sa.Column("starts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("stage_started_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("pages_done >= 0 AND (pages_total IS NULL OR pages_done <= pages_total)",
                           name="ck_progress_pages"),
    )
    op.execute(f"REVOKE ALL ON version_progress FROM {APP_ROLE}")
    op.execute(f"GRANT SELECT, INSERT, UPDATE ON version_progress TO {APP_ROLE}")


def downgrade() -> None:
    op.drop_table("version_progress")
    op.drop_table("upload_chunk")
    op.drop_table("upload_session")
    # Each of these refuses if rows written under E1 exist, which is the honest outcome.
    op.drop_constraint("ck_export_scope", "export_record", type_="check")
    op.create_check_constraint("ck_export_scope", "export_record", "scope IN ('version', 'case')")
    op.drop_constraint("uq_anchor_version_action", "anchor_record", type_="unique")
    op.create_unique_constraint("anchor_record_version_id_key", "anchor_record", ["version_id"])
    op.drop_index("ix_document_version_vault", table_name="document_version")
    for name in ("ck_version_working_copy", "ck_version_derivative_has_no_original", "ck_version_vault_is_source"):
        op.drop_constraint(name, "document_version", type_="check")
    for name in ("not_read_reason", "working_copy", "original_kind", "original_size", "vault_sha256"):
        op.drop_column("document_version", name)
