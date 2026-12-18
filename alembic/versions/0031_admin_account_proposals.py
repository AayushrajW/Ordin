"""Acts on an administrator's account are proposals too (ADR 0049, policies/admin.v3).

Revision ID: 0031_admin_account_proposals

Every administrative post sits at the root of its tree (0030), so every administrator is
within every other's area. A temporary password, a second-factor change, a suspension or a
restoration of an administrator's account was one person's act, and one compromised
administrator could take over another and approve its own proposals as "the second
person". These acts now wait for a second administrator: a new proposal kind,
`admin_account`, and a new order kind of the same name for the register.

Constraints only; no row changes.
"""
from alembic import op

revision: str = "0031_admin_account_proposals"
down_revision: str = "0030_production_admin"
branch_labels = None
depends_on = None

ORDER_KINDS = ("placement", "rank", "designation", "undesignation", "grant", "revocation",
               "disposal", "admin_placement", "admin_account")
PROPOSAL_KINDS = ("admin_placement", "disposal", "admin_account")


def _in(values) -> str:
    return ", ".join(f"'{v}'" for v in values)


def upgrade() -> None:
    op.drop_constraint("ck_administrative_order_kind", "administrative_order", type_="check")
    op.create_check_constraint("ck_administrative_order_kind", "administrative_order",
                               f"kind IN ({_in(ORDER_KINDS)})")
    op.drop_constraint("ck_administrative_proposal_kind", "administrative_proposal", type_="check")
    op.create_check_constraint("ck_administrative_proposal_kind", "administrative_proposal",
                               f"kind IN ({_in(PROPOSAL_KINDS)})")


def downgrade() -> None:
    # Refuses if any row of the new kind exists, which is the honest outcome: those rows
    # are records and are not deleted to make a downgrade fit.
    op.drop_constraint("ck_administrative_proposal_kind", "administrative_proposal", type_="check")
    op.create_check_constraint("ck_administrative_proposal_kind", "administrative_proposal",
                               f"kind IN ({_in(PROPOSAL_KINDS[:-1])})")
    op.drop_constraint("ck_administrative_order_kind", "administrative_order", type_="check")
    op.create_check_constraint("ck_administrative_order_kind", "administrative_order",
                               f"kind IN ({_in(ORDER_KINDS[:-1])})")
