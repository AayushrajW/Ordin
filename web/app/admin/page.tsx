/**
 * Administration: placing accounts, designating officers, issuing grants.
 *
 * **This page renders and enforces nothing.** Every list it shows arrives already
 * decided by `require_admin` at the API, which is a policy decision made by
 * `ordin.admin`. A non-administrator reaching this URL gets `null` from every fetch and
 * sees the "not available" panel — the same thing a URL for something that does not
 * exist would produce, because the API answers 404 rather than 403.
 *
 * The three things it makes visible, in the order an administrator needs them:
 *
 *  1. **Accounts awaiting placement** — people who signed up and can do nothing yet.
 *     This is the queue, so it is first, and it says so when it is empty.
 *  2. **Every account**, with what it holds.
 *  3. **Who currently has access to what** — the question AR-14 recorded as
 *     unanswerable.
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import Shell, { PageHeader, initials } from "../components/Shell";
import { IconAlert, IconArrowRight, IconCases, IconChain, IconCheck, IconClock, IconDoc, IconKey, IconLock, IconPulse, IconSettings, IconTrash, IconUpload, IconUser, IconUsers } from "../components/icons";
import RoleFields from "../components/RoleFields";
import { AreaTitle, Empty, Notice, Stat, relative, stateLabel, STATES } from "../components/ui";
import {
  currentSubject,
  get,
  type AdminAccount,
  type AdminCase,
  type AdminRole,
  type AdminJurisdiction,
  type AdminAuditFeed,
  type AdminOrder,
  type AdminProposal,
  type CurrentAccess,
  type Oversight,
} from "../lib/api";
import { docClassLabel } from "../lib/docClass";
import { parseLanguage, pick, regional, regionalText } from "../lib/i18n";
import OrderReference from "./OrderReference";
import { FULL_AADHAAR } from "../lib/refusals";
import { language, loadLanguage, msg, rich, tx } from "../lib/tr";
import { roleTitle, disposalBasisLabel } from "../lib/labels";
import { actionLabel } from "../lib/actions";

export const dynamic = "force-dynamic";

const MESSAGES: Record<string, string> = {
  refused: msg("That was refused. Nothing changed."),
  reference_already_registered:
    msg("A case with that reference is already registered. Nothing changed."),
  no_such_jurisdiction: msg("That jurisdiction is not on record. Nothing changed."),
  no_passkey_registered: msg("That account has no passkey yet, so a fingerprint cannot be required. Nothing changed."),
  designation_would_not_open:
    msg("That designation would not open the case: a designation holds only for a post in the case's own organization and jurisdiction, with current clearance. Across organizations, issue a grant instead. Nothing changed."),
  grant_would_not_open: msg("That grant would open nothing: their post cannot hold a grant, or they reach the case already. Nothing changed."),
  case_needs_a_station: msg("A case is registered at a station, not at a subdivision or district. Nothing changed."),
  cannot_place_yourself: msg("An administrator cannot give themselves a role. Another administrator has to. Nothing changed."),
  role_does_not_sit_there: msg("That role is not held at that kind of place. Nothing changed."),
  no_organization_for_role: msg("No organization on record holds that role. Add one to config/structure.yaml. Nothing changed."),
  choose_the_organization: msg("More than one organization holds that role. Choose which. Nothing changed."),
  unknown: msg("Unrecognised action. Nothing changed."),
  cannot_designate_yourself:
    msg("An administrator cannot designate themselves on a case. Another administrator has to. Nothing changed."),
  account_holds_no_post:
    msg("That account holds no post yet. Place it first, then designate it. Nothing changed."),
  rank_not_for_post: msg("That rank is not one this post can carry. Nothing changed."),
  // The production administrator (ADR 0049).
  order_reference_required: msg("Give the office order reference the act is made under (3 to 80 characters). Nothing changed."),
  out_of_scope: msg("That is outside your area: it touches a person, post or case beyond the jurisdiction your post administers. Nothing changed."),
  self_administration: msg("An administrator cannot act on their own account or post. Another administrator has to. Nothing changed."),
  second_person_required: msg("You proposed this, so you cannot approve it. Another administrator has to. Nothing changed."),
  proposal_pending: msg("A proposal for that person or version is already waiting for approval. Approve or withdraw it first. Nothing changed."),
  proposal_not_pending: msg("That proposal has already been approved, withdrawn or lapsed. Nothing changed."),
  proposal_expired: msg("That proposal lapsed before it was approved. Propose it again if it still stands. Nothing changed."),
  not_your_proposal: msg("Only the administrator who made a proposal may withdraw it. Nothing changed."),
  second_administrator_required:
    msg("That account is an administrator's: acting on it needs a second administrator. Give the office order and it will be sent for approval. Nothing changed."),
  no_such_role: msg("That role is not one this system knows. Nothing changed."),
  full_aadhaar: FULL_AADHAAR,
  // A disposal proposal refused when it was approved (api/documents.record_disposal): the
  // proposal stays pending, so say what to do with it rather than "refused".
  already_disposed:
    msg("That version has already been disposed of, so this proposal can no longer be carried out. Its proposer should withdraw it. Nothing changed."),
  locked_diary_entry:
    msg("That version is part of a locked case-diary entry and cannot be disposed of, so this proposal can no longer be carried out. Its proposer should withdraw it. Nothing changed."),
  not_anchored:
    msg("That version is not anchored yet, and a version is disposed of only after its anchor is recorded. Approve again once it is anchored, or ask the proposer to withdraw it. Nothing changed."),
  confirm: msg("Type the version label exactly as shown to confirm the disposal. Nothing was disposed of."),
  rank_below_required:
    msg("That officer's post is below the rank this case requires: an IT Act case is investigated by an Inspector or above (IT Act 2000, s.78). Set the rank on their role, or choose another officer. Nothing changed."),
};

const DONE: Record<string, string> = {
  place: msg("Role given. It applies from their next request, and any cases waiting on that post went with it."),
  suspend: msg("Account suspended. It stops working on its next request, not at session end."),
  restore: msg("Account restored and lockout cleared. If their post was given to somebody else meanwhile, they are under Awaiting placement and need a role."),
  assign: msg("Designated. That case is now open to them."),
  unassign: msg("Designation ended. The row is kept, with its validity window closed."),
  grant: msg("Grant issued. It expires by itself."),
  revoke: msg("Grant revoked. Effective on the next request; delivered bytes are beyond reach."),
  // Registering a case anchors nothing - LocalAnchorStore anchors document versions
  // only. It appends a CASE_CREATED row to the audit chain.
  temp_password: msg("Temporary password issued - see below. It works once."),
  second_factor: msg("Fingerprint requirement updated. It applies from that account's next sign-in."),
  create_case: msg("Case registered. Its creation is recorded on the audit chain."),
  rank: msg("Rank changed."),
  proposed: msg("Sent for a second administrator's approval. Nothing changes until another administrator in your area approves it. Acts on an administrator's account always wait for a second administrator."),
  approve: msg("Approved. The act has been carried out under the proposer's office order."),
  withdraw: msg("Proposal withdrawn. Nothing changed."),
};

const ORDER_KINDS: Record<string, string> = {
  placement: msg("Placement"),
  rank: msg("Rank"),
  designation: msg("Designation"),
  undesignation: msg("Designation ended"),
  grant: msg("Grant"),
  revocation: msg("Grant revoked"),
  disposal: msg("Disposal"),
  admin_placement: msg("Administrative placement"),
  admin_account: msg("Administrator's account"),
};

const REGISTER_ORDER_HINT = {
  en: "Required when an Investigating Officer is designated with the registration.",
  hi: "पंजीकरण के साथ जाँच अधिकारी नामित करने पर आवश्यक।",
  mr: "नोंदणीसोबत तपास अधिकारी नियुक्त केल्यास आवश्यक.",
};

const ACCOUNT_ACTS: Record<string, string> = {
  temporary_password: msg("Issue a temporary password to"),
  suspend: msg("Suspend"),
  restore: msg("Restore"),
};

const BASES: Record<string, string> = {
  erroneous_upload: msg("erroneous upload"),
  superseded_original: msg("superseded original"),
  court_order: msg("court order"),
  retention_expiry: msg("retention expiry"),
};

/**
 * **What waits for a second administrator** (ADR 0049). Placing somebody on an
 * administrative post and disposing of a version are proposed by one administrator and
 * carried out only when another, in scope, approves. Whether a reader may approve is the
 * admin policy's decision at the API; the screen offers Withdraw rather than Approve to
 * the proposer only so that the obvious refusal is not one click away.
 */
function Proposals({ proposals, me }: { proposals: AdminProposal[]; me: string }) {
  const now = Date.now();
  const live = proposals.filter((p) => p.status === "pending" && Date.parse(p.expires_at) > now);
  const decided = proposals.filter((p) => !live.includes(p)).slice(0, 6);
  const who = (p: AdminProposal) => <strong className="text-ink-900">{p.user_name ?? tx("an administrator")}</strong>;
  const what = (p: AdminProposal) =>
    p.kind === "admin_account" ? (
      p.act === "second_factor" ? (
        <>{rich("{0} the fingerprint step for {1}", p.required ? tx("Require") : tx("Stop requiring"), who(p))}</>
      ) : (
        <>{rich("{0} {1}’s administrator account", tx(ACCOUNT_ACTS[p.act ?? ""] ?? "Act on"), who(p))}</>
      )
    ) : p.kind === "admin_placement" ? (
      <>
        {rich("Place {0} as {1}{2}{3}", <strong className="text-ink-900">{p.user_name ?? tx("an account")}</strong>, p.post_title ?? roleTitle(p.role_kind ?? "", language()) ?? tx("an administrator"), p.place ? <>{" "}{rich("at {0}", p.place)}</> : null, p.clearance_level ? <>{" "}{rich("· clearance {0}", p.clearance_level)}</> : null)}
      </>
    ) : (
      <>
        {rich("Dispose of {0} v{1} in {2}{3}", docClassLabel({ doc_class: p.doc_class ?? "" }, language()), p.version_no ?? "?", <span className="font-mono text-ink-900">{p.case_reference ?? tx("a case")}</span>, p.basis ? <> · {BASES[p.basis] ?? disposalBasisLabel(p.basis, language())}</> : null)}
      </>
    );
  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2 className="panel-title flex items-center gap-3">
            <span className="tile-assurance h-9 w-9"><IconUsers className="h-4 w-4" /></span>
            {rich("Waiting for a second administrator{0}", live.length > 0 && <span className="chip-caution">{live.length}</span>)}
          </h2>
          <p className="panel-sub">
            {tx("Administrative placements, acts on an administrator’s account, and disposals, in your area. One administrator proposes; another approves.")}
          </p>
        </div>
      </div>
      {live.length === 0 ? (
        <p className="flex items-center gap-3 px-5 py-6 text-sm text-ink-500">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-paper-100 text-ink-400"><IconCheck className="h-4 w-4" /></span>
          {tx("Nothing is waiting for approval.")}
        </p>
      ) : (
        <ul className="divide-y divide-paper-200">
          {live.map((p) => (
            <li key={p.proposal_id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 transition hover:bg-paper-100">
              <span className={`${p.kind === "disposal" ? "tile-documents" : "tile-cases"} h-9 w-9 shrink-0`}>
                {p.kind === "disposal" ? <IconTrash className="h-4 w-4" /> : <IconUser className="h-4 w-4" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[0.875rem] text-ink-700">{what(p)}</span>
                <span className="block text-[0.8125rem] text-ink-500">
                  {rich("Order {0} · proposed by {1} {2} · lapses {3}", <span className="font-mono text-ink-700">{p.order_reference}</span>, p.mine ? tx("you") : p.proposed_by_name ?? tx("another administrator"), relative(p.proposed_at, language()), relative(p.expires_at, language()))}
                </span>
              </span>
              {p.mine ? (
                <form method="post" action="/actions/admin">
                  <input type="hidden" name="action" value="withdraw" />
                  <input type="hidden" name="proposal_id" value={p.proposal_id} />
                  <button type="submit" className="btn-quiet px-3 py-1.5">{tx("Withdraw")}</button>
                </form>
              ) : p.user_id === me ? (
                // About the reader's own account: the policy refuses its approval
                // (self-administration), so the obvious refusal is not offered.
                <span className="text-[0.8125rem] text-ink-500">{tx("About you · another administrator approves")}</span>
              ) : p.kind === "disposal" ? (
                // Destroys stored bytes for good: the approver types the label first, as the
                // single-administrator disposal did. Checked again by the form handler.
                <form method="post" action="/actions/admin" className="flex items-center gap-2">
                  <input type="hidden" name="action" value="approve" />
                  <input type="hidden" name="kind" value="disposal" />
                  <input type="hidden" name="proposal_id" value={p.proposal_id} />
                  <input type="hidden" name="label" value={`v${p.version_no ?? ""}`} />
                  <input type="text" name="confirm" required pattern={`v${p.version_no ?? ""}`} autoComplete="off"
                    spellCheck={false} placeholder={tx("type v{0}", p.version_no ?? "")} aria-label={tx("Type v{0} to confirm the disposal", p.version_no ?? "")}
                    className="field w-28 py-1.5 font-mono text-[0.8125rem]" />
                  <button type="submit" className="btn-danger px-3 py-1.5">{tx("Approve disposal")}</button>
                </form>
              ) : (
                <form method="post" action="/actions/admin">
                  <input type="hidden" name="action" value="approve" />
                  <input type="hidden" name="proposal_id" value={p.proposal_id} />
                  <button type="submit" className="btn-primary px-3 py-1.5">{tx("Approve")}</button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
      {decided.length > 0 && (
        <details className="border-t border-paper-200 px-5 py-3 text-[0.8125rem] text-ink-500">
          <summary className="cursor-pointer font-medium text-ink-600">{tx("Recently decided")}</summary>
          <ul className="mt-2 space-y-1.5">
            {decided.map((p) => (
              <li key={p.proposal_id}>
                {rich("{0} {1} · order {2}{3}{4}", <span className={p.status === "approved" ? "chip-verified" : "chip-draft"}>{p.status}</span>, what(p), <span className="font-mono">{p.order_reference}</span>, p.decided_by_name && p.status === "approved" ? <>{" "}{rich("· approved by {0}", p.decided_by_name)}</> : null, p.decided_at ? <> {relative(p.decided_at, language())}</> : null)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** The office orders behind recent acts in this administrator's area, newest first. */
function RecentOrders({ orders }: { orders: AdminOrder[] }) {
  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2 className="panel-title flex items-center gap-3">
            <span className="tile-audit h-9 w-9"><IconDoc className="h-4 w-4" /></span>
            {tx("Recent office orders")}
          </h2>
          <p className="panel-sub">{tx("The order each act was made under, kept beside it and never edited.")}</p>
        </div>
      </div>
      {orders.length === 0 ? (
        <p className="px-5 py-6 text-sm text-ink-500">{tx("No office order is recorded in your area yet.")}</p>
      ) : (
        <ul className="max-h-80 divide-y divide-paper-200 overflow-y-auto">
          {orders.map((o) => (
            <li key={o.order_id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 text-[0.8125rem] transition hover:bg-paper-100">
              <span className="flex min-w-0 items-center gap-2.5">
                <span className="rounded border border-paper-300 bg-paper-100 px-1.5 py-0.5 text-[0.75rem] font-semibold text-ink-800">
                  {tx(ORDER_KINDS[o.kind] ?? o.kind)}
                </span>
                <span className="truncate font-mono text-ink-900">{o.reference}</span>
              </span>
              <span className="shrink-0 text-[0.75rem] text-ink-500">
                {o.issued_by_name ?? tx("an administrator")} · {relative(o.at, language())}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A section heading led by its area tile: people and cases indigo, access emerald, audit slate. */
function SectionHead({ tile, icon, title, aside }: {
  tile: string; icon: React.ReactNode; title: React.ReactNode; aside?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="flex items-center gap-3 font-display text-[1.3rem] font-semibold tracking-tight text-ink-900">
        <span className={`${tile} h-10 w-10 shadow-card`}>{icon}</span>
        {title}
      </h2>
      {aside}
    </div>
  );
}

/** One row of "Needs attention": what is wrong, about whom, and the action that fixes it. */
function AttentionRow({ tone, title, detail, action }: {
  tone: "danger" | "caution" | "signal";
  title: React.ReactNode;
  detail?: React.ReactNode;
  action?: React.ReactNode;
}) {
  const dot = { danger: "bg-danger-500", caution: "bg-caution-500", signal: "bg-signal-500" }[tone];
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 transition hover:bg-paper-100">
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ring-4 ring-white ${dot}`} />
      <span className="min-w-0 flex-1">
        <span className="block text-[0.875rem] font-medium text-ink-900">{title}</span>
        {detail && <span className="block text-[0.8125rem] text-ink-500">{detail}</span>}
      </span>
      {action}
    </li>
  );
}

function PostButton({ action, fields, label, danger = false }: {
  action: string; fields: Record<string, string>; label: string; danger?: boolean;
}) {
  return (
    <form method="post" action="/actions/admin">
      <input type="hidden" name="action" value={action} />
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <button type="submit" className={`${danger ? "btn-danger" : "btn-quiet"} px-3 py-1.5`}>{label}</button>
    </form>
  );
}

/**
 * **What needs the administrator, computed rather than left to be noticed.** The
 * screen listed every account and every live access row and left the reader to spot
 * the case nobody could work, the unused account still holding access, the grant
 * about to lapse mid-prosecution. GET /admin/oversight answers those; each row carries
 * the action that resolves it where one exists.
 */
function NeedsAttention({ o }: { o: Oversight }) {
  const t = o.thresholds;
  const items: React.ReactNode[] = [];
  for (const c of o.unassigned_cases) {
    items.push(
      <AttentionRow key={`u-${c.case_id}`} tone="danger"
        title={<>{rich("Nobody is designated on {0}", <span className="font-mono">{c.reference}</span>)}</>}
        detail={tx("{0} · nobody is investigating it yet", stateLabel(c.state, language()))}
        action={<a href="#designate" className="btn-quiet px-3 py-1.5">{tx("Designate")}{" "}<IconArrowRight className="h-3 w-3" /></a>} />,
    );
  }
  for (const u of o.suspended_with_designations) {
    items.push(
      <AttentionRow key={`s-${u.user_id}`} tone="caution"
        title={<>{rich("{0} is suspended but still designated on {1} {2}", u.display_name, u.case_count, u.case_count === 1 ? tx("case") : tx("cases"))}</>}
        detail={tx("Their designations admit nothing while suspended; end them or restore the account")}
        action={<a href="#access" className="btn-quiet px-3 py-1.5">{tx("Review")}{" "}<IconArrowRight className="h-3 w-3" /></a>} />,
    );
  }
  for (const u of o.locked_accounts) {
    items.push(
      <AttentionRow key={`l-${u.user_id}`} tone="caution"
        title={<>{rich("{0} is locked out after repeated failed sign-ins", u.display_name)}</>}
        detail={tx("Unlocks by itself {0}", relative(u.locked_until, language()))}
        action={<PostButton action="restore" fields={{ user_id: u.user_id }} label={tx("Unlock now")} />} />,
    );
  }
  for (const u of o.clearance_lapsing) {
    items.push(
      <AttentionRow key={`c-${u.user_id}`} tone="caution"
        title={<>{rich("{0}’s clearance lapses {1}", u.display_name, relative(u.clearance_valid_to, language()))}</>}
        detail={tx("A lapsed clearance closes every case its holder works, all at once")} />,
    );
  }
  for (const g of o.grants_expiring) {
    items.push(
      <AttentionRow key={`g-${g.grant_id}`} tone="signal"
        title={<>{rich("{0}’s grant on {1} expires {2}", g.display_name, <span className="font-mono">{g.reference}</span>, relative(g.expires_at, language()))}</>}
        detail={tx("Issue a new grant if the purpose still stands; grants are never extended in place")} />,
    );
  }
  for (const u of o.dormant_with_access) {
    items.push(
      <AttentionRow key={`d-${u.user_id}`} tone="signal"
        title={<>{rich("{0} holds live access but {1}", u.display_name, u.last_login_at ? tx("last signed in {0}", relative(u.last_login_at, language())) : tx("has never signed in"))}</>}
        detail={tx("{0} designation{1} · {2} grant{3} · unused access is access nobody would notice being misused", u.live_designations, u.live_designations === 1 ? "" : "s", u.live_grants, u.live_grants === 1 ? "" : "s")}
        action={<PostButton action="suspend" fields={{ user_id: u.user_id }} label={tx("Suspend")} danger />} />,
    );
  }
  if (o.awaiting_placement > 0) {
    items.push(
      <AttentionRow key="await" tone="signal"
        title={tx("{0} {1} waiting to be placed", o.awaiting_placement, o.awaiting_placement === 1 ? tx("account is") : tx("accounts are"))}
        action={<a href="#awaiting" className="btn-quiet px-3 py-1.5">{tx("Place")}{" "}<IconArrowRight className="h-3 w-3" /></a>} />,
    );
  }
  if (o.stalled_documents > 0) {
    items.push(
      <AttentionRow key="stalled" tone="caution"
        title={tx("{0} {1} stopped processing", o.stalled_documents, o.stalled_documents === 1 ? tx("document has") : tx("documents have"))}
        detail={tx("An officer on the case can retry from the document page; an administrator cannot open it")} />,
    );
  }

  // Stage counts per station, as a small matrix.
  const stations = [...new Set(o.cases_by_stage.map((r) => r.jurisdiction))];
  const count = (j: string, st: string) => o.cases_by_stage.find((r) => r.jurisdiction === j && r.state === st)?.count ?? 0;

  return (
    <section id="attention" className="mt-8 grid gap-6 xl:grid-cols-2">
      <div className="panel">
        <div className="panel-head">
          <div>
            <h2 className="panel-title flex items-center gap-3">
              <span className="tile-alerts h-9 w-9"><IconAlert className="h-4 w-4" /></span>{" "}{rich("Needs attention{0}", items.length > 0 && <span className="chip-caution">{items.length}</span>)}
            </h2>
            <p className="panel-sub">
              {rich("Computed from accounts, access and case references only - never case content. Dormant means no sign-in for {0} days.", t.dormant_days)}
            </p>
          </div>
        </div>
        {items.length === 0 ? (
          <p className="flex items-center gap-3 px-5 py-6 text-sm text-verified-700">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-verified-100"><IconCheck className="h-4 w-4" /></span>{" "}{tx("Nothing needs attention. Every open case has an officer, and no access is lapsing or unused.")}
          </p>
        ) : (
          <ul className="divide-y divide-paper-200">{items}</ul>
        )}
      </div>

      <div className="panel">
        <div className="panel-head">
          <div>
            <h2 className="panel-title flex items-center gap-3"><span className="tile-cases h-9 w-9"><IconCases className="h-4 w-4" /></span>{tx("Cases by stage")}</h2>
            <p className="panel-sub">{tx("Counts per station; references only.")}</p>
          </div>
        </div>
        {stations.length === 0 ? (
          <p className="px-5 py-6 text-sm text-ink-500">{tx("No case is registered yet.")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-register">
              <thead>
                <tr>
                  <th>{tx("Station")}</th>
                  {STATES.map((st) => <th key={st.key} className="!px-2 text-right">{st.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {stations.map((j) => (
                  <tr key={j}>
                    <td className="whitespace-nowrap font-medium text-ink-800">{j}</td>
                    {STATES.map((st) => {
                      const n = count(j, st.key);
                      return <td key={st.key} className={`num !px-2 text-right ${n ? "font-semibold text-ink-900" : "text-ink-400"}`}>{n}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; done?: string }>;
}) {
  await loadLanguage();
  // The regional subtitle in the reader's language (ADR 0045); Hindi for an English reader, as before.
  const lang = parseLanguage((await cookies()).get("ordin_lang")?.value);
  const headerRegional = regional(lang) ?? "hi";
  const { error, done } = await searchParams;
  const tempRaw = (await cookies()).get("ordin_temp_pw")?.value;
  let issuedTemp: { user_id: string; password: string } | null = null;
  try {
    issuedTemp = done === "temp_password" && tempRaw ? JSON.parse(tempRaw) : null;
  } catch {
    issuedTemp = null;
  }
  const subject = await currentSubject();
  if (!subject) redirect("/login");

  const [accounts, roles, cases, access, jurisdictions, auditFeed, oversight, proposals, orders] = await Promise.all([
    get<AdminAccount[]>("/admin/users"),
    get<AdminRole[]>("/admin/roles"),
    get<AdminCase[]>("/admin/cases"),
    get<CurrentAccess>("/admin/access"),
    get<AdminJurisdiction[]>("/admin/jurisdictions"),
    get<AdminAuditFeed>("/admin/audit-feed"),
    get<Oversight>("/admin/oversight"),
    get<AdminProposal[]>("/admin/proposals"),
    get<AdminOrder[]>("/admin/orders?limit=20"),
  ]);

  if (accounts === null) {
    return (
      <Shell subject={subject} returnTo="/admin" active="admin">
        <PageHeader crumbs={[{ label: tx("Administration") }]} title={<AreaTitle tile="tile-assurance" icon={<IconSettings className="h-6 w-6" />}>{tx("Not available")}</AreaTitle>} />
        <div className="mx-auto max-w-[88rem] px-6 py-6 lg:px-10">
          <Empty title={tx("There is no administration here for this identity")}>
            {tx("It does not exist, or you may not reach it — deliberately indistinguishable.")}
          </Empty>
        </div>
      </Shell>
    );
  }

  const waiting = accounts.filter((a) => !a.placed);
  const placed = accounts.filter((a) => a.placed);

  return (
    <Shell
      subject={subject}
      returnTo="/admin"
      active="admin"
      voice={{
        briefing: {
          en:
            `Administration. ${accounts.length} accounts, ${waiting.length} awaiting placement. ` +
            `${access?.designations.length ?? 0} live designations and ` +
            `${access?.grants.length ?? 0} live grants. This screen reads no case content.`,
          hi:
            `प्रशासन। ${accounts.length} खाते, ${waiting.length} तैनाती की प्रतीक्षा में। ` +
            `${access?.designations.length ?? 0} सक्रिय पदनाम और ` +
            `${access?.grants.length ?? 0} सक्रिय स्वीकृतियाँ। यह स्क्रीन किसी मुक़दमे की सामग्री नहीं पढ़ती।`,
          mr:
            `प्रशासन. ${accounts.length} खाती, ${waiting.length} नियुक्तीच्या प्रतीक्षेत. ` +
            `${access?.designations.length ?? 0} सक्रिय पदनामे आणि ` +
            `${access?.grants.length ?? 0} सक्रिय परवानग्या. ही स्क्रीन कोणत्याही प्रकरणाचा मजकूर वाचत नाही.`,
        },
      }}
    >
      <PageHeader
        crumbs={[{ label: tx("Administration") }]}
        eyebrow={tx("Accounts · designations · grants")}
        title={<AreaTitle tile="tile-cases" icon={<IconUsers className="h-6 w-6" />}><span className="em">{tx("Administration")}</span></AreaTitle>}
        hindi={regionalText({ en: "Administration", hi: "प्रशासन", mr: "प्रशासन" }, headerRegional)}
        meta={tx("Placing accounts, designating officers and issuing grants. Nothing here reads a case: an administrator decides who may look, and does not look.")}
        actions={
          <div className="flex flex-wrap gap-2">
            <a href="/admin/people" className="btn-quiet"><IconUsers className="h-4 w-4" />{subject.exploring ? tx("Officers, ranks and view as") : tx("Officers and ranks")}</a>
            <a href="/admin/disposal" className="btn-quiet"><IconTrash className="h-4 w-4" />{tx("Dispose of a document")}</a>
          </div>
        }
      />

      <div className="mx-auto max-w-[88rem] px-6 py-6 lg:px-10">
      {done && DONE[done] && <Notice tone="verified" title={tx(DONE[done])} />}
      {/* Slice 13. Held for two minutes in an httpOnly cookie scoped to /admin, never in
          the URL, so it reaches no history, log or referrer. */}
      {issuedTemp && (
        <div className="relative mt-4 overflow-hidden rounded-2xl border border-caution-200 bg-caution-50 px-6 py-5 shadow-card before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-caution-400 before:content-['']">
          <p className="section-title text-caution-900">
            {rich("Temporary password for {0}", accounts.find((x) => x.user_id === issuedTemp.user_id)?.display_name ?? tx("the account"))}
          </p>
          <p className="mt-2 select-all font-mono text-lg tracking-wider text-ink-900">{issuedTemp.password}</p>
          <p className="mt-2 text-[0.8125rem] leading-snug text-caution-800">
            {tx("Give it to them in person or over the phone - not by e-mail or chat. It works once: they must choose their own password the moment they sign in. Their other sessions have already been signed out. This box disappears in two minutes.")}
          </p>
        </div>
      )}
      {error && <Notice tone="danger" title={tx(MESSAGES[error] ?? MESSAGES.refused)} />}

      <div className="mt-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {/* "Operational" counted suspended accounts: placed means only that a post is set. */}
        <Stat
          label={tx("Accounts")}
          tile="tile-cases"
          icon={<IconUsers className="h-4 w-4" />}
          value={accounts.length}
          hint={tx("{0} active · {1} suspended · {2} awaiting placement", placed.filter((a) => a.is_active).length, placed.filter((a) => !a.is_active).length, waiting.length)}
        />
        <Stat
          label={tx("Cases registered")}
          tile="tile-cases"
          icon={<IconCases className="h-4 w-4" />}
          value={(cases ?? []).length}
          hint={tx("{0} jurisdictions on record", (jurisdictions ?? []).length)}
        />
        <Stat
          label={tx("Live access")}
          tile="tile-audit"
          icon={<IconKey className="h-4 w-4" />}
          value={(access?.designations.length ?? 0) + (access?.grants.length ?? 0)}
          hint={tx("{0} designations · {1} grants", access?.designations.length ?? 0, access?.grants.length ?? 0)}
        />
        {/* The total comes from the API under the same filter as the rows. Was
            "Immutable SHA-256 Merkle chain": not a Merkle tree, and not immutable -
            append-only, enforced by the app role holding no UPDATE or DELETE grant. */}
        <Stat
          label={tx("Administrative audit rows")}
          tile="tile-assurance"
          icon={<IconChain className="h-4 w-4" />}
          value={auditFeed?.total ?? 0}
          hint={tx("Latest {0} shown · append-only, hash-chained", auditFeed?.entries.length ?? 0)}
        />
      </div>

      <nav aria-label={tx("On this page")} className="jump-nav mt-6">
        {oversight && <a href="#attention">{tx("Needs attention")}</a>}
        {proposals && <a href="#proposals">{tx("Second approval")}</a>}
        <a href="#register">{tx("Register a case")}</a>
        <a href="#awaiting">{tx("Awaiting placement")}</a>
        <a href="#accounts">{tx("Accounts")}</a>
        <a href="#designate">{tx("Designate and grant")}</a>
        <a href="#access">{tx("Who holds access")}</a>
        <a href="#audit">{tx("Audit trail")}</a>
      </nav>

      {oversight && <NeedsAttention o={oversight} />}

      {(proposals || orders) && (
        <section id="proposals" className="scroll-mt-6 mt-8 grid gap-6 xl:grid-cols-2">
          {proposals && <Proposals proposals={proposals} me={subject.user_id} />}
          {orders && <RecentOrders orders={orders} />}
        </section>
      )}

      {/* Case Docket Registration */}
      <section id="register" className="scroll-mt-6 mt-8">
        <SectionHead tile="tile-cases" icon={<IconCases className="h-5 w-5" />} title={tx("Register a case")} />
        <p className="mt-1 max-w-3xl text-[0.875rem] leading-relaxed text-ink-500">
          {tx("Register a case record in Ordin, bound to a station jurisdiction, and optionally designate an initial Investigating Officer.")}
        </p>

        <form method="post" action="/actions/admin" className="surface relative mt-4 overflow-hidden px-6 py-5 before:absolute before:inset-x-0 before:top-0 before:h-1 before:bg-gradient-to-r before:from-ink-700 before:via-ink-500 before:to-indigo-300 before:content-['']">
          <input type="hidden" name="action" value="create_case" />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 items-end">
            <label className="block">
              <span className="mb-1 block text-[0.75rem] font-semibold text-ink-600">
                {tx("Case Reference")}
              </span>
              <input
                type="text"
                name="reference"
                required
                placeholder="C.R. 145/2026"
                className="field w-full font-mono"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[0.75rem] font-semibold text-ink-600">
                {tx("Jurisdiction / Station")}
              </span>
              <select name="jurisdiction_id" required className="field w-full">
                {(jurisdictions ?? []).filter((j) => j.level === "station").map((j) => (
                  <option key={j.jurisdiction_id} value={j.jurisdiction_id}>
                    {j.name} ({j.code})
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[0.75rem] font-semibold text-ink-600">
                {tx("Classification & Seal")}
              </span>
              <select name="access_class" className="field w-full">
                <option value="normal">{tx("Normal (Standard Case Record)")}</option>
                <option value="sealed">{tx("Sealed (designation or grant, plus clearance 3 or a declared break-glass)")}</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[0.75rem] font-semibold text-ink-600">
                {tx("Investigating Officer")}
              </span>
              <select name="assigned_user_id" className="field w-full">
                <option value="">{tx("— Assign Later —")}</option>
                {/* The API refuses self-designation (cannot_designate_yourself), so it is not offered. */}
                {placed.filter((a) => a.is_active && a.user_id !== subject.user_id && a.may_be_designated).map((a) => (
                  <option key={a.user_id} value={a.user_id}>
                    {a.display_name} ({a.post_title}{a.jurisdiction ? `, ${a.jurisdiction}` : ""})
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
            <OrderReference lang={lang} required={false} className="min-w-[16rem] max-w-sm flex-1"
              hint={pick(REGISTER_ORDER_HINT, lang, " / ")} />
            <button type="submit" className="btn-primary flex items-center gap-2">
              <IconCases className="h-4 w-4" />
              <span>{tx("Register Case Docket")}</span>
            </button>
          </div>
        </form>
      </section>

      {/* 1. The queue. */}
      <section id="awaiting" className="scroll-mt-6 mt-10">
        <SectionHead tile="tile-cases" icon={<IconUser className="h-5 w-5" />} title={tx("Awaiting placement")}
          aside={<span className={waiting.length === 0 ? "chip-draft" : "chip-caution"}>
            {waiting.length === 0 ? tx("nobody") : tx("{0} waiting", waiting.length)}
          </span>} />
        <p className="mt-1 max-w-3xl text-[0.875rem] leading-relaxed text-ink-500">
          {tx("These accounts exist and hold no post, so they have no organization, no jurisdiction and no clearance, and can open nothing at all. Give each one a role and the place they hold it; what the role opens is shown as you choose.")}
        </p>

        {waiting.length === 0 ? (
          <div className="surface-quiet mt-4 flex items-center gap-3 border-dashed px-5 py-6 text-[0.875rem] text-ink-500">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-ink-400 shadow-card"><IconCheck className="h-4 w-4" /></span>
            {rich("Nobody is waiting. Accounts appear here when somebody requests one at {0}.", <span className="kbd">{tx("/signup")}</span>)}
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {waiting.map((a) => (
              <form
                key={a.user_id}
                method="post"
                action="/actions/admin"
                className="surface relative flex flex-wrap items-end gap-4 overflow-hidden px-5 py-4 pl-6 transition hover:shadow-lift before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-gradient-to-b before:from-ink-400 before:to-ink-700 before:content-['']"
              >
                <input type="hidden" name="action" value="place" />
                <input type="hidden" name="user_id" value={a.user_id} />
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-ink-100 to-ink-200 text-[0.8125rem] font-semibold text-ink-800 ring-1 ring-ink-200">
                  {initials(a.display_name)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[0.9rem] font-semibold text-ink-900">{a.display_name}</p>
                  <p className="truncate text-[0.8125rem] text-ink-500">{a.email}</p>
                </div>
                <RoleFields roles={roles ?? []} />
                <OrderReference lang={lang} className="min-w-[14rem]" />
                <button type="submit" className="btn-primary">
                  {tx("Give role")}{" "}<IconArrowRight className="h-4 w-4" />
                </button>
              </form>
            ))}
          </div>
        )}
      </section>

      {/* 2. Everyone. */}
      <section id="accounts" className="scroll-mt-6 mt-10">
        <SectionHead tile="tile-cases" icon={<IconUsers className="h-5 w-5" />} title={tx("Accounts")}
          aside={<span className="chip-ink">{rich("{0} placed", placed.length)}</span>} />
        <div className="panel mt-4 overflow-x-auto">
          <table className="table-register">
            <thead>
              <tr>
                <th>{tx("Person")}</th>
                <th>{tx("Post")}</th>
                <th>{tx("Clearance")}</th>
                <th>{tx("Live access")}</th>
                <th>{tx("Last seen")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {placed.map((a) => (
                <tr key={a.user_id} className={a.is_active ? "" : "opacity-55"}>
                  <td className="align-top">
                    <div className="flex items-start gap-3">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-ink-100 text-[0.75rem] font-semibold text-ink-700">{initials(a.display_name)}</span>
                      <div className="min-w-0">
                        <p className="font-semibold text-ink-900">{a.display_name}</p>
                        <p className="text-[0.8125rem] text-ink-500">{a.email ?? tx("no email on file")}</p>
                      </div>
                    </div>
                  </td>
                  <td className="align-top text-ink-600">
                    {a.post_title}
                    <span className="block text-ink-400">{[a.jurisdiction, a.organization].filter(Boolean).join(" · ")}</span>
                    {a.is_administrative && (
                      <span className="chip-accent mt-1 inline-flex">
                        <IconLock className="h-3 w-3" />{" "}{tx("administrative")}
                      </span>
                    )}
                  </td>
                  <td className="align-top text-ink-600">{a.clearance_level}</td>
                  <td className="align-top text-ink-600">
                    {(() => {
                      // Matched on user_id. Matching on display_name merged two officers who
                      // share a name and showed each of them the other's access.
                      const d = (access?.designations ?? []).filter((x) => x.user_id === a.user_id).length;
                      const g = (access?.grants ?? []).filter((x) => x.user_id === a.user_id).length;
                      if (!d && !g) return <span className="text-ink-400">{tx("none in force")}</span>;
                      return (
                        <span>
                          {d ? <span className="block">{rich("{0} designation{1}", d, d === 1 ? "" : "s")}</span> : null}
                          {g ? <span className="block">{rich("{0} grant{1}", g, g === 1 ? "" : "s")}</span> : null}
                        </span>
                      );
                    })()}
                  </td>
                  <td className="align-top text-ink-500">
                    {a.last_login_at ? relative(a.last_login_at, lang) : tx("never")}
                    {(a.passkeys ?? 0) > 0 && (
                      <span className="mt-1 block text-[0.75rem] text-ink-500">
                        {rich("{0} passkey{1}{2}", a.passkeys, a.passkeys === 1 ? "" : "s", a.second_factor_required ? ` ${tx("· fingerprint required")}` : "")}
                      </span>
                    )}
                    {a.locked && (
                      <span className="chip-caution mt-1 inline-flex">
                        <IconLock className="h-3 w-3" />{" "}{tx("locked")}
                      </span>
                    )}
                  </td>
                  {/* Suspension used to be one-way: a suspended row rendered static
                      text and nothing on this screen set is_active back. A misclick on
                      a dense table with no confirmation needed a psql UPDATE to undo.
                      The same control clears a lockout, which also had no button -
                      eight wrong guesses by anybody held a named officer out for
                      fifteen minutes, renewably, and the badge below just said so. */}
                  <td className="space-y-1.5 text-right align-top">
                    {a.email && a.user_id !== subject.user_id && (
                      <details className="text-left">
                        <summary className="btn-quiet inline-flex cursor-pointer list-none px-3 py-1.5">{tx("Change role")}</summary>
                        <form method="post" action="/actions/admin" className="mt-2 flex w-72 flex-col gap-3 rounded-2xl border border-paper-300 bg-paper-100 p-4 shadow-lift">
                          <input type="hidden" name="action" value="place" />
                          <input type="hidden" name="user_id" value={a.user_id} />
                          <RoleFields roles={roles ?? []} clearance={a.clearance_level} keepRank />
                          <OrderReference lang={lang} />
                          <p className="text-[0.75rem] leading-snug text-ink-500">
                            {rich("Ends what their present post opens, on their next request.{0}", a.is_active ? "" : ` ${tx("Also restores this account.")}`)}
                          </p>
                          <button type="submit" className="btn-primary justify-center">{tx("Change role")}</button>
                        </form>
                      </details>
                    )}
                    {/* ADR 0036. Only offered once the account has a passkey: requiring
                        one it cannot present would lock it out (the API refuses too). */}
                    {(a.passkeys ?? 0) > 0 && (
                      <form method="post" action="/actions/admin">
                        <input type="hidden" name="action" value="second_factor" />
                        <input type="hidden" name="user_id" value={a.user_id} />
                        <input type="hidden" name="required" value={a.second_factor_required ? "false" : "true"} />
                        {a.is_administrative && <OrderReference lang={lang} compact className="mb-1 block" />}
                        <button type="submit" className="btn-quiet px-3 py-1.5">
                          {a.second_factor_required ? tx("Stop requiring fingerprint") : tx("Require fingerprint")}
                        </button>
                      </form>
                    )}
                    {a.is_active && a.user_id !== subject.user_id && a.email && (
                      <form method="post" action="/actions/admin">
                        <input type="hidden" name="action" value="temp_password" />
                        <input type="hidden" name="user_id" value={a.user_id} />
                        {a.is_administrative && <OrderReference lang={lang} compact className="mb-1 block" />}
                        <button type="submit" className="btn-quiet px-3 py-1.5">{tx("Temporary password")}</button>
                      </form>
                    )}
                    {a.is_active && a.user_id !== subject.user_id && (
                      <form method="post" action="/actions/admin">
                        <input type="hidden" name="action" value="suspend" />
                        <input type="hidden" name="user_id" value={a.user_id} />
                        {a.is_administrative && <OrderReference lang={lang} compact className="mb-1 block" />}
                        <button type="submit" className="btn-danger px-3 py-1.5">
                          {tx("Suspend")}
                        </button>
                      </form>
                    )}
                    {!a.is_active && (
                      <form method="post" action="/actions/admin" className="space-y-1">
                        <input type="hidden" name="action" value="restore" />
                        <input type="hidden" name="user_id" value={a.user_id} />
                        {a.is_administrative && <OrderReference lang={lang} compact className="mb-1 block" />}
                        <span className="chip-draft">{tx("suspended")}</span>
                        <button type="submit" className="btn-quiet w-full px-3 py-1.5">
                          {tx("Restore")}
                        </button>
                      </form>
                    )}
                    {a.is_active && a.locked && (
                      <form method="post" action="/actions/admin">
                        <input type="hidden" name="action" value="restore" />
                        <input type="hidden" name="user_id" value={a.user_id} />
                        {a.is_administrative && <OrderReference lang={lang} compact className="mb-1 block" />}
                        <button type="submit" className="btn-quiet px-3 py-1.5">
                          {tx("Clear lockout")}
                        </button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 3. Designations and grants. */}
      <section id="designate" className="scroll-mt-6 mt-10 grid gap-6 lg:grid-cols-2">
        <div>
          <SectionHead tile="tile-cases" icon={<IconCases className="h-5 w-5" />} title={tx("Designate on a case")} />
          <p className="mt-1 max-w-3xl text-[0.875rem] leading-relaxed text-ink-500">
            {tx("A designation is decisive and bounded: the officer must also be in the case's organization and jurisdiction, or the rule does not hold.")}
          </p>
          <form method="post" action="/actions/admin" className="surface relative mt-4 space-y-3 overflow-hidden px-5 py-5 before:absolute before:inset-x-0 before:top-0 before:h-1 before:bg-gradient-to-r before:from-ink-700 before:to-indigo-300 before:content-['']">
            <input type="hidden" name="action" value="assign" />
            <label className="block">
              <span className="mb-1 block text-[0.75rem] font-semibold text-ink-600">
                {tx("Officer")}
              </span>
              <select name="user_id" required className="field w-full">
                {placed
                  .filter((a) => a.is_active && a.user_id !== subject.user_id && a.may_be_designated)
                  .map((a) => (
                    <option key={a.user_id} value={a.user_id}>
                      {a.display_name} — {a.post_title}{a.jurisdiction ? `, ${a.jurisdiction}` : ""}
                    </option>
                  ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[0.75rem] font-semibold text-ink-600">
                {tx("Case")}
              </span>
              <select name="case_id" required className="field w-full">
                {(cases ?? []).map((c) => (
                  <option key={c.case_id} value={c.case_id}>
                    {c.reference}
                    {c.is_sealed ? ` ${tx("— sealed")}` : ""}
                  </option>
                ))}
              </select>
            </label>
            <OrderReference lang={lang} />
            <button type="submit" className="btn-primary w-full justify-center">
              {tx("Designate")}
            </button>
          </form>
        </div>

        <div>
          <SectionHead tile="tile-audit" icon={<IconKey className="h-5 w-5" />} title={tx("Issue a grant")} />
          <p className="mt-1 max-w-3xl text-[0.875rem] leading-relaxed text-ink-500">
            {tx("The only route across an organization boundary. Purpose-limited, expiring, and never to yourself — refused here as well as by the policy at read time.")}
          </p>
          <form method="post" action="/actions/admin" className="surface relative mt-4 space-y-3 overflow-hidden px-5 py-5 before:absolute before:inset-x-0 before:top-0 before:h-1 before:bg-gradient-to-r before:from-emerald-600 before:to-emerald-300 before:content-['']">
            <input type="hidden" name="action" value="grant" />
            <label className="block">
              <span className="mb-1 block text-[0.75rem] font-semibold text-ink-600">
                {tx("Grantee")}
              </span>
              <select name="user_id" required className="field w-full">
                {placed
                  .filter((a) => a.is_active && a.user_id !== subject.user_id && a.may_hold_grant)
                  .map((a) => (
                    <option key={a.user_id} value={a.user_id}>
                      {a.display_name} — {a.post_title}, {a.organization}
                    </option>
                  ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[0.75rem] font-semibold text-ink-600">
                {tx("Case")}
              </span>
              <select name="case_id" required className="field w-full">
                {(cases ?? []).map((c) => (
                  <option key={c.case_id} value={c.case_id}>
                    {c.reference}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-[1fr_7rem] gap-3">
              <label className="block">
                <span className="mb-1 block text-[0.75rem] font-semibold text-ink-600">
                  {tx("Purpose")}
                </span>
                <input
                  name="purpose"
                  required
                  minLength={3}
                  maxLength={200}
                  placeholder={tx("charge-sheet preparation")}
                  className="field w-full"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[0.75rem] font-semibold text-ink-600">
                  {tx("Days")}
                </span>
                <input
                  type="number"
                  name="days"
                  defaultValue={30}
                  min={1}
                  max={365}
                  className="field w-full"
                />
              </label>
            </div>
            <OrderReference lang={lang} />
            <button type="submit" className="btn-primary w-full justify-center">
              {tx("Issue grant")}
            </button>
          </form>
        </div>
      </section>

      {/* Who currently holds access — AR-14. */}
      <section id="access" className="scroll-mt-6 mt-10">
        <SectionHead tile="tile-audit" icon={<IconKey className="h-5 w-5" />} title={tx("Who holds access now")} />
        <p className="mt-1 max-w-3xl text-[0.875rem] leading-relaxed text-ink-500">
          {tx("Both routes, live. The threat model recorded the absence of this answer as an accepted risk; it is answerable here.")}
        </p>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div className="surface relative overflow-hidden px-5 py-4 pl-6 before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-emerald-500 before:content-['']">
            <div className="flex items-center justify-between gap-3">
              <p className="section-title">{tx("Designations (station officers, and help from other stations)")}</p>
              <span className="chip-verified">{tx("Full Document Access")}</span>
            </div>
            {(access?.designations.length ?? 0) === 0 ? (
              <p className="mt-2 text-[0.875rem] text-ink-500">{tx("None in force.")}</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {access!.designations.map((d) => (
                  <li key={`${d.case_id}-${d.user_id}`} className="flex items-center justify-between gap-3 rounded-xl px-2 py-1.5 text-[0.875rem] transition hover:bg-paper-100">
                    <span className="min-w-0">
                      <span className="block font-semibold text-ink-900">{d.display_name}</span>
                      <span className="font-mono text-[0.8125rem] text-ink-500">{d.reference}</span>
                      {d.order_reference && <span className="block text-[0.75rem] text-ink-400">{rich("Order {0}", <span className="font-mono">{d.order_reference}</span>)}</span>}
                    </span>
                    {/* **There was no way to end a designation from this screen**: the
                        action existed and nothing rendered it. Ending keeps the row with
                        its validity window closed; it is not a deletion. */}
                    <form method="post" action="/actions/admin" className="flex shrink-0 items-center gap-2">
                      <input type="hidden" name="action" value="unassign" />
                      <input type="hidden" name="user_id" value={d.user_id} />
                      <input type="hidden" name="case_id" value={d.case_id} />
                      <OrderReference lang={lang} compact />
                      <button type="submit" className="btn-quiet px-3 py-1.5">{tx("End")}</button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="surface relative overflow-hidden px-5 py-4 pl-6 before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-emerald-300 before:content-['']">
            <div className="flex items-center justify-between gap-3">
              <p className="section-title">{tx("Grants (read-only, redacted)")}</p>
              <span className="chip-accent">{tx("Derivative Access Only")}</span>
            </div>
            {(access?.grants.length ?? 0) === 0 ? (
              <p className="mt-2 text-[0.875rem] text-ink-500">{tx("None in force.")}</p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {access!.grants.map((g) => (
                  <li key={g.grant_id} className="flex items-start justify-between gap-3 rounded-xl px-2 py-1.5 transition hover:bg-paper-100">
                    <div className="min-w-0">
                      <p className="text-[0.875rem] font-semibold text-ink-900">{g.display_name}</p>
                      <p className="text-[0.8125rem] text-ink-500">
                        {rich("{0} · {1} · expires {2}", <span className="font-mono font-medium text-ink-700">{g.reference}</span>, g.purpose, relative(g.expires_at, lang))}
                      </p>
                      {g.order_reference && <p className="text-[0.75rem] text-ink-400">{rich("Order {0}", <span className="font-mono">{g.order_reference}</span>)}</p>}
                    </div>
                    <form method="post" action="/actions/admin" className="flex shrink-0 items-center gap-2">
                      <input type="hidden" name="action" value="revoke" />
                      <input type="hidden" name="grant_id" value={g.grant_id} />
                      <OrderReference lang={lang} compact />
                      <button type="submit" className="btn-danger px-3 py-1.5">
                        {tx("Revoke")}
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* 4. Administrative audit trail */}
      <section id="audit" className="scroll-mt-6 mt-10">
        <SectionHead tile="tile-assurance" icon={<IconPulse className="h-5 w-5" />} title={tx("Administrative Audit Trail")}
          aside={<span className="chip-ink"><IconChain className="h-3 w-3" />{" "}{tx("Hash-chained events")}</span>} />
        <p className="mt-1 max-w-3xl text-[0.875rem] leading-relaxed text-ink-500">
          {tx("Case registration, designations and grants are each appended as a row that commits to the row before it. Placing, suspending and restoring an account are not on the chain; they are recorded only in the application log. The application's database role holds no UPDATE or DELETE grant on the audit table (audit_event), which is what makes append-only mean anything. Officer activity on a case (views, exports, seal exceptions) is on the same chain but not shown here: an administrator is not designated on the case.")}
        </p>

        <div className="panel mt-4">
          <div className="max-h-96 overflow-y-auto divide-y divide-paper-200">
            {(auditFeed?.entries ?? []).length === 0 ? (
              <p className="px-5 py-4 text-[0.875rem] text-ink-500">{tx("No audit entries returned.")}</p>
            ) : (
              (auditFeed?.entries ?? []).map((entry) => (
                <div key={entry.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-[0.8125rem] transition hover:bg-accent-50/40">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="h-2 w-2 rounded-full bg-slate-400 shrink-0" />
                    <span className="rounded border border-paper-300 bg-paper-100 px-1.5 py-0.5 font-mono text-[0.75rem] font-semibold text-ink-800">
                      {actionLabel(entry.action, language())}
                    </span>
                    <span className="text-ink-600 truncate">
                      {rich("by {0}", <strong className="text-ink-900">{entry.actor_name || tx("System")}</strong>)}
                    </span>
                    {entry.case_reference && (
                      <span className="rounded border border-accent-200 bg-accent-50 px-1.5 py-0.5 font-mono text-[0.75rem] text-accent-700">
                        {entry.case_reference}
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-3 text-[0.75rem] text-ink-500">
                    <span>{entry.timestamp ? relative(entry.timestamp, lang) : tx("recent")}</span>
                    {/* Was a green "Anchored" on every row: audit events are never
                        anchored - LocalAnchorStore anchors document versions only. The
                        entry's position on the chain is what it actually carries. */}
                    <span className="font-mono text-[0.72rem] text-ink-500">#{entry.id}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      <p className="mt-10 max-w-4xl rounded-2xl border border-paper-300 bg-paper-100 px-5 py-4 text-[0.8125rem] leading-relaxed text-ink-500">
        {rich("This screen lists case {0} so that a case can be picked. That is metadata about cases this account cannot open, and it is a real disclosure — recorded as AR-19 rather than left implicit. It shows no document, no extracted field, no party and no OCR text, and the administrative policy names no predicate that could reach one.", <em>{tx("references")}</em>)}
      </p>
      </div>
    </Shell>
  );
}
