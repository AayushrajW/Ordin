/**
 * Account recovery form posts (slice 13): change password, forgot, reset, and a backup
 * code at the second step. Decides nothing - the API does - and maps refusals to fixed
 * codes, never an upstream body. Passwords pass straight through and are never logged.
 */
import { cookies } from "next/headers";

import { isCrossSite, refuse } from "../../lib/guard";

const API_ORIGIN = process.env.ORDIN_API_ORIGIN ?? "http://127.0.0.1:8000";
const SESSION = "ordin_session";
const PENDING = "ordin_second_step";

function seeOther(path: string): Response {
  return new Response(null, { status: 303, headers: { location: path } });
}

function field(form: FormData, name: string, max = 1024): string {
  const v = form.get(name);
  return typeof v === "string" ? v.slice(0, max) : "";
}

async function adopt(upstream: Response): Promise<boolean> {
  const token = (upstream.headers.getSetCookie?.() ?? [])
    .map((c) => /(?:^|;\s*)ordin_session=([^;]+)/.exec(c)?.[1])
    .find(Boolean);
  if (!token) return false;
  (await cookies()).set(SESSION, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 8 * 60 * 60, path: "/",
  });
  return true;
}

async function call(path: string, body: unknown): Promise<Response | null> {
  const token = (await cookies()).get(SESSION)?.value;
  try {
    return await fetch(`${API_ORIGIN}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { cookie: `${SESSION}=${token}` } : {}) },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    return null;
  }
}

async function detail(upstream: Response): Promise<string> {
  try {
    return String(((await upstream.json()) as { detail?: unknown }).detail ?? "");
  } catch {
    return "";
  }
}

export async function POST(request: Request) {
  if (isCrossSite(request)) return refuse();
  const form = await request.formData();
  const intent = field(form, "intent", 32);

  if (intent === "password") {
    const back = field(form, "next", 64) === "/account/password" ? "/account/password" : "/settings";
    if (field(form, "new_password") !== field(form, "confirm_password")) return seeOther(`${back}?error=mismatch`);
    const upstream = await call("/auth/password", {
      current_password: field(form, "current_password"), new_password: field(form, "new_password"),
    });
    if (!upstream) return seeOther(`${back}?error=unreachable`);
    if (upstream.ok) {
      await adopt(upstream);
      return seeOther(back === "/account/password" ? "/?password=changed" : "/settings?password=changed");
    }
    const code = upstream.status === 422 ? "weak" : await detail(upstream);
    return seeOther(`${back}?error=${["current_password_wrong", "password_unchanged", "weak"].includes(code) ? code : "refused"}`);
  }

  if (intent === "forgot") {
    const upstream = await call("/auth/forgot", { email: field(form, "email", 320) });
    if (!upstream) return seeOther("/forgot?error=unreachable");
    // The same destination whatever the address: the page must not reveal accounts.
    return seeOther(upstream.status === 404 ? "/forgot" : "/forgot?sent=1");
  }

  if (intent === "reset") {
    const token = field(form, "token", 200);
    const back = `/reset?token=${encodeURIComponent(token)}`;
    if (field(form, "new_password") !== field(form, "confirm_password")) return seeOther(`${back}&error=mismatch`);
    const upstream = await call("/auth/reset", { token, new_password: field(form, "new_password") });
    if (!upstream) return seeOther(`${back}&error=unreachable`);
    if (upstream.ok) return seeOther("/login?reset=1");
    if (upstream.status === 422) return seeOther(`${back}&error=weak`);
    return seeOther("/reset?error=invalid");
  }

  if (intent === "backup-code") {
    const jar = await cookies();
    let pending: { challenge_id?: string } = {};
    try {
      pending = JSON.parse(jar.get(PENDING)?.value ?? "{}");
    } catch {
      pending = {};
    }
    if (!pending.challenge_id) return seeOther("/login?error=expired");
    const upstream = await call("/auth/passkeys/second-factor/code", {
      challenge_id: pending.challenge_id, code: field(form, "code", 40),
    });
    // The challenge is single use either way, so a wrong code needs a fresh sign-in.
    jar.delete(PENDING);
    if (!upstream || !upstream.ok || !(await adopt(upstream))) return seeOther("/login?error=code");
    const placed = Boolean(((await upstream.json().catch(() => ({}))) as { placed?: boolean }).placed);
    return seeOther(placed ? "/" : "/awaiting-placement");
  }

  return seeOther("/login");
}
