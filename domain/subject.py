"""The subject of an authorization decision, and the facts a case presents to it.

Pure value objects. No framework, no database, no ORM — which is what lets the policy
evaluator be unit-tested with neither the application nor postgres running, as
CLAUDE.md requires.

`Subject` deliberately carries the *seven dimensions* as separate fields rather than a
role. Roles grant capabilities; they are not the model. There is no `role` attribute
here and there should never be one.
"""
from dataclasses import dataclass
from datetime import datetime


@dataclass(frozen=True)
class Subject:
    """Who is asking, resolved server-side from a signed session — never from a header.

    `identity` and `post` are two dimensions, not one (threat DIM-03). A post is an
    office and outlives its holder; assignments and grants key on the *user*, and
    organization and jurisdiction come from the post held at request time.
    """

    user_id: str
    post_id: str
    organization_id: str
    jurisdiction_id: str
    clearance_level: int
    clearance_valid_to: datetime | None
    is_active: bool = True

    # Administration is a property of the **post**, not of the person (migration 0009).
    # An office outlives its holder, which is the same reason identity and post are two
    # dimensions here and not one. Carried on the subject so the policy evaluator can
    # read it through a predicate: `if user.is_admin` in a route is the hand-rolled
    # check CLAUDE.md forbids by name, and a column called `is_admin` would only have
    # moved it into the database.
    post_is_administrative: bool = False
    # A post that reviews documents for authenticity across its own organization and
    # jurisdiction (slice 12). Read only by policies/review.v1.yaml - never case_read.
    post_is_reviewer: bool = False

    # Slice 14. What kind of post this is, and what policies/capabilities gives that
    # kind. Empty defaults: a subject built without them can do nothing.
    post_kind: str = ""
    capabilities: frozenset[str] = frozenset()
    # The highest document level (L0-L3) the post may read.
    max_level: int = 0
    # The post's jurisdiction and everything beneath it (a district's stations).
    jurisdiction_scope: frozenset[str] = frozenset()
    # ORDIN_ADMIN_EXPLORE on a development machine, for an administrative post only.
    exploring: bool = False
    # This account was given exploring (ADR 0056). Never comes with a post.
    may_explore: bool = False

    def can(self, capability: str) -> bool:
        return capability in self.capabilities

    def clearance_is_current(self, at: datetime) -> bool:
        """Clearance carries its own clock, independent of assignment and grant.

        A lapsed clearance is one of three validity windows that can expire
        separately (threat AZM-06), and the effective permission is their
        intersection, not their union.
        """
        if not self.is_active:
            return False
        if self.clearance_valid_to is None:
            return True
        return self.clearance_valid_to > at


@dataclass(frozen=True)
class AdminTarget:
    """What an administrative act is done to (ADR 0049). Ids only.

    `ordin.admin` decides acts, not cases, so the facts it reads are these: whose account
    the act touches, and every jurisdiction it touches - the account's present station,
    the station it is being placed at, the case's station. `proposed_by` is set only when
    the act is the approval of a proposal, so that the proposer cannot be the approver.

    `holds_administrative_post` is set when the account holds an administrative post, or
    is being placed on one: an act on an administrator's account is done by two people
    (it is proposed, `proposing`, and approved by another administrator), so that one
    compromised administrator cannot take over the others. `withdrawing` marks the
    proposer taking a proposal back, which only the proposer may do.
    """

    user_id: str | None = None
    jurisdiction_ids: frozenset[str] = frozenset()
    proposed_by: str | None = None
    holds_administrative_post: bool = False
    proposing: bool = False
    withdrawing: bool = False


@dataclass(frozen=True)
class CaseFacts:
    """What the resource presents. Deliberately not the ORM row.

    The evaluator sees only these fields, so a policy can never accidentally depend
    on something that is not part of the authorization surface.
    """

    case_id: str
    organization_id: str
    jurisdiction_id: str
    is_sealed: bool

    # Assignment: is there an in-force designation for this subject on this case?
    assignment_active: bool = False
    # Assistance (slice 15): brought in from another station, with a purpose and an end.
    assist_active: bool = False

    # Grant: case-scoped, unexpired, unrevoked, and not self-issued.
    grant_active: bool = False
    grant_is_self_issued: bool = False
    grant_purpose: str | None = None
    # A live grant of kind `prosecution`, issued by someone other than its holder (P7).
    prosecution_grant_active: bool = False

    # Break-glass: an unexpired declaration by this subject on this case (ADR 0029).
    # It is a fact about the *subject's relationship to the case*, like the other two,
    # and it is deliberately not a ground for access - the only rule that reads it is
    # the sealed-record deny, so it removes an obstacle and never opens a door.
    break_glass_active: bool = False

    # Only ever set by the administration routes, for `ordin.admin` (ADR 0049). A case read
    # never carries one, so the target predicates are false for every case.
    admin_target: AdminTarget | None = None


# Clearance levels. Ordinal rather than a flag, so "beyond ordinary clearance" for
# sealed records is a comparison and not a second boolean to keep in sync.
CLEARANCE_ORDINARY = 1
CLEARANCE_SEALED = 3
