"""End-to-end tests for the evidence upload flow (including zero-case onboarding).

Covers two layers:
1. Web/UI contracts ensuring `/upload` always renders a working upload button and
   inline docket creation form even when the database has zero cases.
2. Live FastAPI + PostgreSQL integration tests (against the isolated `ordin_test`
   database via `live_settings`) verifying docket creation, PDF upload, SHA-256
   verification, audit logging, default creator assignment on `/admin/cases`, and
   proper rejection of invalid/unauthenticated uploads.
"""
from pathlib import Path
import re
import uuid

import httpx
import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from api.main import create_app
from domain.enums import AuditAction
from infra.blobstore import LocalBlobStore
from infra.tables import app_user

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web" / "app"


def _make_pdf_bytes(text: str = "FIR No. 101/2026 - Evidence Exhibit") -> bytes:
    fitz = pytest.importorskip("fitz")
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 96), text, fontsize=12)
    data = doc.tobytes()
    doc.close()
    return data


def _ref() -> str:
    return f"VRN-{uuid.uuid4().hex[:8].upper()}"


# --- 1. Static / UI regressions for /upload ------------------------------------


def test_upload_page_always_renders_workbench_without_gating_on_existing_cases():
    text = (WEB / "upload" / "page.tsx").read_text(encoding="utf-8")
    assert "<CaseUploaderWorkbench" in text
    assert 'targetCase?.id ?? "new"' in text
    assert "No cases accessible" not in text


def test_workbench_always_renders_evidence_uploader_even_with_zero_cases():
    text = (WEB / "upload" / "CaseUploaderWorkbench.tsx").read_text(encoding="utf-8")
    assert "<EvidenceUploader" in text
    # Must NOT hide EvidenceUploader inside `{selectedCase && (`
    marker = "Main Evidence Uploader Component"
    idx = text.find(marker)
    assert idx != -1
    section = text[idx : idx + 900]
    uploader_idx = section.find("<EvidenceUploader")
    assert uploader_idx != -1
    # Verify the uploader wrapper itself is never gated on selectedCase.
    assert "EvidenceUploader" in section
    assert "{selectedCase && (\n        <div" not in section
    assert "+ New Docket" in text
    assert "isNewDocket={isCreatingNew}" in text


def test_evidence_uploader_has_submit_button_and_handles_error_redirects():
    text = (WEB / "components" / "EvidenceUploader.tsx").read_text(encoding="utf-8")
    assert 'type="submit"' in text
    assert "Upload & File Evidence" in text
    assert 'name="case_reference"' in text
    # Error redirects must be checked BEFORE treating res.redirected as success.
    err_pos = text.find('finalUrl.includes("error=")')
    ok_pos = text.find('if (res.redirected && finalUrl.includes("/documents/"))')
    assert err_pos != -1 and ok_pos != -1 and err_pos < ok_pos


def test_upload_route_supports_inline_docket_creation():
    text = (WEB / "actions" / "upload" / "route.ts").read_text(encoding="utf-8")
    # Cross-site guard remains first statement.
    assert "if (isCrossSite(request)) return refuse();" in text
    assert 'form.get("case_reference")' in text
    assert "`${API_ORIGIN}/cases`" in text
    assert 'reference_already_used' in text


# --- 2. Live API + DB upload pipeline ------------------------------------------


@pytest.fixture
async def upload_api(live_settings, tmp_path):
    import seed as seed_module

    await seed_module.seed()
    app = create_app(live_settings)
    engine = create_async_engine(live_settings.app_dsn)
    app.state.engine = engine
    app.state.blobs = LocalBlobStore(tmp_path / "blobs")

    ids = {}
    async with engine.connect() as conn:
        ids["officer"] = str(
            (
                await conn.execute(
                    sa.select(app_user.c.id).where(
                        app_user.c.display_name.like("SI Kavya%")
                    )
                )
            ).scalar_one()
        )
        ids["admin"] = str(
            (
                await conn.execute(
                    sa.select(app_user.c.id).where(
                        app_user.c.display_name.like("SHO%")
                    )
                )
            ).scalar_one()
        )
        ids["jurisdiction"] = str(
            (
                await conn.execute(sa.text("SELECT id FROM jurisdiction LIMIT 1"))
            ).scalar_one()
        )

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://t") as client:
        yield client, engine, app.state.blobs, ids
    await engine.dispose()


async def _sign_in(client: httpx.AsyncClient, user_id: str) -> None:
    resp = await client.post("/session", json={"user_id": user_id})
    assert resp.status_code == 200, resp.text


@pytest.mark.requires_db
async def test_create_case_then_upload_pdf_end_to_end(upload_api):
    client, engine, blobs, ids = upload_api
    await _sign_in(client, ids["officer"])

    ref = _ref()
    created = await client.post("/cases", json={"reference": ref, "sealed": False})
    assert created.status_code == 201, created.text
    case_id = created.json()["case_id"]

    pdf_bytes = _make_pdf_bytes(f"Evidence exhibit for {ref}")
    uploaded = await client.post(
        f"/cases/{case_id}/documents?filename=fir_exhibit.pdf&doc_class=fir",
        content=pdf_bytes,
        headers={"content-type": "application/pdf"},
    )
    assert uploaded.status_code == 202, uploaded.text
    payload = uploaded.json()
    assert payload["status"] == "queued"
    assert len(payload["sha256"]) == 64
    doc_id = payload["document_id"]
    version_id = payload["version_id"]

    # Document appears on case listing with matching version & SHA-256.
    listed = await client.get(f"/cases/{case_id}/documents")
    assert listed.status_code == 200, listed.text
    docs = listed.json()
    match = [d for d in docs if d["id"] == doc_id]
    assert len(match) == 1
    assert match[0]["versions"][0]["sha256"] == payload["sha256"]

    # Stored blob exists and hashes match what the API returned.
    async with engine.connect() as conn:
        doc_row = (
            await conn.execute(
                sa.text("SELECT case_id, doc_class FROM document WHERE id = :id"),
                {"id": doc_id},
            )
        ).mappings().one()
        assert str(doc_row["case_id"]) == case_id
        assert doc_row["doc_class"] == "fir"

        ver_row = (
            await conn.execute(
                sa.text("SELECT sha256 FROM document_version WHERE id = :id"),
                {"id": version_id},
            )
        ).mappings().one()
        assert ver_row["sha256"] == payload["sha256"]
        assert blobs.exists(ver_row["sha256"])

        audit_row = (
            await conn.execute(
                sa.text(
                    "SELECT seq, action FROM audit_event "
                    "WHERE case_id = :c AND action = :a AND object_id = :o"
                ),
                {
                    "c": case_id,
                    "a": AuditAction.DOCUMENT_UPLOADED.value,
                    "o": version_id,
                },
            )
        ).mappings().first()
        assert audit_row is not None, "upload must append immutable audit event"


@pytest.mark.requires_db
async def test_admin_create_case_is_gated_by_admin_policy(upload_api):
    """Non-admin / unauthorized callers receive 404 from /admin/cases (ADR 0049)."""
    client, _, _, ids = upload_api
    await _sign_in(client, ids["officer"])

    resp = await client.post(
        "/admin/cases",
        json={
            "reference": _ref(),
            "jurisdiction_id": ids["jurisdiction"],
            "access_class": "normal",
        },
    )
    assert resp.status_code == 404


@pytest.mark.requires_db
async def test_duplicate_case_reference_returns_409(upload_api):
    client, _, _, ids = upload_api
    await _sign_in(client, ids["officer"])

    ref = _ref()
    first = await client.post("/cases", json={"reference": ref})
    assert first.status_code == 201

    second = await client.post("/cases", json={"reference": ref})
    assert second.status_code == 409
    assert second.json()["detail"] == "reference_already_used"


@pytest.mark.requires_db
async def test_upload_preserves_non_pdf_in_vault_and_rejects_empty_bytes(upload_api):
    """ADR 0050: non-PDF bytes (e.g. text/plain) are kept verbatim in the original vault
    and converted to a readable working copy; empty uploads are still rejected with 422."""
    client, _, _, ids = upload_api
    await _sign_in(client, ids["officer"])

    created = await client.post("/cases", json={"reference": _ref()})
    assert created.status_code == 201
    case_id = created.json()["case_id"]

    other = await client.post(
        f"/cases/{case_id}/documents?filename=notes.txt&doc_class=other",
        content=b"not actually a pdf file",
        headers={"content-type": "text/plain"},
    )
    assert other.status_code == 202, other.text
    other_body = other.json()
    assert other_body["original_kept"] is True
    assert other_body["original_kind"] != "pdf"
    assert other_body["reading"]["state"] == "ready"

    empty = await client.post(
        f"/cases/{case_id}/documents?filename=empty.pdf&doc_class=fir",
        content=b"",
        headers={"content-type": "application/pdf"},
    )
    assert empty.status_code == 422


@pytest.mark.requires_db
async def test_upload_requires_authentication(upload_api):
    client, _, _, _ = upload_api
    random_case_id = str(uuid.uuid4())
    resp = await client.post(
        f"/cases/{random_case_id}/documents?filename=test.pdf&doc_class=fir",
        content=_make_pdf_bytes(),
        headers={"content-type": "application/pdf"},
    )
    assert resp.status_code == 401
