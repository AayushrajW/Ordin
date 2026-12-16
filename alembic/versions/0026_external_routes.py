"""Routes out of the police: prosecutor, forensic lab, court (slice 14, P7; ADR 0041).

Revision ID: 0026_external_routes

- `access_grant.kind`: `read` (every grant so far: redacted copies) or `prosecution`, the
  grant the system issues to the zone's prosecutor when a case is filed. Still a grant:
  case-scoped, purpose-limited, expiring, logged - cross-organization access is never a
  role.
- `custody_movement.to_post_id`: an item sent to a lab or court post chosen from a list,
  not a typed name. Movement kind `lab_received`: the lab acknowledges it.
- `court_bundle` / `court_bundle_version`: a frozen set of versions sent to a court post.
  Written once; only withdrawal (`revoked_at`) changes afterwards.
"""
import sqlalchemy as sa
from alembic import op

revision: str = "0026_external_routes"
down_revision: str = "0025_custody_register"
branch_labels = None
depends_on = None

APP_ROLE = "ordin_app"
OLD_MOVES = ("received", "sent_out", "returned", "released", "destroyed")
NEW_MOVES = (*OLD_MOVES, "lab_received")
OLD_NOTICES = ("identity_unmasked", "seal_broken", "diary_submitted", "diary_returned", "diary_locked",
               "transfer_requested", "transfer_accepted", "transfer_declined", "transfer_cancelled", "access_given",
               "custody_awaited")
NEW_NOTICES = (*OLD_NOTICES, "prosecution_opened", "lab_dispatched", "bundle_received")


def _in(values) -> str:
    return "(" + ", ".join(f"'{v}'" for v in values) + ")"


def upgrade() -> None:
    op.add_column("access_grant", sa.Column("kind", sa.Text(), nullable=False, server_default="read"))
    op.create_check_constraint("ck_grant_kind", "access_grant", "kind IN ('read', 'prosecution')")

    op.add_column("custody_movement", sa.Column("to_post_id", sa.Uuid(), sa.ForeignKey("post.id"), nullable=True))
    op.drop_constraint("ck_custody_kind", "custody_movement", type_="check")
    op.create_check_constraint("ck_custody_kind", "custody_movement", f"kind IN {_in(NEW_MOVES)}")
    op.drop_constraint("ck_custody_seal", "custody_movement", type_="check")
    op.create_check_constraint("ck_custody_seal", "custody_movement",
                               "kind NOT IN ('received', 'returned', 'lab_received') OR seal_intact IS NOT NULL")
    op.create_index("ix_custody_movement_to_post", "custody_movement", ["to_post_id"])

    op.create_table(
        "court_bundle",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("case_id", sa.Uuid(), sa.ForeignKey("case_record.id"), nullable=False),
        sa.Column("court_post_id", sa.Uuid(), sa.ForeignKey("post.id"), nullable=False),
        sa.Column("sent_by", sa.Uuid(), sa.ForeignKey("app_user.id"), nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_by", sa.Uuid(), sa.ForeignKey("app_user.id"), nullable=True),
    )
    op.create_index("ix_court_bundle_post", "court_bundle", ["court_post_id"])
    op.create_table(
        "court_bundle_version",
        sa.Column("bundle_id", sa.Uuid(), sa.ForeignKey("court_bundle.id"), primary_key=True),
        sa.Column("version_id", sa.Uuid(), sa.ForeignKey("document_version.id"), primary_key=True),
    )
    for table in ("court_bundle", "court_bundle_version"):
        op.execute(f"GRANT SELECT, INSERT ON {table} TO {APP_ROLE}")
        op.execute(f"REVOKE UPDATE, DELETE, TRUNCATE ON {table} FROM {APP_ROLE}")
    op.execute(f"GRANT UPDATE (revoked_at, revoked_by) ON court_bundle TO {APP_ROLE}")
    op.execute("""
        CREATE FUNCTION court_bundle_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
          IF OLD.revoked_at IS NOT NULL THEN
            RAISE EXCEPTION 'a withdrawn bundle stays withdrawn';
          END IF;
          RETURN NEW;
        END $$""")
    op.execute("CREATE TRIGGER court_bundle_guard BEFORE UPDATE ON court_bundle "
               "FOR EACH ROW EXECUTE FUNCTION court_bundle_guard()")

    op.drop_constraint("ck_notice_kind", "notice", type_="check")
    op.create_check_constraint("ck_notice_kind", "notice", f"kind IN {_in(NEW_NOTICES)}")


def downgrade() -> None:
    op.execute(f"DELETE FROM notice WHERE kind NOT IN {_in(OLD_NOTICES)}")
    op.drop_constraint("ck_notice_kind", "notice", type_="check")
    op.create_check_constraint("ck_notice_kind", "notice", f"kind IN {_in(OLD_NOTICES)}")
    op.drop_table("court_bundle_version")
    op.drop_table("court_bundle")
    op.execute("DROP FUNCTION court_bundle_guard()")
    op.execute("DELETE FROM custody_movement WHERE kind = 'lab_received'")
    op.drop_index("ix_custody_movement_to_post", "custody_movement")
    op.drop_constraint("ck_custody_seal", "custody_movement", type_="check")
    op.create_check_constraint("ck_custody_seal", "custody_movement",
                               "kind NOT IN ('received', 'returned') OR seal_intact IS NOT NULL")
    op.drop_constraint("ck_custody_kind", "custody_movement", type_="check")
    op.create_check_constraint("ck_custody_kind", "custody_movement", f"kind IN {_in(OLD_MOVES)}")
    op.drop_column("custody_movement", "to_post_id")
    op.execute("DELETE FROM access_grant WHERE kind = 'prosecution'")
    op.drop_constraint("ck_grant_kind", "access_grant", type_="check")
    op.drop_column("access_grant", "kind")
