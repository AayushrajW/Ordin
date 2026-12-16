"""The rank a post's holder has, by name (ADR 0043).

Revision ID: 0028_post_rank_code

`post.rank` stays the level the rank rules compare. `post.rank_code` names it: an
Assistant Police Inspector and a Police Sub-Inspector are both level 4, and the screen
should say which. Rows that already carry a level are named from it.
"""
import sqlalchemy as sa
from alembic import op

revision: str = "0028_post_rank_code"
down_revision: str = "0027_notice_email"
branch_labels = None
depends_on = None

BY_LEVEL = {1: "constable", 2: "head_constable", 3: "asi", 4: "sub_inspector", 5: "inspector",
            6: "acp", 7: "dcp", 8: "addl_cp", 9: "joint_cp", 10: "cp"}


def upgrade() -> None:
    op.add_column("post", sa.Column("rank_code", sa.Text(), nullable=True))
    for level, code in BY_LEVEL.items():
        op.execute(sa.text("UPDATE post SET rank_code = :c WHERE rank = :l").bindparams(c=code, l=level))
    # A senior police inspector at a station: what the SHO's post is called.
    op.execute("UPDATE post SET rank_code = 'senior_inspector' WHERE rank = 5 AND kind = 'sho'")


def downgrade() -> None:
    op.drop_column("post", "rank_code")
