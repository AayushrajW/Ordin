"""Write requirements.lock: every Python package in the images, by exact version and SHA-256.

    docker exec ordin-build-api pip freeze | python scripts/lock_dependencies.py

`pyproject.toml` says which versions are acceptable; this file says which ones are used. On
2026-12-19, 20 of the 43 packages in the running app were versions the tests had never run
on, because each build took whatever was newest that day. Freeze from a Linux container:
Windows resolves a different set (colorama, no uvloop).

Hashes come from PyPI's own index for exactly those versions. pip then refuses any file that
does not match (`--require-hashes`), so a replaced or tampered package stops the build.
"""
import json
import re
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

LOCK = Path(__file__).resolve().parents[1] / "requirements.lock"


def normal(name: str) -> str:
    return re.sub(r"[-_.]+", "-", name).lower()


def entry(pin: tuple[str, str]) -> str:
    name, version = pin
    with urllib.request.urlopen(f"https://pypi.org/pypi/{name}/{version}/json", timeout=60) as reply:
        files = json.load(reply)["urls"]
    # Wheels that run in the images (CPython 3.11, 64-bit Linux), so nothing is compiled.
    usable = [f for f in files if f["packagetype"] == "bdist_wheel" and not f["yanked"] and (
        f["filename"].endswith("-any.whl")
        or re.search(r"-(cp311-cp311|cp3(?:[2-9]|10|11)-abi3)-.*(manylinux|musllinux).*_(x86_64|aarch64)\.whl$", f["filename"]))]
    if not usable:
        raise SystemExit(f"{name} {version}: no wheel for the images")
    hashes = sorted({f["digests"]["sha256"] for f in usable})
    return f"{name}=={version} \\\n" + " \\\n".join(f"    --hash=sha256:{h}" for h in hashes)


def main() -> int:
    pins = sorted((normal(a), b) for a, b in
                  (line.strip().split("==") for line in sys.stdin if "==" in line) if normal(a) != "ordin")
    if not pins:
        raise SystemExit("nothing to lock: pipe in `pip freeze` from a container")
    with ThreadPoolExecutor(8) as pool:
        entries = list(pool.map(entry, pins))
    LOCK.write_text("# Made by scripts/lock_dependencies.py. Do not edit by hand.\n" + "\n".join(entries) + "\n",
                    encoding="utf-8", newline="\n")
    print(f"{len(entries)} packages locked")
    return 0


if __name__ == "__main__":
    sys.exit(main())
