/**
 * Start or stop viewing as someone (explore mode only, ADR 0043). The API decides
 * whether it is allowed and issues the session token; this only carries it to the
 * browser's cookie, as the sign-in route does.
 */
import { cookies } from "next/headers";

import { isCrossSite, refuse } from "../../lib/guard";

const API_ORIGIN = process.env.ORDIN_API_ORIGIN ?? "http://127.0.0.1:8000";
const SESSION_COOKIE = "ordin_session";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function seeOther(path: string): Response {
  return new Response(null, { status: 303, headers: { location: path } });
}

/** Only the pages a role starts at: a form does not choose where else to send anyone. */
const HOMES = new Set(["/", "/malkhana", "/lab", "/court", "/audit", "/review", "/demo", "/admin/people"]);

export async function POST(request: Request) {
  if (isCrossSite(request)) return refuse();
  const form = await request.formData();
  const start = form.get("intent") === "start";
  const userId = form.get("user_id");
  const asked = String(form.get("next") ?? "");
  const next = HOMES.has(asked) ? asked : start ? "/" : "/admin/people";
  if (start && (typeof userId !== "string" || !UUID.test(userId))) return seeOther("/admin/people?error=refused");
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  let upstream: Response;
  try {
    upstream = await fetch(`${API_ORIGIN}/session/view-as`, {
      method: start ? "POST" : "DELETE",
      headers: { "content-type": "application/json", ...(token ? { cookie: `${SESSION_COOKIE}=${token}` } : {}) },
      body: start ? JSON.stringify({ user_id: userId }) : undefined,
      cache: "no-store",
    });
  } catch {
    return seeOther(start ? "/admin/people?error=refused" : "/");
  }
  if (!upstream.ok) return seeOther(start ? "/admin/people?error=refused" : "/");
  const issued = (upstream.headers.getSetCookie?.() ?? [])
    .map((c) => /(?:^|;\s*)ordin_session=([^;]+)/.exec(c)?.[1])
    .find(Boolean);
  if (issued) {
    jar.set(SESSION_COOKIE, issued, {
      httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 8 * 60 * 60, path: "/",
    });
  }
  return seeOther(next);
}
