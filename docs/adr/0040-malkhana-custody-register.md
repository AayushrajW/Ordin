# 0040 — The Malkhana custody register

**Status:** accepted · 2026-12-16 (slice 14, P6, as planned in `docs/slices/14-…`)

## Context

Case property - the knife, the phone, the clothes - is kept in the station's Malkhana, and
its chain of custody is evidence in its own right. Ordin recorded documents only. The plan
asked that the Malkhana in-charge write custody entries and read no case content.

## Decision

- `custody_item` (one seized object) and `custody_movement` (migration 0025). Movements are
  append-only: the app role has no UPDATE or DELETE, and the item's register number may be
  set once, guarded by a trigger. A mistake is answered by the next movement.
- What may follow what is `domain/custody.py`: awaiting → received → sent out ⇄ returned →
  released or destroyed. Receipt needs a register number and a seal check; sending out and
  release name a party; release and destruction name the order they rest on.
- `custody.seize` (writer, io, sho) records an object on a case the read policy opens with
  originals. `custody.keep` (malkhana) keeps the register of its own station, scoped in
  the query by the post's organization and jurisdiction. Both in `capabilities.v4`.
- The in-charge's register shows the object, its seal and number, its movements and the
  case's reference (the number on the packet). No case route opens to the post.
- An item stays with the Malkhana that received it when its case moves station.

## Consequences

Dispatch to a laboratory is recorded here; P7 gives the laboratory its own view of only
what was sent to it. There is no inter-station Malkhana handover yet: an object follows a
transferred case by a "sent out" and a manual entry at the receiving station.
