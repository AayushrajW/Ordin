"""Demonstration accounts: an administrator in explore mode may act as one (ADR 0055).

Revision ID: 0035_demo_accounts

`is_demo` is set when the account is made, by the owner's role, and never again: the
application cannot turn a real officer's account into one somebody else may act as. A demo
account has no password, so nobody signs in as it.
"""
import sqlalchemy as sa
from alembic import op

revision: str = "0035_demo_accounts"
down_revision: str = "0034_people"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("app_user", sa.Column("is_demo", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.create_check_constraint("ck_user_demo_no_password", "app_user", "NOT is_demo OR password_hash IS NULL")
    op.execute("""
        CREATE FUNCTION app_user_demo_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
          IF TG_OP = 'UPDATE' AND NEW.is_demo IS DISTINCT FROM OLD.is_demo THEN
            RAISE EXCEPTION 'an account is a demonstration account from the start or never';
          END IF;
          IF TG_OP = 'INSERT' AND NEW.is_demo AND current_user = 'ordin_app' THEN
            RAISE EXCEPTION 'the application does not make demonstration accounts';
          END IF;
          RETURN NEW;
        END $$""")
    op.execute("CREATE TRIGGER app_user_demo_guard BEFORE INSERT OR UPDATE ON app_user "
               "FOR EACH ROW EXECUTE FUNCTION app_user_demo_guard()")


def downgrade() -> None:
    op.execute("DROP TRIGGER app_user_demo_guard ON app_user")
    op.execute("DROP FUNCTION app_user_demo_guard()")
    op.drop_constraint("ck_user_demo_no_password", "app_user", type_="check")
    op.drop_column("app_user", "is_demo")
