/**
 * Upload: parse the browser's multipart form here, forward the bytes to the API.
 *
 * FastAPI needs `python-multipart` to accept a file, and CLAUDE.md is explicit that a
 * dependency is asked for rather than added. The web runtime already parses multipart
 * with the platform's own `FormData`, so doing it here costs nothing and leaves the
 * API route taking a plain `application/pdf` body.
 *
 * When no existing case docket is selected (`case_id` empty or `"new"`), a valid
 * `case_reference` registers the docket via `POST /cases` (which enforces policy and
 * assigns the creating officer) before forwarding the PDF bytes to that docket.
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
];

const CODES: Record<string, string> = {
  content_is_not_pdf: "notpdf",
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
  const rawCaseId = form.get("case_id");
  const rawCaseRef = form.get("case_reference");
  const raw = form.get("next");
  const target =
    typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//") ? raw : "/";

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return back(target, "error", "input");
  if (file.size > MAX_BYTES) return back(target, "error", "toolarge");

  // Checked against the same list the API and the database constraint use. A
  // value from a tampered form would be refused upstream anyway; refusing it here
  // keeps the failure a 303 back to the page rather than a 422 the user never sees.
  const rawClass = form.get("doc_class");
  const docClass =
    typeof rawClass === "string" && DOC_CLASSES.includes(rawClass) ? rawClass : "other";

  const token = (await cookies()).get("ordin_session")?.value;
  let caseId = typeof rawCaseId === "string" ? rawCaseId.trim() : "";

  if (!caseId || caseId === "new") {
    const caseReference = typeof rawCaseRef === "string" ? rawCaseRef.trim() : "";
    if (caseReference.length < 3 || caseReference.length > 64) {
      return back(target, "error", "case_ref");
    }

    let createdCase: Response;
    try {
      createdCase = await fetch(`${API_ORIGIN}/cases`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(token ? { cookie: `ordin_session=${token}` } : {}),
        },
        body: JSON.stringify({ reference: caseReference, sealed: false }),
        cache: "no-store",
      });
    } catch {
      return back(target, "error", "unreachable");
    }

    if (createdCase.status === 401) return back(target, "error", "session");
    if (createdCase.status === 409) {
      const detail = (await createdCase.json().catch(() => ({}))) as { detail?: string };
      return back(
        target,
        "error",
        detail.detail === "reference_already_used" ? "duplicate" : "refused",
      );
    }
    if (!createdCase.ok) return back(target, "error", "refused");

    const created = (await createdCase.json()) as { case_id?: string };
    if (!created.case_id || !UUID.test(created.case_id)) {
      return back(target, "error", "refused");
    }
    caseId = created.case_id;
  } else if (!UUID.test(caseId)) {
    return back(target, "error", "input");
  }

  let upstream: Response;
  try {
    upstream = await fetch(
      `${API_ORIGIN}/cases/${caseId}/documents?filename=${encodeURIComponent(file.name)}&doc_class=${encodeURIComponent(docClass)}`,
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
  if (upstream.status === 429) return back(target, "error", "rate");
  if (upstream.status === 422) {
    const detail = (await upstream.json().catch(() => ({}))) as { detail?: string };
    return back(target, "error", CODES[detail.detail ?? ""] ?? "refused");
  }
  if (!upstream.ok) return back(target, "error", "refused");

  const result = (await upstream.json()) as { document_id: string };
  return back(`/documents/${result.document_id}`, "uploaded", "1");
}
