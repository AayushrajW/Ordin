"""A full Aadhaar number typed into Ordin is refused, not stored and not silently masked.

Masking would change what an officer wrote in a diary; storing it would keep an identity
number the record does not need. So the text is refused and the person writes the last four
digits. A UPI or bank reference also has twelve digits and is evidence, so twelve digits
alone are not enough.
"""
import asyncio
import json
import uuid

import pytest
from pydantic import ValidationError

from domain.pii import holds_full_aadhaar, verhoeff_check_digit

ELEVEN = "23451234567"
NUMBER = ELEVEN + verhoeff_check_digit(ELEVEN)
SPACED = f"{NUMBER[:4]} {NUMBER[4:8]} {NUMBER[8:]}"
WRONG = SPACED[:-1] + str((int(SPACED[-1]) + 1) % 10)


@pytest.mark.parametrize("text", [
    f"His card reads {SPACED}.", f"no. {SPACED.replace(' ', '-')} seen", f"Aadhaar {NUMBER}", f"aadhar no: {NUMBER}",
    f"आधार क्रमांक {NUMBER}", f"UID {NUMBER}", SPACED.translate(str.maketrans("0123456789", "०१२३४५६७८९")),
])
def test_a_full_number_is_recognised(text):
    assert holds_full_aadhaar(text)


@pytest.mark.parametrize("text", [
    "", "Aadhaar ending 5678", "XXXX XXXX 5678", f"UPI reference {NUMBER}", f"credited vide UTR {NUMBER} on 12 May",
    f"Aadhaar {WRONG}", "phone 0900000101", "card 4111 1111 1111 1111", "MUM-COL/2026/0001",
])
def test_what_is_not_a_full_number_passes(text):
    assert not holds_full_aadhaar(text)


def models():
    from api import bundles, cases, custody, diary, documents, identity, postings, reviews, transfers
    from api.admin import GrantRequest

    long = f"A reason long enough for every rule here, citing {SPACED} in full."
    day = "2026-01-02"
    return [
        (diary.EntryIn, {"entry_date": day, "body": long}, "body"),
        (diary.CorrectionIn, {"entry_date": day, "body": "Corrected.", "reason": long}, "reason"),
        (diary.ReturnIn, {"remark": long}, "remark"),
        (custody.Seizure, {"description": long, "seized_on": day}, "description"),
        (custody.Movement, {"kind": "returned", "seal_intact": True, "remark": long}, "remark"),
        (identity.UnmaskRequest, {"reason": long}, "reason"),
        (postings.LevelRequest, {"level": 2, "reason": long}, "reason"),
        (transfers.TransferRequest, {"to_jurisdiction_id": str(uuid.uuid4()), "reason": long}, "reason"),
        (transfers.Remark, {"remark": long}, "remark"),
        (reviews.ReviewIn, {"decision": "doubtful", "reason": long}, "reason"),
        (bundles.BundleRequest, {"court_post_id": str(uuid.uuid4()), "version_ids": [str(uuid.uuid4())], "note": long}, "note"),
        (cases.BreakGlassRequest, {"justification": long}, "justification"),
        (documents.FieldEntry, {"field_key": "remark", "value": long}, "value"),
        (GrantRequest, {"grantee_id": "x", "case_id": "y", "purpose": long, "days": 3}, "purpose"),
    ]


@pytest.mark.parametrize("model, body, field", models(), ids=lambda v: getattr(v, "__name__", None))
def test_every_box_a_person_types_prose_into_refuses_one(model, body, field):
    with pytest.raises(ValidationError) as refused:
        model(**body)
    errors = refused.value.errors()
    assert [(e["type"], e["loc"][-1]) for e in errors] == [("full_aadhaar", field)]
    # The same text without the number is accepted, so it was the number that was refused.
    model(**{**body, field: body[field].replace(SPACED, "a card ending 5678")})


def test_the_refusal_never_repeats_the_number():
    from fastapi.exceptions import RequestValidationError

    from api import diary
    from api.config import Settings
    from api.main import create_app

    app = create_app(Settings(_env_file=None))
    with pytest.raises(ValidationError) as refused:
        diary.ReturnIn(remark=f"see {SPACED}")
    reply = asyncio.run(app.exception_handlers[RequestValidationError](None, RequestValidationError(refused.value.errors())))
    assert reply.status_code == 422 and json.loads(reply.body)["detail"][0]["type"] == "full_aadhaar"
    assert NUMBER[:4] not in reply.body.decode()
