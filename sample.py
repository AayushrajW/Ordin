"""The sample installation in `sample/`: practice people, cases and documents, all invented.

    python tasks.py sample                          load it into an Ordin that holds no case
    python sample.py build BACKUP_FOLDER            remake it from a backup (maintainer)

It is public, so it carries no secret (ADR 0058): no e-mail address, password, passkey,
recovery code, key or signed checkpoint. Its documents are stored in it unencrypted and are
sealed under THIS installation's own master key as they are loaded, so nobody needs, or is
given, the key of the machine they came from.
"""
import io
import os
import subprocess
import sys
import tarfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
FOLDER = ROOT / "sample"
DATABASE, BLOBS = FOLDER / "database.sql", FOLDER / "documents.tar.gz"
CONTAINER = os.environ.get("ORDIN_DB_CONTAINER", "ordin-build-postgres")
SCRATCH = "ordin_sample_build"

# Everything that signs somebody in, or that only the machine it came from can use.
SCRUB = """
UPDATE app_user SET email = NULL, password_hash = NULL, may_explore = false, require_second_factor = false,
                    must_change_password = false, last_login_at = NULL, failed_attempts = 0, locked_until = NULL;
DELETE FROM passkey_credential;
DELETE FROM password_reset;
DELETE FROM recovery_code;
DELETE FROM auth_challenge;
DELETE FROM audit_checkpoint;
DELETE FROM upload_chunk;
DELETE FROM upload_session;
DELETE FROM ocr_training_sample;
DELETE FROM ocr_training_build;
DELETE FROM system_heartbeat;
"""


def _settings():
    sys.path.insert(0, str(ROOT))
    from api.config import Settings

    return Settings()


def _master(settings):
    from infra.crypto import EnvironmentMasterKey

    key = settings.ordin_master_key
    key = EnvironmentMasterKey.from_setting(getattr(key, "get_secret_value", lambda: key)())
    if key is None:
        raise SystemExit("  ORDIN_MASTER_KEY is not set - run: python tasks.py setup")
    return key


def _psql(owner: str, database: str, sql: bytes | str) -> str:
    done = subprocess.run(
        ["docker", "exec", "-i", CONTAINER, "psql", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-U", owner, "-d", database],
        input=sql.encode() if isinstance(sql, str) else sql, capture_output=True)
    if done.returncode != 0:
        raise SystemExit("  the database refused: " + done.stderr.decode(errors="replace").strip()[-600:])
    return done.stdout.decode().strip()


def recode(source: bytes, change) -> bytes:
    """The same archive with every file's bytes passed through `change`."""
    out = io.BytesIO()
    with tarfile.open(fileobj=io.BytesIO(source)) as old, tarfile.open(fileobj=out, mode="w:gz") as new:
        for member in old:
            if member.isdir():
                new.addfile(member)
            elif member.isfile() and not Path(member.name).is_absolute() and ".." not in Path(member.name).parts:
                data = change(old.extractfile(member).read())
                member.size = len(data)
                new.addfile(member, io.BytesIO(data))
            else:
                raise SystemExit(f"  unexpected entry in the archive: {member.name}")
    return out.getvalue()


def build(backup: Path) -> int:
    from infra.crypto import unseal

    settings = _settings()
    owner, master = settings.postgres_owner_user, _master(settings)
    _psql(owner, "postgres", f"DROP DATABASE IF EXISTS {SCRATCH}")
    _psql(owner, "postgres", f"CREATE DATABASE {SCRATCH}")
    try:
        _psql(owner, SCRATCH, (backup / "database.sql").read_bytes())
        _psql(owner, SCRATCH, SCRUB)
        dump = subprocess.run(["docker", "exec", CONTAINER, "pg_dump", "-U", owner, "-d", SCRATCH, "--no-owner"],
                              capture_output=True, check=True).stdout
    finally:
        _psql(owner, "postgres", f"DROP DATABASE IF EXISTS {SCRATCH}")
    documents = recode((backup / "blobs.tar.gz").read_bytes(), lambda sealed: unseal(sealed, master))
    FOLDER.mkdir(exist_ok=True)
    DATABASE.write_bytes(dump.replace(b"\r\n", b"\n"))
    BLOBS.write_bytes(documents)
    print(f"  sample/ made from {backup.name}: {len(dump) // 1024} KB of records, {len(documents) // 1024} KB of documents")
    return 0


def why_not() -> str | None:
    """Why the sample may not be loaded here, or None. An installation that holds a case or a
    document is never touched."""
    settings = _settings()
    owner, database = settings.postgres_owner_user, settings.postgres_db
    if settings.ordin_env == "production":
        return "this is a production installation"
    if _psql(owner, database, "SELECT to_regclass('public.case_record') IS NOT NULL") == "t" and _psql(
            owner, database, "SELECT (SELECT count(*) FROM case_record) + (SELECT count(*) FROM document)") != "0":
        return "this Ordin already holds cases, and loading the sample would replace them"
    return None


def load() -> int:
    """Replace an EMPTY installation with the sample."""
    from infra.crypto import seal

    settings = _settings()
    owner, database, master = settings.postgres_owner_user, settings.postgres_db, _master(settings)
    volume = os.environ.get("ORDIN_BLOB_VOLUME", "ordin_build_blobs")
    reason = why_not()
    if reason:
        print(f"  refusing: {reason}. Nothing was changed.")
        return 2
    documents = recode(BLOBS.read_bytes(), lambda plain: seal(plain, master))
    # Documents first, as in scripts/restore.sh: an interruption then leaves bytes nothing
    # refers to, never a record of evidence that is not there.
    subprocess.run(["docker", "run", "--rm", "-i", "-v", f"{volume}:/blobs", "alpine:3@sha256:69447917796609cfd4bc55d0e4989e311549510ca3c5ee4eb768e25dce5f78bc",
                    "tar", "xzf", "-", "-C", "/blobs"], input=documents, check=True)
    _psql(owner, database, b"BEGIN; DROP SCHEMA public CASCADE; CREATE SCHEMA public;\n"
          + DATABASE.read_bytes() + b"\nCOMMIT;\n")
    cases = _psql(owner, database, "SELECT count(*) FROM public.case_record")
    print(f"  loaded: {cases} cases, all invented")
    return 0


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "build":
        raise SystemExit(build(Path(sys.argv[2])))
    if sys.argv[1:] == ["load"]:
        raise SystemExit(load())
    print(__doc__)
    raise SystemExit(2)
