"""Alerts by e-mail, when a mail server is configured (slice 14 P8, ADR 0042).

Revision ID: 0027_notice_email

`notice.emailed_at`: when the worker handed the notice to the mail server. Null means not
yet sent - or never, where no mail server is configured, which is the default. The app
role may set this one column and nothing else on a notice.
"""
import sqlalchemy as sa
from alembic import op

revision: str = "0027_notice_email"
down_revision: str = "0026_external_routes"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("notice", sa.Column("emailed_at", sa.DateTime(timezone=True), nullable=True))
    # Everything already written counts as dealt with: switching mail on later must not
    # send every alert ever raised.
    op.execute("UPDATE notice SET emailed_at = created_at")
    op.execute("GRANT UPDATE (emailed_at) ON notice TO ordin_app")
    op.create_index("ix_notice_unmailed", "notice", ["created_at"], postgresql_where=sa.text("emailed_at IS NULL"))


def downgrade() -> None:
    op.drop_index("ix_notice_unmailed", "notice")
    op.drop_column("notice", "emailed_at")
