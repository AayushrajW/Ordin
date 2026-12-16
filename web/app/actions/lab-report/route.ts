/**
 * The laboratory files its report: parse the form here, forward the bytes to the API,
 * as `/actions/upload` does. The API decides whether the item is this lab's.
 */
import { cookies } from "next/headers";

import { isCrossSite, refuse } from "../../lib/guard";

const API_ORIGIN = process.env.ORDIN_API_ORIGIN ?? "http://127.0.0.1:8000";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BYTES = 25 * 1024 * 1024;

function back(error?: string, done?: boolean): Response {
  const target = error ? `/lab?error=${encodeURIComponent(error)}` : done ? "/lab?filed=1" : "/lab";
  return new Response(null, { status: 303, headers: { location: target } });
}

export async function POST(request: Request) {
  if (isCrossSite(request)) return refuse();
  const form = await request.formData();
  const itemId = form.get("item_id");
  const file = form.get("file");
  if (typeof itemId !== "string" || !UUID.test(itemId)) return back("input");
  if (!(file instanceof File) || file.size === 0) return back("input");
  if (file.size > MAX_BYTES) return back("toolarge");

  const token = (await cookies()).get("ordin_session")?.value;
  let upstream: Response;
  try {
    upstream = await fetch(`${API_ORIGIN}/custody/${itemId}/report?filename=${encodeURIComponent(file.name)}`, {
      method: "POST",
      headers: {
        "content-type": file.type || "application/octet-stream",
        ...(token ? { cookie: `ordin_session=${token}` } : {}),
      },
      body: await file.arrayBuffer(),
      cache: "no-store",
    });
  } catch {
    return back("unreachable");
  }
  if (upstream.status === 404) return back("notwithyou");
  if (upstream.status === 413) return back("toolarge");
  if (upstream.status === 422) return back("unreadable");
  if (!upstream.ok) return back("refused");
  return back(undefined, true);
}
