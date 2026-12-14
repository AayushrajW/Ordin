"""Organizations, jurisdictions and posts come from a file, not from the demo seed.

Nothing in the application creates them - the administration screen places people on
posts and registers cases in jurisdictions, but cannot make either - and until this
the only thing that did was `seed.py`, which also TRUNCATEs every account and case and
then invents four officers and three cases. So a system could be clean or usable, not
both: without the seed an administrator had no post to place anybody on and no
jurisdiction to register a case in.

`config/structure.yaml` declares the structure, and `infra/structure.py` applies it:
additively, idempotently, and all-or-nothing.
"""
import uuid
from pathlib import Path

import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from infra.structure import StructureError, apply_structure, read_structure

pytestmark = pytest.mark.requires_db

ROOT = Path(__file__).resolve().parents[1]


def _spec(tmp_path: Path, tag: str, *, post_org: str | None = None) -> Path:
    org = f"Test Police {tag}"
    body = f"""
organizations:
  - name: {org}
    kind: police
jurisdictions:
  - code: T-{tag}
    name: Test Station {tag}
posts:
  - title: Sub-Inspector
    organization: {post_org or org}
    jurisdiction: T-{tag}
    kind: io
  - title: Station House Officer
    organization: {org}
    jurisdiction: T-{tag}
    kind: sho
"""
    path = tmp_path / f"structure-{tag}.yaml"
    path.write_text(body, encoding="utf-8")
    return path


async def _counts(conn, tag: str) -> tuple[int, int, int]:
    org = (
        await conn.execute(
            sa.text("SELECT count(*) FROM organization WHERE name = :n"),
            {"n": f"Test Police {tag}"},
        )
    ).scalar_one()
    jur = (
        await conn.execute(
            sa.text("SELECT count(*) FROM jurisdiction WHERE code = :c"), {"c": f"T-{tag}"}
        )
    ).scalar_one()
    posts = (
        await conn.execute(
            sa.text(
                "SELECT count(*) FROM post p JOIN jurisdiction j ON j.id = p.jurisdiction_id "
                "WHERE j.code = :c"
            ),
            {"c": f"T-{tag}"},
        )
    ).scalar_one()
    return org, jur, posts


@pytest.fixture
async def engine(live_settings):
    engine = create_async_engine(live_settings.owner_dsn)
    yield engine
    await engine.dispose()


async def test_applying_twice_creates_each_row_once(engine, tmp_path):
    tag = uuid.uuid4().hex[:8]
    spec = read_structure(_spec(tmp_path, tag))

    async with engine.begin() as conn:
        first = await apply_structure(conn, spec)
    async with engine.begin() as conn:
        second = await apply_structure(conn, spec)
        assert await _counts(conn, tag) == (1, 1, 2)

    assert first == {"organizations": 1, "jurisdictions": 1, "posts": 2}
    assert second == {"organizations": 0, "jurisdictions": 0, "posts": 0}


async def test_applying_never_removes_what_the_file_does_not_name(engine, tmp_path):
    """A structure file is additive. People hold posts; deleting one strands them."""
    keep = f"Kept Prosecution {uuid.uuid4().hex[:8]}"
    async with engine.begin() as conn:
        await conn.execute(
            sa.text(
                "INSERT INTO organization (id, name, kind) "
                "VALUES (gen_random_uuid(), :n, 'prosecution')"
            ),
            {"n": keep},
        )
        await apply_structure(conn, read_structure(_spec(tmp_path, uuid.uuid4().hex[:8])))
        still = (
            await conn.execute(
                sa.text("SELECT count(*) FROM organization WHERE name = :n"), {"n": keep}
            )
        ).scalar_one()
    assert still == 1


def test_a_post_in_an_undeclared_organization_is_refused_before_anything_is_written(
    tmp_path,
):
    """Checked when the file is read, so a typo never half-applies a structure."""
    tag = uuid.uuid4().hex[:8]
    with pytest.raises(StructureError, match="Nobody Police"):
        read_structure(_spec(tmp_path, tag, post_org="Nobody Police"))


def test_the_shipped_structure_file_is_valid():
    spec = read_structure(ROOT / "config" / "structure.yaml")
    assert spec.organizations and spec.jurisdictions and spec.posts
