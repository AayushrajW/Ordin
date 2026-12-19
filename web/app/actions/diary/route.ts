/**
 * Case-diary writes, as form posts. The API re-authorizes every one, and only its
 * enumerated refusals are read here: no diary text is ever put in an address.
 */
import { cookies } from "next/headers";

import { isCrossSite, refuse } from "../../lib/guard";
import { typedRefusal } from "../../lib/refusals";

const API_ORIGIN = process.env.ORDIN_API_ORIGIN ?? "http://127.0.0.1:8000";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function go(path: string, key?: string, value?: string): Response {
  return new Response(null, { status: 303, headers: { location: key ? `${path}?${key}=${value}` : path } });
}

export async function POST(request: Request) {
  if (isCrossSite(request)) return refuse();
  const form = await request.formData();
  const text = (name: string) => {
    const value = form.get(name);
    // Form encoding writes a line break as two characters; the limits count it as one.
    return typeof value === "string" ? value.replace(/\r\n/g, "\n") : "";
  };
  const caseId = text("case_id");
  if (!UUID.test(caseId)) return go("/", "error", "input");
  const here = `/cases/${caseId}/diary`;
  const versionId = text("version_id");
  const intent = text("intent");
  if (intent !== "write" && !UUID.test(versionId)) return go(here, "error", "input");

  const entry = { entry_date: text("entry_date"), body: text("body") };
  const calls: Record<string, [string, string, unknown?]> = {
    write: ["POST", `/cases/${caseId}/diary`, entry],
    edit: ["PUT", `/diary/${versionId}`, entry],
    submit: ["POST", `/diary/${versionId}/submit`],
    return: ["POST", `/diary/${versionId}/return`, { remark: text("remark") }],
    lock: ["POST", `/diary/${versionId}/lock`],
    correct: ["POST", `/diary/${versionId}/correct`, { ...entry, reason: text("reason") }],
  };
  const call = Object.hasOwn(calls, intent) ? calls[intent] : undefined;
  if (!call) return go(here, "error", "input");

  const token = (await cookies()).get("ordin_session")?.value;
  const ask = (method: string, path: string, body?: unknown) =>
    fetch(`${API_ORIGIN}${path}`, {
      method,
      headers: { "content-type": "application/json", ...(token ? { cookie: `ordin_session=${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
  // "The station house officer has been told" only when one was.
  const submitted = async (response: Response) => {
    const { told } = (await response.json().catch(() => ({}))) as { told?: number };
    return go(here, "done", told ? "submit" : "waiting");
  };
  let upstream: Response;
  try {
    upstream = await ask(...call);
  } catch {
    return go(here, "error", "unreachable");
  }
  if (upstream.ok && text("then") === "submit" && ["write", "edit", "correct"].includes(intent)) {
    const saved = (await upstream.json().catch(() => ({}))) as { version_id?: string };
    const sent = saved.version_id && UUID.test(saved.version_id)
      ? await ask("POST", `/diary/${saved.version_id}/submit`).catch(() => null)
      : null;
    return sent?.ok ? submitted(sent) : go(here, "error", "submitfailed");
  }
  if (upstream.ok && intent === "submit") return submitted(upstream);
  if (upstream.ok) return go(here, "done", intent);
  if (upstream.status === 401) return go(here, "error", "session");
  if (upstream.status === 422) return go(here, "error", await typedRefusal(upstream, "input"));
  if (upstream.status === 403) {
    const detail = String(((await upstream.json().catch(() => ({}))) as { detail?: unknown }).detail ?? "");
    return go(here, "error", detail === "identity_masked" ? "masked" : detail === "not_the_author" ? "author" : detail === "viewing_as_read_only" ? "viewingas" : "postmaynot");
  }
  if (upstream.status === 409) return go(here, "error", "diarystate");
  return go(here, "error", "refused");
}
