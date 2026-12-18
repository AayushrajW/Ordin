import sys, pathlib; sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))

"""One-off for installations upgraded through migration 0030 before the structure gained its
single top (MUM-CP): move every administrative post to the root of the tree, so administrators
keep the reach they had before scoping. Run after `infra.structure`. Idempotent."""
import asyncio, sys
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine
from api.config import Settings

async def main():
    e = create_async_engine(Settings().owner_dsn)
    async with e.begin() as c:
        roots = (await c.execute(sa.text("SELECT id, code FROM jurisdiction WHERE parent_id IS NULL"))).all()
        if len(roots) != 1:
            print("not exactly one root jurisdiction - nothing moved:", [r.code for r in roots]); return 1
        root = roots[0]
        moved = (await c.execute(sa.text(
            "UPDATE post SET jurisdiction_id = :r WHERE is_administrative AND jurisdiction_id <> :r RETURNING id"),
            {"r": root.id})).all()
        print(f"root {root.code}: moved {len(moved)} administrative post(s)")
    await e.dispose()
    return 0

sys.exit(asyncio.run(main()))
