#!/usr/bin/env python
"""Give the seeded officers real credentials, so a demo is a product and not a switcher.

Run with `python tasks.py logins`. `tasks.py demo` calls it too, because `seed()`
truncates `app_user` and the credentials have to come back with the people.

**Why this exists.** The four seeded identities — SI Kavya, SHO Rahul, PP Arjun, PP
Meera — are `app_user` rows with no email and no password hash. They are reachable only
through `/specimen`, the development identity switcher, which checks no credential and
which the API refuses entirely outside `ORDIN_ENV=dev`. That is the right tool for
"same URL, three identities, one click", and it is the wrong thing to project onto a
screen: it shows a switcher, not a system.

The only account that could sign in was the administrator, and an administrator
deliberately reads no case content — it holds an administrative *post*, not a case
designation. So the one demonstrable login opened onto an empty case list.

**Development only, and it refuses to be otherwise.** These are published passwords in a
file in the repository. `ORDIN_ENV` must be a development value or this exits without
touching anything — the same two-condition discipline `admin.py` uses, for the same
reason: a convenience that silently works in production is the backdoor.

**The passwords meet the real minimum.** Twelve characters is what `check_quality`
enforces for every account, and these clear it rather than using the `--allow-weak`
escape. A demo that needs the policy relaxed is demonstrating the relaxation.

The addresses are visibly synthetic — `.invalid` is reserved by RFC 2606 and can never
resolve — so nobody can mistake a seeded officer for a real one, which is the same rule
the fictional names and station codes follow.
"""
import asyncio
import sys
from pathlib import Path

import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from api.config import Settings  # noqa: E402
from infra.accounts import normalise_email  # noqa: E402
from infra.passwords import check_quality, hash_password  # noqa: E402

# Keyed on the display-name prefix the seed writes, so a surname change does not
# silently repoint a credential at a different person.
DEMO_LOGINS = [
    ("SI Kavya", "kavya.raut@vranaspur.police.invalid", "designated-officer-2026"),
    ("SHO Rahul", "rahul.desai@vranaspur.police.invalid", "sealed-clearance-2026"),
    ("PP Arjun", "arjun.nair@vranaspur.prosecution.invalid", "purpose-limited-2026"),
    ("PP Meera", "meera.nadkarni@vranaspur.prosecution.invalid", "lapsed-clearance-2026"),
]

# What each one demonstrates. Printed, so whoever runs the demo knows which identity
# shows which claim without reading seed.py.
SHOWS = {
    "SI Kavya": "designated on one case of three - designation is decisive",
    "SHO Rahul": "clearance 3, so the sealed case opens for them and not for Kavya",
    "PP Arjun": "another organization, reaches one case by grant, receives redacted only",
    "PP Meera": "a live grant and a LAPSED clearance - the clocks intersect, so: nothing",
}


async def ensure_demo_logins(settings: Settings | None = None) -> int:
    config = settings or Settings()

    if config.ordin_env.lower() not in ("dev", "development", "test"):
        print(
            f"\n  refusing: ORDIN_ENV is {config.ordin_env!r}.\n"
            "  These are passwords published in a file in this repository. They exist so\n"
            "  a demo can show real logins instead of a development identity switcher,\n"
            "  and they must never be reachable anywhere else.\n"
        )
        return 2

    for _, _, password in DEMO_LOGINS:
        # The same check every account faces. If a demo credential cannot pass it, the
        # demo is showing a weaker system than the one that was built.
        check_quality(password)

    engine = create_async_engine(config.owner_dsn)
    placed: list[tuple[str, str, str]] = []
    try:
        async with engine.begin() as conn:
            for fragment, email, password in DEMO_LOGINS:
                updated = (
                    await conn.execute(
                        sa.text(
                            "UPDATE app_user SET email = :e, password_hash = :h, "
                            "       failed_attempts = 0, locked_until = NULL "
                            " WHERE display_name LIKE :n AND email IS NULL "
                            "RETURNING display_name"
                        ),
                        {
                            "e": normalise_email(email),
                            "h": hash_password(password),
                            "n": f"{fragment}%",
                        },
                    )
                ).scalar_one_or_none()
                if updated:
                    placed.append((updated, email, password))
    finally:
        await engine.dispose()

    if not placed:
        print("  demo logins: already set, or the seed is not loaded (run `tasks.py demo`)")
        return 0

    print("\n  demo logins (development only, published on purpose)\n")
    width = max(len(e) for _, e, _ in placed)
    for name, email, password in placed:
        fragment = next(f for f, e, _ in DEMO_LOGINS if e == email)
        print(f"    {email:<{width}}  {password}")
        print(f"    {'':<{width}}  {name} - {SHOWS[fragment]}\n")
    print("  Sign in at /login. `/specimen` still switches identity without a password,\n"
          "  and the API refuses it outside a development environment.\n")
    return 0


def main() -> int:
    return asyncio.run(ensure_demo_logins())


if __name__ == "__main__":
    raise SystemExit(main())
