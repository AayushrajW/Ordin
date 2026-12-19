/**
 * One piece of a file. Held whole here - it is a few megabytes, and a piece whose sender
 * went away never reaches the API as a short one - and bounded before it is read.
 */
import { isCrossSite, refuse } from "../../../../../lib/guard";
import { UUID, forward, say } from "../../../../../lib/uploadProxy";

const MAX_CHUNK = 16 * 1024 * 1024;

export async function PUT(request: Request, { params }: { params: Promise<{ uploadId: string; index: string }> }) {
  if (isCrossSite(request)) return refuse();
  const { uploadId, index } = await params;
  if (!UUID.test(uploadId) || !/^\d{1,6}$/.test(index)) return say(404, { detail: "not_found" });
  const length = request.headers.get("content-length") ?? "";
  if (!/^\d+$/.test(length)) return say(411, { detail: "length_required" });
  if (Number(length) > MAX_CHUNK) return say(413, { detail: "chunk_too_large" });
  let bytes: ArrayBuffer;
  try {
    bytes = await request.arrayBuffer();
  } catch {
    return say(400, { detail: "wrong_chunk_length" });
  }
  // fetch sets Content-Length from the buffer, which is what actually arrived.
  return forward(`/uploads/${uploadId}/chunks/${index}`, {
    method: "PUT",
    headers: {
      "content-type": "application/octet-stream",
      "x-chunk-sha256": request.headers.get("x-chunk-sha256") ?? "",
    },
    body: bytes,
  });
}
