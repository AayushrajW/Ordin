/**
 * Talking to the API, from the server only.
 *
 * Every function here runs in the Next server process and forwards the session
 * cookie it was given. **The browser never calls the API directly**, which is a
 * deliberate choice rather than a convenience:
 *
 *  - The session cookie is HttpOnly. Script cannot read it, so a client-side fetch
 *    would need CORS with credentials, and the API would then need an allowed-origin
 *    list — more surface, and a configuration item that goes wrong silently.
 *  - It keeps the habit set in slice 1b intact. This tier renders; it decides
 *    nothing. A component cannot accidentally "helpfully" filter a list here,
 *    because the list it receives has already been filtered inside the SQL query
 *    (invariant 1, threat EXT-06).
 *
 * Errors are deliberately flat. A 404 from the API means "not found, or not yours,
 * and you may not learn which" — so it becomes `null` here, and the page renders the
 * same thing either way. Surfacing the status would rebuild the existence oracle the
 * API spent effort removing.
 */
import { cookies } from "next/headers";
import { typedRefusal } from "./refusals";

const API_ORIGIN = process.env.ORDIN_API_ORIGIN ?? "http://127.0.0.1:8000";
export const SESSION_COOKIE = "ordin_session";

export type Subject = {
  user_id: string;
  display_name: string;
  title: string;
  clearance_level: number;
  /** From the post, resolved server-side. Shows a link; decides nothing (threat EXT-06). */
  is_administrative: boolean;
  /** A reviewer post: the Review screen is home. Shows links; decides nothing. */
  is_reviewer?: boolean;
  /** Slice 14: the kind of post and what it may do (policies/capabilities). Decides
   *  which buttons are drawn; the API asks the same policy again on every request. */
  post_kind?: string;
  capabilities?: string[];
  max_level?: number;
  /** ORDIN_ADMIN_EXPLORE is on: this administrator has every access (ADR 0037). */
  exploring?: boolean;
  /** Explore mode only (ADR 0043): whom the administrator is viewing as. */
  viewing_as?: { user_id: string; display_name: string; title: string; demo: boolean } | null;
  provider: string;
  maturity: string;
}

export type AdminAccount = {
  user_id: string;
  display_name: string;
  email: string | null;
  is_active: boolean;
  placed: boolean;
  post_title: string | null;
  organization: string | null;
  jurisdiction?: string | null;
  may_be_designated?: boolean;
  may_hold_grant?: boolean;
  clearance_level: number;
  is_administrative: boolean;
  last_login_at: string | null;
  locked: boolean;
  /** ADR 0036: passkeys held, and whether a password alone is refused. */
  passkeys?: number;
  second_factor_required?: boolean;
}

export type AdminPost = {
  post_id: string;
  title: string;
  organization: string;
  jurisdiction: string;
  is_administrative: boolean;
  kind?: string;
  can_upload?: boolean;
}

export type AdminCase = {
  case_id: string;
  reference: string;
  state: string;
  is_sealed: boolean;
}

export type AdminJurisdiction = {
  jurisdiction_id: string;
  name: string;
  code: string;
  level?: string;
};

export type AdminAuditEntry = {
  id: string;
  case_id: string | null;
  actor_id: string | null;
  actor_name: string | null;
  case_reference: string | null;
  action: string;
  object_type: string | null;
  object_id: string | null;
  timestamp: string;
};

/** Administrative rows only: case registered, designation changed, grant issued or revoked. */
export type AdminAuditFeed = {
  /** Every such row on the chain, counted under the same filter as `entries`. */
  total: number;
  /** The newest of them, at most 30. */
  entries: AdminAuditEntry[];
};

export type CurrentAccess = {
  designations: { case_id: string; reference: string; user_id: string; display_name: string; since: string | null; assisting?: boolean; until?: string | null; order_reference?: string | null }[];
  grants: {
    user_id: string;
    grant_id: string;
    reference: string;
    display_name: string;
    purpose: string;
    expires_at: string;
    /** The office order it was issued under (ADR 0049); null for a grant older than that. */
    order_reference?: string | null;
  }[];
};

/**
 * GET /admin/proposals - an administrative placement or a disposal waiting for a second
 * administrator (ADR 0049). Names are read by the API at listing time; the proposal row
 * itself holds ids only.
 */
export type AdminProposal = {
  proposal_id: string;
  kind: "admin_placement" | "disposal" | "admin_account";
  status: "pending" | "approved" | "withdrawn" | "expired";
  order_reference: string;
  proposed_by: string;
  proposed_by_name: string | null;
  proposed_at: string;
  expires_at: string;
  decided_by: string | null;
  decided_by_name: string | null;
  decided_at: string | null;
  /** The reader made it: they may withdraw it, and may not approve it. */
  mine: boolean;
  user_id: string | null;
  user_name: string | null;
  post_id: string | null;
  post_title: string | null;
  role_kind: string | null;
  rank: string | null;
  place: string | null;
  clearance_level: number | null;
  version_id: string | null;
  case_id: string | null;
  case_reference: string | null;
  doc_class: string | null;
  version_no: number | null;
  basis: string | null;
  /** admin_account: the act on the administrator's account, and for the second factor whether it is required. */
  act?: "temporary_password" | "second_factor" | "suspend" | "restore" | null;
  required?: boolean | null;
};

/** GET /admin/orders - the office order behind each administrative act, newest first. */
export type AdminOrder = {
  order_id: string;
  kind: string;
  reference: string;
  object_type: string;
  object_id: string;
  issued_by: string;
  issued_by_name: string | null;
  at: string;
};

export type SearchResults = {
  query: string;
  cases: { case_id: string; reference: string; state: string; is_sealed: boolean }[];
  documents: {
    document_id: string;
    version_id: string;
    title: string;
    case_id: string;
    case_reference: string;
    snippet: string;
  }[];
  /** A reachable case was excluded from the content search: they get derivatives only. */
  content_withheld: boolean;
  note: string | null;
};

export type Completeness = {
  target_state: string;
  policy: string;
  percent: number | null;
  /** `null` when the policy has no checklist for `target_state` - not a green light.
   *  The API returns `bool | None` (`api/cases.py`); typing it `boolean` let every
   *  falsy check here read null as "blocked" and every truthy one miss it. */
  may_proceed: boolean | null;
  satisfied: string[];
  shortfalls: {
    doc_class: string;
    label: string;
    required: number;
    present: number;
    blocking: boolean;
  }[];
  /** Always empty in this build: no deadline here has a citation behind it. */
  deadlines: unknown[];
  note: string;
};

export const DOC_CLASSES = [
  { value: "fir", label: "First Information Report" },
  { value: "statement", label: "Statement" },
  { value: "forensic_report", label: "Forensic report" },
  { value: "charge_sheet", label: "Charge sheet" },
  { value: "court_order", label: "Court order" },
  { value: "case_diary", label: "Case diary" },
  { value: "cdr", label: "Call detail records" },
  { value: "other", label: "Other" },
] as const;

/** GET /supervision/overview - counts only, never a reference. */
export type SupervisionRow = { name: string; level: string; cases: number; registered: number; in_progress: number; closed: number; unassigned: number };
export type Supervision = { jurisdictions: SupervisionRow[]; totals: Omit<SupervisionRow, "name" | "level">; note: string };

/** GET /admin/roles - every role an account can be given, from the policy that enforces it. */
/** GET /admin/officers - a placed officer whose post carries a rank (ADR 0043). */
export type Officer = {
  user_id: string; display_name: string; active: boolean; post: string; place: string; parent: string | null;
  rank: string | null; rank_label: string | null; ranks: string[]; rank_labels: Record<string, string>;
};

export type AdminRole = {
  kind: string;
  title: string;
  about: string;
  can_upload: boolean;
  administers: boolean;
  ranked: boolean;
  /** The ranks this post may carry, and the default (policies/capabilities v7). */
  ranks?: { code: string; label: string }[];
  default_rank?: string | null;
  places: { jurisdiction_id: string; name: string; code: string; level: string; parent?: string | null }[];
  organizations: { organization_id: string; name: string }[];
};

/** GET /notices - sent to the post this person holds. Case and reason only where they may open it. */
/** A laboratory or court post an item can be sent to (slice 14, P7). */
export type Destination = { post_id: string; title: string; kind: string; organization: string; place: string };

/** What has been sent to a court from one case, and where it can go (slice 14, P7). */
export type CaseBundles = {
  may_send: boolean;
  courts: { post_id: string; title: string; organization: string; place: string }[];
  bundles: { bundle_id: string; court: string; sent_by: string; sent_at: string; note: string | null;
             documents: number; withdrawn: boolean }[];
};

/** A bundle as the court post receives it. */
export type CourtBundle = {
  bundle_id: string;
  case_reference: string;
  sent_at: string;
  sent_by: string;
  sender_post: string | null;
  note: string | null;
  documents: { version_id: string; doc_class: string; level: number; title: string; masked: boolean;
               redacted: boolean; sha256: string | null }[];
};

/** One seized object and every movement it has made (slice 14, P6). */
/** Inside the Malkhana. Null when nobody has said, or when it is not this reader's to know. */
export type CustodyPlace = { room: string; rack: string | null; shelf: string | null };
export type CustodyItem = {
  place: CustodyPlace | null;
  item_id: string;
  case_reference: string;
  register_no: string | null;
  description: string;
  quantity: string | null;
  seal_no: string | null;
  seized_on: string;
  recorded_by: string;
  recorded_at: string;
  state: "awaiting" | "in_custody" | "out" | "released" | "destroyed";
  movements: {
    kind: "received" | "placed" | "sent_out" | "returned" | "released" | "destroyed" | "lab_received";
    place: CustodyPlace | null;
    party: string | null;
    reference: string | null;
    seal_intact: boolean | null;
    remark: string | null;
    at: string;
    by: string;
  }[];
};

export type AlertNotice = {
  id: string;
  kind: "identity_unmasked" | "seal_broken" | "diary_submitted" | "diary_returned" | "diary_locked"
    | "transfer_requested" | "transfer_accepted" | "transfer_declined" | "transfer_cancelled" | "access_given"
    | "custody_awaited" | "prosecution_opened" | "lab_dispatched" | "bundle_received"
    | "disposal_proposed" | "disposal_decided";
  at: string;
  seen: boolean;
  actor: string;
  post: string | null;
  station: string;
  case_id: string | null;
  case_reference: string | null;
  reason: string | null;
  document_class: string | null;
  until: string | null;
};

/** GET /cases/{id}/diary - already cut to what this person may see. `body: null` is masked. */
export type DiaryVersion = {
  version_id: string;
  version_no: number;
  state: "draft" | "submitted" | "locked";
  entry_date: string;
  body: string | null;
  reason: string | null;
  return_remark: string | null;
  author: string;
  author_post: string;
  submitted_at: string | null;
  locked_at: string | null;
  locked_by: string | null;
  integrity: "VERIFIED" | "MISMATCH" | null;
  document_id: string | null;
  editable: boolean;
};
export type Diary = {
  level: number;
  reads: boolean;
  masked: boolean;
  may_unmask: boolean;
  unmasked_until: string | null;
  may_write: boolean;
  may_lock: boolean;
  may_correct: boolean;
  entries: { entry_id: string; entry_no: number | null; versions: DiaryVersion[] }[];
};

/** GET /cases/{id}/officers - for a post that assigns. */
/** GET /cases/{id}/transfer - for an SHO of the case's station. */
export type CaseTransfer = {
  pending: { transfer_id: string; to_station: string; reason: string; requested_by: string; requested_at: string } | null;
  stations: { jurisdiction_id: string; name: string; code: string; division: string | null }[];
  history: { state: string; from: string; to: string; at: string; remark: string | null }[];
};
/** GET /transfers/incoming - asked of this station; the case cannot be opened yet. */
export type IncomingTransfer = {
  transfer_id: string; reference: string; case_state: string; sealed: boolean; from_station: string;
  to_station: string; requested_by: string; requester_post: string | null; reason: string;
  requested_at: string; documents: number;
};
type Outsider = { id: string; display_name: string; title: string | null; station: string | null; purpose: string; until: string };
/** GET /cases/{id}/access - people from outside the station holding this case. */
export type CaseAccess = {
  may: ("assist" | "read")[];
  limits: { assist: number; read: number };
  assisting: Outsider[];
  reading: (Outsider & { given_by: string })[];
};
export type Candidate = { user_id: string; display_name: string; title: string; station: string };

export type CaseOfficers = {
  assigned: { user_id: string; display_name: string; title: string; since: string }[];
  available: { user_id: string; display_name: string; title: string }[];
  /** What the case requires of its investigators (policies/offence_rules), if anything. */
  requires?: { rank: string; source: string } | null;
};

export type DemoSubject = { user_id: string; display_name: string; title: string };

/** GET /cases/{id}/transitions - the moves this case may make, as the move route
 *  itself would judge them. Only a designated reader of originals receives it. */
/** GET /versions/{id}/processing - stage states, enumerated codes only. */
export type Processing = {
  stages: { stage: string; status: string; attempts: number; error_code: string | null }[];
  exhausted: boolean;
};

/** GET /admin/oversight - what an administrator should act on. No case content. */
export type Oversight = {
  unassigned_cases: { case_id: string; reference: string; state: string }[];
  dormant_with_access: { user_id: string; display_name: string; last_login_at: string | null; live_designations: number; live_grants: number }[];
  grants_expiring: { grant_id: string; user_id: string; display_name: string; reference: string; expires_at: string }[];
  suspended_with_designations: { user_id: string; display_name: string; case_count: number }[];
  clearance_lapsing: { user_id: string; display_name: string; clearance_valid_to: string }[];
  locked_accounts: { user_id: string; display_name: string; locked_until: string }[];
  stalled_documents: number;
  cases_by_stage: { jurisdiction: string; state: string; count: number }[];
  awaiting_placement: number;
  thresholds: { dormant_days: number; grant_days: number; clearance_days: number };
};

/** GET /reviews/queue (slice 12). */
export type ReviewItem = {
  version_id: string;
  document_id: string;
  title: string;
  doc_class: string | null;
  case_id: string;
  case_reference: string;
  uploaded_at: string;
  uploader: string | null;
  state: string;
};
export type ReviewQueue = {
  items: ReviewItem[];
  doubtful: ReviewItem[];
  mine: { review_id: string; version_id: string; decision: string; reviewed_at: string; title: string; case_reference: string }[];
  counts: { pending: number; doubtful: number; accepted: number; rejected: number };
  checklist: Record<string, string>;
};
export type ReviewDetail = {
  version_id: string;
  document_id: string;
  title: string;
  doc_class: string | null;
  version_no: number;
  case_id: string;
  case_reference: string;
  uploaded_at: string;
  uploaded_by: string[];
  sha256: string;
  sha3_512: string | null;
  integrity: { state: string; detail: string };
  signature: string | null;
  page_count: number;
  route: "designation" | "reviewer_post";
  may_decide: boolean;
  state: "pending" | "accepted" | "doubtful" | "rejected";
  history: { decision: string; reason: string | null; checklist: Record<string, boolean>; route: string; reviewed_at: string; reviewer: string }[];
  checklist: Record<string, string>;
};

export type CaseMoves = {
  current: string;
  policy: string;
  moves: {
    state: string;
    may_proceed: boolean | null;
    missing: { class: string; label: string; required: number; present: number }[];
  }[];
};

export type CaseRecord = {
  id: string;
  reference: string;
  state: string;
  access_class: string;
};

export type Version = {
  id: string;
  version_no: number;
  sha256: string;
  lifecycle_state: string;
  is_derivative: boolean;
  /** The file as it arrived (ADR 0050). Nothing is said of it on a redacted copy. */
  original_kept?: boolean;
  original_size?: number | null;
  original_kind?: string | null;
  reading?: Reading;
};

/** Whether there is a working copy to read. `reason` is an enumerated code. */
export type Reading = { state: "ready" | "pending" | "not_read"; reason: string | null; message: string | null };

/** GET /versions/{id}/progress. Null wherever the worker does not know yet. */
export type VersionProgress = {
  version_id: string;
  status: "queued" | "running" | "interrupted" | "done" | "failed";
  stage: "queued" | "working_copy" | "ocr" | "extract" | "sign" | "anchor" | "done";
  pages_done: number | null;
  pages_total: number | null;
  percent: number | null;
  seconds_left: number | null;
  started_at: string | null;
  updated_at: string | null;
  reading: Reading;
};

export type DocumentRecord = {
  id: string;
  title: string;
  /** The stored class (`DOC_CLASSES`), the one the completeness engine counts. */
  doc_class?: string | null;
  level?: number | null;
  /** A protected identity this reader has not opened: `title` is its class, not the
   *  file's name, and `masked_fields` is what may be read without opening it. */
  masked?: boolean;
  masked_fields?: { field_key: string; value: string | null }[] | null;
  unmasked_until?: string | null;
  /** A locked case-diary entry: superseded by a correction, never disposed of. */
  diary_entry?: boolean;
  case_id?: string | null;
  disclosure: "original" | "redacted" | "masked" | "none";
  versions: Version[];
  /** Fields awaiting a person; null for a reader of derivatives only. */
  drafts_awaiting?: number | null;
  /** Latest authenticity review of the newest original; readers of originals only. */
  review_state?: "pending" | "accepted" | "doubtful" | "rejected" | null;
};

export type ExtractedField = {
  id: string;
  field_key: string;
  value: string;
  status: "draft" | "verified";
  source: string;
  confidence: number | null;
  source_span_start: number | null;
  source_span_end: number | null;
  provider: string | null;
  model: string | null;
  verified_by: string | null;
  entered_by: string | null;
  /** The OCR engine's own confidence in the words the value came from (lowest word). */
  ocr_confidence: number | null;
  anomalies: Anomaly[];
  /** A machine draft a person has since answered with their own value. */
  superseded: boolean;
};

export type Anomaly = {
  code: string;
  severity: "warning" | "info";
  message: string;
  suggestion: string | null;
};

export type Integrity = {
  state: "VERIFIED" | "MISMATCH" | "DISPOSED_ANCHOR_ONLY" | "PENDING" | "UNAVAILABLE";
  detail: string;
  sha256: string;
  anchor_seq: number | null;
  anchored_at: string | null;
  checked_at: string;
  anchor_store: string;
  note: string;
  /** The file as it arrived: its own digest, anchor and state. `state` above covers both. */
  original?: {
    kept: boolean;
    state?: Integrity["state"];
    sha256?: string;
    size?: number | null;
    kind?: string | null;
    anchor_seq?: number | null;
    anchored_at?: string | null;
    note: string | null;
  };
};

export type Activity = {
  seq: number;
  action: string;
  object_type: string;
  at: string;
  actor: string | null;
  post: string | null;
};

export type PlanFinding = {
  kind: string;
  rule_id: string;
  confidence: number;
  source: string | null;
  /** On a labelled field's own span, as opposed to elsewhere on the page. */
  labelled: boolean;
  boxes: { page_no: number; x0: number; y0: number; x1: number; y1: number }[];
};

export type RedactionPlan = {
  page_width: number;
  page_height: number;
  unlocated: number;
  findings: PlanFinding[];
};

export type CaseSummary = {
  route: "designation" | "station" | "supervision" | "grant" | "assist" | "exploring" | "prosecution";
  station?: string;
  division?: string | null;
  offence_tags?: string[];
  /** What this post may do in this case; empty for a reader of derivatives. */
  may?: string[];
  max_level?: number;
  disclosure: "original" | "redacted" | "none";
  purpose: string | null;
  grant_expires_at: string | null;
  clearance_valid_to: string | null;
  sealed: boolean;
  documents: number;
  drafts_awaiting: number | null;
  policy: string;
  rule: string;
};

export type OcrText = {
  text: string | null;
  method: string | null;
  provider: string | null;
  mean_confidence: number | null;
  requires_manual_entry: boolean;
};

export type SpanBoxes = {
  page_no: number;
  page_width: number;
  page_height: number;
  boxes: { x0: number; y0: number; x1: number; y1: number }[];
};

async function sessionHeader(): Promise<Record<string, string>> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? { cookie: `${SESSION_COOKIE}=${token}` } : {};
}

/** GET, returning null for anything that is not a 200. */
export async function get<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(`${API_ORIGIN}${path}`, {
      headers: await sessionHeader(),
      cache: "no-store",
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

/** A read that may be refused for a reason the screen explains. Only `true` crosses: no API text. */
export async function getOrConflict<T>(path: string, conflict: string): Promise<{ body: T | null; conflict: boolean }> {
  try {
    const response = await fetch(`${API_ORIGIN}${path}`, { headers: await sessionHeader(), cache: "no-store" });
    if (response.ok) return { body: (await response.json()) as T, conflict: false };
    if (response.status !== 409) return { body: null, conflict: false };
    const detail = ((await response.json()) as { detail?: unknown }).detail;
    return { body: null, conflict: typeof detail === "string" && detail.startsWith(conflict) };
  } catch {
    return { body: null, conflict: false };
  }
}

/**
 * Refusals a screen may name specifically. A 400, 403 or 409 whose `detail` is one of these strings
 * is carried as that constant; any other body is dropped. Matching against a fixed list
 * keeps the rule below: no API text crosses this boundary, only a value chosen here.
 */
const NAMED_REFUSALS = [
  "no_passkey_registered",
  "cannot_designate_yourself",
  "account_holds_no_post",
  "sentinel_needs_specimen_seed",
  // The administration screen already lists every reference (AR-19), so naming a
  // duplicate tells an administrator nothing they could not read beside the form.
  "reference_already_registered",
  "no_such_jurisdiction",
  "designation_would_not_open",
  "cannot_place_yourself",
  "case_needs_a_station",
  "grant_would_not_open",
  "role_does_not_sit_there",
  "no_organization_for_role",
  "choose_the_organization",
  "rank_below_required",
  "rank_not_for_post",
  "not_anchored",
  "already_disposed",
  "locked_diary_entry",
  // The production administrator (ADR 0049). The 403s are the admin policy's refusing
  // rule, named by the API from a fixed table in api/deps.py.
  "order_reference_required",
  "out_of_scope",
  "self_administration",
  "second_person_required",
  "proposal_pending",
  "proposal_not_pending",
  "proposal_expired",
  "not_your_proposal",
  // policies/admin.v3: an act on an administrator's account is proposed, never done alone.
  "second_administrator_required",
  "no_such_role",
  "full_aadhaar",
] as const;
export type NamedRefusal = (typeof NAMED_REFUSALS)[number];

async function namedRefusal(response: Response): Promise<NamedRefusal | undefined> {
  if (response.status === 422) {
    return (await typedRefusal(response, "")) === "fullaadhaar" ? "full_aadhaar" : undefined;
  }
  if (response.status !== 400 && response.status !== 403 && response.status !== 409) return undefined;
  try {
    const body = (await response.json()) as { detail?: unknown };
    return NAMED_REFUSALS.find((name) => name === body.detail);
  } catch {
    return undefined;
  }
}

export type WriteResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: string; code?: NamedRefusal };

/**
 * POST, for the server actions.
 *
 * The failure reason is drawn from a fixed set here rather than from the response
 * body. The API's enumerated `detail` values are safe, but a route added later that
 * echoed something back would put it on a screen, and invariant 12 is easier to keep
 * when the boundary refuses to carry text at all.
 */
export async function post<T>(path: string, body?: unknown): Promise<WriteResult<T>> {
  try {
    const response = await fetch(`${API_ORIGIN}${path}`, {
      method: "POST",
      headers: { ...(await sessionHeader()), "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
    if (response.status === 401) return { ok: false, reason: "Your session has ended." };
    if (response.status === 404)
      return { ok: false, reason: "Not available to you." };
    if (!response.ok)
      return { ok: false, reason: "The request was refused.", code: await namedRefusal(response) };
    if (response.status === 204) return { ok: true, data: undefined as unknown as T };
    return { ok: true, data: (await response.json()) as T };
  } catch {
    return { ok: false, reason: "The API did not respond." };
  }
}

/**
 * DELETE with a body.
 *
 * Ending a designation is a DELETE that names which one, and the row is closed rather
 * than removed — `api/admin.py` sets `valid_to` instead of deleting, because an
 * assignment that once existed is part of the record of who could see what and when.
 */
export async function del<T>(path: string, body?: unknown): Promise<WriteResult<T>> {
  try {
    const response = await fetch(`${API_ORIGIN}${path}`, {
      method: "DELETE",
      headers: { ...(await sessionHeader()), "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
    if (response.status === 401) return { ok: false, reason: "Your session has ended." };
    if (response.status === 404) return { ok: false, reason: "Not available to you." };
    if (!response.ok)
      return { ok: false, reason: "The request was refused.", code: await namedRefusal(response) };
    if (response.status === 204) return { ok: true, data: undefined as unknown as T };
    return { ok: true, data: (await response.json()) as T };
  } catch {
    return { ok: false, reason: "The API did not respond." };
  }
}

/** Is the API answering at all? Used only to word a refusal: "not found or not yours"
 *  and "the server did not answer" must not look the same. */
export async function apiAnswers(): Promise<boolean> {
  try {
    return (await fetch(`${API_ORIGIN}/health`, { cache: "no-store" })).ok;
  } catch {
    return false;
  }
}

export async function currentSubject(): Promise<Subject | null> {
  return get<Subject>("/session");
}

export type AuthStatus = {
  authenticated: boolean;
  placed: boolean;
  display_name: string | null;
  awaiting_placement: boolean;
  /** A temporary password is in force: only /account/password opens (slice 13). */
  must_change_password?: boolean;
};

/**
 * Who this cookie is, whether or not they can open anything.
 *
 * `/session` requires a Subject and therefore refuses an account that holds no post.
 * That is right for every other route and useless immediately after signing in, when
 * the person needs to be told they are awaiting placement rather than returned to the
 * login form for ever.
 */
export async function authStatus(): Promise<AuthStatus | null> {
  return get<AuthStatus>("/auth/status");
}

export async function apiOrigin(): Promise<string> {
  return API_ORIGIN;
}

/** The law library (phase E3). `includes_amendments` is false for every act: say so on screen. */
export type LawAct = {
  code: string; title: string; act_no: string; section_count: number;
  source: string; source_url: string; pdf_url: string | null; hindi_url: string | null; marathi_url: string | null;
  text_as_of: string; includes_amendments: boolean; level: "criminal" | "central" | "maharashtra";
};
export type LawContents = { act: LawAct; chapters: { chapter: string; title: string; sections: { number: string; title: string }[] }[] };
export type LawSection = {
  act: LawAct; number: string; title: string; chapter: string; chapter_title: string; paragraphs: string[];
  footnotes: string[]; pdf_match: boolean; previous: string | null; next: string | null;
};
/** A disposal proposal waiting for the station's SHO (ADR 0060). */
export type DisposalPending = {
  proposal_id: string; basis: string; order_reference: string; proposed_by: string;
  proposed_at: string; expires_at: string; may_decide: boolean; may_withdraw: boolean;
};
export type DisposalWaiting = {
  proposal_id: string; version_id: string; document_id: string; title: string; version_no: number;
  case_id: string; case_reference: string; basis: string; order_reference: string; proposed_by: string;
  proposed_at: string; expires_at: string; may_decide: boolean; own: boolean;
};
/** A draft of Part A of the evidence certificate for one version (api/originals.py). Unsigned. */
export type CertificateDraft = {
  part: "A"; lines: string[]; algorithm: string; signed: false; act_title: string; source: string; source_url: string;
  hash_report: { case_reference: string; document_class: string; version_no: number; original_sha256: string; size_bytes: number; received_at: string }[];
};
export type LawHit = { code: string; number: string; title: string; snippet: string };

/** One fixed question about a case, answered from its own records (api/ask.py). */
export type CaseAnswer = {
  question: "who" | "missing" | "where" | "people";
  withheld: "level" | "names" | null;
  policy: string | null;
  officers: { display_name: string; title: string; since: string }[];
  stages: {
    target_state: string; percent: number | null; satisfied: number;
    missing: { doc_class: string; label: string; required: number; present: number; blocking: boolean }[];
  }[];
  items: {
    item_id: string; description: string; register_no: string | null; state: CustodyItem["state"];
    place: CustodyPlace | null; last_party: string | null;
  }[];
  people: { role: string; display_name: string; documents: { document_id: string; title: string; times: number }[] }[];
  searched: number; unread: number; not_opened: number; not_reached: number;
};

/** The people recorded on a case. Null fields are ones this reader may not have. */
export type CasePeople = {
  people: {
    person_id: string; role: string; display_name: string | null; aadhaar_last4: string | null;
    ncrb_reference: string | null; external_reference: string | null;
  }[];
  names_withheld: boolean;
  may_write: boolean;
};

/** GET /demo/roles: the demonstration accounts an administrator may step into (ADR 0055). */
export type DemoRoles = {
  acting_as: string | null;
  roles: { user_id: string; display_name: string; title: string; kind: string; place: string; organization: string }[];
};
