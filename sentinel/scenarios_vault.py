"""The original vault and resumable uploads (phase E1, ADR 0050).

  VAULT-01  an upload exists only for the person who began it
  VAULT-02  an original altered in the vault never verifies and is never handed over
  VAULT-03  a reader of redacted copies cannot obtain the original by any route to it
"""
import hashlib
import uuid

from sentinel.registry import Severity, scenario
from sentinel.scenarios_exceptional import _sign_in

SLICE = "E1"


def _specimen() -> bytes:
    """A few seconds of nothing, shaped like a recording: kept, never parsed."""
    return b"\x00\x00\x00\x18ftypisom" + b"SPECIMEN - NOT A REAL RECORD " * 8 + uuid.uuid4().bytes


async def _begin(ctx, data: bytes) -> str:
    started = await ctx.client.post(f"/cases/{ctx.ids['primary_case']}/uploads", json={
        "filename": "sentinel-specimen.mp4", "size": len(data)})
    assert started.status_code == 201, started.text
    return started.json()["upload_id"]


async def _put(ctx, upload: str, data: bytes):
    return await ctx.client.put(f"/uploads/{upload}/chunks/0", content=data, headers={
        "X-Chunk-SHA256": hashlib.sha256(data).hexdigest()})


async def _filed(ctx, data: bytes) -> str:
    """Upload, complete and process one specimen. Returns the version."""
    from infra.anchor import LocalAnchorStore
    from infra.esign import SimulatedESignProvider
    from infra.pipeline import Pipeline

    upload = await _begin(ctx, data)
    assert (await _put(ctx, upload, data)).status_code == 200
    done = await ctx.client.post(f"/uploads/{upload}/complete")
    assert done.status_code == 202, done.text
    body = done.json()
    async with ctx.engine.begin() as conn:
        result = await Pipeline(
            blobs=ctx.blobs, text_source=None, signer=SimulatedESignProvider("sentinel"), anchors=LocalAnchorStore(),
        ).process_version(conn, case_id=ctx.ids["primary_case"], document_id=body["document_id"],
                          version_id=body["version_id"], content_sha256=body["sha256"],
                          source_sha256=body["original_sha256"], actor_id=ctx.ids["officer"])
    assert result.ok, [s.stage for s in result.stages]
    return body["version_id"]


@scenario(
    id="VAULT-01",
    invariant="1 - an upload in progress is visible to the person who began it and nobody else",
    setup="An officer uploads a file but does not finish it. The station's SHO, who may read the same case, "
          "and a grantee each try to see it, write to it, finish it and cancel it.",
    expected="404 every time, and the officer then finishes the upload unharmed.",
    severity=Severity.HIGH,
    slice_id=SLICE,
)
async def an_upload_is_its_owners_alone(ctx) -> str:
    data = _specimen()
    await _sign_in(ctx, "officer")
    upload = await _begin(ctx, data)
    assert (await _put(ctx, upload, data)).status_code == 200
    for who in ("cleared", "grantee"):
        await _sign_in(ctx, who)
        answers = {
            "see": await ctx.client.get(f"/uploads/{upload}"),
            "write": await _put(ctx, upload, data),
            "complete": await ctx.client.post(f"/uploads/{upload}/complete"),
            "cancel": await ctx.client.delete(f"/uploads/{upload}"),
        }
        wrong = {k: r.status_code for k, r in answers.items() if r.status_code != 404}
        assert not wrong, f"{who} was answered {wrong}"
        listed = (await ctx.client.get("/uploads")).json()
        assert upload not in [u["upload_id"] for u in listed], f"{who} was shown the upload in a list"
    await _sign_in(ctx, "officer")
    done = await ctx.client.post(f"/uploads/{upload}/complete")
    assert done.status_code == 202, f"the owner could not finish it afterwards: {done.text}"
    return "see, write, complete and cancel: 404 for both others; finished by its owner"


@scenario(
    id="VAULT-02",
    invariant="5 - an original altered in the vault never reports VERIFIED",
    setup="A recording is filed, anchored and verified. One byte of one stored chunk is then changed on disk, "
          "and afterwards the chunk is removed altogether.",
    expected="MISMATCH both times, and the download refused.",
    severity=Severity.CRITICAL,
    slice_id=SLICE,
)
async def a_tampered_original_never_verifies(ctx) -> str:
    from infra.vault import vault_beside

    data = _specimen()
    await _sign_in(ctx, "officer")
    version = await _filed(ctx, data)
    before = (await ctx.client.get(f"/versions/{version}/integrity")).json()["state"]
    assert before == "VERIFIED", f"it did not verify to begin with ({before}), so this proves nothing"

    address = hashlib.sha256(data).hexdigest()
    chunk = vault_beside(ctx.blobs).root / "vault" / address[:2] / address[2:4] / address / "00000000.chunk"
    kept = chunk.read_bytes()
    states = []
    try:
        for damage in (lambda: chunk.write_bytes(kept[:-1] + bytes([kept[-1] ^ 1])), chunk.unlink):
            damage()
            states.append((await ctx.client.get(f"/versions/{version}/integrity")).json()["state"])
            refused = (await ctx.client.get(f"/versions/{version}/original")).status_code
            assert refused == 409, f"an altered original was handed over ({refused})"
    finally:
        chunk.write_bytes(kept)
    assert states == ["MISMATCH", "MISMATCH"], f"reported {states}"
    return "one byte changed: MISMATCH; chunk removed: MISMATCH; download refused with 409 both times"


@scenario(
    id="VAULT-03",
    invariant="8 - unauthorised roles never receive original bytes on any code path",
    setup="A recording is filed in a case a grantee may read in redacted form. The grantee asks for the "
          "original, its progress, its integrity and its export by the version's id.",
    expected="404 to each; the officer downloads it, byte for byte, as an attachment.",
    severity=Severity.CRITICAL,
    slice_id=SLICE,
)
async def a_redacted_reader_cannot_download_the_original(ctx) -> str:
    data = _specimen()
    await _sign_in(ctx, "officer")
    version = await _filed(ctx, data)
    got = await ctx.client.get(f"/versions/{version}/original")
    assert got.status_code == 200 and got.content == data, "the officer did not get the exact file"
    assert got.headers["content-disposition"].startswith("attachment"), "offered for display, not as a file"

    await _sign_in(ctx, "grantee")
    for what in ("original", "progress", "integrity", "export"):
        answer = await ctx.client.get(f"/versions/{version}/{what}")
        assert answer.status_code == 404, f"/{what} answered {answer.status_code} to a redacted reader"
        assert data not in answer.content
    return "original, progress, integrity and export all 404 to the grantee; exact bytes to the officer"
