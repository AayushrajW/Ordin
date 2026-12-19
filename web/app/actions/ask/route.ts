/**
 * "Ask about this case": turns a typed sentence into one of the questions Ordin answers.
 *
 * The sentence may name somebody, so it goes to the API in a body and stops here. Only the
 * question's own name reaches the address bar, the history and any log.
 */
import { cookies } from "next/headers";

import { isCrossSite, refuse } from "../../lib/guard";

const API_ORIGIN = process.env.ORDIN_API_ORIGIN ?? "http://127.0.0.1:8000";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const QUESTIONS = new Set(["who", "missing", "where", "people", "integrity"]);

const to = (location: string) => new Response(null, { status: 303, headers: { Location: location } });

export async function POST(request: Request) {
  if (isCrossSite(request)) return refuse();
  const form = await request.formData();
  const caseId = String(form.get("case_id") ?? "");
  if (!UUID.test(caseId)) return to("/cases");
  const page = `/cases/${caseId}/ask`;
  const text = String(form.get("text") ?? "").trim().slice(0, 300);
  if (!text) return to(page);

  const token = (await cookies()).get("ordin_session")?.value;
  let question: unknown = null;
  try {
    const answer = await fetch(`${API_ORIGIN}/cases/${caseId}/ask`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { cookie: `ordin_session=${token}` } : {}) },
      body: JSON.stringify({ text }),
      cache: "no-store",
    });
    if (!answer.ok) return to(`${page}?q=failed`);
    question = ((await answer.json()) as { question?: unknown }).question;
  } catch {
    return to(`${page}?q=failed`);
  }
  if (question === "integrity") return to(`/cases/${caseId}/integrity`);
  return to(`${page}?q=${typeof question === "string" && QUESTIONS.has(question) ? question : "unknown"}`);
}
