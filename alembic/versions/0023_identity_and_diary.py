"""Protected identities, the notices they raise, and the case diary (slice 14, P4-P5).

Revision ID: 0023_identity_and_diary

- `identity_unmask`: one person, one document (or the case's diary), one written reason,
  one window. Append-only: a reason cannot be tidied away afterwards.
- `notice`: something a post should look at - an unmask, a broken seal, a diary entry
  waiting for its lock. Carries ids only. The application may mark one seen and may
  change nothing else.
- `diary_entry` / `diary_version`: an entry is written, submitted and locked; after that
  it is corrected by a further version. **A trigger refuses any change to a locked row**,
  so "cannot be edited once locked" does not rest on the application remembering.
"""
import sqlalchemy as sa
from alembic import op

revision: str = "0023_identity_and_diary"
down_revision: str = "0022_postings_and_levels"
branch_labels = None
depends_on = None

APP_ROLE = "ordin_app"


def upgrade() -> None:
    op.create_table(
        "identity_unmask",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("case_id", sa.Uuid(), sa.ForeignKey("case_record.id"), nullable=False),
        # NULL: the case's diary rather than one document.
        sa.Column("document_id", sa.Uuid(), sa.ForeignKey("document.id"), nullable=True),
        sa.Column("actor_id", sa.Uuid(), sa.ForeignKey("app_user.id"), nullable=False),
        sa.Column("post_id", sa.Uuid(), sa.ForeignKey("post.id"), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("declared_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("length(btrim(reason)) >= 20", name="ck_unmask_reason"),
        sa.CheckConstraint("expires_at > declared_at", name="ck_unmask_window"),
    )
    op.create_index("ix_identity_unmask_lookup", "identity_unmask",
                    ["actor_id", "document_id", "case_id", "expires_at"])
    op.execute(f"GRANT SELECT, INSERT ON identity_unmask TO {APP_ROLE}")
    op.execute(f"REVOKE UPDATE, DELETE, TRUNCATE ON identity_unmask FROM {APP_ROLE}")

    op.create_table(
        "notice",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("kind", sa.Text(), nullable=False),
        # The post it is for; whoever holds the post reads it. NULL: nobody supervises
        # this actor, so it falls to the administrator.
        sa.Column("recipient_post_id", sa.Uuid(), sa.ForeignKey("post.id"), nullable=True),
        # Narrows it to one holder of a shared post.
        sa.Column("recipient_user_id", sa.Uuid(), sa.ForeignKey("app_user.id"), nullable=True),
        sa.Column("case_id", sa.Uuid(), sa.ForeignKey("case_record.id"), nullable=False),
        sa.Column("actor_id", sa.Uuid(), sa.ForeignKey("app_user.id"), nullable=False),
        sa.Column("object_id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("seen_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("seen_by", sa.Uuid(), sa.ForeignKey("app_user.id"), nullable=True),
        sa.CheckConstraint(
            "kind IN ('identity_unmasked', 'seal_broken', 'diary_submitted', 'diary_returned', 'diary_locked')",
            name="ck_notice_kind"),
    )
    op.create_index("ix_notice_recipient", "notice", ["recipient_post_id", "seen_at"])
    op.execute(f"GRANT SELECT, INSERT ON notice TO {APP_ROLE}")
    op.execute(f"REVOKE UPDATE, DELETE, TRUNCATE ON notice FROM {APP_ROLE}")
    op.execute(f"GRANT UPDATE (seen_at, seen_by) ON notice TO {APP_ROLE}")

    op.create_table(
        "diary_entry",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("case_id", sa.Uuid(), sa.ForeignKey("case_record.id"), nullable=False),
        sa.Column("entry_no", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("case_id", "entry_no", name="uq_diary_entry_no"),
    )
    op.execute(f"GRANT SELECT, INSERT ON diary_entry TO {APP_ROLE}")
    op.execute(f"REVOKE UPDATE, DELETE, TRUNCATE ON diary_entry FROM {APP_ROLE}")

    op.create_table(
        "diary_version",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("entry_id", sa.Uuid(), sa.ForeignKey("diary_entry.id"), nullable=False),
        sa.Column("version_no", sa.Integer(), nullable=False),
        sa.Column("state", sa.Text(), nullable=False, server_default="draft"),
        sa.Column("entry_date", sa.Date(), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        # Why a locked entry is being corrected. Required from version 2 on.
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("author_id", sa.Uuid(), sa.ForeignKey("app_user.id"), nullable=False),
        sa.Column("post_id", sa.Uuid(), sa.ForeignKey("post.id"), nullable=False),
        sa.Column("written_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("return_remark", sa.Text(), nullable=True),
        sa.Column("locked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("locked_by", sa.Uuid(), sa.ForeignKey("app_user.id"), nullable=True),
        sa.Column("body_sha256", sa.Text(), nullable=True),
        # The locked entry, typeset and filed as a case_diary document: signed, anchored
        # and verified by the same thread as every other piece of evidence.
        sa.Column("document_version_id", sa.Uuid(), sa.ForeignKey("document_version.id"), nullable=True),
        sa.UniqueConstraint("entry_id", "version_no", name="uq_diary_version_no"),
        sa.CheckConstraint("state IN ('draft', 'submitted', 'locked')", name="ck_diary_state"),
        sa.CheckConstraint("length(btrim(body)) > 0", name="ck_diary_body"),
        sa.CheckConstraint("version_no = 1 OR (reason IS NOT NULL AND length(btrim(reason)) >= 10)",
                           name="ck_diary_reason"),
        sa.CheckConstraint(
            "(state = 'locked') = (locked_at IS NOT NULL AND locked_by IS NOT NULL "
            "  AND body_sha256 IS NOT NULL AND document_version_id IS NOT NULL)",
            name="ck_diary_lock_complete"),
    )
    # One open correction at a time: two would each claim to supersede the same text.
    op.execute("CREATE UNIQUE INDEX uq_diary_one_open ON diary_version (entry_id) WHERE state <> 'locked'")
    op.execute("""
        CREATE FUNCTION diary_version_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
          IF TG_OP = 'INSERT' THEN
            IF NEW.state <> 'draft' THEN
              RAISE EXCEPTION 'a diary version begins as a draft';
            END IF;
            RETURN NEW;
          END IF;
          IF OLD.state = 'locked' THEN
            RAISE EXCEPTION 'a locked diary version cannot be changed';
          END IF;
          IF NEW.id <> OLD.id OR NEW.entry_id <> OLD.entry_id OR NEW.version_no <> OLD.version_no THEN
            RAISE EXCEPTION 'a diary version keeps its identity';
          END IF;
          IF OLD.state = 'submitted' AND (NEW.body <> OLD.body OR NEW.entry_date <> OLD.entry_date
               OR NEW.author_id <> OLD.author_id OR NEW.reason IS DISTINCT FROM OLD.reason) THEN
            RAISE EXCEPTION 'a submitted diary version is returned before it is edited';
          END IF;
          IF NEW.state = 'locked' AND OLD.state <> 'submitted' THEN
            RAISE EXCEPTION 'only a submitted diary version is locked';
          END IF;
          RETURN NEW;
        END $$""")
    op.execute("CREATE TRIGGER diary_version_guard BEFORE INSERT OR UPDATE ON diary_version "
               "FOR EACH ROW EXECUTE FUNCTION diary_version_guard()")
    op.execute(f"GRANT SELECT, INSERT, UPDATE ON diary_version TO {APP_ROLE}")
    op.execute(f"REVOKE DELETE, TRUNCATE ON diary_version FROM {APP_ROLE}")


def downgrade() -> None:
    op.drop_table("diary_version")
    op.execute("DROP FUNCTION diary_version_guard()")
    op.drop_table("diary_entry")
    op.drop_table("notice")
    op.drop_table("identity_unmask")
