/** Every piece is sent: check the whole and file it. The API answers a repeat the same. */
import { isCrossSite, refuse } from "../../../../lib/guard";
import { UUID, forward, say } from "../../../../lib/uploadProxy";

export async function POST(request: Request, { params }: { params: Promise<{ uploadId: string }> }) {
  if (isCrossSite(request)) return refuse();
  const { uploadId } = await params;
  return UUID.test(uploadId) ? forward(`/uploads/${uploadId}/complete`, { method: "POST" }) : say(404, { detail: "not_found" });
}
