"""A records officer proposes a disposal; the SHO of the case's station approves (ADR 0060).

Revision ID: 0038_disposal_two_people

Until now the records officer disposed alone (AR-15). A proposal waits for a second person,
and the database itself refuses one person in both seats, by account and by the human acting
(an administrator viewing as someone is still that administrator). The disposition records
both people; it was always meant to be append-only, and now the application's role may only
add to it.
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0038_disposal_two_people"
down_revision: str = "0037_integrity_hardening"
branch_labels = None
depends_on = None

APP_ROLE = "ordin_app"
NOTICES = ("identity_unmasked", "seal_broken", "diary_submitted", "diary_returned", "diary_locked",
           "transfer_requested", "transfer_accepted", "transfer_declined", "transfer_cancelled",
           "access_given", "custody_awaited", "prosecution_opened", "lab_dispatched", "bundle_received")
NEW_NOTICES = NOTICES + ("disposal_proposed", "disposal_decided")


def _in(kinds) -> str:
    return "(" + ", ".join(f"'{k}'" for k in kinds) + ")"


def upgrade() -> None:
    op.create_table(
        "disposal_proposal",
        sa.Column("id", sa.Uuid(), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column("version_id", sa.Uuid(), sa.ForeignKey("document_version.id"), nullable=False),
        sa.Column("case_id", sa.Uuid(), sa.ForeignKey("case_record.id"), nullable=False),
        # The station the case was at when proposed. A case that moves takes its proposal nowhere.
        sa.Column("jurisdiction_id", sa.Uuid(), sa.ForeignKey("jurisdiction.id"), nullable=False),
        sa.Column("basis", sa.Text(), nullable=False),
        sa.Column("order_reference", sa.Text(), nullable=False),
        sa.Column("proposed_by", sa.Uuid(), sa.ForeignKey("app_user.id"), nullable=False),
        # The human: the account itself, or the administrator acting as it (infra/acting).
        sa.Column("proposed_by_actor", sa.Uuid(), sa.ForeignKey("app_user.id"), nullable=False),
        sa.Column("proposed_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.text("now() + interval '7 days'")),
        sa.Column("status", sa.Text(), nullable=False, server_default="pending"),
        sa.Column("decided_by", sa.Uuid(), sa.ForeignKey("app_user.id"), nullable=True),
        sa.Column("decided_by_actor", sa.Uuid(), sa.ForeignKey("app_user.id"), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("status IN ('pending', 'approved', 'declined', 'withdrawn', 'expired', 'lapsed')",
                           name="ck_disposal_proposal_status"),
        sa.CheckConstraint("basis IN ('retention_expiry', 'court_order', 'erroneous_upload', 'superseded_original')",
                           name="ck_disposal_proposal_basis"),
        sa.CheckConstraint("order_reference = btrim(order_reference) AND char_length(order_reference) BETWEEN 3 AND 80",
                           name="ck_disposal_proposal_reference"),
        # Two people: never the same account, and never the same human behind two accounts.
        sa.CheckConstraint("status NOT IN ('approved', 'declined') OR (decided_by IS NOT NULL "
                           "AND decided_by_actor IS NOT NULL AND decided_at IS NOT NULL "
                           "AND decided_by <> proposed_by AND decided_by_actor <> proposed_by_actor)",
                           name="ck_disposal_proposal_two_people"),
        sa.CheckConstraint("expires_at > proposed_at", name="ck_disposal_proposal_expiry"),
    )
    op.execute("CREATE UNIQUE INDEX uq_disposal_proposal_pending ON disposal_proposal (version_id) "
               "WHERE status = 'pending'")
    op.create_index("ix_disposal_proposal_case", "disposal_proposal", ["case_id", "status"])
    op.execute(f"GRANT SELECT, INSERT ON disposal_proposal TO {APP_ROLE}")
    op.execute(f"REVOKE UPDATE, DELETE, TRUNCATE ON disposal_proposal FROM {APP_ROLE}")
    op.execute(f"GRANT UPDATE (status, decided_by, decided_by_actor, decided_at) ON disposal_proposal TO {APP_ROLE}")

    op.add_column("disposition", sa.Column("approved_by", sa.Uuid(), sa.ForeignKey("app_user.id"), nullable=True))
    op.add_column("disposition", sa.Column("proposal_id", sa.Uuid(), nullable=True))
    op.create_check_constraint("ck_disposition_two_people", "disposition",
                               "approved_by IS NULL OR approved_by <> disposed_by")
    op.execute(f"REVOKE UPDATE, DELETE, TRUNCATE ON disposition FROM {APP_ROLE}")

    op.drop_constraint("ck_notice_kind", "notice", type_="check")
    op.create_check_constraint("ck_notice_kind", "notice", f"kind IN {_in(NEW_NOTICES)}")


def downgrade() -> None:
    op.execute(f"DELETE FROM notice WHERE kind NOT IN {_in(NOTICES)}")
    op.drop_constraint("ck_notice_kind", "notice", type_="check")
    op.create_check_constraint("ck_notice_kind", "notice", f"kind IN {_in(NOTICES)}")
    op.drop_constraint("ck_disposition_two_people", "disposition", type_="check")
    op.drop_column("disposition", "proposal_id")
    op.drop_column("disposition", "approved_by")
    op.drop_table("disposal_proposal")
