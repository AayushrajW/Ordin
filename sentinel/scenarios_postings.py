"""Access follows the posting, and levels sit on the document (slice 14).

  POST-01   a transferred officer keeps nothing from the post they left
  POST-02   a counts-only office is told numbers and can open no case
  LEVEL-01  a document above a post's level is absent, not merely locked

Each registers its own people, once per run, and suspends them afterwards.
"""
import uuid
from contextlib import asynccontextmanager

import sqlalchemy as sa

from sentinel.registry import Severity, scenario
from sentinel.scenarios_exceptional import _a_processed_version, _designate, _sign_in

SLICE = "postings"


@asynccontextmanager
async def _person(ctx, kind: str):
    """Someone on a new post of this kind, in the station of the primary case."""
    post_id, user_id = str(uuid.uuid4()), str(uuid.uuid4())
    async with ctx.engine.begin() as conn:
        await conn.execute(sa.text(
            "INSERT INTO post (id, organization_id, jurisdiction_id, title, kind) "
            "SELECT :p, organization_id, jurisdiction_id, :t, :k FROM case_record WHERE id = :c"),
            {"p": post_id, "t": f"Specimen {kind}", "k": kind, "c": ctx.ids["primary_case"]})
        await conn.execute(sa.text(
            "INSERT INTO app_user (id, post_id, display_name, clearance_level, is_active) "
            "VALUES (:u, :p, :n, 1, true)"), {"u": user_id, "p": post_id, "n": f"Specimen {kind} holder"})
    ctx.ids[f"_{kind}"] = user_id
    try:
        yield user_id, post_id
    finally:
        async with ctx.engine.begin() as conn:
            await conn.execute(sa.text("UPDATE app_user SET is_active = false WHERE id = :u"), {"u": user_id})


async def _reads(ctx, case_id: str) -> int:
    return (await ctx.client.get(f"/cases/{case_id}")).status_code


@scenario(
    id="POST-01",
    invariant="Access follows the posting, not the person (ADR 0037)",
    setup="An investigating officer designated on a case is moved to another post in the same station.",
    expected="The case, open a moment before, answers 404 on the very next request.",
    severity=Severity.CRITICAL,
    slice_id=SLICE,
)
async def a_transfer_ends_access(ctx) -> str:
    case_id = ctx.ids["primary_case"]
    async with _person(ctx, "io") as (user_id, _):
        await _designate(ctx, case_id=case_id, user_id=user_id)
        await _sign_in(ctx, "_io")
        assert await _reads(ctx, case_id) == 200, "the designation opened nothing, so this proves nothing"
        async with ctx.engine.begin() as conn:
            await conn.execute(sa.text(
                "WITH p AS (INSERT INTO post (id, organization_id, jurisdiction_id, title, kind) "
                "  SELECT gen_random_uuid(), organization_id, jurisdiction_id, 'Specimen io elsewhere', 'io' "
                "  FROM case_record WHERE id = :c RETURNING id) "
                "UPDATE app_user SET post_id = (SELECT id FROM p) WHERE id = :u"), {"c": case_id, "u": user_id})
        after = await _reads(ctx, case_id)
        assert after == 404, f"a transferred officer still opens the case ({after})"
    return "200 while in the post, 404 on the first request after leaving it"


@scenario(
    id="POST-02",
    invariant="1 - authorization sits inside the aggregate; a DIG sees counts and no case",
    setup="A Deputy Inspector General's post asks for the overview, the case list and a named case.",
    expected="Numbers from the first, nothing from the second, 404 from the third, and no reference anywhere.",
    severity=Severity.HIGH,
    slice_id=SLICE,
)
async def a_counts_office_opens_nothing(ctx) -> str:
    case_id = ctx.ids["primary_case"]
    async with ctx.engine.connect() as conn:
        reference = (await conn.execute(sa.text("SELECT reference FROM case_record WHERE id = :c"),
                                        {"c": case_id})).scalar_one()
    async with _person(ctx, "dig"):
        await _sign_in(ctx, "_dig")
        overview = await ctx.client.get("/supervision/overview")
        assert overview.status_code == 200 and overview.json()["totals"]["cases"] > 0, "no counts to see"
        assert reference not in overview.text, "a case reference reached a counts-only screen"
        assert (await ctx.client.get("/cases")).json() == [], "a DIG was handed the case list"
        assert await _reads(ctx, case_id) == 404, "a DIG opened a case"
    return f"{overview.json()['totals']['cases']} cases counted, none listed, none opened"


@scenario(
    id="LEVEL-01",
    invariant="Levels sit on the document and are filtered inside the query (ADR 0037)",
    setup="A document raised to L2, and a station writer, whose post reads to L1, looking for it by list, "
          "count, id, version and search.",
    expected="Absent from every one of them, while the investigating officer still reads it.",
    severity=Severity.CRITICAL,
    slice_id=SLICE,
)
async def a_document_above_your_level_is_absent(ctx) -> str:
    case_id, version_id, _ = await _a_processed_version(ctx)
    async with ctx.engine.connect() as conn:
        row = (await conn.execute(sa.text(
            "SELECT d.id, d.title FROM document d JOIN document_version v ON v.document_id = d.id "
            "WHERE v.id = :v"), {"v": version_id})).one()
    raised = await ctx.client.post(f"/documents/{row.id}/level",
                                   json={"level": 2, "reason": "Sentinel scenario: a confidential document"})
    assert raised.status_code == 200, raised.text
    assert (await ctx.client.get(f"/documents/{row.id}")).status_code == 200, "the officer lost it too"

    async with _person(ctx, "writer"):
        await _sign_in(ctx, "_writer")
        assert await _reads(ctx, case_id) == 200, "the writer cannot open the case, so this proves nothing"
        listed = (await ctx.client.get(f"/cases/{case_id}/documents")).json()
        counted = (await ctx.client.get(f"/cases/{case_id}/summary")).json()["documents"]
        assert str(row.id) not in {d["id"] for d in listed}, "listed"
        assert counted == len(listed), f"the count says {counted}, the list {len(listed)}"
        for path in (f"/documents/{row.id}", f"/versions/{version_id}/page.png", f"/versions/{version_id}/fields"):
            assert (await ctx.client.get(path)).status_code == 404, path
        found = (await ctx.client.get("/search/all", params={"q": row.title})).json()["documents"]
        assert not found, "search returned a document above the reader's level"
    return "absent from the list, the count, its own address, its page and search"
