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

    assert first == {"organizations": 1, "jurisdictions": 1, "posts": 2, "renamed": 0, "removed": 0}
    assert second == {"organizations": 0, "jurisdictions": 0, "posts": 0, "renamed": 0, "removed": 0}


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


async def test_previously_renames_in_place_and_keeps_what_hangs_off_it(engine, tmp_path):
    """Renaming a station must carry its cases and posts with it, or they are orphaned."""
    tag = uuid.uuid4().hex[:8]
    async with engine.begin() as conn:
        await apply_structure(conn, read_structure(_spec(tmp_path, tag)))
        before = (await conn.execute(sa.text("SELECT id FROM jurisdiction WHERE code = :c"),
                                     {"c": f"T-{tag}"})).scalar_one()
    renamed = tmp_path / "renamed.yaml"
    renamed.write_text(f"""
organizations:
  - {{name: Renamed Police {tag}, kind: police, previously: Test Police {tag}}}
jurisdictions:
  - {{code: R-{tag}, name: Renamed Station, previously: T-{tag}}}
posts:
  - {{title: Sub-Inspector, organization: Renamed Police {tag}, jurisdiction: R-{tag}, kind: io}}
""", encoding="utf-8")
    spec = read_structure(renamed)
    for _ in range(2):  # and applying it again changes nothing
        async with engine.begin() as conn:
            result = await apply_structure(conn, spec)
            after = (await conn.execute(sa.text("SELECT id FROM jurisdiction WHERE code = :c"),
                                        {"c": f"R-{tag}"})).scalar_one()
            posts = (await conn.execute(sa.text("SELECT count(*) FROM post WHERE jurisdiction_id = :j"),
                                        {"j": after})).scalar_one()
            assert (after, posts) == (before, 2), "the posts did not come with the station"
            assert result["posts"] == 0
    assert (await _counts_of(engine, tag)) == 0


async def _counts_of(engine, tag):
    async with engine.connect() as conn:
        return (await conn.execute(sa.text("SELECT count(*) FROM jurisdiction WHERE code = :c"),
                                   {"c": f"T-{tag}"})).scalar_one()


def test_a_rename_from_a_name_still_declared_is_refused(tmp_path):
    bad = tmp_path / "bad.yaml"
    bad.write_text("""
organizations:
  - {name: A, kind: police}
  - {name: B, kind: police, previously: A}
""", encoding="utf-8")
    with pytest.raises(StructureError, match="renamed from"):
        read_structure(bad)


async def test_pruning_removes_only_unused_undeclared_posts(engine, tmp_path):
    tag = uuid.uuid4().hex[:8]
    async with engine.begin() as conn:
        await apply_structure(conn, read_structure(_spec(tmp_path, tag)))
        jur = (await conn.execute(sa.text("SELECT id FROM jurisdiction WHERE code = :c"), {"c": f"T-{tag}"})).scalar_one()
        org = (await conn.execute(sa.text("SELECT organization_id FROM post WHERE jurisdiction_id = :j LIMIT 1"),
                                  {"j": jur})).scalar_one()
        held = (await conn.execute(sa.text(
            "INSERT INTO post (id, organization_id, jurisdiction_id, title, kind) "
            "VALUES (gen_random_uuid(), :o, :j, 'Held elsewhere', 'io') RETURNING id"), {"o": org, "j": jur})).scalar_one()
        await conn.execute(sa.text("INSERT INTO app_user (id, post_id, display_name, clearance_level, is_active) "
                                   "VALUES (gen_random_uuid(), :p, 'Holder', 1, true)"), {"p": held})
        await conn.execute(sa.text(
            "INSERT INTO post (id, organization_id, jurisdiction_id, title, kind) "
            "VALUES (gen_random_uuid(), :o, :j, 'Forgotten', 'io')"), {"o": org, "j": jur})
    pruned = tmp_path / "pruned.yaml"
    pruned.write_text(_spec(tmp_path, tag).read_text(encoding="utf-8").replace("organizations:", "prune_unused_posts: true\norganizations:", 1),
                      encoding="utf-8")
    async with engine.begin() as conn:
        # Restricted to this test's station: other rows in the shared test database are
        # not this test's business, so only its own counts are checked.
        await apply_structure(conn, read_structure(pruned))
        titles = sorted((await conn.execute(sa.text("SELECT title FROM post WHERE jurisdiction_id = :j"),
                                            {"j": jur})).scalars())
    assert titles == ["Held elsewhere", "Station House Officer", "Sub-Inspector"]
