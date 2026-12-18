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
import { IconAlert, IconArrowRight, IconCases, IconChain, IconCheck, IconClock, IconKey, IconLock, IconPulse, IconSettings, IconTrash, IconUpload, IconUser, IconUsers } from "../components/icons";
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
  type CurrentAccess,
  type Oversight,
} from "../lib/api";
import { parseLanguage, regional, regionalText } from "../lib/i18n";

export const dynamic = "force-dynamic";

const MESSAGES: Record<string, string> = {
  refused: "That was refused. Nothing changed.",
  reference_already_registered:
    "A case with that reference is already registered. Nothing changed.",
  no_such_jurisdiction: "That jurisdiction is not on record. Nothing changed.",
  no_passkey_registered: "That account has no passkey yet, so a fingerprint cannot be required. Nothing changed.",
  designation_would_not_open:
    "That designation would not open the case: a designation holds only for a post in the case's own organization and jurisdiction, with current clearance. Across organizations, issue a grant instead. Nothing changed.",
  grant_would_not_open: "That grant would open nothing: their post cannot hold a grant, or they reach the case already. Nothing changed.",
  case_needs_a_station: "A case is registered at a station, not at a subdivision or district. Nothing changed.",
  cannot_place_yourself: "An administrator cannot give themselves a role. Another administrator has to. Nothing changed.",
  role_does_not_sit_there: "That role is not held at that kind of place. Nothing changed.",
  no_organization_for_role: "No organization on record holds that role. Add one to config/structure.yaml. Nothing changed.",
  choose_the_organization: "More than one organization holds that role. Choose which. Nothing changed.",
  unknown: "Unrecognised action. Nothing changed.",
  cannot_designate_yourself:
    "An administrator cannot designate themselves on a case. Another administrator has to. Nothing changed.",
  account_holds_no_post:
    "That account holds no post yet. Place it first, then designate it. Nothing changed.",
  rank_not_for_post: "That rank is not one this post can carry. Nothing changed.",
  rank_below_required:
    "That officer's post is below the rank this case requires: an IT Act case is investigated by an Inspector or above (IT Act 2000, s.78). Set the rank on their role, or choose another officer. Nothing changed.",
};

const DONE: Record<string, string> = {
  place: "Role given. It applies from their next request, and any cases waiting on that post went with it.",
  suspend: "Account suspended. It stops working on its next request, not at session end.",
  restore: "Account restored and lockout cleared. If their post was given to somebody else meanwhile, they are under Awaiting placement and need a role.",
  assign: "Designated. That case is now open to them.",
  unassign: "Designation ended. The row is kept, with its validity window closed.",
  grant: "Grant issued. It expires by itself.",
  revoke: "Grant revoked. Effective on the next request; delivered bytes are beyond reach.",
  // Registering a case anchors nothing - LocalAnchorStore anchors document versions
  // only. It appends a CASE_CREATED row to the audit chain.
  temp_password: "Temporary password issued - see below. It works once.",
  second_factor: "Fingerprint requirement updated. It applies from that account's next sign-in.",
  create_case: "Case registered. Its creation is recorded on the audit chain.",
};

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
        title={<>Nobody is designated on <span className="font-mono">{c.reference}</span></>}
        detail={`${stateLabel(c.state)} · nobody is investigating it yet`}
        action={<a href="#designate" className="btn-quiet px-3 py-1.5">Designate <IconArrowRight className="h-3 w-3" /></a>} />,
    );
  }
  for (const u of o.suspended_with_designations) {
    items.push(
      <AttentionRow key={`s-${u.user_id}`} tone="caution"
        title={<>{u.display_name} is suspended but still designated on {u.case_count} {u.case_count === 1 ? "case" : "cases"}</>}
        detail="Their designations admit nothing while suspended; end them or restore the account"
        action={<a href="#access" className="btn-quiet px-3 py-1.5">Review <IconArrowRight className="h-3 w-3" /></a>} />,
    );
  }
  for (const u of o.locked_accounts) {
    items.push(
      <AttentionRow key={`l-${u.user_id}`} tone="caution"
        title={<>{u.display_name} is locked out after repeated failed sign-ins</>}
        detail={`Unlocks by itself ${relative(u.locked_until)}`}
        action={<PostButton action="restore" fields={{ user_id: u.user_id }} label="Unlock now" />} />,
    );
  }
  for (const u of o.clearance_lapsing) {
    items.push(
      <AttentionRow key={`c-${u.user_id}`} tone="caution"
        title={<>{u.display_name}&rsquo;s clearance lapses {relative(u.clearance_valid_to)}</>}
        detail="A lapsed clearance closes every case its holder works, all at once" />,
    );
  }
  for (const g of o.grants_expiring) {
    items.push(
      <AttentionRow key={`g-${g.grant_id}`} tone="signal"
        title={<>{g.display_name}&rsquo;s grant on <span className="font-mono">{g.reference}</span> expires {relative(g.expires_at)}</>}
        detail="Issue a new grant if the purpose still stands; grants are never extended in place" />,
    );
  }
  for (const u of o.dormant_with_access) {
    items.push(
      <AttentionRow key={`d-${u.user_id}`} tone="signal"
        title={<>{u.display_name} holds live access but {u.last_login_at ? `last signed in ${relative(u.last_login_at)}` : "has never signed in"}</>}
        detail={`${u.live_designations} designation${u.live_designations === 1 ? "" : "s"} · ${u.live_grants} grant${u.live_grants === 1 ? "" : "s"} · unused access is access nobody would notice being misused`}
        action={<PostButton action="suspend" fields={{ user_id: u.user_id }} label="Suspend" danger />} />,
    );
  }
  if (o.awaiting_placement > 0) {
    items.push(
      <AttentionRow key="await" tone="signal"
        title={`${o.awaiting_placement} ${o.awaiting_placement === 1 ? "account is" : "accounts are"} waiting to be placed`}
        action={<a href="#awaiting" className="btn-quiet px-3 py-1.5">Place <IconArrowRight className="h-3 w-3" /></a>} />,
    );
  }
  if (o.stalled_documents > 0) {
    items.push(
      <AttentionRow key="stalled" tone="caution"
        title={`${o.stalled_documents} ${o.stalled_documents === 1 ? "document has" : "documents have"} stopped processing`}
        detail="An officer on the case can retry from the document page; an administrator cannot open it" />,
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
              <span className="tile-alerts h-9 w-9"><IconAlert className="h-4 w-4" /></span> Needs attention
              {items.length > 0 && <span className="chip-caution">{items.length}</span>}
            </h2>
            <p className="panel-sub">
              Computed from accounts, access and case references only - never case content.
              Dormant means no sign-in for {t.dormant_days} days.
            </p>
          </div>
        </div>
        {items.length === 0 ? (
          <p className="flex items-center gap-3 px-5 py-6 text-sm text-verified-700">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-verified-100"><IconCheck className="h-4 w-4" /></span> Nothing needs attention. Every open case has an officer, and no access is lapsing or unused.
          </p>
        ) : (
          <ul className="divide-y divide-paper-200">{items}</ul>
        )}
      </div>

      <div className="panel">
        <div className="panel-head">
          <div>
            <h2 className="panel-title flex items-center gap-3"><span className="tile-cases h-9 w-9"><IconCases className="h-4 w-4" /></span>Cases by stage</h2>
            <p className="panel-sub">Counts per station; references only.</p>
          </div>
        </div>
        {stations.length === 0 ? (
          <p className="px-5 py-6 text-sm text-ink-500">No case is registered yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-register">
              <thead>
                <tr>
                  <th>Station</th>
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
  // The regional subtitle in the reader's language (ADR 0045); Hindi for an English reader, as before.
  const headerRegional = regional(parseLanguage((await cookies()).get("ordin_lang")?.value)) ?? "hi";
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

  const [accounts, roles, cases, access, jurisdictions, auditFeed, oversight] = await Promise.all([
    get<AdminAccount[]>("/admin/users"),
    get<AdminRole[]>("/admin/roles"),
    get<AdminCase[]>("/admin/cases"),
    get<CurrentAccess>("/admin/access"),
    get<AdminJurisdiction[]>("/admin/jurisdictions"),
    get<AdminAuditFeed>("/admin/audit-feed"),
    get<Oversight>("/admin/oversight"),
  ]);

  if (accounts === null) {
    return (
      <Shell subject={subject} returnTo="/admin" active="admin">
        <PageHeader crumbs={[{ label: "Administration" }]} title={<AreaTitle tile="tile-assurance" icon={<IconSettings className="h-6 w-6" />}>Not available</AreaTitle>} />
        <div className="mx-auto max-w-[88rem] px-6 py-6 lg:px-10">
          <Empty title="There is no administration here for this identity">
            It does not exist, or you may not reach it — deliberately indistinguishable.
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
        briefing:
          `Administration. ${accounts.length} accounts, ${waiting.length} awaiting placement. ` +
          `${access?.designations.length ?? 0} live designations and ` +
          `${access?.grants.length ?? 0} live grants. This screen reads no case content.`,
      }}
    >
      <PageHeader
        crumbs={[{ label: "Administration" }]}
        eyebrow="Accounts · designations · grants"
        title={<AreaTitle tile="tile-cases" icon={<IconUsers className="h-6 w-6" />}><span className="em">Administration</span></AreaTitle>}
        hindi={regionalText({ en: "Administration", hi: "प्रशासन", mr: "प्रशासन" }, headerRegional)}
        meta="Placing accounts, designating officers and issuing grants. Nothing here reads a case: an administrator decides who may look, and does not look."
        actions={
          <div className="flex flex-wrap gap-2">
            <a href="/admin/people" className="btn-quiet"><IconUsers className="h-4 w-4" />{subject.exploring ? "Officers, ranks and view as" : "Officers and ranks"}</a>
            <a href="/admin/disposal" className="btn-quiet"><IconTrash className="h-4 w-4" />Dispose of a document</a>
          </div>
        }
      />

      <div className="mx-auto max-w-[88rem] px-6 py-6 lg:px-10">
      {done && DONE[done] && <Notice tone="verified" title={DONE[done]} />}
      {/* Slice 13. Held for two minutes in an httpOnly cookie scoped to /admin, never in
          the URL, so it reaches no history, log or referrer. */}
      {issuedTemp && (
        <div className="relative mt-4 overflow-hidden rounded-2xl border border-caution-200 bg-caution-50 px-6 py-5 shadow-card before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-caution-400 before:content-['']">
          <p className="section-title text-caution-900">
            Temporary password for {accounts.find((x) => x.user_id === issuedTemp.user_id)?.display_name ?? "the account"}
          </p>
          <p className="mt-2 select-all font-mono text-lg tracking-wider text-ink-900">{issuedTemp.password}</p>
          <p className="mt-2 text-[0.8125rem] leading-snug text-caution-800">
            Give it to them in person or over the phone - not by e-mail or chat. It works once: they must choose
            their own password the moment they sign in. Their other sessions have already been signed out.
            This box disappears in two minutes.
          </p>
        </div>
      )}
      {error && <Notice tone="danger" title={MESSAGES[error] ?? MESSAGES.refused} />}

      <div className="mt-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {/* "Operational" counted suspended accounts: placed means only that a post is set. */}
        <Stat
          label="Accounts"
          tile="tile-cases"
          icon={<IconUsers className="h-4 w-4" />}
          value={accounts.length}
          hint={`${placed.filter((a) => a.is_active).length} active · ${placed.filter((a) => !a.is_active).length} suspended · ${waiting.length} awaiting placement`}
        />
        <Stat
          label="Cases registered"
          tile="tile-cases"
          icon={<IconCases className="h-4 w-4" />}
          value={(cases ?? []).length}
          hint={`${(jurisdictions ?? []).length} jurisdictions on record`}
        />
        <Stat
          label="Live access"
          tile="tile-audit"
          icon={<IconKey className="h-4 w-4" />}
          value={(access?.designations.length ?? 0) + (access?.grants.length ?? 0)}
          hint={`${access?.designations.length ?? 0} designations · ${access?.grants.length ?? 0} grants`}
        />
        {/* The total comes from the API under the same filter as the rows. Was
            "Immutable SHA-256 Merkle chain": not a Merkle tree, and not immutable -
            append-only, enforced by the app role holding no UPDATE or DELETE grant. */}
        <Stat
          label="Administrative audit rows"
          tile="tile-assurance"
          icon={<IconChain className="h-4 w-4" />}
          value={auditFeed?.total ?? 0}
          hint={`Latest ${auditFeed?.entries.length ?? 0} shown · append-only, hash-chained`}
        />
      </div>

      <nav aria-label="On this page" className="jump-nav mt-6">
        {oversight && <a href="#attention">Needs attention</a>}
        <a href="#register">Register a case</a>
        <a href="#awaiting">Awaiting placement</a>
        <a href="#accounts">Accounts</a>
        <a href="#designate">Designate and grant</a>
        <a href="#access">Who holds access</a>
        <a href="#audit">Audit trail</a>
      </nav>

      {oversight && <NeedsAttention o={oversight} />}

      {/* Case Docket Registration */}
      <section id="register" className="scroll-mt-6 mt-8">
        <SectionHead tile="tile-cases" icon={<IconCases className="h-5 w-5" />} title="Register a case" />
        <p className="mt-1 max-w-3xl text-[0.875rem] leading-relaxed text-ink-500">
          Register a case record in Ordin, bound to a station jurisdiction, and optionally designate an initial Investigating Officer.
        </p>

        <form method="post" action="/actions/admin" className="surface relative mt-4 overflow-hidden px-6 py-5 before:absolute before:inset-x-0 before:top-0 before:h-1 before:bg-gradient-to-r before:from-ink-700 before:via-ink-500 before:to-indigo-300 before:content-['']">
          <input type="hidden" name="action" value="create_case" />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 items-end">
            <label className="block">
              <span className="mb-1 block text-[0.75rem] font-semibold text-ink-600">
                Case Reference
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
                Jurisdiction / Station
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
                Classification & Seal
              </span>
              <select name="access_class" className="field w-full">
                <option value="normal">Normal (Standard Case Record)</option>
                <option value="sealed">Sealed (designation or grant, plus clearance 3 or a declared break-glass)</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[0.75rem] font-semibold text-ink-600">
                Investigating Officer
              </span>
              <select name="assigned_user_id" className="field w-full">
                <option value="">— Assign Later —</option>
                {/* The API refuses self-designation (cannot_designate_yourself), so it is not offered. */}
                {placed.filter((a) => a.is_active && a.user_id !== subject.user_id && a.may_be_designated).map((a) => (
                  <option key={a.user_id} value={a.user_id}>
                    {a.display_name} ({a.post_title}{a.jurisdiction ? `, ${a.jurisdiction}` : ""})
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="mt-4 flex justify-end">
            <button type="submit" className="btn-primary flex items-center gap-2">
              <IconCases className="h-4 w-4" />
              <span>Register Case Docket</span>
            </button>
          </div>
        </form>
      </section>

      {/* 1. The queue. */}
      <section id="awaiting" className="scroll-mt-6 mt-10">
        <SectionHead tile="tile-cases" icon={<IconUser className="h-5 w-5" />} title="Awaiting placement"
          aside={<span className={waiting.length === 0 ? "chip-draft" : "chip-caution"}>
            {waiting.length === 0 ? "nobody" : `${waiting.length} waiting`}
          </span>} />
        <p className="mt-1 max-w-3xl text-[0.875rem] leading-relaxed text-ink-500">
          These accounts exist and hold no post, so they have no organization, no
          jurisdiction and no clearance, and can open nothing at all. Give each one a role
          and the place they hold it; what the role opens is shown as you choose.
        </p>

        {waiting.length === 0 ? (
          <div className="surface-quiet mt-4 flex items-center gap-3 border-dashed px-5 py-6 text-[0.875rem] text-ink-500">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-ink-400 shadow-card"><IconCheck className="h-4 w-4" /></span>
            Nobody is waiting. Accounts appear here when somebody requests one at{" "}
            <span className="kbd">/signup</span>.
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
                <button type="submit" className="btn-primary">
                  Give role <IconArrowRight className="h-4 w-4" />
                </button>
              </form>
            ))}
          </div>
        )}
      </section>

      {/* 2. Everyone. */}
      <section id="accounts" className="scroll-mt-6 mt-10">
        <SectionHead tile="tile-cases" icon={<IconUsers className="h-5 w-5" />} title="Accounts"
          aside={<span className="chip-ink">{placed.length} placed</span>} />
        <div className="panel mt-4 overflow-x-auto">
          <table className="table-register">
            <thead>
              <tr>
                <th>Person</th>
                <th>Post</th>
                <th>Clearance</th>
                <th>Live access</th>
                <th>Last seen</th>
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
                        <p className="text-[0.8125rem] text-ink-500">{a.email ?? "no email on file"}</p>
                      </div>
                    </div>
                  </td>
                  <td className="align-top text-ink-600">
                    {a.post_title}
                    <span className="block text-ink-400">{[a.jurisdiction, a.organization].filter(Boolean).join(" · ")}</span>
                    {a.is_administrative && (
                      <span className="chip-accent mt-1 inline-flex">
                        <IconLock className="h-3 w-3" /> administrative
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
                      if (!d && !g) return <span className="text-ink-400">none in force</span>;
                      return (
                        <span>
                          {d ? <span className="block">{d} designation{d === 1 ? "" : "s"}</span> : null}
                          {g ? <span className="block">{g} grant{g === 1 ? "" : "s"}</span> : null}
                        </span>
                      );
                    })()}
                  </td>
                  <td className="align-top text-ink-500">
                    {a.last_login_at ? relative(a.last_login_at) : "never"}
                    {(a.passkeys ?? 0) > 0 && (
                      <span className="mt-1 block text-[0.75rem] text-ink-500">
                        {a.passkeys} passkey{a.passkeys === 1 ? "" : "s"}
                        {a.second_factor_required ? " · fingerprint required" : ""}
                      </span>
                    )}
                    {a.locked && (
                      <span className="chip-caution mt-1 inline-flex">
                        <IconLock className="h-3 w-3" /> locked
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
                        <summary className="btn-quiet inline-flex cursor-pointer list-none px-3 py-1.5">Change role</summary>
                        <form method="post" action="/actions/admin" className="mt-2 flex w-72 flex-col gap-3 rounded-2xl border border-paper-300 bg-paper-100 p-4 shadow-lift">
                          <input type="hidden" name="action" value="place" />
                          <input type="hidden" name="user_id" value={a.user_id} />
                          <RoleFields roles={roles ?? []} clearance={a.clearance_level} keepRank />
                          <p className="text-[0.75rem] leading-snug text-ink-500">
                            Ends what their present post opens, on their next request.{a.is_active ? "" : " Also restores this account."}
                          </p>
                          <button type="submit" className="btn-primary justify-center">Change role</button>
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
                        <button type="submit" className="btn-quiet px-3 py-1.5">
                          {a.second_factor_required ? "Stop requiring fingerprint" : "Require fingerprint"}
                        </button>
                      </form>
                    )}
                    {a.is_active && a.user_id !== subject.user_id && a.email && (
                      <form method="post" action="/actions/admin">
                        <input type="hidden" name="action" value="temp_password" />
                        <input type="hidden" name="user_id" value={a.user_id} />
                        <button type="submit" className="btn-quiet px-3 py-1.5">Temporary password</button>
                      </form>
                    )}
                    {a.is_active && a.user_id !== subject.user_id && (
                      <form method="post" action="/actions/admin">
                        <input type="hidden" name="action" value="suspend" />
                        <input type="hidden" name="user_id" value={a.user_id} />
                        <button type="submit" className="btn-danger px-3 py-1.5">
                          Suspend
                        </button>
                      </form>
                    )}
                    {!a.is_active && (
                      <form method="post" action="/actions/admin" className="space-y-1">
                        <input type="hidden" name="action" value="restore" />
                        <input type="hidden" name="user_id" value={a.user_id} />
                        <span className="chip-draft">suspended</span>
                        <button type="submit" className="btn-quiet w-full px-3 py-1.5">
                          Restore
                        </button>
                      </form>
                    )}
                    {a.is_active && a.locked && (
                      <form method="post" action="/actions/admin">
                        <input type="hidden" name="action" value="restore" />
                        <input type="hidden" name="user_id" value={a.user_id} />
                        <button type="submit" className="btn-quiet px-3 py-1.5">
                          Clear lockout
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
          <SectionHead tile="tile-cases" icon={<IconCases className="h-5 w-5" />} title="Designate on a case" />
          <p className="mt-1 max-w-3xl text-[0.875rem] leading-relaxed text-ink-500">
            A designation is decisive and bounded: the officer must also be in the case&apos;s
            organization and jurisdiction, or the rule does not hold.
          </p>
          <form method="post" action="/actions/admin" className="surface relative mt-4 space-y-3 overflow-hidden px-5 py-5 before:absolute before:inset-x-0 before:top-0 before:h-1 before:bg-gradient-to-r before:from-ink-700 before:to-indigo-300 before:content-['']">
            <input type="hidden" name="action" value="assign" />
            <label className="block">
              <span className="mb-1 block text-[0.75rem] font-semibold text-ink-600">
                Officer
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
                Case
              </span>
              <select name="case_id" required className="field w-full">
                {(cases ?? []).map((c) => (
                  <option key={c.case_id} value={c.case_id}>
                    {c.reference}
                    {c.is_sealed ? " — sealed" : ""}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="btn-primary w-full justify-center">
              Designate
            </button>
          </form>
        </div>

        <div>
          <SectionHead tile="tile-audit" icon={<IconKey className="h-5 w-5" />} title="Issue a grant" />
          <p className="mt-1 max-w-3xl text-[0.875rem] leading-relaxed text-ink-500">
            The only route across an organization boundary. Purpose-limited, expiring, and
            never to yourself — refused here as well as by the policy at read time.
          </p>
          <form method="post" action="/actions/admin" className="surface relative mt-4 space-y-3 overflow-hidden px-5 py-5 before:absolute before:inset-x-0 before:top-0 before:h-1 before:bg-gradient-to-r before:from-emerald-600 before:to-emerald-300 before:content-['']">
            <input type="hidden" name="action" value="grant" />
            <label className="block">
              <span className="mb-1 block text-[0.75rem] font-semibold text-ink-600">
                Grantee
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
                Case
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
                  Purpose
                </span>
                <input
                  name="purpose"
                  required
                  minLength={3}
                  maxLength={200}
                  placeholder="charge-sheet preparation"
                  className="field w-full"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[0.75rem] font-semibold text-ink-600">
                  Days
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
            <button type="submit" className="btn-primary w-full justify-center">
              Issue grant
            </button>
          </form>
        </div>
      </section>

      {/* Who currently holds access — AR-14. */}
      <section id="access" className="scroll-mt-6 mt-10">
        <SectionHead tile="tile-audit" icon={<IconKey className="h-5 w-5" />} title="Who holds access now" />
        <p className="mt-1 max-w-3xl text-[0.875rem] leading-relaxed text-ink-500">
          Both routes, live. The threat model recorded the absence of this answer as an
          accepted risk; it is answerable here.
        </p>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div className="surface relative overflow-hidden px-5 py-4 pl-6 before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-emerald-500 before:content-['']">
            <div className="flex items-center justify-between gap-3">
              <p className="section-title">Designations (station officers, and help from other stations)</p>
              <span className="chip-verified">Full Document Access</span>
            </div>
            {(access?.designations.length ?? 0) === 0 ? (
              <p className="mt-2 text-[0.875rem] text-ink-500">None in force.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {access!.designations.map((d) => (
                  <li key={`${d.case_id}-${d.user_id}`} className="flex items-center justify-between gap-3 rounded-xl px-2 py-1.5 text-[0.875rem] transition hover:bg-paper-100">
                    <span className="min-w-0">
                      <span className="block font-semibold text-ink-900">{d.display_name}</span>
                      <span className="font-mono text-[0.8125rem] text-ink-500">{d.reference}</span>
                    </span>
                    {/* **There was no way to end a designation from this screen**: the
                        action existed and nothing rendered it. Ending keeps the row with
                        its validity window closed; it is not a deletion. */}
                    <form method="post" action="/actions/admin">
                      <input type="hidden" name="action" value="unassign" />
                      <input type="hidden" name="user_id" value={d.user_id} />
                      <input type="hidden" name="case_id" value={d.case_id} />
                      <button type="submit" className="btn-quiet px-3 py-1.5">End</button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="surface relative overflow-hidden px-5 py-4 pl-6 before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-emerald-300 before:content-['']">
            <div className="flex items-center justify-between gap-3">
              <p className="section-title">Grants (read-only, redacted)</p>
              <span className="chip-accent">Derivative Access Only</span>
            </div>
            {(access?.grants.length ?? 0) === 0 ? (
              <p className="mt-2 text-[0.875rem] text-ink-500">None in force.</p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {access!.grants.map((g) => (
                  <li key={g.grant_id} className="flex items-start justify-between gap-3 rounded-xl px-2 py-1.5 transition hover:bg-paper-100">
                    <div className="min-w-0">
                      <p className="text-[0.875rem] font-semibold text-ink-900">{g.display_name}</p>
                      <p className="text-[0.8125rem] text-ink-500">
                        <span className="font-mono font-medium text-ink-700">{g.reference}</span> · {g.purpose} ·
                        expires {relative(g.expires_at)}
                      </p>
                    </div>
                    <form method="post" action="/actions/admin">
                      <input type="hidden" name="action" value="revoke" />
                      <input type="hidden" name="grant_id" value={g.grant_id} />
                      <button type="submit" className="btn-danger px-3 py-1.5">
                        Revoke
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
        <SectionHead tile="tile-assurance" icon={<IconPulse className="h-5 w-5" />} title="Administrative Audit Trail"
          aside={<span className="chip-ink"><IconChain className="h-3 w-3" /> Hash-chained events</span>} />
        <p className="mt-1 max-w-3xl text-[0.875rem] leading-relaxed text-ink-500">
          Case registration, designations and grants are each appended as a row that
          commits to the row before it. Placing, suspending and restoring an account are
          not on the chain; they are recorded only in the application log. The
          application&apos;s database role holds no UPDATE or DELETE grant on the audit
          table (audit_event), which is what makes append-only mean anything. Officer
          activity on a case (views, exports, seal exceptions) is on the same chain but
          not shown here: an administrator is not designated on the case.
        </p>

        <div className="panel mt-4">
          <div className="max-h-96 overflow-y-auto divide-y divide-paper-200">
            {(auditFeed?.entries ?? []).length === 0 ? (
              <p className="px-5 py-4 text-[0.875rem] text-ink-500">No audit entries returned.</p>
            ) : (
              (auditFeed?.entries ?? []).map((entry) => (
                <div key={entry.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-[0.8125rem] transition hover:bg-accent-50/40">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="h-2 w-2 rounded-full bg-slate-400 shrink-0" />
                    <span className="rounded border border-paper-300 bg-paper-100 px-1.5 py-0.5 font-mono text-[0.75rem] font-semibold text-ink-800">
                      {entry.action.replace(/_/g, " ")}
                    </span>
                    <span className="text-ink-600 truncate">
                      by <strong className="text-ink-900">{entry.actor_name || "System"}</strong>
                    </span>
                    {entry.case_reference && (
                      <span className="rounded border border-accent-200 bg-accent-50 px-1.5 py-0.5 font-mono text-[0.75rem] text-accent-700">
                        {entry.case_reference}
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-3 text-[0.75rem] text-ink-500">
                    <span>{entry.timestamp ? relative(entry.timestamp) : "recent"}</span>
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
        This screen lists case <em>references</em> so that a case can be picked. That is
        metadata about cases this account cannot open, and it is a real disclosure — recorded
        as AR-19 rather than left implicit. It shows no document, no extracted field, no party
        and no OCR text, and the administrative policy names no predicate that could reach one.
      </p>
      </div>
    </Shell>
  );
}
