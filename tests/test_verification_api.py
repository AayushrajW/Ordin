"""Slice 5b's acceptance criterion: a human commit is the only thing that writes
`verified`, and it is reachable.

Invariant 9 has been true since slice 5a and enforced by `ck_verified_names_a_human`
since migration 0006 — but until this slice nothing in the running system could
actually perform the commit. A constraint proving that only a human *may* write
`verified` while no human *can* is a strange sort of compliance, and it is the reason
5b is Tier A rather than polish.

The test that earns its place here is
`test_a_grantee_holding_only_a_redacted_view_cannot_verify`. Verification is an
attestation about the contents of a document. A purpose-limited grantee receives the
derivative precisely because they may not read the original, so letting them attest to
its extracted values would be both an authorization bug and a nonsense: they would be
vouching for text they are not permitted to see. The route therefore requires
disclosure ORIGINAL, not merely a readable case (docs/adr/0014).
"""
import uuid
from datetime import datetime, timezone
from pathlib import Path

import httpx
import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from api.main import create_app
from domain.audit import GENESIS_HASH, AuditPayload, compute_row_hash
from domain.enums import AuditAction
from infra.anchor import LocalAnchorStore
from infra.blobstore import LocalBlobStore
from infra.esign import SimulatedESignProvider
from infra.pipeline import Pipeline
from infra.subject_provider import COOKIE_NAME
from infra.textsource import EmbeddedTextLayer
from infra.tables import app_user, case_record

pytestmark = pytest.mark.requires_db

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "fixtures" / "corpus" / "complaint-0001.pdf"


@pytest.fixture
async def api(live_settings, tmp_path):
    """Seed, push one real document through the golden thread, then serve it.

    The document is created by the pipeline rather than by hand-written INSERTs, so
    the fields under test are genuinely machine-extracted drafts carrying spans —
    which is what makes "only a human commit writes verified" a claim about the
    system rather than about the fixture.
    """
    import seed as seed_module

    await seed_module.seed()

    owner = create_async_engine(live_settings.owner_dsn)
    blobs = tmp_path / "blobs"
    async with owner.connect() as conn:
        case_a = (
            await conn.execute(
                sa.select(case_record.c.id).where(case_record.c.reference == "MUM-COL/2026/0001")
            )
        ).scalar_one()
        actor = (
            await conn.execute(
                sa.select(app_user.c.id).where(app_user.c.display_name.like("SHO Rahul%"))
            )
        ).scalar_one()
        pipeline = Pipeline(
            blobs=LocalBlobStore(blobs),
            text_source=EmbeddedTextLayer(),
            signer=SimulatedESignProvider("test-secret"),
            anchors=LocalAnchorStore(),
        )
        result = await pipeline.run(
            conn,
            case_id=case_a,
            filename="complaint-0001.pdf",
            data=FIXTURE.read_bytes(),
            actor_id=actor,
        )
        await conn.commit()
    await owner.dispose()

    app = create_app(live_settings)
    engine = create_async_engine(live_settings.app_dsn)
    app.state.engine = engine
    # The API reads bytes back through the same store the pipeline wrote to.
    app.state.blobs = LocalBlobStore(blobs)

    ids = {"case": str(case_a), "version": result.version_id, "document": result.document_id}
    async with engine.connect() as conn:
        for fragment, key in (
            ("SI Kavya", "officer"),
            ("PP Arjun", "grantee"),
            ("PP Meera", "lapsed"),
        ):
            ids[key] = str(
                (
                    await conn.execute(
                        sa.select(app_user.c.id).where(
                            app_user.c.display_name.like(f"{fragment}%")
                        )
                    )
                ).scalar_one()
            )

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://t") as client:
        yield client, ids, engine
    await engine.dispose()


async def sign_in(client, user_id: str) -> None:
    assert (await client.post("/session", json={"user_id": user_id})).status_code == 200


async def first_draft_field(client, version_id: str) -> dict:
    fields = (await client.get(f"/versions/{version_id}/fields")).json()
    drafts = [f for f in fields if f["status"] == "draft"]
    assert drafts, "the pipeline produced no draft fields, so this file proves nothing"
    return drafts[0]


# --- the surface refuses without a session -----------------------------------


@pytest.mark.parametrize(
    "method,path",
    [
        ("get", "/cases/{case}/documents"),
        ("get", "/documents/{document}"),
        ("get", "/versions/{version}/fields"),
        ("get", "/versions/{version}/text"),
        ("get", "/versions/{version}/page.png"),
        ("post", "/versions/{version}/fields"),
    ],
)
async def test_every_new_route_refuses_without_a_session(api, method, path):
    client, ids, _ = api
    url = path.format(**ids)
    response = await getattr(client, method)(url) if method == "get" else await client.post(
        url, json={"field_key": "k", "value": "v"}
    )
    assert response.status_code == 401


# --- reading -----------------------------------------------------------------


async def test_a_designated_officer_sees_the_document_and_its_draft_fields(api):
    client, ids, _ = api
    await sign_in(client, ids["officer"])

    documents = (await client.get(f"/cases/{ids['case']}/documents")).json()
    assert [d["id"] for d in documents] == [ids["document"]]
    assert documents[0]["disclosure"] == "original"

    fields = (await client.get(f"/versions/{ids['version']}/fields")).json()
    assert fields, "no extracted fields came back"
    assert all(f["status"] == "draft" for f in fields), (
        "the pipeline wrote something already verified, which invariant 9 forbids"
    )
    assert all(f["source_span_start"] is not None for f in fields)


async def test_an_unreadable_case_and_a_missing_one_are_byte_identical(api):
    """The oracle test, repeated on the new surface.

    Case B is real and not readable by this officer. A response that differs from the
    one for a random uuid confirms the case exists (threat INS-04), and every route
    added in this slice is a new opportunity to get that wrong.
    """
    client, ids, engine = api
    await sign_in(client, ids["officer"])
    async with engine.connect() as conn:
        other = str(
            (
                await conn.execute(
                    sa.select(case_record.c.id).where(
                        case_record.c.reference == "MUM-CFP/2026/0002"
                    )
                )
            ).scalar_one()
        )

    real_but_forbidden = await client.get(f"/cases/{other}/documents")
    pure_fiction = await client.get(f"/cases/{uuid.uuid4()}/documents")
    assert real_but_forbidden.status_code == pure_fiction.status_code == 404
    assert real_but_forbidden.content == pure_fiction.content


async def test_the_page_image_is_refused_outside_the_disclosure_class(api):
    """The grantee may read the case and may not read this version's bytes.

    There is no derivative in this fixture, so a purpose-limited grantee has nothing
    to receive — and "nothing" must be a 404, not the original page.
    """
    client, ids, _ = api
    await sign_in(client, ids["grantee"])
    response = await client.get(f"/versions/{ids['version']}/page.png")
    assert response.status_code == 404

    await client.delete("/session")
    await sign_in(client, ids["officer"])
    allowed = await client.get(f"/versions/{ids['version']}/page.png")
    assert allowed.status_code == 200
    assert allowed.headers["content-type"] == "image/png"
    assert allowed.content[:8] == b"\x89PNG\r\n\x1a\n"


# --- the commit --------------------------------------------------------------


async def test_a_human_commit_is_what_writes_verified(api):
    client, ids, engine = api
    await sign_in(client, ids["officer"])
    field = await first_draft_field(client, ids["version"])

    async with engine.connect() as conn:
        before = (
            await conn.execute(
                sa.text("SELECT count(*) FROM extracted_field WHERE status = 'verified'")
            )
        ).scalar_one()
    assert before == 0, "something wrote verified before any human did"

    response = await client.post(f"/fields/{field['id']}/verify")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["status"] == "verified"
    assert body["verified_by"] == ids["officer"]

    async with engine.connect() as conn:
        row = (
            await conn.execute(
                sa.text(
                    "SELECT status, verified_by, verified_at, value "
                    "FROM extracted_field WHERE id = :i"
                ),
                {"i": field["id"]},
            )
        ).mappings().one()
    assert row["status"] == "verified"
    assert str(row["verified_by"]) == ids["officer"]
    assert row["verified_at"] is not None
    assert row["value"] == field["value"], "accepting a field must not rewrite its value"


async def test_the_commit_appends_a_correctly_linked_audit_row(api):
    """The commit is the first thing in the build that writes the audit chain.

    The assertion is linkage against the head that existed at the time, not a
    verification of the whole table. `audit_event` has no DELETE grant and `seed.py`
    deliberately spares it, so a long-lived development database accumulates rows
    from every test that ever ran — including ones that write deliberately arbitrary
    hashes to prove the REVOKE bites. Verifying the whole table here would make this
    test fail for a reason that has nothing to do with the commit route.
    """
    client, ids, engine = api
    await sign_in(client, ids["officer"])
    fields = [f for f in (await client.get(f"/versions/{ids['version']}/fields")).json()
              if f["status"] == "draft"]
    assert len(fields) >= 2, "need two drafts to prove the second row links to the first"

    async with engine.connect() as conn:
        head = (
            await conn.execute(
                sa.text("SELECT row_hash FROM audit_event ORDER BY seq DESC LIMIT 1")
            )
        ).scalar_one_or_none() or GENESIS_HASH

    for field in fields[:2]:
        assert (await client.post(f"/fields/{field['id']}/verify")).status_code == 200

    async with engine.connect() as conn:
        rows = (
            await conn.execute(
                sa.text(
                    "SELECT case_id, actor_id, action, object_type, object_id, utc_ts, "
                    "       prev_row_hash, row_hash FROM audit_event "
                    "ORDER BY seq DESC LIMIT 2"
                )
            )
        ).mappings().all()
    appended = list(reversed(rows))

    assert appended[0]["prev_row_hash"] == head, "the append did not commit to the head"
    assert appended[1]["prev_row_hash"] == appended[0]["row_hash"], "the two rows do not link"

    prev = head
    for row, field in zip(appended, fields[:2]):
        assert row["action"] == AuditAction.FIELD_VERIFIED.value
        assert row["actor_id"] == ids["officer"]
        assert row["object_id"] == field["id"]
        # Invariant 4 and 12: identifiers only. The extracted value never reaches the
        # chain, and neither does the field key it was found under.
        assert field["value"] not in str(dict(row))
        expected = compute_row_hash(
            prev,
            AuditPayload(
                case_id=row["case_id"],
                actor_id=row["actor_id"],
                action=AuditAction(row["action"]),
                object_type=row["object_type"],
                object_id=row["object_id"],
                utc_ts=row["utc_ts"].astimezone(timezone.utc).isoformat(),
            ),
        )
        assert row["row_hash"] == expected, (
            "the stored hash does not match its own contents - the timestamp most "
            "likely does not round-trip through timestamptz in the form it was hashed in"
        )
        prev = row["row_hash"]


async def test_a_grantee_holding_only_a_redacted_view_cannot_verify(api):
    """docs/adr/0014. The case is readable; the attestation is not available.

    Note what would happen without the disclosure check: the grantee passes the slice
    3 case filter, so a route that checked only "may you read this case?" would let
    them sign off on the contents of a document they are forbidden to read.
    """
    client, ids, engine = api
    await sign_in(client, ids["officer"])
    field = await first_draft_field(client, ids["version"])
    await client.delete("/session")

    await sign_in(client, ids["grantee"])
    response = await client.post(f"/fields/{field['id']}/verify")
    assert response.status_code == 404

    async with engine.connect() as conn:
        status = (
            await conn.execute(
                sa.text("SELECT status FROM extracted_field WHERE id = :i"), {"i": field["id"]}
            )
        ).scalar_one()
    assert status == "draft"


async def test_a_subject_with_lapsed_clearance_cannot_verify(api):
    """Meera holds a live, lawfully issued grant and a lapsed clearance.

    The three validity clocks intersect rather than union (threat AZM-06), and the
    commit route must inherit that rather than re-deriving it.
    """
    client, ids, _ = api
    await sign_in(client, ids["officer"])
    field = await first_draft_field(client, ids["version"])
    await client.delete("/session")

    await sign_in(client, ids["lapsed"])
    assert (await client.post(f"/fields/{field['id']}/verify")).status_code == 404


async def test_verifying_twice_keeps_the_first_author(api):
    """A retry is not a second attestation, and must not silently reassign authorship."""
    client, ids, engine = api
    await sign_in(client, ids["officer"])
    field = await first_draft_field(client, ids["version"])

    assert (await client.post(f"/fields/{field['id']}/verify")).status_code == 200
    async with engine.connect() as conn:
        first = (
            await conn.execute(
                sa.text("SELECT verified_by, verified_at FROM extracted_field WHERE id = :i"),
                {"i": field["id"]},
            )
        ).mappings().one()

    await client.delete("/session")
    await sign_in(client, ids["grantee"])
    assert (await client.post(f"/fields/{field['id']}/verify")).status_code == 404

    await client.delete("/session")
    await sign_in(client, ids["officer"])
    assert (await client.post(f"/fields/{field['id']}/verify")).status_code == 200

    async with engine.connect() as conn:
        second = (
            await conn.execute(
                sa.text("SELECT verified_by, verified_at FROM extracted_field WHERE id = :i"),
                {"i": field["id"]},
            )
        ).mappings().one()
    assert second["verified_by"] == first["verified_by"]
    assert second["verified_at"] == first["verified_at"]


# --- correction and manual entry ---------------------------------------------


async def test_a_correction_records_a_human_field_and_leaves_the_machine_one_alone(api):
    """Provenance survives disagreement.

    The machine said one thing and a human says another. Overwriting the extracted
    value would destroy the only record of what the extractor actually produced,
    which is the evidence that the extractor needs correcting. Invariant 7's fields
    exist to make that difference legible, so a correction is a *new row* with
    `source='human'`, not an UPDATE.
    """
    client, ids, engine = api
    await sign_in(client, ids["officer"])
    field = await first_draft_field(client, ids["version"])

    response = await client.post(
        f"/versions/{ids['version']}/fields",
        json={"field_key": field["field_key"], "value": "Corrected By Hand"},
    )
    assert response.status_code == 201, response.text
    human = response.json()
    assert human["source"] == "human"
    assert human["status"] == "verified"
    assert human["entered_by"] == ids["officer"]
    assert human["verified_by"] == ids["officer"]
    assert human["source_span_start"] is None, (
        "a hand-entered value has no span into the OCR text, and inventing one would "
        "make invariant 7's provenance a lie"
    )

    async with engine.connect() as conn:
        machine = (
            await conn.execute(
                sa.text("SELECT value, status, source FROM extracted_field WHERE id = :i"),
                {"i": field["id"]},
            )
        ).mappings().one()
    assert machine["value"] == field["value"]
    assert machine["source"] == "regex"


async def test_a_corrected_draft_is_superseded_not_left_awaiting_review(api):
    """Found in rehearsal: after a person committed the right value, the machine's wrong
    draft still showed as flagged and was still counted as awaiting review — asking a
    human to resolve something they had just resolved. It is kept (it is the evidence
    the extractor erred) and it is no longer open."""
    client, ids, _ = api
    await sign_in(client, ids["officer"])
    field = await first_draft_field(client, ids["version"])
    before = (await client.get(f"/cases/{ids['case']}/summary")).json()["drafts_awaiting"]

    response = await client.post(
        f"/versions/{ids['version']}/fields",
        json={"field_key": field["field_key"], "value": "Corrected By Hand"},
    )
    assert response.status_code == 201

    fields = (await client.get(f"/versions/{ids['version']}/fields")).json()
    machine = next(f for f in fields if f["id"] == field["id"])
    assert machine["superseded"] is True
    assert machine["anomalies"] == []
    assert machine["value"] == field["value"], "the machine's reading must be kept"
    after = (await client.get(f"/cases/{ids['case']}/summary")).json()["drafts_awaiting"]
    assert after == before - 1


async def test_manual_entry_needs_no_machine_field_to_exist(api):
    """The manual path is complete, not degraded (CLAUDE.md, reliability invariants).

    Low-confidence OCR extracts nothing at all, so the only way a field reaches the
    record on that path is a human typing it. If this route required a draft to
    correct, that path would dead-end.
    """
    client, ids, _ = api
    await sign_in(client, ids["officer"])
    response = await client.post(
        f"/versions/{ids['version']}/fields",
        json={"field_key": "officer_remark", "value": "Entered from the paper file"},
    )
    assert response.status_code == 201, response.text
    assert response.json()["source"] == "human"


async def test_a_grantee_cannot_enter_a_field_either(api):
    client, ids, _ = api
    await sign_in(client, ids["grantee"])
    response = await client.post(
        f"/versions/{ids['version']}/fields",
        json={"field_key": "officer_remark", "value": "not mine to write"},
    )
    assert response.status_code == 404


# --- 5b+ span highlighting ---------------------------------------------------


async def test_a_field_span_resolves_to_boxes_on_the_page(api):
    """Slice 5b+. The span is char offsets; the scan needs rectangles.

    `ocr_word` carries both, so the mapping is a range query rather than a second
    source of truth. A field whose span matched no words would highlight nothing and
    look like a rendering bug, so the emptiness is asserted against rather than
    tolerated.
    """
    client, ids, _ = api
    await sign_in(client, ids["officer"])
    field = await first_draft_field(client, ids["version"])

    response = await client.get(f"/fields/{field['id']}/spans")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["boxes"], "the field's char span matched no OCR words"
    for box in body["boxes"]:
        assert box["x1"] > box["x0"] and box["y1"] > box["y0"]
    assert body["page_width"] > 0 and body["page_height"] > 0


async def test_spans_are_refused_outside_the_disclosure_class(api):
    """A bounding box is a claim about where a value sits on the original page.

    Handing it to a subject who may not read that page leaks position and length —
    which is the same shape of leak as VIC-01, one level of indirection out.
    """
    client, ids, _ = api
    await sign_in(client, ids["officer"])
    field = await first_draft_field(client, ids["version"])
    await client.delete("/session")

    await sign_in(client, ids["grantee"])
    assert (await client.get(f"/fields/{field['id']}/spans")).status_code == 404


# --- redaction, reachable -----------------------------------------------------


async def test_redacting_fields_produces_a_derivative_without_the_values(api):
    """Slice 7 made reachable: the route, the derivative, and the text actually gone.

    The assertion that matters is the last one. A derivative that merely *exists* is
    what the database had for several sessions while the bytes behind it were a
    placeholder — so this extracts the text from the produced file and looks for the
    values, having first asserted the original still contains them.
    """
    from infra.redact import confirm_absent

    client, ids, _ = api
    await sign_in(client, ids["officer"])
    fields = [
        f
        for f in (await client.get(f"/versions/{ids['version']}/fields")).json()
        if f["source_span_start"] is not None
    ]
    assert fields, "no field carries a span, so there is nothing to locate"
    values = [f["value"] for f in fields]

    blobs = client._transport.app.state.blobs
    original_sha = None
    response = await client.get(f"/documents/{ids['document']}")
    for version in response.json()["versions"]:
        if not version["is_derivative"]:
            original_sha = version["sha256"]
    assert original_sha, "no original version to redact"
    assert confirm_absent(blobs.get(original_sha), values) == values, (
        "the original does not contain the values, so their absence later proves nothing"
    )

    made = await client.post(
        f"/versions/{ids['version']}/redact",
        json={"field_ids": [f["id"] for f in fields]},
    )
    assert made.status_code == 201, made.text
    assert made.json()["regions"] > 0

    derivative_id = made.json()["version_id"]
    detail = (await client.get(f"/documents/{ids['document']}")).json()
    derivative = next(v for v in detail["versions"] if v["id"] == derivative_id)
    assert derivative["is_derivative"]

    leaked = confirm_absent(blobs.get(derivative["sha256"]), values)
    assert leaked == [], f"still extractable from the derivative: {leaked}"


async def test_redacting_the_same_fields_twice_makes_one_derivative(api):
    client, ids, _ = api
    await sign_in(client, ids["officer"])
    fields = [
        f["id"]
        for f in (await client.get(f"/versions/{ids['version']}/fields")).json()
        if f["source_span_start"] is not None
    ]
    first = await client.post(f"/versions/{ids['version']}/redact", json={"field_ids": fields})
    second = await client.post(f"/versions/{ids['version']}/redact", json={"field_ids": fields})
    assert first.status_code == second.status_code == 201
    assert first.json()["version_id"] == second.json()["version_id"]
    assert second.json()["created"] is False


async def test_redacting_nothing_locatable_is_refused_not_silently_empty(api):
    """A copy that removed nothing must never be handed on as a redaction."""
    client, ids, _ = api
    await sign_in(client, ids["officer"])
    entered = await client.post(
        f"/versions/{ids['version']}/fields",
        json={"field_key": "hand_entered", "value": "no span exists for this"},
    )
    assert entered.status_code == 201
    # Parties and patterns off: with them on, the engine now finds the case's recorded
    # complainant in the text on its own, which is the point of it — so "nothing
    # locatable" has to be arranged explicitly rather than assumed.
    response = await client.post(
        f"/versions/{ids['version']}/redact",
        json={"field_ids": [entered.json()["id"]], "include_parties": False,
              "include_patterns": False},
    )
    assert response.status_code == 422
    assert response.json()["detail"] == "nothing_located_to_remove"


async def test_a_grantee_cannot_redact(api):
    client, ids, _ = api
    await sign_in(client, ids["officer"])
    fields = [
        f["id"]
        for f in (await client.get(f"/versions/{ids['version']}/fields")).json()
        if f["source_span_start"] is not None
    ]
    await client.delete("/session")

    await sign_in(client, ids["grantee"])
    response = await client.post(
        f"/versions/{ids['version']}/redact", json={"field_ids": fields}
    )
    assert response.status_code == 404


# --- slice 4b over HTTP -------------------------------------------------------


def _hostile_pdf() -> bytes:
    """A real PDF that opens by running JavaScript."""
    import fitz

    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 96), "SPECIMEN - NOT A REAL RECORD", fontsize=12)
    page.insert_text((72, 120), "Complainant Name: Farida Sheikh", fontsize=11)
    data = doc.tobytes()
    doc.close()

    doc = fitz.open(stream=data, filetype="pdf")
    action = doc.get_new_xref()
    doc.update_object(action, "<< /Type /Action /S /JavaScript /JS (app.alert\\(1\\);) >>")
    doc.xref_set_key(doc.pdf_catalog(), "OpenAction", f"{action} 0 R")
    out = doc.tobytes()
    doc.close()
    return out


async def test_an_uploaded_pdf_carrying_javascript_is_stored_sanitised(api, tmp_path):
    """Slice 4b's acceptance criterion, end to end over the real route.

    The assertion is against the **stored blob**, not the response: a route that
    sanitised for the reply and stored the upload would pass any check made on what
    came back.
    """
    from infra.intake import active_constructs

    client, ids, _ = api
    await sign_in(client, ids["officer"])
    hostile = _hostile_pdf()
    assert "/JavaScript" in active_constructs(hostile), "the specimen is not hostile"

    response = await client.post(
        f"/cases/{ids['case']}/documents?filename=hostile.pdf",
        content=hostile,
        headers={"content-type": "application/pdf"},
    )
    assert response.status_code == 202, response.text
    stored_sha = response.json()["sha256"]

    from api.main import create_app  # noqa: F401 - the app under test owns the store

    blobs = client._transport.app.state.blobs
    stored = blobs.get(stored_sha)
    assert stored is not None, "the route reported a digest it did not store"
    assert active_constructs(stored) == []
    assert stored_sha != __import__("hashlib").sha256(hostile).hexdigest(), (
        "the bytes on disk are the ones that were uploaded"
    )


async def test_uploading_the_same_file_twice_yields_one_version(api):
    client, ids, engine = api
    await sign_in(client, ids["officer"])
    hostile = _hostile_pdf()
    headers = {"content-type": "application/pdf"}
    path = f"/cases/{ids['case']}/documents?filename=twice.pdf"

    first = await client.post(path, content=hostile, headers=headers)
    second = await client.post(path, content=hostile, headers=headers)
    assert first.status_code == second.status_code == 202
    assert first.json()["version_id"] == second.json()["version_id"], (
        "a second upload of identical bytes created a second version"
    )


async def test_a_repeated_upload_says_it_stored_nothing_new(api):
    """Idempotency is right; silence about it was not.

    Re-uploading identical bytes returns the existing version, and it returned before
    the rule that lets a later upload *classify* a document filed as `other` - so an FIR
    filed as "Other" and filed again as an FIR stayed "Other", and the person was told
    "uploaded" both times. The rule now applies to a repeat as well (it still never
    RE-classifies), and the response says whether anything new was stored and which
    class the document holds.
    """
    client, ids, engine = api
    await sign_in(client, ids["officer"])
    headers = {"content-type": "application/pdf"}
    # Not FIXTURE: the `api` fixture has already filed that one into this case.
    data = (FIXTURE.parent / "complaint-0002.pdf").read_bytes()

    first = await client.post(
        f"/cases/{ids['case']}/documents?filename=again.pdf&doc_class=other",
        content=data, headers=headers,
    )
    second = await client.post(
        f"/cases/{ids['case']}/documents?filename=again.pdf&doc_class=fir",
        content=data, headers=headers,
    )
    assert first.status_code == second.status_code == 202
    assert first.json()["duplicate"] is False
    assert second.json()["duplicate"] is True
    assert second.json()["version_id"] == first.json()["version_id"]
    assert second.json()["doc_class"] == "fir", "an `other` document may be classified by a repeat"

    third = await client.post(
        f"/cases/{ids['case']}/documents?filename=again.pdf&doc_class=statement",
        content=data, headers=headers,
    )
    assert third.json()["duplicate"] is True
    assert third.json()["doc_class"] == "fir", "a classified document is never re-classified by an upload"


async def test_an_upload_that_is_neither_document_nor_image_is_refused_by_content(api):
    client, ids, _ = api
    await sign_in(client, ids["officer"])
    response = await client.post(
        f"/cases/{ids['case']}/documents?filename=looks_like.pdf",
        content=b"PK\x03\x04" + b"\x00" * 64,
        headers={"content-type": "application/pdf"},
    )
    assert response.status_code == 422
    assert response.json()["detail"] == "content_is_not_pdf"


async def test_a_photograph_can_be_filed_like_any_other_document(api):
    """Documents arrive as phone photos at least as often as they arrive as PDFs."""
    import fitz

    client, ids, _ = api
    await sign_in(client, ids["officer"])
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 96), "SPECIMEN - NOT A REAL RECORD", fontsize=12)
    page.insert_text((72, 130), "Witness Name: Prakash Iyer", fontsize=13)
    photo = page.get_pixmap(dpi=150).tobytes("png")
    doc.close()

    response = await client.post(
        f"/cases/{ids['case']}/documents?filename=photo.png",
        content=photo,
        headers={"content-type": "image/png"},
    )
    assert response.status_code == 202, response.text
    stored = client._transport.app.state.blobs.get(response.json()["sha256"])
    assert stored[:5] == b"%PDF-", "the photograph was not turned into a document"


async def test_a_grantee_cannot_upload(api):
    """Reading derivatives does not imply adding evidence to the case (ADR 0014)."""
    client, ids, _ = api
    await sign_in(client, ids["grantee"])
    response = await client.post(
        f"/cases/{ids['case']}/documents?filename=theirs.pdf",
        content=_hostile_pdf(),
        headers={"content-type": "application/pdf"},
    )
    assert response.status_code == 404


async def test_the_uploaded_filename_cannot_carry_a_path(api):
    """Whatever the uploader called the file is untrusted text on its way to a screen."""
    client, ids, _ = api
    await sign_in(client, ids["officer"])
    response = await client.post(
        f"/cases/{ids['case']}/documents?filename=" + "../../etc/pa%3Cscript%3Essswd.pdf",
        content=_hostile_pdf(),
        headers={"content-type": "application/pdf"},
    )
    assert response.status_code == 202
    documents = (await client.get(f"/cases/{ids['case']}/documents")).json()
    titles = [d["title"] for d in documents]
    assert not any("/" in t or "<" in t for t in titles), titles


async def test_an_upload_is_queued_and_the_worker_completes_the_thread(api, live_settings):
    """The split introduced in slice 4b, asserted end to end.

    The api validates and versions; it has no OCR engine and creates no `ocr_text`.
    The worker claims the version and runs the four stages. Asserting both halves
    matters more than either alone: an api that quietly processed would pass the first
    assertion, and a worker that never claimed would pass the second.
    """
    from infra.anchor import LocalAnchorStore
    from infra.pipeline import Pipeline
    from worker.intake_queue import claim_unprocessed, process_pending

    client, ids, engine = api
    await sign_in(client, ids["officer"])
    # A document the fixture has NOT already ingested. Uploading `complaint-0001`
    # would find the existing version by its source digest and legitimately report
    # OCR text that the api never produced — the test would then fail for the one
    # reason that is not a bug.
    fresh = ROOT / "fixtures" / "corpus" / "witness-0003.pdf"
    response = await client.post(
        f"/cases/{ids['case']}/documents?filename=queued.pdf",
        content=fresh.read_bytes(),
        headers={"content-type": "application/pdf"},
    )
    assert response.status_code == 202
    assert response.json()["status"] == "queued"
    version_id = response.json()["version_id"]

    async with engine.connect() as conn:
        assert (
            await conn.execute(
                sa.text("SELECT count(*) FROM ocr_text WHERE version_id = :v"),
                {"v": version_id},
            )
        ).scalar_one() == 0, "the api ran OCR, which is the thing the split prevents"

        pending = [str(r["version_id"]) for r in await claim_unprocessed(conn)]
    assert version_id in pending, "the worker's queue does not see the uploaded version"

    owner = create_async_engine(live_settings.owner_dsn)
    worker_pipeline = Pipeline(
        blobs=client._transport.app.state.blobs,
        text_source=EmbeddedTextLayer(),
        signer=SimulatedESignProvider("worker-secret"),
        anchors=LocalAnchorStore(),
    )
    async with owner.connect() as conn:
        done = await process_pending(conn, worker_pipeline, actor_id=ids["officer"])
        await conn.commit()
    await owner.dispose()
    assert done >= 1

    fields = (await client.get(f"/versions/{version_id}/fields")).json()
    assert fields, "the worker processed nothing into the version"
    assert all(f["status"] == "draft" for f in fields)


# --- the session cookie is still the only identity ---------------------------


async def test_identity_headers_are_ignored_on_the_new_routes(api):
    """The same assertion `test_api_authorization.py` makes, on this slice's surface.

    Repeated rather than assumed: every new route is a fresh chance to read a header,
    and the failure is invisible — every test above would keep passing.
    """
    client, ids, _ = api
    headers = {
        "X-Role": "supervisor",
        "X-User-Id": ids["officer"],
        "X-Clearance": "3",
        "Authorization": f"Bearer {ids['officer']}",
    }
    assert (
        await client.get(f"/versions/{ids['version']}/fields", headers=headers)
    ).status_code == 401
    assert (
        await client.post(f"/fields/{uuid.uuid4()}/verify", headers=headers)
    ).status_code == 401


async def test_a_forged_session_cookie_is_refused(api):
    client, ids, _ = api
    client.cookies.set(COOKIE_NAME, f"{ids['officer']}.notasignature")
    assert (await client.get(f"/versions/{ids['version']}/fields")).status_code == 401


async def test_a_redacted_derivative_is_anchored_at_birth(api):
    """Found in rehearsal: derivatives reported PENDING forever, because nothing
    anchored them. The version a grantee receives must verify like any other."""
    client, ids, _ = api
    await sign_in(client, ids["officer"])
    made = await client.post(f"/versions/{ids['version']}/redact", json={})
    assert made.status_code == 201, made.text
    verdict = (await client.get(f"/versions/{made.json()['version_id']}/integrity")).json()
    assert verdict["state"] == "VERIFIED", verdict
    assert verdict["anchor_seq"] is not None


# --- a stage that ran out of attempts -------------------------------------------------


async def _exhaust_ocr(engine, version_id: str) -> None:
    """Make the version's OCR job look as it does after five failed attempts."""
    from infra.pipeline import MAX_STAGE_ATTEMPTS

    async with engine.begin() as conn:
        await conn.execute(
            sa.text(
                "UPDATE processing_job SET status = 'failed', attempts = :cap, "
                "error_code = 'text_source_unavailable' "
                "WHERE document_version_id = :v AND stage = 'ocr'"
            ),
            {"v": version_id, "cap": MAX_STAGE_ATTEMPTS},
        )


async def test_processing_state_says_when_reading_failed(api):
    """'No labelled value was found on this page' was shown for a page never read.

    A 35-megapixel scan killed OCR five times; the workbench then said the page had
    been read and held nothing. The screen needs the stage states to say which it is.
    """
    client, ids, engine = api
    await sign_in(client, ids["officer"])
    await _exhaust_ocr(engine, ids["version"])

    state = await client.get(f"/versions/{ids['version']}/processing")
    assert state.status_code == 200, state.text
    body = state.json()
    assert body["exhausted"] is True
    ocr = next(s for s in body["stages"] if s["stage"] == "ocr")
    assert ocr["status"] == "failed" and ocr["error_code"] == "text_source_unavailable"


async def test_reprocessing_rearms_only_the_stages_that_ran_out(api):
    client, ids, engine = api
    await sign_in(client, ids["officer"])
    await _exhaust_ocr(engine, ids["version"])

    async with engine.connect() as conn:
        before = dict(
            (await conn.execute(
                sa.text("SELECT stage, attempts FROM processing_job WHERE document_version_id = :v"),
                {"v": ids["version"]},
            )).all()
        )
    response = await client.post(f"/versions/{ids['version']}/reprocess")
    assert response.status_code == 200, response.text
    assert response.json()["rearmed"] == ["ocr"]

    async with engine.connect() as conn:
        after = dict(
            (await conn.execute(
                sa.text("SELECT stage, attempts FROM processing_job WHERE document_version_id = :v"),
                {"v": ids["version"]},
            )).all()
        )
    assert after["ocr"] == 0
    assert {k: v for k, v in after.items() if k != "ocr"} == {
        k: v for k, v in before.items() if k != "ocr"
    }, "a stage that had not run out was touched"
    assert (await client.get(f"/versions/{ids['version']}/processing")).json()["exhausted"] is False


async def test_reprocessing_with_nothing_exhausted_changes_nothing(api):
    client, ids, engine = api
    await sign_in(client, ids["officer"])
    response = await client.post(f"/versions/{ids['version']}/reprocess")
    assert response.status_code == 409
    assert response.json()["detail"] == "nothing_to_reprocess"


async def test_a_grantee_can_neither_see_nor_rearm_processing(api):
    client, ids, engine = api
    await _exhaust_ocr(engine, ids["version"])
    await sign_in(client, ids["grantee"])
    assert (await client.get(f"/versions/{ids['version']}/processing")).status_code == 404
    assert (await client.post(f"/versions/{ids['version']}/reprocess")).status_code == 404


async def test_each_document_says_how_many_fields_await_review(api):
    """So the screen can send someone to the document that needs them, not the case."""
    client, ids, engine = api
    await sign_in(client, ids["officer"])
    docs = (await client.get(f"/cases/{ids['case']}/documents")).json()
    mine = next(d for d in docs if d["id"] == ids["document"])
    fields = (await client.get(f"/versions/{ids['version']}/fields")).json()
    waiting = sum(1 for f in fields if f["status"] == "draft" and not f["superseded"] and f["source"] != "human")
    assert mine["drafts_awaiting"] == waiting
    summary = (await client.get(f"/cases/{ids['case']}/summary")).json()
    assert sum(d["drafts_awaiting"] or 0 for d in docs) == summary["drafts_awaiting"]


async def test_a_version_signed_with_ed25519_verifies_from_the_published_key(live_settings, tmp_path):
    """Slice 12, A2, end to end: pipeline signs, API serves it, the public key checks it."""
    import seed as seed_module
    from infra.signing import LocalEd25519Signer, generate_signing_key, verify_with_public_key
    from infra.esign import Signature

    await seed_module.seed()
    signer = LocalEd25519Signer(generate_signing_key())
    owner = create_async_engine(live_settings.owner_dsn)
    async with owner.connect() as conn:
        case_a = (await conn.execute(sa.select(case_record.c.id).where(case_record.c.reference == "MUM-COL/2026/0001"))).scalar_one()
        actor = (await conn.execute(sa.select(app_user.c.id).where(app_user.c.display_name.like("SHO Rahul%")))).scalar_one()
        result = await Pipeline(
            blobs=LocalBlobStore(tmp_path / "blobs"), text_source=EmbeddedTextLayer(),
            signer=signer, anchors=LocalAnchorStore(),
        ).run(conn, case_id=case_a, filename="signed.pdf", data=FIXTURE.read_bytes(), actor_id=actor)
        await conn.commit()
        sha3 = (await conn.execute(sa.text("SELECT sha3_512 FROM document_version WHERE id = :v"), {"v": result.version_id})).scalar_one()
    await owner.dispose()

    app = create_app(live_settings)
    engine = create_async_engine(live_settings.app_dsn)
    app.state.engine = engine
    app.state.signer = signer
    officer = None
    async with engine.connect() as conn:
        officer = str((await conn.execute(sa.select(app_user.c.id).where(app_user.c.display_name.like("SI Kavya%")))).scalar_one())
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as client:
        published = (await client.get("/signing/public-key")).json()
        assert published["algorithm"] == "Ed25519" and published["key_id"] == signer.key_id
        await sign_in(client, officer)
        body = (await client.get(f"/versions/{result.version_id}/signature")).json()
    await engine.dispose()

    assert body["signed"] and body["algorithm"] == "Ed25519" and body["verified"] is True
    assert body["bound_to"]["content_sha3_512"] == sha3 and sha3
    stored = Signature(value=body["value"], algorithm="Ed25519", provider=body["provider"],
                       maturity=body["maturity"], signed_at=body["bound_to"]["signed_at"],
                       bound_to=body["bound_to"])
    assert verify_with_public_key(published["public_key_b64"], stored)
