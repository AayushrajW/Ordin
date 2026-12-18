"""The production administrator: the order behind every act, and two people for two acts
(ADR 0049, docs/PLAN-PRODUCTION-ADMIN.md).

Revision ID: 0030_production_admin

- `administrative_order`: the office order an administrative act cites (placement, rank,
  designation, undesignation, grant, revocation, disposal, administrative placement), who
  acted on it, and when. Append-only for the application: SELECT and INSERT, nothing else.
  `jurisdiction_ids` are the places the act touched, so the register can be shown to the
  administrators of those places and nobody else (invariant 1).
- `administrative_proposal`: one administrator proposes placing somebody on an
  administrative post, or disposing of a version; a different one approves. The payload
  carries ids and codes only. The application may change a proposal's status, decider and
  decision time, and nothing else about it.
- Every administrative post moves to the root of its jurisdiction's tree, so that the
  administrators of today keep the reach they had when scope did not exist.

The audit chain is not touched (invariant 4): its fixed fields name the act, and the
order lives beside it.
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0030_production_admin"
down_revision: str = "0029_ocr_training"
branch_labels = None
depends_on = None

APP_ROLE = "ordin_app"

ORDER_KINDS = ("placement", "rank", "designation", "undesignation", "grant", "revocation",
               "disposal", "admin_placement")

# Walk parent_id up to the top. UNION, not UNION ALL, and a depth cap: a cycle in the
# parent links ends the walk instead of running for ever.
MOVE_ADMINISTRATIVE_POSTS_TO_ROOT = """
WITH RECURSIVE up AS (
    SELECT p.id AS post_id, j.id AS jurisdiction_id, j.parent_id, 0 AS depth
      FROM post p JOIN jurisdiction j ON j.id = p.jurisdiction_id
     WHERE p.is_administrative
    UNION
    SELECT up.post_id, j.id, j.parent_id, up.depth + 1
      FROM up JOIN jurisdiction j ON j.id = up.parent_id
     WHERE up.depth < 32
), root AS (
    SELECT DISTINCT ON (post_id) post_id, jurisdiction_id
      FROM up ORDER BY post_id, depth DESC
)
UPDATE post p SET jurisdiction_id = root.jurisdiction_id
  FROM root WHERE p.id = root.post_id AND p.jurisdiction_id <> root.jurisdiction_id
"""


def upgrade() -> None:
    kinds = ", ".join(f"'{k}'" for k in ORDER_KINDS)
    op.create_table(
        "administrative_order",
        sa.Column("id", sa.Uuid(), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("reference", sa.Text(), nullable=False),
        sa.Column("object_type", sa.Text(), nullable=False),
        sa.Column("object_id", sa.Text(), nullable=False),
        sa.Column("jurisdiction_ids", postgresql.ARRAY(sa.Uuid()), nullable=False,
                  server_default=sa.text("'{}'::uuid[]")),
        sa.Column("issued_by", sa.Uuid(), sa.ForeignKey("app_user.id"), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint(f"kind IN ({kinds})", name="ck_administrative_order_kind"),
        sa.CheckConstraint("reference = btrim(reference) AND char_length(reference) BETWEEN 3 AND 80",
                           name="ck_administrative_order_reference"),
    )
    op.create_index("ix_administrative_order_object", "administrative_order", ["object_id", "at"])
    op.create_index("ix_administrative_order_at", "administrative_order", ["at"])
    op.execute(f"GRANT SELECT, INSERT ON administrative_order TO {APP_ROLE}")
    op.execute(f"REVOKE UPDATE, DELETE, TRUNCATE ON administrative_order FROM {APP_ROLE}")

    op.create_table(
        "administrative_proposal",
        sa.Column("id", sa.Uuid(), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("payload", postgresql.JSONB(), nullable=False),
        sa.Column("order_reference", sa.Text(), nullable=False),
        sa.Column("proposed_by", sa.Uuid(), sa.ForeignKey("app_user.id"), nullable=False),
        sa.Column("proposed_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.text("now() + interval '7 days'")),
        sa.Column("status", sa.Text(), nullable=False, server_default="pending"),
        sa.Column("decided_by", sa.Uuid(), sa.ForeignKey("app_user.id"), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("kind IN ('admin_placement', 'disposal')", name="ck_administrative_proposal_kind"),
        sa.CheckConstraint("status IN ('pending', 'approved', 'withdrawn', 'expired')",
                           name="ck_administrative_proposal_status"),
        sa.CheckConstraint("order_reference = btrim(order_reference) "
                           "AND char_length(order_reference) BETWEEN 3 AND 80",
                           name="ck_administrative_proposal_reference"),
        # Two people: whoever decides is never whoever proposed. A withdrawal is the
        # proposer's own and leaves decided_by empty.
        sa.CheckConstraint("decided_by IS NULL OR decided_by <> proposed_by",
                           name="ck_administrative_proposal_two_people"),
        sa.CheckConstraint("status <> 'approved' OR (decided_by IS NOT NULL AND decided_at IS NOT NULL)",
                           name="ck_administrative_proposal_approved_by"),
        sa.CheckConstraint("expires_at > proposed_at", name="ck_administrative_proposal_expiry"),
    )
    op.create_index("ix_administrative_proposal_status", "administrative_proposal", ["status", "proposed_at"])
    op.execute(f"GRANT SELECT, INSERT ON administrative_proposal TO {APP_ROLE}")
    op.execute(f"REVOKE UPDATE, DELETE, TRUNCATE ON administrative_proposal FROM {APP_ROLE}")
    op.execute(f"GRANT UPDATE (status, decided_by, decided_at) ON administrative_proposal TO {APP_ROLE}")

    op.execute(MOVE_ADMINISTRATIVE_POSTS_TO_ROOT)


def downgrade() -> None:
    # The posts are not moved back: where they sat before is not recorded, and a narrower
    # reach is not something to restore by guesswork.
    op.drop_table("administrative_proposal")
    op.drop_table("administrative_order")
