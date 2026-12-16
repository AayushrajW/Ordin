"""Organizations, jurisdictions and posts, declared in a file and applied to the database.

    python -m infra.structure config/structure.yaml

Nothing in the application creates these: the administration screen places people on
posts and registers cases in jurisdictions, but making either is deliberately not a
screen. Until this, `seed.py` was the only thing that did, and it also truncates every
account and case and invents specimen officers - so a system could be clean or usable,
never both.

**Additive, idempotent, all-or-nothing.** A row the file names is created if missing
and left alone if present; a row the file does not name is never touched, because
people hold posts and cases sit in jurisdictions. The file is validated completely
before the first write, so a typo cannot half-apply a structure.

Matched by natural key - organization by name, jurisdiction by code, post by
(organization, jurisdiction, title) - so renaming one in the file adds a new row
rather than renaming the old one. That is the safe direction: a rename that silently
moved everybody on a post is the kind of change this file must not be able to make.

**Except when the file says so.** `previously: <old code or name>` renames the row
that had it, in place, so its cases and posts stay with it - the only way to rename a
station without orphaning its records. Only when the new name is not already taken.
"""
import asyncio
import sys
from pathlib import Path

import sqlalchemy as sa
import yaml
from pydantic import BaseModel, Field, ValidationError, model_validator

from domain.capabilities import POST_KINDS, RANKS


class StructureError(ValueError):
    """The file cannot be applied as written. Nothing has been written."""


class OrganizationSpec(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    kind: str = Field(min_length=1, max_length=40)
    # The name it had: the row is renamed in place, keeping its posts and cases.
    previously: str | None = None


class JurisdictionSpec(BaseModel):
    code: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=200)
    # Which jurisdiction this one sits beneath, and what it is (slice 14). An SDPO or SP
    # post on a subdivision or district reads the stations beneath it.
    parent: str | None = None
    level: str = Field(default="station", pattern="^(station|subdivision|district|range|state)$")
    # The code it had: the row is renamed in place, keeping its posts and cases.
    previously: str | None = None


class PostSpec(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    organization: str
    jurisdiction: str
    # Reviews documents for authenticity across its own organization and jurisdiction
    # (policies/review.v2.yaml). Reads no case through it - review endpoints only.
    reviewer: bool = False
    # What the post does (policies/capabilities). Required, unless `reviewer` says it:
    # guessing would hand out an investigating officer's powers by default.
    kind: str | None = None
    rank: str | None = None

    @model_validator(mode="after")
    def _kind_and_rank(self) -> "PostSpec":
        if self.reviewer:
            if self.kind not in (None, "reviewer"):
                raise ValueError(f"post {self.title!r} is a reviewer and also {self.kind!r}")
            self.kind = "reviewer"
        elif self.kind == "reviewer":
            self.reviewer = True
        if self.kind is None:
            raise ValueError(f"post {self.title!r} does not say its kind, one of {sorted(POST_KINDS)}")
        if self.kind == "unit_admin" or self.kind not in POST_KINDS:
            raise ValueError(f"post {self.title!r} has kind {self.kind!r}, which this file may not create")
        if self.rank is not None and self.rank not in RANKS:
            raise ValueError(f"post {self.title!r} has rank {self.rank!r}, not one of {list(RANKS)}")
        return self


class StructureSpec(BaseModel):
    # Remove posts this file does not declare that nobody holds and nothing has ever
    # referred to - no designation, grant, alert, diary entry, unmask or logged decision.
    # A post with any history stays, because the record of who could see what names it.
    prune_unused_posts: bool = False
    organizations: list[OrganizationSpec] = Field(default_factory=list)
    jurisdictions: list[JurisdictionSpec] = Field(default_factory=list)
    posts: list[PostSpec] = Field(default_factory=list)

    @model_validator(mode="after")
    def _references_resolve(self) -> "StructureSpec":
        orgs = {o.name for o in self.organizations}
        codes = {j.code for j in self.jurisdictions}
        if len(orgs) != len(self.organizations):
            raise ValueError("an organization is declared twice")
        if len(codes) != len(self.jurisdictions):
            raise ValueError("a jurisdiction code is declared twice")
        for kind, items, key in (("organization", self.organizations, "name"),
                                 ("jurisdiction", self.jurisdictions, "code")):
            old = [i.previously for i in items if i.previously]
            if len(old) != len(set(old)) or set(old) & {getattr(i, key) for i in items}:
                raise ValueError(f"a {kind} is renamed from a name twice, or from one still declared")
        parents = {j.code: j.parent for j in self.jurisdictions}
        for code, parent in parents.items():
            if parent is not None and parent not in codes:
                raise ValueError(f"jurisdiction {code!r} names parent {parent!r}, which this file does not declare")
            seen, at = {code}, parent
            while at is not None:
                if at in seen:
                    raise ValueError(f"jurisdiction {code!r} is beneath itself")
                seen.add(at)
                at = parents.get(at)
        for post in self.posts:
            if post.organization not in orgs:
                raise ValueError(
                    f"post {post.title!r} names organization {post.organization!r}, "
                    f"which this file does not declare"
                )
            if post.jurisdiction not in codes:
                raise ValueError(
                    f"post {post.title!r} names jurisdiction {post.jurisdiction!r}, "
                    f"which this file does not declare"
                )
        return self


def read_structure(path: Path) -> StructureSpec:
    try:
        raw = yaml.safe_load(Path(path).read_text(encoding="utf-8")) or {}
        return StructureSpec.model_validate(raw)
    except (OSError, yaml.YAMLError, ValidationError) as exc:
        raise StructureError(f"{path}: {exc}") from exc


async def apply_structure(conn, spec: StructureSpec) -> dict[str, int]:
    """Create what is missing. Returns how many rows of each kind were created."""
    created = {"organizations": 0, "jurisdictions": 0, "posts": 0, "renamed": 0, "removed": 0}

    org_ids: dict[str, object] = {}
    for org in spec.organizations:
        found = (
            await conn.execute(
                sa.text("SELECT id FROM organization WHERE name = :n"), {"n": org.name}
            )
        ).scalar_one_or_none()
        if found is None and org.previously:
            found = (await conn.execute(
                sa.text("UPDATE organization SET name = :n, kind = :k WHERE name = :old RETURNING id"),
                {"n": org.name, "k": org.kind, "old": org.previously})).scalar_one_or_none()
            created["renamed"] += found is not None
        if found is None:
            found = (
                await conn.execute(
                    sa.text(
                        "INSERT INTO organization (id, name, kind) "
                        "VALUES (gen_random_uuid(), :n, :k) RETURNING id"
                    ),
                    {"n": org.name, "k": org.kind},
                )
            ).scalar_one()
            created["organizations"] += 1
        org_ids[org.name] = found

    jur_ids: dict[str, object] = {}
    for jur in spec.jurisdictions:
        found = (
            await conn.execute(
                sa.text("SELECT id FROM jurisdiction WHERE code = :c"), {"c": jur.code}
            )
        ).scalar_one_or_none()
        if found is None and jur.previously:
            # Its place in the tree is re-read from the file below, like a new one's.
            found = (await conn.execute(
                sa.text("UPDATE jurisdiction SET code = :c, name = :n, level = :l, parent_id = NULL "
                        "WHERE code = :old RETURNING id"),
                {"c": jur.code, "n": jur.name, "l": jur.level, "old": jur.previously})).scalar_one_or_none()
            created["renamed"] += found is not None
        if found is None:
            found = (
                await conn.execute(
                    sa.text(
                        "INSERT INTO jurisdiction (id, name, code, level) "
                        "VALUES (gen_random_uuid(), :n, :c, :l) RETURNING id"
                    ),
                    {"n": jur.name, "c": jur.code, "l": jur.level},
                )
            ).scalar_one()
            created["jurisdictions"] += 1
        jur_ids[jur.code] = found
    # After all exist, so a station may be declared before its district. Only a missing
    # parent is filled: moving a station under another office changes who reads its cases.
    for jur in spec.jurisdictions:
        if jur.parent is not None:
            await conn.execute(
                sa.text("UPDATE jurisdiction SET parent_id = :p WHERE id = :i AND parent_id IS NULL"),
                {"p": jur_ids[jur.parent], "i": jur_ids[jur.code]},
            )

    for post in spec.posts:
        params = {
            "o": org_ids[post.organization],
            "j": jur_ids[post.jurisdiction],
            "t": post.title,
            "r": post.reviewer,
            "k": post.kind,
            "rank": RANKS.get(post.rank) if post.rank else None,
            "rank_code": post.rank,
        }
        found = (
            await conn.execute(
                sa.text(
                    "SELECT id FROM post WHERE organization_id = :o "
                    "AND jurisdiction_id = :j AND title = :t"
                ),
                {k: params[k] for k in ("o", "j", "t")},
            )
        ).scalar_one_or_none()
        if found is None:
            # Never administrative from this file: an administrative post is made by
            # `admin.py`, by somebody with shell access, and nowhere else.
            await conn.execute(
                sa.text(
                    "INSERT INTO post (id, organization_id, jurisdiction_id, title, is_reviewer, kind, rank, rank_code) "
                    "VALUES (gen_random_uuid(), :o, :j, :t, :r, :k, :rank, :rank_code)"
                ),
                params,
            )
            created["posts"] += 1

    if spec.prune_unused_posts:
        declared = [(str(org_ids[p.organization]), str(jur_ids[p.jurisdiction]), p.title) for p in spec.posts]
        removed = (await conn.execute(sa.text(
            "DELETE FROM post p WHERE NOT p.is_administrative "
            "AND (p.organization_id::text, p.jurisdiction_id::text, p.title) NOT IN "
            "  (SELECT * FROM unnest(CAST(:o AS text[]), CAST(:j AS text[]), CAST(:t AS text[]))) "
            "AND NOT EXISTS (SELECT 1 FROM app_user x WHERE x.post_id = p.id) "
            "AND NOT EXISTS (SELECT 1 FROM case_assignment x WHERE x.post_id = p.id) "
            "AND NOT EXISTS (SELECT 1 FROM access_grant x WHERE x.post_id = p.id) "
            "AND NOT EXISTS (SELECT 1 FROM identity_unmask x WHERE x.post_id = p.id) "
            "AND NOT EXISTS (SELECT 1 FROM notice x WHERE x.recipient_post_id = p.id) "
            "AND NOT EXISTS (SELECT 1 FROM diary_version x WHERE x.post_id = p.id) "
            "AND NOT EXISTS (SELECT 1 FROM policy_decision x WHERE x.subject_post_id = p.id) "
            "RETURNING p.id"),
            {"o": [d[0] for d in declared], "j": [d[1] for d in declared], "t": [d[2] for d in declared]})).scalars().all()
        created["removed"] = len(removed)
    return created


async def _main(path: Path) -> int:
    from sqlalchemy.ext.asyncio import create_async_engine

    from api.config import Settings

    try:
        spec = read_structure(path)
    except StructureError as exc:
        print(f"  structure not applied: {exc}")
        return 1

    engine = create_async_engine(Settings().owner_dsn)
    try:
        async with engine.begin() as conn:
            created = await apply_structure(conn, spec)
    finally:
        await engine.dispose()
    print(
        f"  structure: {created['organizations']} organization(s), "
        f"{created['jurisdictions']} jurisdiction(s), {created['posts']} post(s) created, "
        f"{created['renamed']} renamed in place, {created['removed']} unused post(s) removed; "
        f"everything else already existed and was left alone"
    )
    return 0


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    if str(root) not in sys.path:
        sys.path.insert(0, str(root))
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else root / "config" / "structure.yaml"
    raise SystemExit(asyncio.run(_main(target)))
