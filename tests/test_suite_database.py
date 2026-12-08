"""The suite runs against its own database, never the application's.

Nearly every database test calls `seed()`, which TRUNCATEs accounts, cases, documents
and grants. Until this, the suite used whatever `POSTGRES_DB` named - the database the
running application uses - so running the tests deleted every real account and case
on the machine, and the only remedy offered was "reseed the demo afterwards". A system
that loses its records when somebody checks it is not working.

`tests/conftest.py` now points the process at `ORDIN_TEST_DB` (default `ordin_test`)
before anything reads settings, and `python tasks.py test` creates and migrates that
database first.
"""
import os
from pathlib import Path

from api.config import Settings

ROOT = Path(__file__).resolve().parents[1]


def _application_database() -> str:
    """What the running application uses: `.env`'s POSTGRES_DB, else compose's default."""
    env_file = ROOT / ".env"
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            if line.startswith("POSTGRES_DB="):
                return line.split("=", 1)[1].strip() or "ordin"
    return "ordin"


def test_the_suite_does_not_use_the_application_database():
    used = Settings().postgres_db
    assert used != _application_database(), (
        f"the suite is pointed at {used!r}, the application's own database - every "
        f"seed() in it would delete real accounts and cases"
    )


def test_the_suite_uses_the_named_test_database():
    assert Settings().postgres_db == (os.environ.get("ORDIN_TEST_DB") or "ordin_test")
