"""Postings, supervisory scope and document classification (slice 14, P1-P3).

Revision ID: 0022_postings_and_levels

- `post.kind` says what a post does (io, writer, sho, malkhana, sdpo, sp, dig, fsl,
  prosecutor, court, unit_admin, auditor, reviewer, records_officer) and `post.rank` its
  rank. What each kind may do is policy (policies/capabilities.v1.yaml), never code.
- `jurisdiction.parent_id` / `jurisdiction.level` make stations part of subdivisions and
  districts, so an SDPO or SP post reads across the stations beneath it.
- `case_assignment.post_id` and `access_grant.post_id`: access is made through a posting
  and applies only while its holder still holds that post. A designation passes to the
  next person placed there; a grant, which is limited to a stated purpose, just ends.
  A trigger fills the column, so no insert path can forget it - and a row without one
  matches nobody, so forgetting it would deny rather than open.
- `case_record.offence_tags`: enumerated tags (it_act, pocso, sexual_offence, juvenile,
  informant) that later rules read; none is free text.
- `document.level`: L0 open .. L3 protected identity, on the document, not the person.
  `document_level_change` keeps every change with its reason; append-only.
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0022_postings_and_levels"
down_revision: str = "0021_account_recovery"
branch_labels = None
depends_on = None

APP_ROLE = "ordin_app"
KINDS = ("io", "writer", "sho", "malkhana", "sdpo", "sp", "dig", "fsl", "prosecutor", "court",
         "unit_admin", "auditor", "reviewer", "records_officer")


OLD_CLASSES = ("fir", "statement", "forensic_report", "charge_sheet", "court_order", "other")
NEW_CLASSES = (*OLD_CLASSES, "case_diary", "cdr")


def _quoted(values) -> str:
    return ",".join(f"'{v}'" for v in values)


def upgrade() -> None:
    op.add_column("post", sa.Column("kind", sa.Text(), nullable=False, server_default="io"))
    op.add_column("post", sa.Column("rank", sa.SmallInteger(), nullable=True))
    op.create_check_constraint("ck_post_kind", "post", "kind IN (" + ",".join(f"'{k}'" for k in KINDS) + ")")
    op.execute("UPDATE post SET kind = 'unit_admin' WHERE is_administrative")
    op.execute("UPDATE post SET kind = 'reviewer' WHERE is_reviewer")
    op.execute("UPDATE post SET kind = 'sho', rank = 5 WHERE title ILIKE 'Station House Officer%'")
    op.execute("UPDATE post SET kind = 'prosecutor' WHERE title ILIKE '%Prosecutor%'")
    op.execute("UPDATE post SET rank = 4 WHERE kind = 'io' AND title ILIKE 'Sub-Inspector%'")
    op.execute("UPDATE post SET rank = 5 WHERE kind = 'io' AND title ILIKE 'Inspector%'")

    # Backfilled through a temporary default, then left with none: an insert that does not
    # say what a post is for must fail, not quietly create an investigating officer.
    op.alter_column("post", "kind", server_default=None)

    op.add_column("jurisdiction", sa.Column("parent_id", sa.Uuid(), sa.ForeignKey("jurisdiction.id"), nullable=True))
    op.add_column("jurisdiction", sa.Column("level", sa.Text(), nullable=False, server_default="station"))
    op.create_check_constraint("ck_jurisdiction_level", "jurisdiction",
                               "level IN ('station', 'subdivision', 'district', 'range', 'state')")

    op.add_column("case_assignment", sa.Column("post_id", sa.Uuid(), sa.ForeignKey("post.id"), nullable=True))
    op.add_column("access_grant", sa.Column("post_id", sa.Uuid(), sa.ForeignKey("post.id"), nullable=True))
    op.execute("UPDATE case_assignment a SET post_id = u.post_id FROM app_user u WHERE u.id = a.user_id")
    op.execute("UPDATE access_grant g SET post_id = u.post_id FROM app_user u WHERE u.id = g.grantee_id")
    for table, person in (("case_assignment", "user_id"), ("access_grant", "grantee_id")):
        op.execute(
            f"CREATE FUNCTION {table}_record_post() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN "
            f"IF NEW.post_id IS NULL THEN "
            f"SELECT u.post_id INTO NEW.post_id FROM app_user u WHERE u.id = NEW.{person}; END IF; "
            f"RETURN NEW; END $$")
        op.execute(f"CREATE TRIGGER {table}_record_post BEFORE INSERT ON {table} "
                   f"FOR EACH ROW EXECUTE FUNCTION {table}_record_post()")

    op.add_column("case_record", sa.Column("offence_tags", postgresql.ARRAY(sa.Text()), nullable=False,
                                           server_default="{}"))
    op.create_check_constraint(
        "ck_case_offence_tags", "case_record",
        "offence_tags <@ ARRAY['it_act','pocso','sexual_offence','juvenile','informant']::text[]")

    # Two classes the level rules name: the case diary and call-detail records.
    op.drop_constraint("ck_document_class", "document", type_="check")
    op.create_check_constraint("ck_document_class", "document", f"doc_class IN ({_quoted(NEW_CLASSES)})")

    op.add_column("document", sa.Column("level", sa.SmallInteger(), nullable=False, server_default="1"))
    op.execute("UPDATE document SET level = 2 WHERE doc_class = 'statement'")
    op.create_check_constraint("ck_document_level", "document", "level BETWEEN 0 AND 3")
    op.create_table(
        "document_level_change",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("document_id", sa.Uuid(), sa.ForeignKey("document.id"), nullable=False),
        sa.Column("from_level", sa.SmallInteger(), nullable=False),
        sa.Column("to_level", sa.SmallInteger(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("actor_id", sa.Uuid(), sa.ForeignKey("app_user.id"), nullable=False),
        sa.Column("changed_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("length(trim(reason)) >= 10", name="ck_level_change_reason"),
    )
    op.execute(f"GRANT SELECT, INSERT ON document_level_change TO {APP_ROLE}")
    op.execute(f"REVOKE UPDATE, DELETE, TRUNCATE ON document_level_change FROM {APP_ROLE}")


def downgrade() -> None:
    op.drop_table("document_level_change")
    op.drop_constraint("ck_document_level", "document", type_="check")
    op.drop_column("document", "level")
    op.drop_constraint("ck_document_class", "document", type_="check")
    op.execute(f"UPDATE document SET doc_class = 'other' WHERE doc_class NOT IN ({_quoted(OLD_CLASSES)})")
    op.create_check_constraint("ck_document_class", "document", f"doc_class IN ({_quoted(OLD_CLASSES)})")
    op.drop_constraint("ck_case_offence_tags", "case_record", type_="check")
    op.drop_column("case_record", "offence_tags")
    for table in ("case_assignment", "access_grant"):
        op.execute(f"DROP TRIGGER {table}_record_post ON {table}")
        op.execute(f"DROP FUNCTION {table}_record_post()")
    op.drop_column("access_grant", "post_id")
    op.drop_column("case_assignment", "post_id")
    op.drop_constraint("ck_jurisdiction_level", "jurisdiction", type_="check")
    op.drop_column("jurisdiction", "level")
    op.drop_column("jurisdiction", "parent_id")
    op.drop_constraint("ck_post_kind", "post", type_="check")
    op.drop_column("post", "rank")
    op.drop_column("post", "kind")
