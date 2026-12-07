"""Verifying a third-party identity token — the seam, and why nothing verifies yet.

`POST /auth/firebase` accepted an **email address in the request body** and issued a
session for it. No token, no signature, no check: the `uid` field was declared optional
and never read. An email address is not a credential, it is a username — so anyone who
could reach the API could become anyone whose address they knew, including an
administrator. Every control in this system begins with *who is asking*, and that
endpoint let the caller answer.

The fix is not "verify the token better". It is that **an unverifiable assertion must
not produce a session**, and this build has nothing that can verify one:

  - Verifying a Firebase ID token means checking an RS256 signature against Google's
    rotating public keys, fetched over the network from `googleapis.com`. Security
    invariant 11 forbids external network calls on the demo path, and CLAUDE.md requires
    the whole system to run offline from `docker compose up`.
  - Doing it properly needs the Firebase Admin SDK and a service-account key for a real
    project — a new dependency and a cloud account, both of which CLAUDE.md rules out
    without asking.

So the seam exists and refuses. That is deliberate and is the honest position: the SSO
path is **unfinished**, not broken-but-working. `NoVerifierConfigured` names exactly what
would have to be true for it to work, so whoever picks this up is not guessing.

**The email must come from the token, never from the request body.** That is the whole
lesson of the bypass, and it is why `VerifiedIdentity` is what a verifier returns rather
than something a caller supplies. A verifier that read the address from anywhere else
would reintroduce the hole with more ceremony.
"""
from abc import ABC, abstractmethod
from dataclasses import dataclass


class IdTokenInvalid(Exception):
    """The token did not verify. Carries no detail: a caller learns nothing from why."""


class VerifierUnavailable(Exception):
    """Nothing is configured that could verify this token.

    Distinct from `IdTokenInvalid` because the answers differ: an invalid token is the
    caller's problem (401), an absent verifier is the deployment's (503). Collapsing them
    would tell an operator their configuration is fine while every login fails.
    """


@dataclass(frozen=True)
class VerifiedIdentity:
    """Who the provider says this is, after the signature checked out.

    `email` here is the one the token was signed for. It is never the one the caller
    typed into a JSON body.
    """

    email: str
    subject: str
    provider: str


class IdTokenVerifier(ABC):
    maturity: str = "mvp"
    production_adapter: str = (
        "the Firebase Admin SDK with a service-account key, or any OIDC library "
        "validating RS256 against the provider's published JWKS"
    )

    @abstractmethod
    def verify(self, id_token: str) -> VerifiedIdentity:
        """Return the identity the token proves, or raise. Never returns unverified."""


class NoVerifierConfigured(IdTokenVerifier):
    """Refuses every token, because nothing here can check one.

    Named for what it does. An implementation called `FirebaseVerifier` that returned
    the token's unvalidated payload would be the exact stand-in-named-after-the-real-
    thing that CLAUDE.md forbids — and it would be the original bypass, wearing a
    verifier's name.
    """

    maturity = "mvp"

    def verify(self, id_token: str) -> VerifiedIdentity:
        raise VerifierUnavailable(
            "no identity-token verifier is configured; see infra/sso.py"
        )
