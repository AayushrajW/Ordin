"""The Malkhana: case property and its chain of custody (slice 14, P6).

Revision ID: 0025_custody_register

- `custody_item`: one seized object. Recorded by an officer of the case, then received
  into a station's Malkhana under a register number with its seal checked.
- `custody_movement`: every hand it passes through - received, sent out (to a laboratory,
  a court, another station), returned, released, destroyed. **Append-only**: a movement
  recorded in error is answered by a further movement, never changed, so the chain a court
  is shown is the chain as it happened. An item's state is read from its movements.

Nothing here holds document content. A description says what the object is; the screen
asks for the object and not the people.
"""
import sqlalchemy as sa
from alembic import op

revision: str = "0025_custody_register"
down_revision: str = "0024_transfers_and_assists"
branch_labels = None
depends_on = None

APP_ROLE = "ordin_app"
KINDS = ("received", "sent_out", "returned", "released", "destroyed")
OLD_NOTICES = ("identity_unmasked", "seal_broken", "diary_submitted", "diary_returned", "diary_locked",
               "transfer_requested", "transfer_accepted", "transfer_declined", "transfer_cancelled", "access_given")
NEW_NOTICES = (*OLD_NOTICES, "custody_awaited")


def _in(values) -> str:
    return "(" + ", ".join(f"'{v}'" for v in values) + ")"


def upgrade() -> None:
    op.create_table(
        "custody_item",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("case_id", sa.Uuid(), sa.ForeignKey("case_record.id"), nullable=False),
        # The station whose Malkhana keeps it - not necessarily the case's station, which
        # can change while the object stays on the shelf where it is.
        sa.Column("jurisdiction_id", sa.Uuid(), sa.ForeignKey("jurisdiction.id"), nullable=False),
        sa.Column("register_no", sa.Text(), nullable=True),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("quantity", sa.Text(), nullable=True),
        sa.Column("seal_no", sa.Text(), nullable=True),
        sa.Column("seized_on", sa.Date(), nullable=False),
        sa.Column("recorded_by", sa.Uuid(), sa.ForeignKey("app_user.id"), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("length(btrim(description)) >= 3", name="ck_custody_description"),
        sa.UniqueConstraint("jurisdiction_id", "register_no", name="uq_custody_register_no"),
    )
    op.execute(f"GRANT SELECT, INSERT ON custody_item TO {APP_ROLE}")
    op.execute(f"REVOKE UPDATE, DELETE, TRUNCATE ON custody_item FROM {APP_ROLE}")
    # The register number is given once, when the Malkhana receives the item.
    op.execute(f"GRANT UPDATE (register_no) ON custody_item TO {APP_ROLE}")
    op.execute("""
        CREATE FUNCTION custody_item_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
          IF OLD.register_no IS NOT NULL THEN
            RAISE EXCEPTION 'a register number is given once';
          END IF;
          RETURN NEW;
        END $$""")
    op.execute("CREATE TRIGGER custody_item_guard BEFORE UPDATE ON custody_item "
               "FOR EACH ROW EXECUTE FUNCTION custody_item_guard()")

    op.create_table(
        "custody_movement",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("item_id", sa.Uuid(), sa.ForeignKey("custody_item.id"), nullable=False),
        sa.Column("seq", sa.Integer(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        # To or from whom: "RFSL Kalina", "Court of the Metropolitan Magistrate", a station.
        sa.Column("party", sa.Text(), nullable=True),
        # The letter, receipt or order it rests on.
        sa.Column("reference", sa.Text(), nullable=True),
        sa.Column("seal_intact", sa.Boolean(), nullable=True),
        sa.Column("remark", sa.Text(), nullable=True),
        sa.Column("actor_id", sa.Uuid(), sa.ForeignKey("app_user.id"), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint(f"kind IN {_in(KINDS)}", name="ck_custody_kind"),
        sa.CheckConstraint("kind NOT IN ('sent_out', 'released') OR length(btrim(party)) >= 2", name="ck_custody_party"),
        sa.CheckConstraint("kind NOT IN ('released', 'destroyed') OR length(btrim(reference)) >= 2",
                           name="ck_custody_order"),
        sa.CheckConstraint("kind NOT IN ('received', 'returned') OR seal_intact IS NOT NULL", name="ck_custody_seal"),
        sa.UniqueConstraint("item_id", "seq", name="uq_custody_seq"),
    )
    op.execute(f"GRANT SELECT, INSERT ON custody_movement TO {APP_ROLE}")
    op.execute(f"REVOKE UPDATE, DELETE, TRUNCATE ON custody_movement FROM {APP_ROLE}")

    op.drop_constraint("ck_notice_kind", "notice", type_="check")
    op.create_check_constraint("ck_notice_kind", "notice", f"kind IN {_in(NEW_NOTICES)}")


def downgrade() -> None:
    op.execute(f"DELETE FROM notice WHERE kind NOT IN {_in(OLD_NOTICES)}")
    op.drop_constraint("ck_notice_kind", "notice", type_="check")
    op.create_check_constraint("ck_notice_kind", "notice", f"kind IN {_in(OLD_NOTICES)}")
    op.drop_table("custody_movement")
    op.drop_table("custody_item")
    op.execute("DROP FUNCTION custody_item_guard()")
