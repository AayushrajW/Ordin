"""What may happen to a seized object next. Pure: the register's rules, with no database.

  awaiting   recorded by an officer, not yet in the Malkhana   -> received
  in_custody on the shelf                                       -> sent_out, released, destroyed
  out        with a laboratory, a court or another station      -> lab_received (stays out), returned
  released / destroyed                                          -> nothing; final
"""
from __future__ import annotations

from enum import StrEnum


class CustodyState(StrEnum):
    AWAITING = "awaiting"
    IN_CUSTODY = "in_custody"
    OUT = "out"
    RELEASED = "released"
    DESTROYED = "destroyed"


ALLOWED: dict[CustodyState, frozenset[str]] = {
    CustodyState.AWAITING: frozenset({"received"}),
    CustodyState.IN_CUSTODY: frozenset({"sent_out", "released", "destroyed"}),
    CustodyState.OUT: frozenset({"lab_received", "returned"}),
    CustodyState.RELEASED: frozenset(),
    CustodyState.DESTROYED: frozenset(),
}
AFTER = {"received": CustodyState.IN_CUSTODY, "returned": CustodyState.IN_CUSTODY,
         "sent_out": CustodyState.OUT, "lab_received": CustodyState.OUT, "released": CustodyState.RELEASED, "destroyed": CustodyState.DESTROYED}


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
