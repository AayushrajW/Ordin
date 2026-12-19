/** The caller's own unfinished uploads. */
import { forward } from "../../../lib/uploadProxy";

export async function GET() {
  return forward("/uploads");
}
