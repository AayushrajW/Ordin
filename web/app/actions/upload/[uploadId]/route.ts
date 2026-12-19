/** One upload: which pieces are held, or give it up. */
import { isCrossSite, refuse } from "../../../lib/guard";
import { UUID, forward, say } from "../../../lib/uploadProxy";

type Context = { params: Promise<{ uploadId: string }> };

export async function GET(_request: Request, { params }: Context) {
  const { uploadId } = await params;
  return UUID.test(uploadId) ? forward(`/uploads/${uploadId}`) : say(404, { detail: "not_found" });
}

export async function DELETE(request: Request, { params }: Context) {
  if (isCrossSite(request)) return refuse();
  const { uploadId } = await params;
  return UUID.test(uploadId) ? forward(`/uploads/${uploadId}`, { method: "DELETE" }) : say(404, { detail: "not_found" });
}
