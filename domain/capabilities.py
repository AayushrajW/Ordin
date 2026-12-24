"""Post capabilities and document classification, as validated data (slice 14).

Pure: no framework, no database. Both files are read once and every name in them is
checked against the enumerations here, so a misspelt capability stops the process
instead of silently never matching.
"""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import yaml

from domain.policy import Decision, Effect, PolicyError
from domain.subject import Subject

CAPABILITIES = frozenset({
    "case.designated", "case.read.station", "case.read.jurisdiction", "case.granted",
    "case.create", "case.assign", "case.move",
    "document.upload", "document.redact", "document.dispose",
    "document.level.raise", "document.level.lower",
    "field.write", "supervision.counts",
    "identity.unmask", "diary.write", "diary.lock",
    "case.transfer", "case.assist", "case.share",
    "custody.seize", "custody.keep",
    "custody.examine", "case.prosecute", "case.bundle", "case.bundle.read",
    "audit.read",
    # v8 (ADR 0046): build or purge the OCR fine-tuning set. Granted to no post by default.
    "ocr.training_build",
    # v9 (ADR 0049): the administrator's disposal - a proposal on an order, carried out only
    # when a second administrator approves. Never the case route's `document.dispose`.
    "document.dispose.by_order",
    # v10 (ADR 0052): record a person on a case, or withdraw the record.
    "case.people",
    # v11 (ADR 0060): approve or decline a records officer's proposal to dispose of a version.
    "document.dispose.approve",
})
# What explore mode (development only) withholds from the administrator although it hands
# out every other capability: acts the two-person rule guards. In explore mode the case
# route reaches every case, so `document.dispose` there would be a disposal by one person.
# `document.dispose.approve` likewise: an exploring administrator would be the second person
# for every disposal in the system (ADR 0060).
EXPLORE_WITHHELD = frozenset({"document.dispose", "document.dispose.approve"})
POST_KINDS = frozenset({
    "io", "writer", "sho", "malkhana", "sdpo", "sp", "dig", "fsl", "prosecutor", "court",
    "unit_admin", "auditor", "reviewer", "records_officer",
})
# Ordinal, so "below Inspector" is a comparison.
# Rank names and the level the rules compare (policies/offence_rules: "not below
# Inspector" is level 5). Several names share a level - a Police Inspector and a Senior
# Police Inspector are both Inspectors for the IT Act - and the name is kept on the post
# (`post.rank_code`). Mumbai Commissionerate names, plus the district-police names kept
# for any post that already holds one.
RANKS = {"constable": 1, "head_constable": 2, "asi": 3, "sub_inspector": 4, "api": 4,
         "inspector": 5, "senior_inspector": 5,
         "acp": 6, "dsp": 6, "dcp": 7, "sp": 7, "addl_cp": 8, "dig": 8,
         "joint_cp": 9, "igp": 9, "cp": 10, "dgp": 10}
RANK_LABELS = {
    "constable": "Police Constable", "head_constable": "Head Constable",
    "asi": "Assistant Sub-Inspector", "sub_inspector": "Police Sub-Inspector",
    "api": "Assistant Police Inspector", "inspector": "Police Inspector",
    "senior_inspector": "Senior Police Inspector",
    "acp": "Assistant Commissioner of Police", "dcp": "Deputy Commissioner of Police",
    "addl_cp": "Additional Commissioner of Police", "joint_cp": "Joint Commissioner of Police",
    "cp": "Commissioner of Police",
    "dsp": "Deputy Superintendent of Police", "sp": "Superintendent of Police",
    "dig": "Deputy Inspector General", "igp": "Inspector General", "dgp": "Director General",
}
JURISDICTION_LEVELS = ("station", "subdivision", "district", "range", "state")
# The level whose content is masked until a reason is written (slice 14, P4).
PROTECTED_LEVEL = 3
OFFENCE_TAGS = ("it_act", "pocso", "sexual_offence", "juvenile", "informant")
MAX_LEVEL = 3


@dataclass(frozen=True)
class KindCapabilities:
    can: frozenset[str]
    max_level: int
    # What assigning this kind as a role needs (v2). Empty for a kind that says nothing.
    title: str = ""
    about: str = ""
    organization: str = ""
    sits_at: tuple[str, ...] = ()
    supervised_by: tuple[str, ...] = ()
    # v7: the ranks a holder of this kind of post may have, and the one given when none is
    # chosen. Empty for a post that carries no police rank.
    ranks: tuple[str, ...] = ()
    default_rank: str | None = None


@dataclass(frozen=True)
class CapabilityPolicy:
    policy_id: str
    version: int
    kinds: dict[str, KindCapabilities]

    def for_kind(self, kind: str) -> KindCapabilities:
        """Nothing for a kind this file does not know: fail closed."""
        return self.kinds.get(kind, KindCapabilities(frozenset(), 0))

    def kinds_with(self, *capabilities: str) -> list[str]:
        return sorted(k for k, held in self.kinds.items() if set(capabilities) <= held.can)

    def decide(self, subject: Subject, capability: str) -> Decision:
        """May this subject's post do this? A decision like any other, with its policy id."""
        allowed = capability in CAPABILITIES and subject.can(capability)
        kind = "exploring-administrator" if subject.exploring else subject.post_kind or "no-post"
        return Decision(
            effect=Effect.ALLOW if allowed else Effect.DENY,
            policy_id=self.policy_id, policy_version=self.version,
            rule_id=f"{kind}:{capability}", reason=capability,
        )


@dataclass(frozen=True)
class ClassificationPolicy:
    policy_id: str
    version: int
    default_level: int
    class_floor: dict[str, int]
    protected_tags: frozenset[str]
    open_classes: frozenset[str]
    open_fields: frozenset[str] = frozenset()
    open_field_prefixes: tuple[str, ...] = ()

    def shows_field(self, field_key: str) -> bool:
        """May this field of a protected document be read before it is unmasked?"""
        return field_key in self.open_fields or any(
            p and field_key.startswith(p) for p in self.open_field_prefixes)

    def floor(self, doc_class: str, offence_tags) -> int:
        """The lowest level this class may hold in a case with these tags."""
        if self.protected_tags & set(offence_tags or ()):
            return MAX_LEVEL
        if doc_class in self.class_floor:
            return self.class_floor[doc_class]
        return 0 if doc_class in self.open_classes else self.default_level

    def resolve(self, doc_class: str, offence_tags, requested: int | None) -> int:
        """The level a document is filed at: what was asked for, never below the floor."""
        floor = self.floor(doc_class, offence_tags)
        return max(floor, self.default_level if requested is None else requested)


def _read(path: Path) -> dict:
    name = Path(path).name
    try:
        raw = yaml.safe_load(Path(path).read_text(encoding="utf-8"))
    except Exception as exc:  # noqa: BLE001
        raise PolicyError(f"{name}: unreadable ({type(exc).__name__})") from exc
    required = {"policy_id", "version", "maturity", "production_adapter"}
    if not isinstance(raw, dict) or not required <= set(raw):
        raise PolicyError(f"{name}: missing required keys")
    return raw


def _level(value, where: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not 0 <= value <= MAX_LEVEL:
        raise PolicyError(f"{where}: level must be 0-{MAX_LEVEL}")
    return value


def load_capabilities(path: Path | str) -> CapabilityPolicy:
    raw, name = _read(Path(path)), Path(path).name
    kinds: dict[str, KindCapabilities] = {}
    for kind, spec in (raw.get("kinds") or {}).items():
        if kind not in POST_KINDS:
            raise PolicyError(f"{name}: unknown post kind {kind!r}")
        can = frozenset(spec.get("can") or ())
        if can - CAPABILITIES:
            raise PolicyError(f"{name}: {kind} names unknown capabilities {sorted(can - CAPABILITIES)}")
        above = tuple(spec.get("supervised_by") or ())
        levels = tuple(spec.get("sits_at") or ())
        if set(above) - POST_KINDS or kind in above:
            raise PolicyError(f"{name}: {kind} is supervised by {list(above)}")
        if set(levels) - set(JURISDICTION_LEVELS):
            raise PolicyError(f"{name}: {kind} sits at {list(levels)}")
        ranks = tuple(spec.get("ranks") or ())
        default_rank = spec.get("default_rank")
        if set(ranks) - set(RANKS):
            raise PolicyError(f"{name}: {kind} names unknown ranks {sorted(set(ranks) - set(RANKS))}")
        if (default_rank is not None and default_rank not in ranks) or (ranks and default_rank is None):
            raise PolicyError(f"{name}: {kind} default rank {default_rank!r} is not one of its ranks")
        kinds[kind] = KindCapabilities(
            can, _level(spec.get("max_level"), f"{name}: {kind}"),
            title=str(spec.get("title") or ""), about=str(spec.get("about") or ""),
            organization=str(spec.get("organization") or ""), sits_at=levels, supervised_by=above,
            ranks=ranks, default_rank=default_rank)
    if set(kinds) != POST_KINDS:
        raise PolicyError(f"{name}: no entry for {sorted(POST_KINDS - set(kinds))}")
    return CapabilityPolicy(raw["policy_id"], int(raw["version"]), kinds)


def load_classification(path: Path | str) -> ClassificationPolicy:
    raw, name = _read(Path(path)), Path(path).name
    tags = frozenset(raw.get("protected_tags") or ())
    if tags - set(OFFENCE_TAGS):
        raise PolicyError(f"{name}: unknown offence tags {sorted(tags - set(OFFENCE_TAGS))}")
    return ClassificationPolicy(
        raw["policy_id"], int(raw["version"]), _level(raw.get("default_level"), name),
        {k: _level(v, f"{name}: {k}") for k, v in (raw.get("class_floor") or {}).items()},
        tags, frozenset(raw.get("open_classes") or ()),
        frozenset(raw.get("open_fields") or ()), tuple(raw.get("open_field_prefixes") or ()),
    )
