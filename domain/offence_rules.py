"""Who may investigate a case, given what the case is. Pure: no database, no framework.

`policies/offence_rules` names, per offence tag, the lowest post rank that may
investigate such a case and the statutory source. Asked wherever somebody becomes an
investigator of a case - a designation, assistance from another station, a post passing
to a new holder - and when a case is tagged (infra/offence_rules.py).
"""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from domain.capabilities import OFFENCE_TAGS, RANKS, _read
from domain.policy import PolicyError


@dataclass(frozen=True)
class OffenceRule:
    tag: str
    min_rank: int
    source: str


@dataclass(frozen=True)
class OffenceRules:
    policy_id: str
    version: int
    rules: dict[str, OffenceRule]

    def for_tag(self, tag: str) -> OffenceRule | None:
        return self.rules.get(tag)

    def refusal(self, tags, rank: int | None) -> OffenceRule | None:
        """The first rule these tags impose that a post of this rank does not meet. An
        unrecorded rank meets none: the rule cannot be shown to be satisfied."""
        for tag in sorted(set(tags or ())):
            rule = self.rules.get(tag)
            if rule is not None and (rank is None or rank < rule.min_rank):
                return rule
        return None


def load_offence_rules(path: Path | str) -> OffenceRules:
    raw, name = _read(Path(path)), Path(path).name
    rules: dict[str, OffenceRule] = {}
    for tag, spec in (raw.get("rules") or {}).items():
        if tag not in OFFENCE_TAGS:
            raise PolicyError(f"{name}: unknown offence tag {tag!r}")
        rank = (spec or {}).get("investigator_min_rank")
        if rank not in RANKS:
            raise PolicyError(f"{name}: {tag} names unknown rank {rank!r}")
        source = str((spec or {}).get("source") or "").strip()
        if not source:
            # CLAUDE.md: every statutory reference cites a source.
            raise PolicyError(f"{name}: {tag} cites no source")
        rules[tag] = OffenceRule(tag=tag, min_rank=RANKS[rank], source=source)
    return OffenceRules(policy_id=str(raw["policy_id"]), version=int(raw["version"]), rules=rules)
