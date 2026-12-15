"""Moving a case between stations, and help from another station (slice 15).

Revision ID: 0024_transfers_and_assists

- `case_assignment.scope`: `station` is the designation there has always been, which holds
  only while the officer and the case are in the same station. `assist` is an officer
  from another station brought in to work the case: it holds across stations, within the
  organization, and only with a stated purpose and an end date.
- `case_transfer`: one station asks another to take a case; it moves only when the
  receiving station accepts. One request at a time per case.
- `notice.kind` gains the transfer and access notices.
"""
import sqlalchemy as sa
from alembic import op

revision: str = "0024_transfers_and_assists"
down_revision: str = "0023_identity_and_diary"
branch_labels = None
depends_on = None

APP_ROLE = "ordin_app"
OLD_KINDS = ("identity_unmasked", "seal_broken", "diary_submitted", "diary_returned", "diary_locked")
NEW_KINDS = (*OLD_KINDS, "transfer_requested", "transfer_accepted", "transfer_declined",
             "transfer_cancelled", "access_given")


def _kinds(kinds) -> str:
    return "kind IN (" + ", ".join(f"'{k}'" for k in kinds) + ")"


def upgrade() -> None:
    op.add_column("case_assignment", sa.Column("scope", sa.Text(), nullable=False, server_default="station"))
    op.add_column("case_assignment", sa.Column("purpose", sa.Text(), nullable=True))
    op.create_check_constraint("ck_assignment_scope", "case_assignment", "scope IN ('station', 'assist')")
    # Help from elsewhere always says why, and always ends.
    op.create_check_constraint(
        "ck_assist_bounded", "case_assignment",
        "scope = 'station' OR (valid_to IS NOT NULL AND purpose IS NOT NULL AND length(btrim(purpose)) >= 10)")

    op.create_table(
        "case_transfer",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("case_id", sa.Uuid(), sa.ForeignKey("case_record.id"), nullable=False),
        sa.Column("from_jurisdiction_id", sa.Uuid(), sa.ForeignKey("jurisdiction.id"), nullable=False),
        sa.Column("to_jurisdiction_id", sa.Uuid(), sa.ForeignKey("jurisdiction.id"), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("requested_by", sa.Uuid(), sa.ForeignKey("app_user.id"), nullable=False),
        sa.Column("requested_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("state", sa.Text(), nullable=False, server_default="pending"),
        sa.Column("decided_by", sa.Uuid(), sa.ForeignKey("app_user.id"), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("remark", sa.Text(), nullable=True),
        sa.CheckConstraint("state IN ('pending', 'accepted', 'declined', 'cancelled')", name="ck_transfer_state"),
        sa.CheckConstraint("from_jurisdiction_id <> to_jurisdiction_id", name="ck_transfer_elsewhere"),
        sa.CheckConstraint("length(btrim(reason)) >= 20", name="ck_transfer_reason"),
        sa.CheckConstraint("(state = 'pending') = (decided_at IS NULL)", name="ck_transfer_decided"),
    )
    op.execute("CREATE UNIQUE INDEX uq_transfer_one_pending ON case_transfer (case_id) WHERE state = 'pending'")
    op.execute(f"GRANT SELECT, INSERT ON case_transfer TO {APP_ROLE}")
    op.execute(f"REVOKE UPDATE, DELETE, TRUNCATE ON case_transfer FROM {APP_ROLE}")
    # A request is answered once; what it asked, and who asked, never changes.
    op.execute(f"GRANT UPDATE (state, decided_by, decided_at, remark) ON case_transfer TO {APP_ROLE}")

    op.drop_constraint("ck_notice_kind", "notice", type_="check")
    op.create_check_constraint("ck_notice_kind", "notice", _kinds(NEW_KINDS))


def downgrade() -> None:
    op.execute(f"DELETE FROM notice WHERE NOT ({_kinds(OLD_KINDS)})")
    op.drop_constraint("ck_notice_kind", "notice", type_="check")
    op.create_check_constraint("ck_notice_kind", "notice", _kinds(OLD_KINDS))
    op.drop_table("case_transfer")
    op.execute("DELETE FROM case_assignment WHERE scope = 'assist'")
    op.drop_constraint("ck_assist_bounded", "case_assignment", type_="check")
    op.drop_constraint("ck_assignment_scope", "case_assignment", type_="check")
    op.drop_column("case_assignment", "purpose")
    op.drop_column("case_assignment", "scope")
