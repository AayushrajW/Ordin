"""A second, independent digest on every version: SHA3-512 (slice 12, A1).

Revision ID: 0016_version_sha3

SHA-256 stays the anchored digest - invariant 4 fixes the anchor row's shape and it is
not widened. SHA3-512 is a different construction (Keccak, not Merkle-Damgard), so a
collision crafted against one does not carry to the other: bytes must match both.

Nullable, because versions recorded before this have no second digest and computing
one now would mean decrypting every blob inside a migration. Those versions are judged
on SHA-256 alone, and the screen says "not recorded" rather than implying otherwise.
"""
import sqlalchemy as sa
from alembic import op

revision: str = "0016_version_sha3"
down_revision: str = "0015_version_signature"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("document_version", sa.Column("sha3_512", sa.String(128), nullable=True))
    op.create_check_constraint(
        "ck_document_version_sha3_512_hex",
        "document_version",
        "sha3_512 IS NULL OR sha3_512 ~ '^[0-9a-f]{128}$'",
    )


def downgrade() -> None:
    op.drop_constraint("ck_document_version_sha3_512_hex", "document_version", type_="check")
    op.drop_column("document_version", "sha3_512")
