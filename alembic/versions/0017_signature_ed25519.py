"""What an Ed25519 signature is bound to, beyond the HMAC's tuple (slice 12, A2).

Revision ID: 0017_signature_ed25519

`LocalEd25519Signer` binds the second digest (SHA3-512, migration 0016) and the id of
the public key that verifies it. Both are needed to rebuild the signed structure, so
both are stored. Nullable: HMAC signatures made before this bind neither. The table
stays append-only (migration 0015).
"""
import sqlalchemy as sa
from alembic import op

revision: str = "0017_signature_ed25519"
down_revision: str = "0016_version_sha3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("version_signature", sa.Column("content_sha3_512", sa.String(128), nullable=True))
    op.add_column("version_signature", sa.Column("key_id", sa.String(16), nullable=True))


def downgrade() -> None:
    op.drop_column("version_signature", "key_id")
    op.drop_column("version_signature", "content_sha3_512")
