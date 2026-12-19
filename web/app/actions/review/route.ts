/**
 * Record an authenticity review (slice 12). Form post, like every other write.
 *
 * Decides nothing: the API applies policies/review.v1.yaml, the four-eyes rule and the
 * checklist validation, and answers with an enumerated code this maps to a message.
 */
import { cookies } from "next/headers";

import { isCrossSite, refuse } from "../../lib/guard";
import { typedRefusal } from "../../lib/refusals";

const API_ORIGIN = process.env.ORDIN_API_ORIGIN ?? "http://127.0.0.1:8000";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DECISIONS = new Set(["accepted", "doubtful", "rejected"]);
const CHECKS = ["source_known", "legible", "markings_present", "consistent_with_case", "no_signs_of_alteration"];
const CODES = new Set(["four_eyes", "reason_required", "accepted_with_open_checks", "unknown_decision"]);

function back(path: string): Response {
  return new Response(null, { status: 303, headers: { location: path } });
}

export async function POST(request: Request) {
  if (isCrossSite(request)) return refuse();
  const form = await request.formData();
  const versionId = String(form.get("version_id") ?? "");
  if (!UUID.test(versionId)) return back("/review?error=input");
  const base = `/review/${versionId}`;
  const decision = String(form.get("decision") ?? "");
  if (!DECISIONS.has(decision)) return back(`${base}?error=unknown_decision`);

  const checklist = Object.fromEntries(CHECKS.map((key) => [key, form.get(`check_${key}`) === "on"]));
  const reasonRaw = form.get("reason");
  const reason = typeof reasonRaw === "string" && reasonRaw.trim() ? reasonRaw.trim().slice(0, 2000) : null;

  const token = (await cookies()).get("ordin_session")?.value;
  let upstream: Response;
  try {
    upstream = await fetch(`${API_ORIGIN}/reviews/${versionId}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { cookie: `ordin_session=${token}` } : {}) },
      body: JSON.stringify({ decision, checklist, reason }),
      cache: "no-store",
    });
  } catch {
    return back(`${base}?error=unreachable`);
  }
  if (upstream.status === 401) return back(`${base}?error=session`);
  if (upstream.status === 404) return back("/review?error=refused");
  if (upstream.status === 422) return back(`${base}?error=${await typedRefusal(upstream, "refused")}`);
  if (!upstream.ok) {
    const detail = String(((await upstream.json().catch(() => ({}))) as { detail?: unknown }).detail ?? "");
    return back(`${base}?error=${CODES.has(detail) ? detail : "refused"}`);
  }
  return back(`/review?reviewed=${decision}`);
}
