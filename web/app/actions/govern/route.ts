/**
 * Writes that govern a record: break-glass on a seal, disposal of a version, and moving
 * a case to its next stage.
 *
 * Form posts, same shape as `/actions/field`. The API re-authorizes every request.
 */
import { cookies } from "next/headers";

import { isCrossSite, refuse } from "../../lib/guard";
import { typedRefusal } from "../../lib/refusals";

const API_ORIGIN = process.env.ORDIN_API_ORIGIN ?? "http://127.0.0.1:8000";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MOVES = new Set(["received", "placed", "sent_out", "returned", "released", "destroyed", "lab_received"]);
const STAGES = new Set(["under_investigation", "filed", "in_trial", "closed"]);
const TAGS = new Set(["it_act", "pocso", "sexual_offence", "juvenile", "informant"]);
const BASES = new Set([
  "retention_expiry",
  "court_order",
  "erroneous_upload",
  "superseded_original",
]);

function safeReturn(value: FormDataEntryValue | null): string {
  const path = typeof value === "string" ? value : "/";
  return path.startsWith("/") && !path.startsWith("//") ? path : "/";
}

function back(path: string, error?: string): Response {
  // The query goes before any "#fragment": after it, the browser keeps it to itself and
  // the page never learns what was refused.
  const hash = path.indexOf("#");
  const [base, fragment] = hash < 0 ? [path, ""] : [path.slice(0, hash), path.slice(hash)];
  const separator = base.includes("?") ? "&" : "?";
  const target = error ? `${base}${separator}error=${encodeURIComponent(error)}${fragment}` : path;
  return new Response(null, { status: 303, headers: { location: target } });
}

export async function POST(request: Request) {
  if (isCrossSite(request)) return refuse();
  const form = await request.formData();
  const target = safeReturn(form.get("next"));
  const token = (await cookies()).get("ordin_session")?.value;
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (token) headers.cookie = `ordin_session=${token}`;

  const intent = form.get("intent");
  let path: string;
  let body: string | undefined;
  let method = "POST";

  if (intent === "break-glass") {
    const caseId = form.get("case_id");
    const justification = form.get("justification");
    const minutes = Number(form.get("minutes") ?? "60");
    if (typeof caseId !== "string" || !UUID.test(caseId)) return back(target, "input");
    if (typeof justification !== "string" || justification.trim().length < 40) {
      return back(target, "input");
    }
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 480) {
      return back(target, "input");
    }
    path = `/cases/${caseId}/break-glass`;
    body = JSON.stringify({ justification: justification.trim(), minutes });
  } else if (intent === "dispose") {
    const versionId = form.get("version_id");
    const basis = form.get("basis");
    const confirm = form.get("confirm");
    if (typeof versionId !== "string" || !UUID.test(versionId)) return back(target, "input");
    if (typeof basis !== "string" || !BASES.has(basis)) return back(target, "input");
    // The typed confirmation is re-checked here, not only by the browser's `pattern`.
    // It is a pause rather than a control - the API neither sees it nor could trust it
    // - but a pause that a form post can skip is not a pause at all.
    if (typeof confirm !== "string" || !/^v\d+$/.test(confirm.trim())) {
      return back(target, "confirm");
    }
    // The order behind it (ADR 0060). Checked again by the API; here only its length.
    const order = String(form.get("order_reference") ?? "").trim();
    if (order.length < 3 || order.length > 80) return back(target, "orderreference");
    path = `/versions/${versionId}/dispose`;
    body = JSON.stringify({ basis, order_reference: order });
  } else if (intent === "disposal-approve" || intent === "disposal-decline" || intent === "disposal-withdraw") {
    // The second person's decision (ADR 0060). The API decides who may; this only routes it.
    const proposalId = form.get("proposal_id");
    if (typeof proposalId !== "string" || !UUID.test(proposalId)) return back(target, "input");
    path = `/disposals/${proposalId}/${intent.slice("disposal-".length)}`;
  } else if (intent === "create-case") {
    // The organization and station are not sent: the API takes them from the post the
    // officer holds, so nobody can file a case into another station.
    const reference = form.get("reference");
    if (typeof reference !== "string" || reference.trim().length < 3 || reference.trim().length > 64) {
      return back(target, "badreference");
    }
    path = "/cases";
    const tags = form.getAll("offence_tags").filter((v): v is string => typeof v === "string" && TAGS.has(v));
    body = JSON.stringify({ reference: reference.trim(), sealed: form.get("sealed") === "on", offence_tags: tags });
  } else if (intent === "assign" || intent === "unassign") {
    const caseId = form.get("case_id");
    const userId = form.get("user_id");
    if (typeof caseId !== "string" || !UUID.test(caseId)) return back(target, "input");
    if (typeof userId !== "string" || !UUID.test(userId)) return back(target, "input");
    path = intent === "assign" ? `/cases/${caseId}/officers` : `/cases/${caseId}/officers/${userId}`;
    body = intent === "assign" ? JSON.stringify({ user_id: userId }) : undefined;
    method = intent === "assign" ? "POST" : "DELETE";
  } else if (intent === "level") {
    const documentId = form.get("document_id");
    const level = form.get("level");
    const reason = form.get("reason");
    if (typeof documentId !== "string" || !UUID.test(documentId)) return back(target, "input");
    if (typeof level !== "string" || !/^[0-3]$/.test(level)) return back(target, "input");
    if (typeof reason !== "string" || reason.trim().length < 10) return back(target, "reason");
    path = `/documents/${documentId}/level`;
    body = JSON.stringify({ level: Number(level), reason: reason.trim() });
  } else if (intent === "unmask") {
    const documentId = form.get("document_id");
    const caseId = form.get("case_id");
    const reason = form.get("reason");
    const minutes = Number(form.get("minutes") ?? "60");
    if (typeof reason !== "string" || reason.trim().length < 20) return back(target, "reason");
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 480) return back(target, "input");
    if (typeof documentId === "string" && UUID.test(documentId)) path = `/documents/${documentId}/unmask`;
    else if (typeof caseId === "string" && UUID.test(caseId)) path = `/cases/${caseId}/diary/unmask`;
    else return back(target, "input");
    body = JSON.stringify({ reason: reason.trim(), minutes });
  } else if (intent === "seen") {
    path = "/notices/seen";
  } else if (intent === "transfer") {
    const caseId = form.get("case_id");
    const to = form.get("to_jurisdiction_id");
    const reason = form.get("reason");
    if (typeof caseId !== "string" || !UUID.test(caseId) || typeof to !== "string" || !UUID.test(to)) return back(target, "input");
    if (typeof reason !== "string" || reason.trim().length < 20) return back(target, "reason");
    path = `/cases/${caseId}/transfer`;
    body = JSON.stringify({ to_jurisdiction_id: to, reason: reason.trim() });
  } else if (intent === "transfer-cancel" || intent === "transfer-accept" || intent === "transfer-decline") {
    const transferId = form.get("transfer_id");
    if (typeof transferId !== "string" || !UUID.test(transferId)) return back(target, "input");
    path = `/transfers/${transferId}/${intent.slice("transfer-".length)}`;
    if (intent === "transfer-decline") body = JSON.stringify({ remark: String(form.get("remark") ?? "").slice(0, 500) });
  } else if (intent === "access-give") {
    const caseId = form.get("case_id");
    const userId = form.get("user_id");
    const mode = form.get("mode");
    const purpose = form.get("purpose");
    const days = Number(form.get("days") ?? "0");
    if (typeof caseId !== "string" || !UUID.test(caseId) || typeof userId !== "string" || !UUID.test(userId)) return back(target, "input");
    if ((mode !== "assist" && mode !== "read") || typeof purpose !== "string" || purpose.trim().length < 10) return back(target, "input");
    if (!Number.isInteger(days) || days < 1 || days > 90) return back(target, "input");
    path = `/cases/${caseId}/access`;
    body = JSON.stringify({ user_id: userId, mode, purpose: purpose.trim(), days });
  } else if (intent === "access-end") {
    const caseId = form.get("case_id");
    const mode = form.get("mode");
    const recordId = form.get("record_id");
    if (typeof caseId !== "string" || !UUID.test(caseId) || typeof recordId !== "string" || !UUID.test(recordId)) return back(target, "input");
    if (mode !== "assist" && mode !== "read") return back(target, "input");
    path = `/cases/${caseId}/access/${mode}/${recordId}`;
    method = "DELETE";
  } else if (intent === "person-add") {
    const caseId = form.get("case_id");
    const personId = form.get("person_id");
    const text = (name: string) => String(form.get(name) ?? "").trim() || null;
    if (typeof caseId !== "string" || !UUID.test(caseId)) return back(target, "input");
    const last4 = text("aadhaar_last4");
    if ((text("display_name")?.length ?? 0) < 2 || !text("role") || (last4 && !/^[0-9]{4}$/.test(last4))) return back(target, "person");
    path = `/cases/${caseId}/people`;
    body = JSON.stringify({
      person_id: typeof personId === "string" && UUID.test(personId) ? personId : null,
      role: text("role"), display_name: text("display_name"), aadhaar_last4: last4,
      ncrb_reference: text("ncrb_reference"), external_reference: text("external_reference"),
    });
  } else if (intent === "person-withdraw") {
    const caseId = form.get("case_id");
    const personId = form.get("person_id");
    if (typeof caseId !== "string" || !UUID.test(caseId) || typeof personId !== "string" || !UUID.test(personId)) return back(target, "input");
    path = `/cases/${caseId}/people/${personId}`;
    method = "DELETE";
  } else if (intent === "seize") {
    const caseId = form.get("case_id");
    const description = String(form.get("description") ?? "").trim();
    const seizedOn = String(form.get("seized_on") ?? "");
    if (typeof caseId !== "string" || !UUID.test(caseId)) return back(target, "input");
    if (description.length < 3 || !/^\d{4}-\d{2}-\d{2}$/.test(seizedOn)) return back(target, "seizure");
    const optional = (name: string) => String(form.get(name) ?? "").trim().slice(0, 60) || null;
    const itemId = form.get("item_id");
    path = `/cases/${caseId}/custody`;
    body = JSON.stringify({ item_id: typeof itemId === "string" && UUID.test(itemId) ? itemId : null,
                            description: description.slice(0, 300), seized_on: seizedOn,
                            seal_no: optional("seal_no"), quantity: optional("quantity") });
  } else if (intent === "custody-move") {
    const itemId = form.get("item_id");
    const kind = String(form.get("kind") ?? "");
    if (typeof itemId !== "string" || !UUID.test(itemId) || !MOVES.has(kind)) return back(target, "input");
    const text = (name: string, most: number) => String(form.get(name) ?? "").trim().slice(0, most) || null;
    const seal = form.get("seal_intact");
    const toPost = form.get("to_post_id");
    path = `/custody/${itemId}/movements`;
    body = JSON.stringify({
      kind,
      to_post_id: kind === "sent_out" && typeof toPost === "string" && UUID.test(toPost) ? toPost : null,
      register_no: kind === "received" ? text("register_no", 40) : null,
      party: text("party", 200),
      reference: text("reference", 200),
      remark: text("remark", 500),
      seal_intact: seal === "true" ? true : seal === "false" ? false : null,
      room: text("room", 40),
      rack: text("rack", 40),
      shelf: text("shelf", 40),
    });
  } else if (intent === "bundle-send") {
    const caseId = form.get("case_id");
    const court = form.get("court_post_id");
    const versions = form.getAll("version_ids").filter((v): v is string => typeof v === "string" && UUID.test(v));
    if (typeof caseId !== "string" || !UUID.test(caseId) || typeof court !== "string" || !UUID.test(court)) return back(target, "input");
    if (versions.length === 0) return back(target, "nobundle");
    path = `/cases/${caseId}/bundles`;
    body = JSON.stringify({ court_post_id: court, version_ids: versions.slice(0, 200),
                            note: String(form.get("note") ?? "").trim().slice(0, 500) || null });
  } else if (intent === "bundle-withdraw") {
    const caseId = form.get("case_id");
    const bundleId = form.get("bundle_id");
    if (typeof caseId !== "string" || !UUID.test(caseId) || typeof bundleId !== "string" || !UUID.test(bundleId)) return back(target, "input");
    path = `/cases/${caseId}/bundles/${bundleId}`;
    method = "DELETE";
  } else if (intent === "tag") {
    const caseId = form.get("case_id");
    const tags = form.getAll("offence_tags").filter((v): v is string => typeof v === "string" && TAGS.has(v));
    if (typeof caseId !== "string" || !UUID.test(caseId) || tags.length === 0) return back(target, "input");
    path = `/cases/${caseId}/offence-tags`;
    body = JSON.stringify({ offence_tags: tags });
  } else if (intent === "reprocess") {
    const versionId = form.get("version_id");
    if (typeof versionId !== "string" || !UUID.test(versionId)) return back(target, "input");
    path = `/versions/${versionId}/reprocess`;
  } else if (intent === "move") {
    const caseId = form.get("case_id");
    const state = form.get("state");
    if (typeof caseId !== "string" || !UUID.test(caseId)) return back(target, "input");
    if (typeof state !== "string" || !STAGES.has(state)) return back(target, "input");
    // Closing is terminal: nothing moves a case out of "closed". The confirmation is
    // re-checked here for the same reason disposal's is - a pause a form post can
    // skip is not a pause.
    if (state === "closed" && form.get("confirm") !== "closed") return back(target, "confirmclose");
    path = `/cases/${caseId}/state`;
    body = JSON.stringify({ state });
  } else {
    return back(target, "input");
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${API_ORIGIN}${path}`, {
      method,
      headers,
      body,
      cache: "no-store",
    });
  } catch {
    return back(target, "unreachable");
  }

  if (upstream.status === 401) return back(target, "session");
  // 409 means different things to the two verbs, and mapping them all to one label
  // told an officer whose disposal was refused for `not_anchored` that the case was
  // already open to them. The API's `detail` is an enumerated code, so it can be
  // mapped without echoing an upstream body to the browser.
  if (upstream.status === 409) {
    let detail = "";
    try {
      const raw = ((await upstream.json()) as { detail?: unknown }).detail;
      // The completeness refusal is an object; only its enumerated reason is read.
      detail =
        raw && typeof raw === "object" ? String((raw as { reason?: unknown }).reason ?? "") : String(raw ?? "");
    } catch {
      detail = "";
    }
    if (intent === "move") return back(target, detail === "incomplete" ? "incomplete" : "badmove");
    if (intent === "custody-move") {
      return back(target, detail === "register_no_taken" ? "registertaken" : detail === "already_received" ? "already" : "badmove");
    }
    if (intent === "create-case") {
      return back(target, detail === "reference_already_used" ? "referenceused" : detail === "would_not_be_readable" ? "unreadablecase" : detail === "rank_below_required" ? "rankbelow" : "refused");
    }
    if (detail.startsWith("below_floor")) return back(target, "belowfloor");
    if (detail === "rank_below_required") return back(target, intent === "access-give" ? "rankbelowassist" : "rankbelow");
    if (detail === "level_unchanged") return back(target, "levelsame");
    if (detail === "clearance_sufficient") return back(target, "alreadyopen");
    if (detail === "case_not_sealed") return back(target, "notsealed");
    if (detail === "already_disposed") return back(target, "alreadydisposed");
    if (detail === "proposal_pending") return back(target, "proposalpending");
    if (detail === "proposal_expired") return back(target, "proposalexpired");
    if (detail === "proposal_lapsed") return back(target, "proposallapsed");
    if (detail === "proposal_not_pending") return back(target, "proposaldone");
    if (detail === "transfer_pending") return back(target, "transferpending");
    if (detail.startsWith("transfer_") || detail === "case_moved_meanwhile") return back(target, "transferdone");
    if (detail === "already_assisting") return back(target, "alreadyassisting");
    if (detail === "locked_diary_entry") return back(target, "lockeddiary");
    if (detail === "not_anchored") return back(target, "notanchored");
    if (detail === "nothing_to_reprocess") return back(target, "nothingtoreprocess");
    return back(target, "refused");
  }
  if (upstream.status === 403) {
    const detail = ((await upstream.json().catch(() => ({}))) as { detail?: unknown }).detail;
    return back(target, detail === "identity_masked" ? "masked" : detail === "viewing_as_read_only" ? "viewingas"
      : detail === "second_person_required" ? "secondperson" : detail === "not_your_proposal" ? "notyours" : "postmaynot");
  }
  if (upstream.status === 400) {
    // Enumerated refusals that say what to do differently; nothing else is read.
    const detail = String(((await upstream.json().catch(() => ({}))) as { detail?: unknown }).detail ?? "");
    const known = ["not_yourself", "same_station", "other_organization", "would_not_open", "not_a_station", "already_there",
      "order_reference_required"];
    return back(target, known.includes(detail) ? detail.replace(/_/g, "") : "refused");
  }
  if (upstream.status === 404) return back(target, "refused");
  if (upstream.status === 422) return back(target, await typedRefusal(upstream, "input"));
  if (!upstream.ok) return back(target, "refused");
  if (intent === "dispose") {
    // A proposal now (ADR 0060): nothing is destroyed until the station's SHO approves.
    const base = target.split("?")[0];
    return back(`${base}?version=${String(form.get("version_id"))}&disposal=proposed`);
  }
  if (intent === "disposal-decline" || intent === "disposal-withdraw") {
    const base = target.split("?")[0];
    const versionId = form.get("version_id");
    return back(`${base}?${typeof versionId === "string" && UUID.test(versionId) ? `version=${versionId}&` : ""}disposal=${intent === "disposal-decline" ? "declined" : "withdrawn"}`);
  }
  if (intent === "disposal-approve") {
    const base = target.split("?")[0];
    const versionId = form.get("version_id");
    // **Say what happened to the bytes, not what usually happens.** The API keeps
    // them when another surviving version shares the content address and answers
    // `bytes_destroyed: false`; this used to drop the response and redirect with a
    // bare `disposed=1`, which the page rendered as "Bytes destroyed" either way.
    // `null` is deliberate, not missing: with no sharer in this case the API will not
    // say whether the bytes went, because that would disclose other cases.
    const result = (await upstream.json().catch(() => ({}))) as { bytes_destroyed?: boolean | null };
    const outcome =
      result.bytes_destroyed === true ? "destroyed" : result.bytes_destroyed === false ? "retained" : "undisclosed";
    return back(`${base}?version=${String(versionId)}&disposed=${outcome}`);
  }
  if (intent === "create-case") {
    const created = (await upstream.json().catch(() => ({}))) as { case_id?: string };
    return created.case_id && UUID.test(created.case_id) ? back(`/cases/${created.case_id}?created=1`) : back(target);
  }
  if (intent === "level") {
    const result = (await upstream.json().catch(() => ({}))) as { readable_by_you?: boolean };
    // Raised above what this post reads: the document is gone from this person's view.
    return result.readable_by_you === false ? back("/") : back(target);
  }
  if (intent === "reprocess") {
    const base = target.split("?")[0];
    return back(`${base}?version=${String(form.get("version_id"))}&reprocessing=1`);
  }
  if (intent === "transfer-accept") {
    const result = (await upstream.json().catch(() => ({}))) as { case_id?: string };
    return result.case_id && UUID.test(result.case_id) ? back(`/cases/${result.case_id}?transferred=1`) : back(target);
  }
  if (intent.startsWith("transfer") || intent.startsWith("access")) {
    const base = target.split("?")[0].split("#")[0];
    return back(`${base}?done=${intent}`);
  }
  if (intent === "move") {
    const base = target.split("?")[0];
    return back(`${base}?moved=${encodeURIComponent(String(form.get("state")))}`);
  }
  return back(target);
}
