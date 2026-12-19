"""The case and a document at a glance (ADR 0053).

  BRIEF-01  a summary is given only to who may read the originals, and where an identity is
            protected no part of it names anybody
"""
import sqlalchemy as sa

from infra.authz import classification_policy
from sentinel.registry import Severity, scenario
from sentinel.scenarios_exceptional import _a_processed_version, _sign_in
from sentinel.scenarios_postings import _person

NOBODY = "00000000-0000-0000-0000-000000000001"


@scenario(
    id="BRIEF-01",
    invariant="A summary discloses nothing its reader could not open (invariants 1, 2)",
    setup="A DIG and a Malkhana in-charge ask for a case and a document at a glance. Then the case is tagged as "
          "protecting an identity, and its SHO asks for both.",
    expected="Both are refused exactly as for records that do not exist. The SHO is told names are withheld, and "
             "neither answer holds one.",
    severity=Severity.CRITICAL,
    slice_id="at-a-glance",
)
async def a_summary_is_gated_like_what_it_summarises(ctx) -> str:
    case_id, version_id, _ = await _a_processed_version(ctx)
    async with _person(ctx, "sho"), _person(ctx, "dig"), _person(ctx, "malkhana"):
        for who in ("_dig", "_malkhana"):
            await _sign_in(ctx, who)
            for real, none in ((f"/cases/{case_id}/brief", f"/cases/{NOBODY}/brief"),
                               (f"/versions/{version_id}/brief", f"/versions/{NOBODY}/brief")):
                got, absent = await ctx.client.get(real), await ctx.client.get(none)
                assert got.status_code == 404 and got.content == absent.content, f"{who} could tell that {real} exists"

        await _sign_in(ctx, "_sho")
        async with ctx.engine.begin() as conn:
            names = [r[0] for r in await conn.execute(
                sa.text("SELECT display_name FROM party WHERE case_id = :c AND withdrawn_at IS NULL"), {"c": case_id})]
            before = (await conn.execute(sa.text("SELECT offence_tags FROM case_record WHERE id = :c"),
                                         {"c": case_id})).scalar_one()
            # The document names somebody, so that silence about it means something.
            await conn.execute(sa.text("UPDATE ocr_text SET text = text || E'\\n' || :t WHERE version_id = :v"),
                               {"t": f"{names[0]} was seen.", "v": version_id})
        open_case = await ctx.client.get(f"/cases/{case_id}/brief")
        open_document = await ctx.client.get(f"/versions/{version_id}/brief")
        assert names[0] in open_case.text and names[0] in open_document.text, (
            "the summaries name nobody even unprotected, so this would prove nothing")
        async with ctx.engine.begin() as conn:
            await conn.execute(sa.text("UPDATE case_record SET offence_tags = :t WHERE id = :c"),
                               {"t": [sorted(classification_policy().protected_tags)[0]], "c": case_id})
        try:
            case = await ctx.client.get(f"/cases/{case_id}/brief")
            document = await ctx.client.get(f"/versions/{version_id}/brief")
        finally:
            async with ctx.engine.begin() as conn:
                await conn.execute(sa.text("UPDATE case_record SET offence_tags = :t WHERE id = :c"),
                                   {"t": before, "c": case_id})
        assert case.status_code == 200 and case.json()["names_withheld"] is True, case.text
        assert document.status_code == 200 and document.json()["withheld"] == "names", document.text
        assert not any(name in case.text + document.text for name in names), "a protected name was in a summary"
    return "refused as if neither existed; a protected case names nobody in either summary"
