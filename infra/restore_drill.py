"""Prove a backup restores, without touching the system it came from.

    python tasks.py restore-drill [backup folder]

AR-18 closed only half its own risk: `scripts/backup.sh` takes backups, and the script
itself says "a backup nobody has restored is a belief, not a backup". Restoring for
real overwrites the live database, so nobody did. This replays a backup into a
throwaway Postgres container and checks what came back:

- the dump loads cleanly (`ON_ERROR_STOP`, exactly as `scripts/restore.sh` replays it);
- the records are there - cases, documents, versions, fields, audit rows, anchors;
- the audit chain recomputes from genesis, row by row (the same `verify_chain` that
  Sentinel AUDIT-01 uses), so the restored history is the one that was written;
- every document version that is not disposed has its bytes in `blobs.tar.gz`, at the
  content address its digest names. A disposed version's bytes are gone by design.

The container is removed afterwards, whatever happened. Nothing is published beyond
127.0.0.1 and nothing in the live stack is read or written.
"""
from __future__ import annotations

import asyncio
import secrets
import subprocess
import tarfile
import time
from dataclasses import dataclass, field
from datetime import timezone
from pathlib import Path

IMAGE = "postgres:16-alpine@sha256:3c5c8892d184f738f4fe282d14ddaa613a38f00f4189d2d94725ebe6f2909ddb"  # the same image as docker-compose.yml
OWNER = "ordin_owner"
DATABASE = "ordin"


@dataclass
class DrillReport:
    backup: str
    counts: dict[str, int] = field(default_factory=dict)
    audit_rows: int = 0
    audit_status: str = "not checked"
    versions_checked: int = 0
    missing_blobs: list[str] = field(default_factory=list)
    problems: list[str] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return not self.problems and not self.missing_blobs and self.audit_status == "VERIFIED"


def latest_backup(root: Path) -> Path | None:
    candidates = sorted(p for p in root.glob("*") if (p / "database.sql").exists())
    return candidates[-1] if candidates else None


def blob_addresses(archive: Path) -> set[str]:
    """The content addresses present in a blob archive (files named by their digest)."""
    if not archive.exists():
        return set()
    with tarfile.open(archive, "r:gz") as tar:
        return {Path(m.name).name for m in tar.getmembers() if m.isfile()}


def original_addresses(archive: Path) -> set[str]:
    """The originals present in full or in part: each is a folder named by its digest,
    and a folder without its manifest is not one (infra/vault.py)."""
    if not archive.exists():
        return set()
    with tarfile.open(archive, "r:gz") as tar:
        return {Path(m.name).parent.name for m in tar.getmembers()
                if m.isfile() and "vault" in Path(m.name).parts and Path(m.name).name == "manifest.json"}


def _docker(*args: str, input_bytes: bytes | None = None, check: bool = True) -> subprocess.CompletedProcess:
    return subprocess.run(["docker", *args], input=input_bytes, capture_output=True, check=check)


async def _inspect(port: int, password: str, report: DrillReport, archive_addresses: set[str],
                   originals: set[str]) -> None:
    import sqlalchemy as sa
    from sqlalchemy.ext.asyncio import create_async_engine

    from domain.audit import AuditChainStatus, AuditPayload, verify_chain
    from domain.enums import AuditAction

    engine = create_async_engine(
        f"postgresql+asyncpg://{OWNER}:{password}@127.0.0.1:{port}/{DATABASE}"
    )
    try:
        async with engine.connect() as conn:
            for table in ("case_record", "document", "document_version", "extracted_field",
                          "audit_event", "anchor_record", "app_user"):
                report.counts[table] = (
                    await conn.execute(sa.text(f"SELECT count(*) FROM {table}"))
                ).scalar_one()

            rows = (
                await conn.execute(
                    sa.text(
                        "SELECT case_id, actor_id, action, object_type, object_id, utc_ts, "
                        "row_hash FROM audit_event ORDER BY seq"
                    )
                )
            ).mappings().all()
            report.audit_rows = len(rows)
            if rows:
                result = verify_chain([
                    (
                        AuditPayload(
                            case_id=r["case_id"], actor_id=r["actor_id"],
                            action=AuditAction(r["action"]), object_type=r["object_type"],
                            object_id=r["object_id"],
                            utc_ts=r["utc_ts"].astimezone(timezone.utc).isoformat(),
                        ),
                        r["row_hash"],
                    )
                    for r in rows
                ])
                report.audit_status = str(result.status.value).upper()
                if result.status is not AuditChainStatus.VERIFIED:
                    report.problems.append(f"audit chain broken at row {result.broken_at}: {result.detail}")
            else:
                report.audit_status = "VERIFIED"  # an empty chain has nothing to contradict

            versions = (
                await conn.execute(
                    # Read through jsonb, so a backup taken before originals were kept
                    # (migration 0032), which has no such columns, can still be drilled.
                    sa.text("SELECT id, sha256, to_jsonb(v) ->> 'vault_sha256' AS original, "
                            "  coalesce(to_jsonb(v) ->> 'working_copy', 'ready') = 'ready' AS has_copy "
                            "FROM document_version v WHERE lifecycle_state <> 'disposed'")
                )
            ).mappings().all()
            report.versions_checked = len(versions)
            report.missing_blobs = [
                str(v["id"]) for v in versions
                if (v["has_copy"] and v["sha256"] not in archive_addresses)
                or (v["original"] and v["original"] not in originals)]
    finally:
        await engine.dispose()


def run_drill(backup: Path) -> DrillReport:
    report = DrillReport(backup=str(backup))
    dump = backup / "database.sql"
    if not dump.exists():
        report.problems.append("no database.sql in the backup")
        return report

    name = f"ordin-restore-drill-{secrets.token_hex(4)}"
    password = secrets.token_urlsafe(18)
    _docker("run", "-d", "--rm", "--name", name,
            "-e", f"POSTGRES_USER={OWNER}", "-e", f"POSTGRES_PASSWORD={password}",
            "-e", f"POSTGRES_DB={DATABASE}", "-p", "127.0.0.1::5432", IMAGE)
    try:
        deadline = time.time() + 90
        while time.time() < deadline:
            if _docker("exec", name, "pg_isready", "-U", OWNER, "-d", DATABASE, check=False).returncode == 0:
                break
            time.sleep(1)
        else:
            report.problems.append("the scratch postgres never became ready")
            return report
        time.sleep(2)  # pg_isready answers before the init script's restart completes

        # The dump grants to the runtime role; it must exist for the grants to replay.
        _docker("exec", name, "psql", "-U", OWNER, "-d", DATABASE, "-c", "CREATE ROLE ordin_app NOLOGIN",
                check=False)
        loaded = _docker("exec", "-i", name, "psql", "-U", OWNER, "-d", DATABASE,
                         "-v", "ON_ERROR_STOP=1", "-q", input_bytes=dump.read_bytes(), check=False)
        if loaded.returncode != 0:
            tail = loaded.stderr.decode("utf-8", "replace").strip().splitlines()[-1:] or ["no output"]
            report.problems.append(f"the dump did not replay: {tail[0][:200]}")
            return report

        port = int(_docker("port", name, "5432").stdout.decode().strip().rsplit(":", 1)[-1])
        asyncio.run(_inspect(port, password, report, blob_addresses(backup / "blobs.tar.gz"),
                             original_addresses(backup / "blobs.tar.gz")))
        return report
    finally:
        _docker("rm", "-f", name, check=False)
