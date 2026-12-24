"""A version remembers its anchors, and the application cannot rewrite its digests (ADR 0060).

Revision ID: 0037_integrity_hardening

Experiment E4 found two holes. The application's role could UPDATE any column of
`document_version`, and changing `sha256` read UNAVAILABLE rather than MISMATCH (row 5). Nothing
on a version said it had been anchored, so deleting the newest anchors read PENDING (row 8).

- `anchored_seq` and `original_anchored_seq`: the anchor rows a version was given. Filled in from
  `anchor_record` before the guard exists, then written by `LocalAnchorStore.anchor` itself.
- The application's role loses UPDATE on the table and DELETE altogether, and gets back UPDATE on
  the columns it changes. A column-level revoke would not remove a table-level grant.
- A trigger allows only the transitions the code makes. **The owner role is a superuser and can
  switch it off**: this stops the application's role and a careless DBA, not a determined one.

Idempotent where a restore of an older dump could leave pieces behind (ADR 0060, consequences).
"""
import sqlalchemy as sa
from alembic import op

revision: str = "0037_integrity_hardening"
down_revision: str = "0036_exploring_is_personal"
branch_labels = None
depends_on = None

APP_ROLE = "ordin_app"
APP_COLUMNS = ("lifecycle_state, working_copy, not_read_reason, access_class, "
               "sha256, sha3_512, anchored_seq, original_anchored_seq")

GUARD = r"""
CREATE OR REPLACE FUNCTION document_version_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- What a version is never changes.
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.document_id IS DISTINCT FROM OLD.document_id
     OR NEW.version_no IS DISTINCT FROM OLD.version_no
     OR NEW.derived_from_version_id IS DISTINCT FROM OLD.derived_from_version_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.source_sha256 IS DISTINCT FROM OLD.source_sha256
     OR NEW.metadata_sha256 IS DISTINCT FROM OLD.metadata_sha256
     OR NEW.redaction_manifest_hash IS DISTINCT FROM OLD.redaction_manifest_hash
     OR NEW.vault_sha256 IS DISTINCT FROM OLD.vault_sha256
     OR NEW.original_size IS DISTINCT FROM OLD.original_size
     OR NEW.original_kind IS DISTINCT FROM OLD.original_kind THEN
    RAISE EXCEPTION 'document_version_guard: a version''s identity and original never change'
      USING ERRCODE = 'check_violation';
  END IF;

  -- A working copy is prepared once: pending becomes ready or none, and nothing goes back.
  IF NEW.working_copy IS DISTINCT FROM OLD.working_copy
     AND NOT (OLD.working_copy = 'pending' AND NEW.working_copy IN ('ready', 'none')) THEN
    RAISE EXCEPTION 'document_version_guard: working_copy % -> % is not allowed', OLD.working_copy, NEW.working_copy
      USING ERRCODE = 'check_violation';
  END IF;

  -- The working copy's digests are set once, by the worker, as it prepares the copy, and only
  -- before anything is anchored (infra/pipeline.py). Until then sha256 holds the original's.
  IF (NEW.sha256 IS DISTINCT FROM OLD.sha256 OR NEW.sha3_512 IS DISTINCT FROM OLD.sha3_512)
     AND NOT (OLD.working_copy = 'pending' AND NEW.working_copy = 'ready'
              AND OLD.vault_sha256 IS NOT NULL AND OLD.sha256 = OLD.vault_sha256
              AND OLD.anchored_seq IS NULL AND OLD.original_anchored_seq IS NULL
              AND NOT EXISTS (SELECT 1 FROM anchor_record a WHERE a.version_id = OLD.id)) THEN
    RAISE EXCEPTION 'document_version_guard: a version''s digests never change once set'
      USING ERRCODE = 'check_violation';
  END IF;

  -- The anchor rows are recorded once, and only rows that exist for this version and digest.
  IF NEW.anchored_seq IS DISTINCT FROM OLD.anchored_seq
     AND (OLD.anchored_seq IS NOT NULL OR NOT EXISTS (
          SELECT 1 FROM anchor_record a WHERE a.seq = NEW.anchored_seq AND a.version_id = NEW.id
            AND a.action <> 'anchor_original' AND a.content_sha256 = NEW.sha256)) THEN
    RAISE EXCEPTION 'document_version_guard: anchored_seq must name this version''s anchor, once'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.original_anchored_seq IS DISTINCT FROM OLD.original_anchored_seq
     AND (OLD.original_anchored_seq IS NOT NULL OR NOT EXISTS (
          SELECT 1 FROM anchor_record a WHERE a.seq = NEW.original_anchored_seq AND a.version_id = NEW.id
            AND a.action = 'anchor_original' AND a.content_sha256 = NEW.vault_sha256)) THEN
    RAISE EXCEPTION 'document_version_guard: original_anchored_seq must name this version''s anchor, once'
      USING ERRCODE = 'check_violation';
  END IF;

  -- A disposal is final.
  IF OLD.lifecycle_state = 'disposed' AND NEW.lifecycle_state IS DISTINCT FROM 'disposed' THEN
    RAISE EXCEPTION 'document_version_guard: a disposed version stays disposed'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$
"""


def upgrade() -> None:
    op.execute("ALTER TABLE document_version ADD COLUMN IF NOT EXISTS anchored_seq bigint")
    op.execute("ALTER TABLE document_version ADD COLUMN IF NOT EXISTS original_anchored_seq bigint")
    # Before the guard exists: it would refuse nothing here, but the order says what is meant.
    op.execute("""
        UPDATE document_version v SET anchored_seq = a.seq FROM anchor_record a
        WHERE a.version_id = v.id AND a.action <> 'anchor_original' AND a.content_sha256 = v.sha256
          AND v.anchored_seq IS NULL""")
    op.execute("""
        UPDATE document_version v SET original_anchored_seq = a.seq FROM anchor_record a
        WHERE a.version_id = v.id AND a.action = 'anchor_original' AND a.content_sha256 = v.vault_sha256
          AND v.original_anchored_seq IS NULL""")

    op.execute(f"REVOKE UPDATE, DELETE, TRUNCATE ON document_version FROM {APP_ROLE}")
    op.execute(f"GRANT UPDATE ({APP_COLUMNS}) ON document_version TO {APP_ROLE}")

    op.execute(GUARD)
    op.execute("DROP TRIGGER IF EXISTS document_version_guard ON document_version")
    op.execute("CREATE TRIGGER document_version_guard BEFORE UPDATE ON document_version "
               "FOR EACH ROW EXECUTE FUNCTION document_version_guard()")


def downgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS document_version_guard ON document_version")
    op.execute("DROP FUNCTION IF EXISTS document_version_guard()")
    op.execute(f"REVOKE UPDATE ({APP_COLUMNS}) ON document_version FROM {APP_ROLE}")
    op.execute(f"GRANT UPDATE, DELETE ON document_version TO {APP_ROLE}")
    op.drop_column("document_version", "original_anchored_seq")
    op.drop_column("document_version", "anchored_seq")
