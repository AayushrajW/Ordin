/**
 * Administrative writes, as ordinary form posts (ADR 0018).
 *
 * **This handler decides nothing.** It reshapes a form into a JSON body and forwards it
 * with the session cookie. Every one of these routes is guarded at the API by
 * `require_admin`, which is a policy decision made by `ordin.admin` and logged with the
 * rule id that made it. A check repeated here would be a second place to keep in sync
 * and would tempt somebody into trusting it (threat EXT-06).
 *
 * The API answers a non-administrator with 404, not 403, so a mistake here surfaces as
 * "not available" rather than as confirmation that an administration surface exists.
 */
import { cookies } from "next/headers";

import { isCrossSite, refuse } from "../../lib/guard";
import { post as apiPost, del as apiDelete, type NamedRefusal } from "../../lib/api";

function seeOther(path: string): Response {
  return new Response(null, { status: 303, headers: { location: path } });
}

function text(form: FormData, name: string, max = 300): string {
  const value = form.get(name);
  return typeof value === "string" ? value.slice(0, max) : "";
}

export async function POST(request: Request) {
  if (isCrossSite(request)) return refuse();
  const form = await request.formData();
  const action = text(form, "action", 24);
  // Back to the page the form came from, among the administration pages only.
  const from = text(form, "back", 40);
  const back = from === "/admin/people" ? "/admin/people" : "/admin";

  let result: { ok: boolean; reason?: string; code?: NamedRefusal };

  switch (action) {
    case "place":
      result = await apiPost(`/admin/users/${text(form, "user_id", 64)}/place`, {
        role: {
          kind: text(form, "kind", 40),
          jurisdiction_id: text(form, "jurisdiction_id", 64),
          organization_id: text(form, "organization_id", 64) || undefined,
          rank: text(form, "rank", 40) || undefined,
        },
        clearance_level: Number(text(form, "clearance_level", 2)) || 1,
        is_active: true,
      });
      break;

    // ADR 0036: require (or stop requiring) the fingerprint step for an account.
    case "second_factor":
      result = await apiPost(`/admin/users/${text(form, "user_id", 64)}/second-factor`, {
        required: text(form, "required", 8) === "true",
      });
      break;

    // Slice 13: a one-time password, shown once to the administrator on the next page.
    case "temp_password": {
      const userId = text(form, "user_id", 64);
      const issued = await apiPost<{ temporary_password: string }>(`/admin/users/${userId}/temporary-password`);
      if (issued.ok) {
        (await cookies()).set("ordin_temp_pw", JSON.stringify({ user_id: userId, password: issued.data.temporary_password }), {
          httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", maxAge: 120, path: "/admin",
        });
      }
      result = issued;
      break;
    }

    case "suspend":
      result = await apiPost(`/admin/users/${text(form, "user_id", 64)}/suspend`);
      break;
    // Undoes a suspension AND clears a lockout. Before this there was no control for
    // either: a misclicked Suspend, or an officer locked out by somebody else's eight
    // wrong guesses, both needed a psql UPDATE to recover from.
    case "restore":
      result = await apiPost(`/admin/users/${text(form, "user_id", 64)}/restore`);
      break;

    case "assign":
      result = await apiPost("/admin/assignments", {
        user_id: text(form, "user_id", 64),
        case_id: text(form, "case_id", 64),
      });
      break;

    case "unassign":
      result = await apiDelete("/admin/assignments", {
        user_id: text(form, "user_id", 64),
        case_id: text(form, "case_id", 64),
      });
      break;

    case "grant":
      result = await apiPost("/admin/grants", {
        grantee_id: text(form, "user_id", 64),
        case_id: text(form, "case_id", 64),
        purpose: text(form, "purpose", 200),
        days: Number(text(form, "days", 4)) || 30,
      });
      break;

    case "revoke":
      result = await apiPost(`/admin/grants/${text(form, "grant_id", 64)}/revoke`);
      break;

    case "create_case":
      result = await apiPost("/admin/cases", {
        reference: text(form, "reference", 64),
        jurisdiction_id: text(form, "jurisdiction_id", 64),
        access_class: text(form, "access_class", 16) || "normal",
        assigned_user_id: text(form, "assigned_user_id", 64) || undefined,
      });
      break;

    case "rank":
      // One officer's rank, within the ranks their post may carry (ADR 0043).
      result = await apiPost(`/admin/users/${text(form, "user_id", 64)}/rank`, { rank: text(form, "rank", 40) });
      break;

    case "dispose": {
      // The administrator's disposal (P8). Confirmed by typing the version label, as the
      // records officer does; the server re-checks everything else.
      const caseId = text(form, "case_id", 64);
      const versionId = text(form, "version_id", 64);
      const there = `/admin/disposal?case=${encodeURIComponent(caseId)}`;
      if (text(form, "confirm", 12) !== text(form, "label", 12)) return seeOther(`${there}&error=confirm`);
      const disposed = await apiPost(`/admin/versions/${encodeURIComponent(versionId)}/dispose`, {
        basis: text(form, "basis", 40),
      });
      if (disposed.ok) return seeOther(`${there}&done=1`);
      return seeOther(`${there}&error=${disposed.code ?? "refused"}`);
    }

    default:
      return seeOther(`${back}?error=unknown`);
  }

  // The code is one of the fixed constants lib/api.ts matches, never an API body.
  if (result.ok) return seeOther(`${back}?done=${action}`);
  return seeOther(`${back}?error=${result.code ?? "refused"}`);
}
