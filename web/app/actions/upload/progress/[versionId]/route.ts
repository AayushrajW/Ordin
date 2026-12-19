/** How far the worker has got with one version. */
import { UUID, forward, say } from "../../../../lib/uploadProxy";

export async function GET(_request: Request, { params }: { params: Promise<{ versionId: string }> }) {
  const { versionId } = await params;
  return UUID.test(versionId) ? forward(`/versions/${versionId}/progress`) : say(404, { detail: "not_found" });
}
