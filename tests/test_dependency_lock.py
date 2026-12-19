"""The images install exactly what requirements.lock says, and it satisfies pyproject.toml."""
import re
import tomllib
from pathlib import Path

from packaging.requirements import Requirement

ROOT = Path(__file__).resolve().parents[1]
LOCK = (ROOT / "requirements.lock").read_text(encoding="utf-8")
PINS = dict(re.findall(r"(?m)^([a-z0-9-]+)==(\S+) \\$", LOCK))


def normal(name: str) -> str:
    return re.sub(r"[-_.]+", "-", name).lower()


def test_every_dependency_is_locked_at_a_version_pyproject_allows():
    declared = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["project"]["dependencies"]
    for line in declared:
        wanted = Requirement(line)
        locked = PINS.get(normal(wanted.name))
        assert locked, f"{wanted.name} is not in requirements.lock: run scripts/lock_dependencies.py"
        assert wanted.specifier.contains(locked), f"{wanted.name} {locked} is outside {wanted.specifier}"


def test_every_locked_package_has_a_hash():
    for block in re.split(r"(?m)^(?=[a-z0-9-]+==)", LOCK)[1:]:
        assert re.search(r"--hash=sha256:[0-9a-f]{64}", block), block.splitlines()[0]


def test_the_image_installs_only_from_the_lock():
    docker = (ROOT / "docker" / "python.Dockerfile").read_text(encoding="utf-8")
    installs = [line for line in docker.splitlines() if "pip install" in line and not line.lstrip().startswith("#")]
    assert installs and all("--require-hashes" in line and "requirements.lock" in line for line in installs), installs
