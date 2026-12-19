/**
 * Upload: parse the browser's multipart form here, forward the bytes to the API.
 *
 * FastAPI needs `python-multipart` to accept a file, and CLAUDE.md is explicit that a
 * dependency is asked for rather than added. The web runtime already parses multipart
 * with the platform's own `FormData`, so doing it here costs nothing and leaves the
 * API route taking a plain `application/pdf` body.
 *
 * **This is the small form, for a browser with scripting off.** The uploader sends in
 * pieces instead (start/, [uploadId]/), up to 2 GB; a whole form is held in memory here,
 * so this stays at the size the API's ordinary route takes.
 *
 * This handler does no validation beyond a cheap size guard: the sanitising, the
 * content sniffing and the authorization all happen at the API, inside
 * `Pipeline.run`, where no future caller can skip them. A check repeated here would
 * be a second place to keep in sync and would tempt somebody into trusting it.
 */
import { cookies } from "next/headers";

import { isCrossSite, refuse } from "../../lib/guard";

const API_ORIGIN = process.env.ORDIN_API_ORIGIN ?? "http://127.0.0.1:8000";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BYTES = 25 * 1024 * 1024;
const DOC_CLASSES = [
  "fir", "statement", "forensic_report", "charge_sheet", "court_order", "other",
  "case_diary", "cdr",
];

const CODES: Record<string, string> = {
  content_is_not_pdf: "notpdf",
  unsupported_image_format: "unsupportedimage",
  unsupported_office_format: "unsupportedoffice",
  exceeds_pixel_limit: "toolarge",
  exceeds_size_limit: "toolarge",
  exceeds_page_limit: "toolarge",
  encrypted_pdf: "encrypted",
  pdf_could_not_be_parsed: "unreadable",
  active_content_survived_sanitisation: "unsafe",
  empty_upload: "input",
};

function back(path: string, key?: string, value?: string): Response {
  const separator = path.includes("?") ? "&" : "?";
  const target = key ? `${path}${separator}${key}=${encodeURIComponent(value ?? "1")}` : path;
  return new Response(null, { status: 303, headers: { location: target } });
}

export async function POST(request: Request) {
  if (isCrossSite(request)) return refuse();
  const form = await request.formData();
  const caseId = form.get("case_id");
  const raw = form.get("next");
  const target =
    typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//") ? raw : "/";

  if (typeof caseId !== "string" || !UUID.test(caseId)) return back(target, "error", "input");

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return back(target, "error", "input");
  if (file.size > MAX_BYTES) return back(target, "error", "form_limit");

  // Checked against the same list the API and the database constraint use. A
  // value from a tampered form would be refused upstream anyway; refusing it here
  // keeps the failure a 303 back to the page rather than a 422 the user never sees.
  // The form's options are `class:row`, because several rows share a class.
  const rawClass = String(form.get("doc_class") ?? "").split(":")[0];
  const docClass = DOC_CLASSES.includes(rawClass) ? rawClass : "other";

  const rawLevel = form.get("level");
  const level = typeof rawLevel === "string" && /^[0-3]$/.test(rawLevel) ? `&level=${rawLevel}` : "";

  const token = (await cookies()).get("ordin_session")?.value;
  let upstream: Response;
  try {
    upstream = await fetch(
      `${API_ORIGIN}/cases/${caseId}/documents?filename=${encodeURIComponent(file.name)}&doc_class=${encodeURIComponent(docClass)}${level}`,
      {
        method: "POST",
        headers: {
          "content-type": file.type || "application/octet-stream",
          ...(token ? { cookie: `ordin_session=${token}` } : {}),
        },
        body: await file.arrayBuffer(),
        cache: "no-store",
      },
    );
  } catch {
    return back(target, "error", "unreachable");
  }

  if (upstream.status === 401) return back(target, "error", "session");
  if (upstream.status === 404) return back(target, "error", "refused");
  if (upstream.status === 403) {
    const detail = ((await upstream.json().catch(() => ({}))) as { detail?: unknown }).detail;
    return back(target, "error", detail === "viewing_as_read_only" ? "viewingas" : "postmaynot");
  }
  if (upstream.status === 429) return back(target, "error", "rate");
  if (upstream.status === 422) {
    const detail = (await upstream.json().catch(() => ({}))) as { detail?: string };
    return back(target, "error", CODES[detail.detail ?? ""] ?? "refused");
  }
  if (!upstream.ok) return back(target, "error", "refused");

  const result = (await upstream.json()) as { document_id: string; duplicate?: boolean; readable_by_you?: boolean; level?: number };
  // Filed above the level this post reads: opening it would answer "not found".
  if (result.readable_by_you === false) {
    return back(`/cases/${caseId}?filed=${Number(result.level ?? 2)}`, "uploaded", "1");
  }
  // A repeat of bytes already in the case says so on arrival rather than "uploaded".
  const landing = `/documents/${result.document_id}${result.duplicate ? "?duplicate=1" : ""}`;
  return back(landing, "uploaded", "1");
}
