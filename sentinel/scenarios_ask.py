"""Ask about this case (phase E2, ADR 0051).

  ASK-01  a question about a case is answered only to who may read its originals, and a
          protected identity is never named in an answer
"""
import sqlalchemy as sa

from infra.authz import classification_policy
from sentinel.registry import Severity, scenario
from sentinel.scenarios_exceptional import _sign_in
from sentinel.scenarios_postings import _person

QUESTIONS = ("who", "missing", "where", "people")


@scenario(
    id="ASK-01",
    invariant="An answer discloses nothing its reader could not open (invariants 1, 2)",
    setup="A DIG and a Malkhana in-charge ask every question about a case neither may read. Then the case "
          "is tagged as protecting an identity and its SHO asks who is mentioned.",
    expected="Both are refused exactly as for a case that does not exist. The SHO is told names are "
             "withheld, and the answer holds none of them.",
    severity=Severity.CRITICAL,
    slice_id="case-questions",
)
async def an_answer_is_gated_like_the_case(ctx) -> str:
    case_id = ctx.ids["primary_case"]
    async with _person(ctx, "sho"), _person(ctx, "dig"), _person(ctx, "malkhana"):
        for who in ("_dig", "_malkhana"):
            await _sign_in(ctx, who)
            for question in QUESTIONS:
                real = await ctx.client.get(f"/cases/{case_id}/answers/{question}")
                none = await ctx.client.get(f"/cases/00000000-0000-0000-0000-000000000001/answers/{question}")
                assert real.status_code == 404 and real.content == none.content, (
                    f"{who} could tell the case exists by asking {question}")

        await _sign_in(ctx, "_sho")
        async with ctx.engine.begin() as conn:
            names = [r[0] for r in await conn.execute(
                sa.text("SELECT display_name FROM party WHERE case_id = :c"), {"c": case_id})]
            before = (await conn.execute(sa.text("SELECT offence_tags FROM case_record WHERE id = :c"),
                                         {"c": case_id})).scalar_one()
            await conn.execute(sa.text("UPDATE case_record SET offence_tags = :t WHERE id = :c"),
                               {"t": [sorted(classification_policy().protected_tags)[0]], "c": case_id})
        assert names, "the specimen case names nobody, so this would prove nothing"
        try:
            answer = await ctx.client.get(f"/cases/{case_id}/answers/people")
        finally:
            async with ctx.engine.begin() as conn:
                await conn.execute(sa.text("UPDATE case_record SET offence_tags = :t WHERE id = :c"),
                                   {"t": before, "c": case_id})
        assert answer.status_code == 200 and answer.json()["withheld"] == "names", answer.text
        assert not any(name in answer.text for name in names), "a protected name was in the answer"
    return "refused as if the case did not exist; a protected case names nobody"
