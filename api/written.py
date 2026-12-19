"""Rules for prose a person types into Ordin, whichever box they type it in."""
from typing import Annotated

from pydantic import AfterValidator
from pydantic_core import PydanticCustomError

from domain.pii import holds_full_aadhaar


def no_full_aadhaar(value: str | None) -> str | None:
    """Refuse text holding a full Aadhaar number. Refused rather than masked: Ordin never
    changes what an officer wrote. The error type is the code the screens look for, and the
    message never repeats the number."""
    if value and holds_full_aadhaar(value):
        raise PydanticCustomError("full_aadhaar", "write only the last four digits of an Aadhaar number")
    return value


Prose = Annotated[str, AfterValidator(no_full_aadhaar)]
