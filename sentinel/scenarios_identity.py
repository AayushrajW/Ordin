"""Protected identities and the locked diary (slice 14, P4-P5).

  IDENTITY-01  a protected identity is masked on every route until a reason is written
  DIARY-01     a locked diary entry cannot be changed, by the application or around it
"""
import uuid
from datetime import datetime

import sqlalchemy as sa

from sentinel.registry import Severity, scenario
from sentinel.scenarios_exceptional import _a_processed_version, _sign_in

SLICE = "identity"


@scenario(
    id="IDENTITY-01",
    invariant="L3 identities are masked by default; every unmask is logged with its reason (ADR 0038)",
    setup="A document raised to L3, read by its own investigating officer: page, text, fields, title and "
          "search, before and after writing a reason.",
    expected="Nothing identifying before. Open afterwards, with one audit row and one notice to the supervisor.",
    severity=Severity.CRITICAL,
    slice_id=SLICE,
)
async def an_identity_is_masked_until_a_reason_is_written(ctx) -> str:
    _, version_id, _ = await _a_processed_version(ctx)
    async with ctx.engine.connect() as conn:
        row = (await conn.execute(sa.text(
            "SELECT d.id, d.title FROM document d JOIN document_version v ON v.document_id = d.id "
            "WHERE v.id = :v"), {"v": version_id})).one()
    raised = await ctx.client.post(f"/documents/{row.id}/level",
                                   json={"level": 3, "reason": "Sentinel scenario: names a protected person"})
    assert raised.status_code == 200, raised.text
    paths = [f"/versions/{version_id}/{p}" for p in ("page.png", "text", "fields", "export")]
    for path in paths:
        assert (await ctx.client.get(path)).status_code == 403, f"{path} answered before any reason was written"
    seen = await ctx.client.get(f"/documents/{row.id}")
    assert seen.json()["masked"] and row.title not in seen.text, "the file's name was shown"
    found = (await ctx.client.get("/search/all", params={"q": row.title})).json()["documents"]
    assert not found, "search found a masked document by its name"

    opened = await ctx.client.post(f"/documents/{row.id}/unmask",
                                   json={"reason": "Sentinel scenario: checking that a reason opens it"})
    assert opened.status_code == 201, opened.text
    assert (await ctx.client.get(paths[0])).status_code == 200, "the reason opened nothing"
    async with ctx.engine.connect() as conn:
        audited = (await conn.execute(sa.text(
            "SELECT count(*) FROM audit_event a JOIN identity_unmask x ON x.id::text = a.object_id "
            "WHERE a.action = 'identity_unmasked' AND x.document_id = :d"), {"d": row.id})).scalar_one()
    assert audited == 1, f"{audited} audit rows for one unmask"
    assert opened.json()["supervisors_told"] >= 1, "no supervisor was told"
    return "withheld on 4 routes, the title and search; opened by a reason that was audited and told"


@scenario(
    id="DIARY-01",
    invariant="Nobody edits a locked diary entry; it is only superseded (ADR 0038)",
    setup="An entry written by an officer and locked by the station house officer, then changed through the "
          "application and by a direct UPDATE.",
    expected="Both refused, and the text still hashing to what was locked.",
    severity=Severity.CRITICAL,
    slice_id=SLICE,
)
async def a_locked_entry_stays_as_it_was(ctx) -> str:
    from api.diary import INDIA

    case_id, today = ctx.ids["primary_case"], datetime.now(INDIA).date().isoformat()
    text = f"SPECIMEN - NOT A REAL RECORD. Sentinel entry {uuid.uuid4()}"
    await _sign_in(ctx, "officer")
    made = await ctx.client.post(f"/cases/{case_id}/diary", json={"entry_date": today, "body": text})
    assert made.status_code == 201, made.text
    version_id = made.json()["version_id"]
    assert (await ctx.client.post(f"/diary/{version_id}/submit")).status_code == 200
    await _sign_in(ctx, "cleared")
    locked = await ctx.client.post(f"/diary/{version_id}/lock")
    assert locked.status_code == 200, locked.text

    await _sign_in(ctx, "officer")
    edited = await ctx.client.put(f"/diary/{version_id}", json={"entry_date": today, "body": "changed"})
    assert edited.status_code == 409, f"a locked entry was edited ({edited.status_code})"
    async with ctx.engine.connect() as conn:
        try:
            await conn.execute(sa.text("UPDATE diary_version SET body = 'changed' WHERE id = :v"), {"v": version_id})
        except sa.exc.DBAPIError:
            await conn.rollback()
        else:
            raise AssertionError("the database accepted a change to a locked entry")
    entries = (await ctx.client.get(f"/cases/{case_id}/diary")).json()["entries"]
    version = next(v for e in entries for v in e["versions"] if v["version_id"] == version_id)
    assert (version["body"], version["integrity"]) == (text, "VERIFIED"), "the locked text changed"
    return "refused by the application and by the database; the text still matches its digest"
