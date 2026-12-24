"""What the application's database role may do, as data, re-applied on every start (ADR 0060).

The migrations grant and revoke as they go: the audit chain, the anchors and the disposition
are append-only because a migration revoked UPDATE and DELETE from `ordin_app`. A database
restored from a dump does not keep that. On 2026-12-24 the live database turned out to let the
application's role rewrite every one of those tables: a dump records the permissions as they
stand, and once they had been widened, every later backup carried them on.

So the intended permissions are a file, `db/privileges.json`, made from a database migrated
from nothing and checked against one by a test. `apply` revokes everything from `ordin_app` on
every table and sequence and grants exactly what the file says: deny by default, and nothing
that a restore, a sample load or a hand edit added survives the next start.

    python -m infra.privileges apply      as the owner role (tasks.py start does this)
    python -m infra.privileges snapshot   print the current permissions (maintainer)
"""
from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path

import sqlalchemy as sa

FILE = Path(__file__).resolve().parents[1] / "db" / "privileges.json"
ROLE = "ordin_app"
_ORDER = ("SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER", "USAGE")


def _sorted(privileges) -> list[str]:
    return sorted(set(privileges), key=_ORDER.index)


async def snapshot(conn) -> dict:
    """Every privilege `ordin_app` holds in `public`, table-level and column-level."""
    relations: dict[str, dict] = {}
    for name, kind, privilege in (await conn.execute(sa.text(
            "SELECT c.relname, c.relkind, a.privilege_type FROM pg_class c "
            "CROSS JOIN LATERAL aclexplode(c.relacl) a "
            "WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'S') "
            "  AND a.grantee = CAST(:r AS regrole)"), {"r": ROLE})).all():
        entry = relations.setdefault(name, {"kind": "sequence" if kind == "S" else "table", "grant": [], "columns": {}})
        entry["grant"].append(privilege)
    for name, column, privilege in (await conn.execute(sa.text(
            "SELECT c.relname, at.attname, a.privilege_type FROM pg_attribute at "
            "JOIN pg_class c ON c.oid = at.attrelid CROSS JOIN LATERAL aclexplode(at.attacl) a "
            "WHERE c.relnamespace = 'public'::regnamespace AND NOT at.attisdropped "
            "  AND a.grantee = CAST(:r AS regrole)"), {"r": ROLE})).all():
        entry = relations.setdefault(name, {"kind": "table", "grant": [], "columns": {}})
        entry["columns"].setdefault(column, []).append(privilege)
    for entry in relations.values():
        entry["grant"] = _sorted(entry["grant"])
        entry["columns"] = {c: _sorted(p) for c, p in sorted(entry["columns"].items())}
    return dict(sorted(relations.items()))


def expected() -> dict:
    return json.loads(FILE.read_text(encoding="utf-8"))


def _q(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


async def apply(conn, wanted: dict | None = None) -> list[str]:
    """Make `ordin_app`'s permissions exactly `wanted`. Returns the relations the file names that
    the database does not have (a newer file than the schema), which are skipped."""
    wanted = expected() if wanted is None else wanted
    present = {name: kind for name, kind in (await conn.execute(sa.text(
        "SELECT relname, relkind FROM pg_class WHERE relnamespace = 'public'::regnamespace "
        "AND relkind IN ('r', 'p', 'v', 'S')"))).all()}
    for name, kind in present.items():
        noun = "SEQUENCE" if kind == "S" else "TABLE"
        # Revoking at table level also takes the column-level privileges of the same kind.
        await conn.execute(sa.text(f"REVOKE ALL ON {noun} {_q(name)} FROM {ROLE}"))
    missing = []
    for name, entry in wanted.items():
        if name not in present:
            missing.append(name)
            continue
        noun = "SEQUENCE" if entry["kind"] == "sequence" else "TABLE"
        if entry["grant"]:
            await conn.execute(sa.text(f"GRANT {', '.join(entry['grant'])} ON {noun} {_q(name)} TO {ROLE}"))
        for column, privileges in entry["columns"].items():
            for privilege in privileges:
                if privilege not in entry["grant"]:
                    await conn.execute(sa.text(f"GRANT {privilege} ({_q(column)}) ON TABLE {_q(name)} TO {ROLE}"))
    return missing


async def _main(action: str) -> int:
    from sqlalchemy.ext.asyncio import create_async_engine

    from api.config import Settings

    engine = create_async_engine(Settings().owner_dsn)
    try:
        async with engine.begin() as conn:
            if action == "snapshot":
                print(json.dumps(await snapshot(conn), indent=1, sort_keys=False))
                return 0
            missing = await apply(conn)
            drift = await snapshot(conn) != {k: v for k, v in expected().items() if k not in missing}
        if drift:
            print("  privileges: applied, but the result differs from db/privileges.json")
            return 1
        print(f"  privileges: ordin_app holds exactly db/privileges.json"
              + (f" ({len(missing)} relation(s) not in this database yet)" if missing else ""))
        return 0
    finally:
        await engine.dispose()


if __name__ == "__main__":
    if len(sys.argv) != 2 or sys.argv[1] not in ("apply", "snapshot"):
        print(__doc__)
        raise SystemExit(2)
    raise SystemExit(asyncio.run(_main(sys.argv[1])))
