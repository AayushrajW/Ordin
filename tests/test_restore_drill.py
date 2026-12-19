"""The parts of the restore drill that need no Docker: finding a backup, reading an archive.

The drill itself runs against a real throwaway container (`python tasks.py
restore-drill`); these keep its two pure helpers honest.
"""
import io
import tarfile

from infra.restore_drill import DrillReport, blob_addresses, latest_backup, original_addresses


def test_the_newest_backup_with_a_dump_is_chosen(tmp_path):
    for name, dump in (("2026-01-01T00-00-00", True), ("2026-02-01T00-00-00", True), ("2026-03-01T00-00-00", False)):
        (tmp_path / name).mkdir()
        if dump:
            (tmp_path / name / "database.sql").write_text("--")
    assert latest_backup(tmp_path).name == "2026-02-01T00-00-00", "a folder with no dump is not a backup"


def test_no_backup_is_none(tmp_path):
    assert latest_backup(tmp_path) is None


def test_addresses_are_read_from_the_file_names_in_the_archive(tmp_path):
    archive = tmp_path / "blobs.tar.gz"
    address = "ab" * 32
    with tarfile.open(archive, "w:gz") as tar:
        data = b"envelope"
        info = tarfile.TarInfo(f"./ab/ab/{address}")
        info.size = len(data)
        tar.addfile(info, io.BytesIO(data))
    assert blob_addresses(archive) == {address}
    assert blob_addresses(tmp_path / "missing.tar.gz") == set()


def test_originals_are_read_from_the_vault_folders_that_have_a_manifest(tmp_path):
    archive = tmp_path / "blobs.tar.gz"
    whole, partial = "ab" * 32, "cd" * 32
    with tarfile.open(archive, "w:gz") as tar:
        for name in (f"./vault/ab/ab/{whole}/00000000.chunk", f"./vault/ab/ab/{whole}/manifest.json",
                     f"./vault/cd/cd/{partial}/00000000.chunk"):
            tar.addfile(tarfile.TarInfo(name), io.BytesIO(b""))
    assert original_addresses(archive) == {whole}


def test_a_report_with_any_gap_is_not_restorable():
    assert DrillReport(backup="x", audit_status="VERIFIED").ok
    assert not DrillReport(backup="x", audit_status="BROKEN").ok
    assert not DrillReport(backup="x", audit_status="VERIFIED", missing_blobs=["v"]).ok
    assert not DrillReport(backup="x", audit_status="VERIFIED", problems=["p"]).ok
