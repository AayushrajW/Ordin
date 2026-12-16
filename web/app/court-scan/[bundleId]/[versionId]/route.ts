/**
 * A page of a bundled version, for the court post. Same shape as `/scan`: one upstream
 * path built from validated ids, the session forwarded, nothing decided here - the API
 * checks the bundle is this post's, live, holds the version, and the level allows it.
 */
import { cookies } from "next/headers";

const API_ORIGIN = process.env.ORDIN_API_ORIGIN ?? "http://127.0.0.1:8000";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ bundleId: string; versionId: string }> },
) {
  const { bundleId, versionId } = await params;
  if (!UUID.test(bundleId) || !UUID.test(versionId)) return new Response(null, { status: 404 });
  const page = Number(new URL(request.url).searchParams.get("page") ?? "0");
  if (!Number.isInteger(page) || page < 0 || page > 999) return new Response(null, { status: 404 });

  const token = (await cookies()).get("ordin_session")?.value;
  const upstream = await fetch(`${API_ORIGIN}/court/bundles/${bundleId}/versions/${versionId}/page.png?page=${page}`, {
    headers: token ? { cookie: `ordin_session=${token}` } : {},
    cache: "no-store",
  });
  if (!upstream.ok) return new Response(null, { status: upstream.status });
  return new Response(upstream.body, {
    status: 200,
    headers: { "content-type": "image/png", "cache-control": "no-store, private" },
  });
}
