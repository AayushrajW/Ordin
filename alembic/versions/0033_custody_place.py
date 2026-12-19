"""Where a seized object is kept: room, rack and shelf (phase E2).

Revision ID: 0033_custody_place

Three columns on `custody_movement` and one more kind of entry, `placed`. The register stays
append-only: an object moved to another shelf gets a new entry, and its earlier shelf stays
written. Where an object is now is read from its entries (domain/custody.place_of), so there
is no second copy to disagree with them.
"""
import sqlalchemy as sa
from alembic import op

revision: str = "0033_custody_place"
down_revision: str = "0031_admin_account_proposals"
branch_labels = None
depends_on = None

OLD = ("received", "sent_out", "returned", "released", "destroyed", "lab_received")
NEW = (*OLD, "placed")


def _in(values) -> str:
    return "(" + ", ".join(f"'{v}'" for v in values) + ")"


def upgrade() -> None:
    for column in ("room", "rack", "shelf"):
        op.add_column("custody_movement", sa.Column(column, sa.Text(), nullable=True))
        op.create_check_constraint(f"ck_custody_{column}", "custody_movement",
                                   f"{column} IS NULL OR length(btrim({column})) BETWEEN 1 AND 40")
    op.create_check_constraint("ck_custody_place_whole", "custody_movement",
                               "(rack IS NULL OR room IS NOT NULL) AND (shelf IS NULL OR rack IS NOT NULL)")
    op.create_check_constraint("ck_custody_place_kind", "custody_movement",
                               "(room IS NULL OR kind IN ('received', 'returned', 'placed')) "
                               "AND (kind <> 'placed' OR room IS NOT NULL)")
    op.drop_constraint("ck_custody_kind", "custody_movement", type_="check")
    op.create_check_constraint("ck_custody_kind", "custody_movement", f"kind IN {_in(NEW)}")


def downgrade() -> None:
    op.execute("DELETE FROM custody_movement WHERE kind = 'placed'")
    op.drop_constraint("ck_custody_kind", "custody_movement", type_="check")
    op.create_check_constraint("ck_custody_kind", "custody_movement", f"kind IN {_in(OLD)}")
    op.drop_constraint("ck_custody_place_kind", "custody_movement", type_="check")
    op.drop_constraint("ck_custody_place_whole", "custody_movement", type_="check")
    for column in ("shelf", "rack", "room"):
        op.drop_constraint(f"ck_custody_{column}", "custody_movement", type_="check")
        op.drop_column("custody_movement", column)
