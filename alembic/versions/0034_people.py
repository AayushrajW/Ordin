"""People on a case: who recorded them, the references they carry, and withdrawal (phase E2).

Revision ID: 0034_people

`party` was only ever filled by the seed. It now takes what an officer records: at most the
last four digits of an Aadhaar number, and references to records held elsewhere. Never a
biometric. The application may add a person and withdraw one; it can no longer change or
delete one.
"""
import sqlalchemy as sa
from alembic import op

revision: str = "0034_people"
down_revision: str = "0033_custody_place"
branch_labels = None
depends_on = None

APP_ROLE = "ordin_app"


def upgrade() -> None:
    for column in ("aadhaar_last4", "ncrb_reference", "external_reference"):
        op.add_column("party", sa.Column(column, sa.Text(), nullable=True))
    # Null for rows older than this migration: nobody was recorded as having entered them.
    op.add_column("party", sa.Column("recorded_by", sa.Uuid(), sa.ForeignKey("app_user.id"), nullable=True))
    op.add_column("party", sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=True))
    op.alter_column("party", "recorded_at", server_default=sa.func.now())
    op.add_column("party", sa.Column("withdrawn_by", sa.Uuid(), sa.ForeignKey("app_user.id"), nullable=True))
    op.add_column("party", sa.Column("withdrawn_at", sa.DateTime(timezone=True), nullable=True))
    op.create_check_constraint("ck_party_role", "party",
                               "role IN ('accused', 'victim', 'witness', 'complainant', 'other')")
    op.create_check_constraint("ck_party_aadhaar_last4", "party", "aadhaar_last4 ~ '^[0-9]{4}$'")
    for column in ("ncrb_reference", "external_reference"):
        op.create_check_constraint(f"ck_party_{column}", "party", f"length(btrim({column})) BETWEEN 1 AND 60")
    op.create_check_constraint("ck_party_withdrawn", "party", "(withdrawn_by IS NULL) = (withdrawn_at IS NULL)")
    op.create_index("ix_party_case", "party", ["case_id"])
    op.execute(f"REVOKE UPDATE, DELETE, TRUNCATE ON party FROM {APP_ROLE}")
    op.execute(f"GRANT UPDATE (withdrawn_by, withdrawn_at) ON party TO {APP_ROLE}")
    op.execute("""
        CREATE FUNCTION party_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
          IF OLD.withdrawn_at IS NOT NULL THEN
            RAISE EXCEPTION 'a person is withdrawn once';
          END IF;
          RETURN NEW;
        END $$""")
    op.execute("CREATE TRIGGER party_guard BEFORE UPDATE ON party FOR EACH ROW EXECUTE FUNCTION party_guard()")


def downgrade() -> None:
    op.execute("DROP TRIGGER party_guard ON party")
    op.execute("DROP FUNCTION party_guard()")
    op.execute(f"GRANT UPDATE, DELETE ON party TO {APP_ROLE}")
    op.drop_index("ix_party_case", "party")
    for name in ("ck_party_withdrawn", "ck_party_external_reference", "ck_party_ncrb_reference",
                 "ck_party_aadhaar_last4", "ck_party_role"):
        op.drop_constraint(name, "party", type_="check")
    for column in ("withdrawn_at", "withdrawn_by", "recorded_at", "recorded_by", "external_reference",
                   "ncrb_reference", "aadhaar_last4"):
        op.drop_column("party", column)
