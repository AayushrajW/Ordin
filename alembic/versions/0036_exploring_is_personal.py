"""Exploring, and stepping into other posts, belongs to named administrators (ADR 0056).

Revision ID: 0036_exploring_is_personal

It used to come with any administrative post while ORDIN_ADMIN_EXPLORE was on, so an account
made an administrator from the Administration screen received it too. Now it is a flag on the
account that the application's role can neither give nor copy. The administrators there when
this runs keep it.
"""
import sqlalchemy as sa
from alembic import op

revision: str = "0036_exploring_is_personal"
down_revision: str = "0035_demo_accounts"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("app_user", sa.Column("may_explore", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.execute("UPDATE app_user u SET may_explore = true FROM post p "
               "WHERE p.id = u.post_id AND p.is_administrative AND u.is_active")
    op.execute("""
        CREATE FUNCTION app_user_explore_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
          IF current_user = 'ordin_app' AND NEW.may_explore
             AND (TG_OP = 'INSERT' OR NOT OLD.may_explore) THEN
            RAISE EXCEPTION 'the application does not give exploring to an account';
          END IF;
          RETURN NEW;
        END $$""")
    op.execute("CREATE TRIGGER app_user_explore_guard BEFORE INSERT OR UPDATE ON app_user "
               "FOR EACH ROW EXECUTE FUNCTION app_user_explore_guard()")


def downgrade() -> None:
    op.execute("DROP TRIGGER app_user_explore_guard ON app_user")
    op.execute("DROP FUNCTION app_user_explore_guard()")
    op.drop_column("app_user", "may_explore")
