"""The OCR fine-tuning set (ADR 0046).

What becomes training data is what a named person confirmed, from documents anyone may
be trained on: L0-L1, never sealed, never disposed, never a redacted copy. Eligibility
is in the selection query. Nothing about a sample's text is in the database, the API
or the logs - only counts.
"""
import uuid
from datetime import datetime, timezone
from pathlib import Path

import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from scripts.ocr_train import box_lines, held_out, parse_cer
from tests.test_postings import world  # noqa: F401 - the fixture

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "fixtures" / "corpus" / "complaint-0001.pdf"
NOW = datetime(2026, 12, 18, 10, 0, tzinfo=timezone.utc)

db = pytest.mark.requires_db


# --- the trainer's pure parts ------------------------------------------------------------


def test_the_box_file_is_one_line_against_the_whole_image():
    assert box_lines("सुनीता पाटील", 320, 40) == "WordStr 0 0 320 40 0 #सुनीता पाटील\n\t 0 0 320 40 0\n"


def test_the_held_out_split_is_fixed_by_name():
    stems = [uuid.UUID(int=i).hex for i in range(400)]
    first = [held_out(s) for s in stems]
    assert first == [held_out(s) for s in stems]
    assert 20 <= sum(first) <= 60  # about one in ten


def test_the_error_rate_is_read_from_lstmeval():
    assert parse_cer("At iteration 0, stage 0, Eval Char error rate=3.1, BCER eval=3.125, BWER eval=12.5") == 0.03125
    assert parse_cer("no numbers here") is None


def test_a_line_the_model_cannot_write_is_never_a_training_line():
    """lstmeval retries un-encodable lines for ever; on 2026-12-18 that was 5 GB of output."""
    from scripts.ocr_train import encodable

    devanagari = set("सुनीताप टील०१२३")
    assert encodable("सुनीता पाटील", devanagari)
    assert not encodable("Rukmini Raut", devanagari)
    assert not encodable("सुनीता Patil", devanagari)
    assert not encodable("anything", set())


def test_a_tool_that_floods_its_output_is_stopped_and_never_held_whole():
    import sys

    from scripts import ocr_train

    flood = ocr_train._run([sys.executable, "-c", "while True: print('Can\\'t encode transcription')"])
    assert flood.returncode == -9 and "output flood" in flood.stdout
    assert flood.stdout.count("\n") <= ocr_train.TAIL_LINES + 1


def test_the_capability_is_declared_and_granted_to_no_post():
    from domain.capabilities import CAPABILITIES, load_capabilities
    from domain.policy import latest_policy_path

    policy = load_capabilities(latest_policy_path("policies", "capabilities"))
    assert "ocr.training_build" in CAPABILITIES
    assert policy.version >= 8
    assert not [k for k, spec in policy.kinds.items() if "ocr.training_build" in spec.can]


def test_the_sample_table_holds_no_text():
    body = (ROOT / "alembic" / "versions" / "0029_ocr_training.py").read_text(encoding="utf-8")
    table = body[body.index('"ocr_training_sample"'):body.index("def downgrade")]
    for forbidden in ('"value"', '"text"', '"truth', 'sha256'):
        assert forbidden not in table, forbidden


# --- building the set --------------------------------------------------------------------


@pytest.fixture
async def ctx(live_settings, tmp_path):
    """One processed document with its fields, and a request queue."""
    import seed as seed_module
    from infra.anchor import LocalAnchorStore
    from infra.blobstore import LocalBlobStore
    from infra.esign import SimulatedESignProvider
    from infra.pipeline import Pipeline
    from infra.textsource import EmbeddedTextLayer

    await seed_module.seed()
    owner = create_async_engine(live_settings.owner_dsn)
    app = create_async_engine(live_settings.app_dsn)
    blobs = LocalBlobStore(tmp_path / "blobs")
    pipeline = Pipeline(blobs=blobs, text_source=EmbeddedTextLayer(),
                        signer=SimulatedESignProvider("s"), anchors=LocalAnchorStore())
    async with owner.connect() as conn:
        case_id = (await conn.execute(sa.text(
            "SELECT id FROM case_record WHERE reference = 'MUM-COL/2026/0001'"))).scalar_one()
        actor = str((await conn.execute(sa.text(
            "SELECT id FROM app_user WHERE display_name LIKE 'SI Kavya%'"))).scalar_one())
        run = await pipeline.run(conn, case_id=case_id, actor_id=actor, filename="complaint.pdf",
                                 data=FIXTURE.read_bytes(), at=NOW)
        await conn.commit()
    yield {"owner": owner, "app": app, "blobs": blobs, "base": tmp_path / "var", "actor": actor,
           "case": str(case_id), "version": str(run.version_id), "document": str(run.document_id)}
    await owner.dispose()
    await app.dispose()


async def fields(c) -> dict[str, dict]:
    async with c["owner"].connect() as conn:
        rows = (await conn.execute(sa.text(
            "SELECT id, field_key, value, status FROM extracted_field WHERE version_id = :v AND source <> 'human'"),
            {"v": c["version"]})).mappings().all()
    return {r["field_key"]: dict(r) for r in rows}


async def verify(c, key: str) -> None:
    async with c["owner"].begin() as conn:
        await conn.execute(sa.text(
            "UPDATE extracted_field SET status = 'verified', verified_by = :u, verified_at = :t "
            "WHERE version_id = :v AND field_key = :k AND source <> 'human'"),
            {"u": c["actor"], "t": NOW, "v": c["version"], "k": key})


async def correct(c, key: str, value: str) -> None:
    async with c["owner"].begin() as conn:
        await conn.execute(sa.text(
            "INSERT INTO extracted_field (id, version_id, case_id, field_key, value, source, status, "
            " entered_by, entered_at, verified_by, verified_at) "
            "VALUES (gen_random_uuid(), :v, :c, :k, :val, 'human', 'verified', :u, :t, :u, :t)"),
            {"v": c["version"], "c": c["case"], "k": key, "val": value, "u": c["actor"], "t": NOW})


async def build(c, kind: str = "build") -> dict:
    from infra import ocr_training

    async with c["app"].connect() as conn:
        build_id = await ocr_training.request(conn, kind=kind, requested_by=c["actor"],
                                              policy_id="ordin.capabilities", at=NOW)
        await conn.commit()
        assert await ocr_training.process_pending(conn, c["blobs"], c["base"], actor_id=c["actor"]) == 1
        await conn.commit()
        row = (await conn.execute(sa.text("SELECT * FROM ocr_training_build WHERE id = :i"),
                                  {"i": build_id})).mappings().one()
    return dict(row)


def ground_truth(c) -> dict[str, str]:
    """Stem -> true text of every sample file present (plaintext: no master key in tests)."""
    root = c["base"] / "ocr-training" / "ground-truth"
    return {p.name.removesuffix(".gt.txt"): p.read_text(encoding="utf-8").strip()
            for p in root.glob("*.gt.txt")} if root.exists() else {}


@db
async def test_only_verified_fields_that_name_no_one_become_samples(ctx):
    c = ctx
    found = await fields(c)
    assert {"complainant_name", "case_reference", "date_of_incident"} <= set(found)
    await verify(c, "case_reference")
    await verify(c, "complainant_name")  # verified, but it names a person
    machine_date = found["date_of_incident"]["value"]
    corrected = machine_date[:-1] + ("5" if machine_date[-1] != "5" else "6")
    await correct(c, "date_of_incident", corrected)
    done = await build(c)
    assert done["status"] == "done" and done["samples_added"] == 2, done
    assert set(ground_truth(c).values()) == {found["case_reference"]["value"], corrected}
    assert found["complainant_name"]["value"] not in "".join(ground_truth(c).values())
    root = c["base"] / "ocr-training" / "ground-truth"
    assert {p.stem for p in root.glob("*.png")} == set(ground_truth(c))
    assert set((root / "held.txt").read_text(encoding="utf-8").split()) == set(ground_truth(c))


@db
async def test_a_correction_that_cannot_be_the_same_text_is_not_ground_truth(ctx):
    c = ctx
    await correct(c, "case_reference", "a value typed for some other line entirely")
    done = await build(c)
    assert done["samples_added"] == 0 and done["skipped"] >= 1


@db
async def test_a_draft_is_never_ground_truth(ctx):
    done = await build(ctx)
    assert done["samples_added"] == 0 and ground_truth(ctx) == {}


@pytest.mark.parametrize("change", ["level 2", "level 3", "sealed case", "sealed version", "disposed"])
@db
async def test_what_may_never_be_trained_on_is_never_selected(ctx, change):
    c = ctx
    await verify(c, "case_reference")
    async with c["owner"].begin() as conn:
        await conn.execute(sa.text(CHANGES[change]), {"d": c["document"], "c": c["case"], "v": c["version"]})
    done = await build(c)
    assert done["samples_added"] == 0 and ground_truth(c) == {}


CHANGES = {
    "level 2": "UPDATE document SET level = 2 WHERE id = :d",
    "level 3": "UPDATE document SET level = 3 WHERE id = :d",
    "sealed case": "UPDATE case_record SET access_class = 'sealed' WHERE id = :c",
    "sealed version": "UPDATE document_version SET access_class = 'sealed' WHERE id = :v",
    "disposed": "UPDATE document_version SET lifecycle_state = 'disposed' WHERE id = :v",
}


@pytest.mark.parametrize("change", ["level 3", "sealed case", "disposed"])
@db
async def test_a_sample_leaves_the_set_when_its_document_no_longer_qualifies(ctx, change):
    """Eligibility is re-decided on every tick, not once at build time."""
    from infra.ocr_training import reconcile

    c = ctx
    await verify(c, "case_reference")
    assert (await build(c))["samples_added"] == 1
    async with c["owner"].begin() as conn:
        await conn.execute(sa.text(CHANGES[change]), {"d": c["document"], "c": c["case"], "v": c["version"]})
    async with c["app"].connect() as conn:
        assert await reconcile(conn, c["base"]) == 1
        await conn.commit()
    root = c["base"] / "ocr-training" / "ground-truth"
    assert ground_truth(c) == {} and not list(root.glob("*.png"))
    assert (root / "held.txt").read_text(encoding="utf-8").split() == []


@db
async def test_a_value_corrected_again_replaces_the_earlier_sample(ctx):
    c = ctx
    found = await fields(c)
    await verify(c, "date_of_incident")
    assert (await build(c))["samples_added"] == 1
    corrected = found["date_of_incident"]["value"][:-1] + "9"
    await correct(c, "date_of_incident", corrected)
    assert (await build(c))["samples_added"] == 1
    assert list(ground_truth(c).values()) == [corrected]


@db
async def test_building_twice_adds_nothing_and_a_purge_empties_the_set(ctx):
    c = ctx
    await verify(c, "case_reference")
    assert (await build(c))["samples_added"] == 1
    assert (await build(c))["samples_added"] == 0
    purged = await build(c, "purge")
    assert purged["status"] == "done" and purged["skipped"] == 1
    # Emptied, not removed: in compose it is a volume's mount point.
    root = c["base"] / "ocr-training"
    assert root.exists() and not any(root.iterdir())
    async with c["owner"].connect() as conn:
        assert (await conn.execute(sa.text(
            "SELECT count(*) FROM ocr_training_sample WHERE purged_at IS NULL"))).scalar_one() == 0
    # A purged sample may be built again: the department asked for the set back.
    assert (await build(c))["samples_added"] == 1


@db
async def test_with_a_master_key_the_set_is_sealed_at_rest(ctx, live_settings):
    from infra.crypto import EnvironmentMasterKey, generate_master_key, unseal

    c = ctx
    master = EnvironmentMasterKey.from_setting(generate_master_key())
    c["blobs"].master = master  # what a compose deployment always has
    try:
        found = await fields(c)
        await verify(c, "case_reference")
        assert (await build(c))["samples_added"] == 1
    finally:
        c["blobs"].master = None
    root = c["base"] / "ocr-training" / "ground-truth"
    sealed = list(root.glob("*.gt.txt.sealed"))
    assert len(sealed) == 1 and not list(root.glob("*.gt.txt")) and not list(root.glob("*.png"))
    value = found["case_reference"]["value"]
    assert value.encode() not in sealed[0].read_bytes()
    assert unseal(sealed[0].read_bytes(), master).decode().strip() == value


@db
async def test_a_failed_build_leaves_no_rows_and_no_files(ctx, monkeypatch):
    from infra import ocr_training

    c = ctx
    await verify(c, "case_reference")
    await verify(c, "date_of_incident")
    calls = {"n": 0}
    real = ocr_training._write

    def failing(path, data, master):
        calls["n"] += 1
        if calls["n"] > 2:
            raise OSError("disk full")
        return real(path, data, master)

    monkeypatch.setattr(ocr_training, "_write", failing)
    done = await build(c)
    assert done["status"] == "failed" and done["error_type"] == "OSError"
    async with c["owner"].connect() as conn:
        assert (await conn.execute(sa.text("SELECT count(*) FROM ocr_training_sample"))).scalar_one() == 0
    root = c["base"] / "ocr-training" / "ground-truth"
    assert not list(root.glob("*.png")) and not list(root.glob("*.gt.txt"))


def test_after_a_purge_the_worker_reads_with_the_stock_models(tmp_path):
    from infra.textsource import TesseractOcr

    gone = TesseractOcr(tessdata_dir=str(tmp_path / "models" / "active"), model_tag="abc123")
    assert gone._tessdata() is None
    (tmp_path / "models" / "active").mkdir(parents=True)
    assert gone._tessdata() == str(tmp_path / "models" / "active")


@db
async def test_the_requests_are_on_the_audit_chain_and_logs_carry_no_text(ctx, caplog):
    c = ctx
    found = await fields(c)
    await verify(c, "case_reference")
    with caplog.at_level("DEBUG"):
        await build(c)
    assert found["case_reference"]["value"] not in caplog.text
    async with c["owner"].connect() as conn:
        actions = [r[0] for r in (await conn.execute(sa.text(
            "SELECT action FROM audit_event WHERE object_type = 'ocr_training_build' ORDER BY seq"))).all()]
    assert actions[-2:] == ["ocr_training_requested", "ocr_training_built"]


@db
async def test_the_app_role_cannot_rewrite_or_delete_a_sample(ctx):
    c = ctx
    await verify(c, "case_reference")
    await build(c)
    async with c["app"].connect() as conn:
        for sql in ("DELETE FROM ocr_training_sample", "UPDATE ocr_training_sample SET file_stem = 'x'",
                    "DELETE FROM ocr_training_build"):
            with pytest.raises(Exception):
                await conn.execute(sa.text(sql))
            await conn.rollback()


# --- the API -----------------------------------------------------------------------------


@db
async def test_no_post_may_build_a_set_by_default(world):  # noqa: F811
    w = world
    for who in ("sho", "io", "admin"):
        client = await w.as_(who)
        for method, path in (("get", "/ocr-training"), ("post", "/ocr-training/builds"),
                             ("post", "/ocr-training/purge")):
            r = await getattr(client, method)(path)
            assert r.status_code == 403 and r.json()["detail"] == "post_may_not:ocr.training_build", (who, path)
    async with w.engine.connect() as conn:
        assert (await conn.execute(sa.text("SELECT count(*) FROM ocr_training_build"))).scalar_one() == 0
        decided = (await conn.execute(sa.text(
            "SELECT count(*) FROM policy_decision WHERE action = 'ocr.training_build' AND effect = 'deny'"))).scalar_one()
    assert decided >= 9


@db
@pytest.mark.exploring
async def test_the_summary_is_counts_and_never_a_sample(world):  # noqa: F811
    admin = await world.as_("admin")
    queued = await admin.post("/ocr-training/builds")
    assert queued.status_code == 202 and queued.json()["status"] == "pending"
    body = (await admin.get("/ocr-training")).json()
    assert set(body) == {"samples_held", "builds", "maturity", "max_level"}
    assert body["max_level"] == 1 and body["maturity"] == "mvp"
    for b in body["builds"]:
        assert set(b) == {"id", "kind", "status", "requested_at", "finished_at", "samples_added", "skipped"}
