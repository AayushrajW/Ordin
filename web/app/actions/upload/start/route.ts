/** Begin an upload in pieces: what is coming, into which case. */
import { isCrossSite, refuse } from "../../../lib/guard";
import { UUID, forward, say } from "../../../lib/uploadProxy";

export async function POST(request: Request) {
  if (isCrossSite(request)) return refuse();
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (typeof body?.case_id !== "string" || !UUID.test(body.case_id)) return say(422, { detail: "input" });
  const { filename, size, doc_class, level } = body;
  return forward(`/cases/${body.case_id}/uploads`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ filename, size, doc_class, level }),
  });
}
