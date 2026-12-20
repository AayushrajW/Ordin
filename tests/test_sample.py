"""The public sample (ADR 0058): carries no secret, and is sealed under whoever loads it."""
import base64
import io
import os
import re
import tarfile
from pathlib import Path

import pytest

import sample
from infra.crypto import DecryptionFailed, EnvironmentMasterKey, is_sealed, seal, unseal

SQL = sample.DATABASE.read_text(encoding="utf-8")


def files(archive: bytes) -> dict[str, bytes]:
    with tarfile.open(fileobj=io.BytesIO(archive)) as t:
        return {m.name: t.extractfile(m).read() for m in t if m.isfile()}


def rows(table: str) -> list[dict[str, str]]:
    m = re.search(rf"^COPY public\.{table} \((.*?)\) FROM stdin;\n(.*?)^\\\.$", SQL, re.M | re.S)
    return [dict(zip(m[1].split(", "), line.split("\t"))) for line in m[2].splitlines()]


def key() -> EnvironmentMasterKey:
    return EnvironmentMasterKey.from_setting(base64.urlsafe_b64encode(os.urandom(32)).decode())


def test_nothing_that_signs_anybody_in_is_published():
    people = rows("app_user")
    assert people
    for p in people:
        assert p["email"] == "\\N" and p["password_hash"] == "\\N" and p["may_explore"] == "f"
    for table in ("passkey_credential", "password_reset", "recovery_code", "auth_challenge", "audit_checkpoint"):
        assert rows(table) == [], table
    assert not re.search(r"[\w.+-]+@[\w-]+\.\w+", SQL) and "argon2" not in SQL


def test_the_documents_are_sealed_under_the_key_of_the_machine_that_loads_them():
    plain = sample.BLOBS.read_bytes()
    assert files(plain) and not any(is_sealed(b) for b in files(plain).values())
    mine, other = key(), key()
    sealed = files(sample.recode(plain, lambda b: seal(b, mine)))
    assert {n: unseal(b, mine) for n, b in sealed.items()} == files(plain)
    with pytest.raises(DecryptionFailed):
        unseal(next(iter(sealed.values())), other)


def test_an_archive_that_reaches_outside_its_folder_is_refused():
    out = io.BytesIO()
    with tarfile.open(fileobj=out, mode="w:gz") as t:
        member = tarfile.TarInfo("../outside")
        member.size = 1
        t.addfile(member, io.BytesIO(b"x"))
    with pytest.raises(SystemExit):
        sample.recode(out.getvalue(), lambda b: b)
