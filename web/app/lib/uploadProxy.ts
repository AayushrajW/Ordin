/**
 * Forwarding the upload calls to the API, with the session cookie, from the server only.
 *
 * One narrow path per handler and never a general relay (see app/scan). The API decides
 * everything; a refusal comes back as its enumerated code and nothing else of its body.
 */
import { cookies } from "next/headers";

const API_ORIGIN = process.env.ORDIN_API_ORIGIN ?? "http://127.0.0.1:8000";
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[a-z_]+(:[a-zA-Z_.]+)?$/;

export function say(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { "cache-control": "no-store, private", ...headers } });
}

export async function forward(path: string, init: RequestInit = {}): Promise<Response> {
  const token = (await cookies()).get("ordin_session")?.value;
  let upstream: Response;
  try {
    upstream = await fetch(`${API_ORIGIN}${path}`, {
      ...init,
      headers: { ...(init.headers as Record<string, string>), ...(token ? { cookie: `ordin_session=${token}` } : {}) },
      cache: "no-store",
    });
  } catch {
    return say(502, { detail: "unreachable" });
  }
  const body = (await upstream.json().catch(() => null)) as { detail?: unknown } | null;
  if (upstream.ok) return say(upstream.status, body);
  const wait = upstream.headers.get("retry-after");
  const detail = typeof body?.detail === "string" && CODE.test(body.detail) ? body.detail : null;
  // A 422 carrying a list is the API's own validation: the request was malformed.
  const unnamed = upstream.status === 422 ? "input" : upstream.status === 429 ? "rate" : "refused";
  return say(upstream.status, { detail: detail ?? unnamed }, wait ? { "retry-after": wait } : {});
}
