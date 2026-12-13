/**
 * The web tier's single passkey route (ADR 0036). JSON in, JSON out, for the browser's
 * WebAuthn calls. Forwards the session cookie, adopts a new one on sign-in, and maps
 * every refusal to an enumerated code - never an upstream body.
 */
import { cookies } from "next/headers";

import { isCrossSite } from "../../lib/guard";

const API_ORIGIN = process.env.ORDIN_API_ORIGIN ?? "http://127.0.0.1:8000";
const SESSION = "ordin_session";
const PENDING = "ordin_second_step";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODES = new Set([
  "no_passkey_registered", "last_passkey_required", "too_many_passkeys", "passkey_already_registered",
  "passkey_not_verified", "challenge_invalid", "session_required",
]);

const ROUTES: Record<string, { path: (b: Record<string, unknown>) => string; method?: string; opens?: boolean }> = {
  "register-options": { path: () => "/auth/passkeys/register/options" },
  register: { path: () => "/auth/passkeys/register" },
  "login-options": { path: () => "/auth/passkeys/login/options" },
  login: { path: () => "/auth/passkeys/login", opens: true },
  "second-factor": { path: () => "/auth/passkeys/second-factor", opens: true },
  required: { path: () => "/auth/passkeys/required" },
  "recovery-codes": { path: () => "/auth/passkeys/recovery-codes" },
  remove: { path: (b) => `/auth/passkeys/${String(b.id)}`, method: "DELETE" },
};

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

export async function POST(request: Request) {
  if (isCrossSite(request)) return json(403, { code: "refused" });
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const route = ROUTES[String(body.op)];
  if (!route) return json(400, { code: "refused" });
  if (route.method === "DELETE" && !UUID.test(String(body.id))) return json(400, { code: "refused" });

  const jar = await cookies();
  const token = jar.get(SESSION)?.value;
  const { op: _op, id: _id, ...payload } = body;
  let upstream: Response;
  try {
    upstream = await fetch(`${API_ORIGIN}${route.path(body)}`, {
      method: route.method ?? "POST",
      headers: { "content-type": "application/json", ...(token ? { cookie: `${SESSION}=${token}` } : {}) },
      body: route.method === "DELETE" ? undefined : JSON.stringify(payload),
      cache: "no-store",
    });
  } catch {
    return json(502, { code: "unreachable" });
  }
  const data = (await upstream.json().catch(() => ({}))) as Record<string, unknown>;
  if (!upstream.ok) {
    const detail = String(data.detail ?? "");
    return json(upstream.status, { code: CODES.has(detail) ? detail : upstream.status === 401 ? "passkey_not_verified" : "refused" });
  }
  if (route.opens) {
    const issued = upstream.headers.getSetCookie?.() ?? [];
    const session = issued.map((c) => /(?:^|;\s*)ordin_session=([^;]+)/.exec(c)?.[1]).find(Boolean);
    if (!session) return json(401, { code: "passkey_not_verified" });
    jar.set(SESSION, session, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 8 * 60 * 60, path: "/" });
    jar.delete(PENDING);
  }
  return json(200, data);
}
