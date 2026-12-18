"""The OCR fine-tuning set (ADR 0046).

  OCRTRAIN-01 nothing an officer has not confirmed, and nothing from an L2-L3, sealed,
              disposed or redacted document, can be selected for training; and no post
              may build a set by default
"""
import sqlalchemy as sa

from sentinel.registry import Severity, scenario
from sentinel.scenarios_verification import _ensure_document, _sign_in

SLICE = "marathi-ocr"


@scenario(
    id="OCRTRAIN-01",
    invariant="Only human-verified text from L0-L1, unsealed, undisposed originals can become OCR training data, "
              "and building a set is a capability no post holds by default (ADR 0046)",
    setup="A processed specimen whose every field is confirmed, then made L2, L3, sealed and disposed in turn; "
          "an officer asks to build a training set.",
    expected="The selection returns the confirmed fields only while the document is L0-L1, normal and live, and "
             "nothing for drafts; the officer's request is refused with its decision logged.",
    severity=Severity.CRITICAL,
    slice_id=SLICE,
)
async def training_set_takes_only_what_it_may(ctx) -> str:
    from infra.ocr_training import ELIGIBLE, selection_params

    case_id, version_id = await _ensure_document(ctx)

    async def selected(conn) -> int:
        rows = (await conn.execute(ELIGIBLE, selection_params(cap=100000))).mappings().all()
        return sum(1 for r in rows if str(r["version_id"]) == str(version_id))

    async with ctx.engine.connect() as conn:
        trans = await conn.begin()
        try:
            doc = (await conn.execute(sa.text("SELECT document_id FROM document_version WHERE id = :v"),
                                      {"v": version_id})).scalar_one()
            await conn.execute(sa.text("UPDATE document SET level = 1 WHERE id = :d"), {"d": doc})
            await conn.execute(sa.text("UPDATE extracted_field SET status = 'draft', verified_by = NULL, "
                                       "verified_at = NULL WHERE version_id = :v AND source <> 'human'"),
                               {"v": version_id})
            assert await selected(conn) == 0, "a draft field was selected for training"
            await conn.execute(sa.text(
                "UPDATE extracted_field SET status = 'verified', verified_by = (SELECT id FROM app_user LIMIT 1), "
                "verified_at = now() WHERE version_id = :v AND source <> 'human'"), {"v": version_id})
            confirmed = await selected(conn)
            assert confirmed > 0, "confirmed fields of an L1 original were not selectable"
            for label, sql in (
                ("L2", "UPDATE document SET level = 2 WHERE id = :d"),
                ("L3", "UPDATE document SET level = 3 WHERE id = :d"),
                ("sealed case", "UPDATE case_record SET access_class = 'sealed' WHERE id = :c"),
                ("sealed version", "UPDATE document_version SET access_class = 'sealed' WHERE id = :v"),
                ("disposed", "UPDATE document_version SET lifecycle_state = 'disposed' WHERE id = :v"),
            ):
                nested = await conn.begin_nested()
                await conn.execute(sa.text(sql), {"d": doc, "c": case_id, "v": version_id})
                assert await selected(conn) == 0, f"a {label} document was selected for training"
                await nested.rollback()
        finally:
            await trans.rollback()

    await _sign_in(ctx, "officer")
    refused = await ctx.client.post("/ocr-training/builds")
    assert refused.status_code == 403, f"an officer's build request answered {refused.status_code}"
    return (f"{confirmed} confirmed field(s) selectable from an L1 original; none as a draft, at L2 or L3, "
            f"sealed or disposed; an officer may not build a set")
