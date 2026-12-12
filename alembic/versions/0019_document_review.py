"""Human authenticity review of documents (slice 12, B1).

Revision ID: 0019_document_review

`post.is_reviewer` marks a post that reviews documents across its own organization and
jurisdiction - a capability of the post, decided by `policies/review.v1.yaml`, never by
a conditional in a route. It confers **no case read**: a reviewer post reaches documents
only through the review endpoints.

`document_review` is append-only: every decision is kept, the latest is the state. A
review that could be edited would let the record say a document was accepted by
somebody who rejected it.
"""
import sqlalchemy as sa
from alembic import op

revision: str = "0019_document_review"
down_revision: str = "0018_audit_checkpoint"
branch_labels = None
depends_on = None

APP_ROLE = "ordin_app"


def upgrade() -> None:
    op.add_column("post", sa.Column("is_reviewer", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.create_table(
        "document_review",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("version_id", sa.Uuid(), sa.ForeignKey("document_version.id"), nullable=False),
        sa.Column("case_id", sa.Uuid(), sa.ForeignKey("case_record.id"), nullable=False),
        sa.Column("reviewer_id", sa.Uuid(), sa.ForeignKey("app_user.id"), nullable=False),
        sa.Column("decision", sa.Text(), nullable=False),
        sa.Column("route", sa.Text(), nullable=False),
        sa.Column("checklist", sa.JSON(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("policy_id", sa.Text(), nullable=False),
        sa.Column("rule_id", sa.Text(), nullable=False),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("decision IN ('accepted', 'doubtful', 'rejected')", name="ck_review_decision"),
        sa.CheckConstraint("route IN ('designation', 'reviewer_post')", name="ck_review_route"),
        sa.CheckConstraint(
            "decision = 'accepted' OR (reason IS NOT NULL AND length(trim(reason)) >= 10)",
            name="ck_review_reason_when_not_accepted",
        ),
    )
    op.create_index("ix_document_review_version", "document_review", ["version_id", "reviewed_at"])
    op.create_index("ix_document_review_case", "document_review", ["case_id"])
    op.execute(f"GRANT SELECT, INSERT ON document_review TO {APP_ROLE}")
    op.execute(f"REVOKE UPDATE, DELETE, TRUNCATE ON document_review FROM {APP_ROLE}")


def downgrade() -> None:
    op.drop_table("document_review")
    op.drop_column("post", "is_reviewer")
