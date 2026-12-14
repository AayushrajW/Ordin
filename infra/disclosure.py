"""Which version of a document a subject receives, and what else that implies.

Slice 7's demo is "one document, three roles, one URL". This is the function that
makes the three roles differ, and it exists separately from the case-level filter
because they answer different questions:

    slice 3's filter   may this subject see this CASE at all?
    this module        given that they may, WHICH VERSION do they get?

**Threat VIC-01 lives in the gap between those two.** A grantee who may see the case
passes the slice 3 filter. If the only thing slice 7 does is hand them a redacted PDF,
they can still read the *unredacted* OCR text from `ocr_text`, the extracted field
values, and any search snippet built over them - because redaction produced a new
version and the original's derived text was never touched. The coverage pass called
this the single most likely real leak in the built system, and slice 7's stated
acceptance test (extract text from the derivative, assert the name is absent) does not
catch it, because it only inspects the PDF.

So disclosure is a property of the subject's *relationship to the case*, and it gates
the derived text as well as the bytes:

    designation  -> original      the investigating officer works the real document
    station /
    supervisory  -> original      the post reads the case (slice 14), up to its level
    grant        -> redacted      purpose-limited external access never gets originals
    L3, unopened -> masked        a protected identity, until a reason is written

The rule that opened the case says which (`disclosure:` in policies/case_read), and the
post's `max_level` then hides documents classified above it - as if they did not exist.

CLAUDE.md: "Unauthorised roles never receive original bytes on any code path." The
OCR text of the original is original content in a different shape.
"""
from enum import StrEnum

import sqlalchemy as sa

from domain.policy import Decision
from domain.subject import Subject


class Disclosure(StrEnum):
    ORIGINAL = "original"
    REDACTED = "redacted"
    # A protected identity (L3) this subject may reach and has not opened: they are told
    # it is there and receive no version of it, until they write a reason (P4).
    MASKED = "masked"
    NONE = "none"


def disclosure_of(decision: Decision) -> Disclosure:
    """Which copies the deciding rule gives. Fails closed.

    Read off the rule, not inferred beside it. The old version looked only for an
    assignment row, so someone designated in a station they had left, and separately
    holding a grant, was admitted by the grant and then handed the originals.
    """
    if not decision.allowed or decision.disclosure is None:
        return Disclosure.NONE
    return Disclosure(decision.disclosure)


# The whole of "is this L3 document open to them right now", in SQL, over a `document d`.
# One spelling: the resolver, the lists, search and the review queue all use it.
UNMASKED_SQL = (
    "(d.level < 3 OR (:may_unmask AND EXISTS (SELECT 1 FROM identity_unmask x "
    "  WHERE x.document_id = d.id AND x.actor_id = CAST(:me AS uuid) "
    "    AND x.post_id = CAST(:my_post AS uuid) AND x.expires_at > now())))"
)


def unmask_params(subject: Subject) -> dict:
    """Bound to the person, the post they hold now, and that post still being allowed to."""
    return {"me": subject.user_id, "my_post": subject.post_id,
            "may_unmask": subject.can("identity.unmask"), "lvl": subject.max_level}


async def effective_disclosure(
    conn, *, document_id: str, disclosure: Disclosure, subject: Subject
) -> Disclosure:
    """What the case disclosure comes to for one document. Only ever narrows it."""
    row = (
        await conn.execute(
            sa.text(f"SELECT d.level <= :lvl AS within, d.level >= 3 AS protected, {UNMASKED_SQL} AS open "
                    "FROM document d WHERE d.id = :d"),
            {"d": document_id, **unmask_params(subject)},
        )
    ).mappings().one_or_none()
    if row is None or not row["within"]:
        return Disclosure.NONE
    if disclosure is Disclosure.ORIGINAL and not row["open"]:
        return Disclosure.MASKED
    # A grant reaches no protected document at all, whatever post its holder has. There is
    # no unmasking a redacted copy, so there would be no reason on record either.
    if disclosure is Disclosure.REDACTED and row["protected"]:
        return Disclosure.NONE
    return disclosure


async def readable_version_ids(
    conn, *, document_id: str, disclosure: Disclosure, subject: Subject
) -> list[str]:
    """The version ids this disclosure class may receive, for one document.

    A redacted subject gets derivatives only. Asking for the parent id directly
    returns nothing rather than 403, so the parent's existence is not confirmed
    (threat INS-08 asks for exactly this negative test).

    A document classified above the subject's level gives nothing at all, for the same
    reason. Neither does a protected one not yet opened, **its redacted copies included**:
    detection misses names nobody labelled (AR-6), and a page where one was missed is
    exactly what masking exists to withhold. Both are applied here, so no caller can ask
    the question and forget either.
    """
    disclosure = await effective_disclosure(
        conn, document_id=document_id, disclosure=disclosure, subject=subject)
    if disclosure in (Disclosure.NONE, Disclosure.MASKED):
        return []

    if disclosure is Disclosure.ORIGINAL:
        rows = (
            await conn.execute(
                sa.text("SELECT id FROM document_version WHERE document_id = :d"),
                {"d": document_id},
            )
        ).scalars().all()
    else:
        rows = (
            await conn.execute(
                sa.text(
                    "SELECT id FROM document_version "
                    "WHERE document_id = :d AND derived_from_version_id IS NOT NULL"
                ),
                {"d": document_id},
            )
        ).scalars().all()
    return [str(r) for r in rows]


async def readable_ocr_text(conn, *, version_id: str, disclosure: Disclosure) -> str | None:
    """OCR text, gated by disclosure class.

    This is the VIC-01 control. The original's OCR text is original content, and a
    subject restricted to a derivative does not get it in any shape - not as text, not
    as a field value, not as a search snippet.
    """
    if disclosure is not Disclosure.ORIGINAL:
        is_derivative = (
            await conn.execute(
                sa.text(
                    "SELECT derived_from_version_id IS NOT NULL FROM document_version "
                    "WHERE id = :v"
                ),
                {"v": version_id},
            )
        ).scalar_one_or_none()
        if not is_derivative:
            return None

    return (
        await conn.execute(
            sa.text("SELECT text FROM ocr_text WHERE version_id = :v"), {"v": version_id}
        )
    ).scalar_one_or_none()


async def readable_fields(conn, *, version_id: str, disclosure: Disclosure) -> list[dict]:
    """Extracted field values, gated the same way and for the same reason."""
    if disclosure is not Disclosure.ORIGINAL:
        is_derivative = (
            await conn.execute(
                sa.text(
                    "SELECT derived_from_version_id IS NOT NULL FROM document_version "
                    "WHERE id = :v"
                ),
                {"v": version_id},
            )
        ).scalar_one_or_none()
        if not is_derivative:
            return []

    rows = (
        await conn.execute(
            sa.text(
                "SELECT field_key, value, status FROM extracted_field WHERE version_id = :v"
            ),
            {"v": version_id},
        )
    ).mappings().all()
    return [dict(r) for r in rows]
