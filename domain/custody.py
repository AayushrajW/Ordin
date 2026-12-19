"""What may happen to a seized object next. Pure: the register's rules, with no database.

  awaiting   recorded by an officer, not yet in the Malkhana   -> received
  in_custody on the shelf                                       -> placed (stays in), sent_out, released, destroyed
  out        with a laboratory, a court or another station      -> lab_received (stays out), returned
  released / destroyed                                          -> nothing; final
"""
from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum


class CustodyState(StrEnum):
    AWAITING = "awaiting"
    IN_CUSTODY = "in_custody"
    OUT = "out"
    RELEASED = "released"
    DESTROYED = "destroyed"


ALLOWED: dict[CustodyState, frozenset[str]] = {
    CustodyState.AWAITING: frozenset({"received"}),
    CustodyState.IN_CUSTODY: frozenset({"placed", "sent_out", "released", "destroyed"}),
    CustodyState.OUT: frozenset({"lab_received", "returned"}),
    CustodyState.RELEASED: frozenset(),
    CustodyState.DESTROYED: frozenset(),
}
AFTER = {"received": CustodyState.IN_CUSTODY, "returned": CustodyState.IN_CUSTODY, "placed": CustodyState.IN_CUSTODY,
         "sent_out": CustodyState.OUT, "lab_received": CustodyState.OUT, "released": CustodyState.RELEASED, "destroyed": CustodyState.DESTROYED}


@dataclass(frozen=True)
class Place:
    """Inside the Malkhana: a room, then a rack in it, then a shelf of that rack."""

    room: str
    rack: str | None = None
    shelf: str | None = None


# The entries that can say where an object was put.
SHELVING = frozenset({"received", "returned", "placed"})


class MovementRefused(ValueError):
    """Not possible from where the item stands."""


def state_of(kinds: list[str]) -> CustodyState:
    """The state an item's movements, oldest first, leave it in."""
    state = CustodyState.AWAITING
    for kind in kinds:
        state = next_state(state, kind)
    return state


def next_state(state: CustodyState, kind: str) -> CustodyState:
    if kind not in ALLOWED[state]:
        raise MovementRefused(f"{kind}_from_{state.value}")
    return AFTER[kind]


def place_of(entries: list[tuple[str, Place | None]]) -> Place | None:
    """Where an item is, from its entries oldest first, or None if nobody has said.

    Only what was written since it last came in counts. An item back from the laboratory is
    not on its old shelf until someone puts it there, so nothing is claimed."""
    place = None
    for kind, at in entries:
        place = (at or place) if kind == "placed" else at if kind in SHELVING else None
    return place
