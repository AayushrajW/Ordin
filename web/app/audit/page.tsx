/**
 * The auditor's view of the access logs (slice 14 P8). Cases in the auditor's area only,
 * scoped by the API inside its query. Who did what, when, to which case number, and which
 * rule decided - never a document, a name from one, or a reason someone typed.
 */
import { redirect } from "next/navigation";

import Shell, { PageHeader } from "../components/Shell";
import { IconChain, IconChecklist, IconPulse, IconSearch } from "../components/icons";
import { AreaTitle, Empty, Notice, Stat, when } from "../components/ui";
import { currentSubject, get } from "../lib/api";
import { actionLabel } from "../lib/actions";
import { language, loadLanguage, rich, tx } from "../lib/tr";

export const dynamic = "force-dynamic";

type AuditLog = {
  chain: "intact" | "altered" | "unsigned";
  /** The outside witness (ADR 0061). */
  witness?: { configured: boolean; authority: string | null; stamped: number; through_seq: number | null;
    last_at: string | null; signature_checked: boolean | null };
  total_events: number;
  total_decisions: number;
  events: { seq: number; at: string; action: string; object_type: string; case_reference: string;
            actor: string | null; post: string | null }[];
  decisions: { seq: number; at: string; action: string; effect: "allow" | "deny"; policy: string; rule: string;
               case_reference: string; actor: string | null; post: string | null }[];
};

const PAGE = 100;

export default async function AuditPage({ searchParams }: {
  searchParams: Promise<{ case?: string; action?: string; page?: string; view?: string }>;
}) {
  await loadLanguage();
  const subject = await currentSubject();
  if (!subject) redirect("/login?next=/audit");
  const { case: caseRef, action, page, view } = await searchParams;
  const n = Math.max(0, Math.min(1000, Number(page ?? "0") || 0));
  const query = new URLSearchParams({ limit: String(PAGE), offset: String(n * PAGE) });
  if (caseRef) query.set("case_reference", caseRef.slice(0, 60));
  if (action) query.set("action", action.slice(0, 60));
  const log = await get<AuditLog>(`/audit?${query}`);

  if (!log) {
    return (
      <Shell subject={subject} returnTo="/audit" active="audit">
        <PageHeader title={<AreaTitle tile="tile-audit" icon={<IconPulse className="h-6 w-6" />}>{tx("Access logs")}</AreaTitle>} crumbs={[{ label: tx("Audit") }]} />
        <div className="mx-auto max-w-[88rem] px-6 py-6 lg:px-10">
          <Empty title={tx("Not for this post")} icon={<IconPulse className="h-5 w-5" />}>{tx("The access logs are read by an auditor's post.")}</Empty>
        </div>
      </Shell>
    );
  }

  const decisions = view === "decisions";
  const link = (extra: Record<string, string>) => {
    const q = new URLSearchParams({ ...(caseRef ? { case: caseRef } : {}), ...(action ? { action } : {}), ...extra });
    return `/audit?${q}`;
  };

  return (
    <Shell subject={subject} returnTo="/audit" active="audit">
      <PageHeader eyebrow={tx("Audit")} title={<AreaTitle tile="tile-audit" icon={<IconPulse className="h-6 w-6" />}>{rich("Access logs for {0}", <span className="em">{tx("your area")}</span>)}</AreaTitle>} crumbs={[{ label: tx("Audit") }]}
        meta={tx("Who did what to which case, and which rule decided each request. No document, and nothing anyone typed.")} />
      <div className="mx-auto max-w-[88rem] space-y-5 px-6 py-6 lg:px-10">
        {subject.exploring && (
          <Notice tone="caution" title={tx("Exploring: you see every area")}>
            {tx("This page normally shows one post's slice. Development only; a deployment refuses explore mode.")}
          </Notice>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Stat label={tx("What people did")} value={log.total_events} tile="tile-audit" icon={<IconPulse className="h-4 w-4" />} />
          <Stat label={tx("Access decisions")} value={log.total_decisions} tile="tile-cases" icon={<IconChecklist className="h-4 w-4" />} />
          <Stat
            label={tx("Chain")}
            value={log.chain === "intact" ? "Intact" : log.chain === "altered" ? "Altered" : "Unsigned"}
            tone={log.chain === "intact" ? "verified" : log.chain === "altered" ? "ink" : "caution"}
            tile={log.chain === "altered" ? "tile bg-danger-100 text-danger-700" : log.chain === "intact" ? "tile bg-verified-100 text-verified-700" : "tile bg-caution-100 text-caution-700"}
            icon={<IconChain className="h-4 w-4" />}
          />
        </div>
        {log.chain === "altered" ? (
          <Notice tone="danger" title={tx("The audit history does not verify")}>
            {tx("A signed checkpoint no longer matches the chain. Report this; it means rows were changed after they were written.")}
          </Notice>
        ) : (
          <p className="flex items-center gap-2 text-[0.8125rem] text-ink-500">
            <span className={`dot ${log.chain === "intact" ? "bg-verified-500" : "bg-caution-500"}`} />
            {rich("Chain: {0}.", log.chain === "intact" ? tx("every signed checkpoint verifies") : tx("no signing key on this machine, so checkpoints are not signed"))}
          </p>
        )}
        {log.witness && (
          <p className="flex items-center gap-2 text-[0.8125rem] text-ink-500">
            <span className={`dot ${log.witness.stamped ? "bg-verified-500" : "bg-caution-500"}`} />
            {!log.witness.configured && !log.witness.stamped
              ? tx("Outside witness: off. No time-stamping authority is set, so the history is witnessed by this server alone.")
              : log.witness.stamped
              ? rich("Outside witness: {0} has time-stamped the chain through checkpoint {1}, last on {2}.", <strong>{log.witness.authority ?? tx("a time-stamping authority")}</strong>, <span className="mono">{log.witness.through_seq}</span>, log.witness.last_at ? when(log.witness.last_at, language()) : "")
              : tx("Outside witness: set, waiting for the first time-stamp.")}
            {log.witness.stamped > 0 && log.witness.signature_checked === false && <> {tx("Its signature is not checked here: the authority's certificate is not configured.")}</>}
          </p>
        )}
        <form method="get" action="/audit" className="surface flex flex-wrap items-end gap-3 px-5 py-4">
          <span className="tile-search hidden h-10 w-10 self-end sm:grid"><IconSearch className="h-5 w-5" /></span>
          <label className="text-[0.75rem] font-semibold text-ink-600">{tx("Case number")}
            <input name="case" defaultValue={caseRef ?? ""} maxLength={60} className="field mt-1" placeholder="MUM-COL/2026/0145" />
          </label>
          <label className="text-[0.75rem] font-semibold text-ink-600">{tx("Action")}
            <input name="action" defaultValue={action ?? ""} maxLength={60} className="field mt-1" placeholder={tx("document_viewed")} />
          </label>
          {decisions && <input type="hidden" name="view" value="decisions" />}
          <button type="submit" className="btn-primary">{tx("Filter")}</button>
          <a href="/audit" className="btn-quiet">{tx("Clear")}</a>
        </form>
        <div className="segmented">
          <a href={link({})} className={decisions ? "btn py-1.5 text-ink-600 hover:bg-white hover:text-ink-900" : "btn bg-white py-1.5 text-ink-900 shadow-card"}>{rich("What people did ({0})", log.total_events)}</a>
          <a href={link({ view: "decisions" })} className={decisions ? "btn bg-white py-1.5 text-ink-900 shadow-card" : "btn py-1.5 text-ink-600 hover:bg-white hover:text-ink-900"}>{rich("Access decisions ({0})", log.total_decisions)}</a>
        </div>
        {!decisions ? (
          log.events.length === 0 ? <Empty title={tx("Nothing recorded")} icon={<IconPulse className="h-5 w-5" />}>{tx("No activity matches.")}</Empty> : (
            <div className="panel overflow-x-auto">
              <table className="table-register">
                <thead>
                  <tr><th>#</th><th>{tx("When")}</th><th>{tx("Who")}</th>
                      <th>{tx("Did")}</th><th>{tx("Case")}</th></tr>
                </thead>
                <tbody>
                  {log.events.map((e) => (
                    <tr key={e.seq}>
                      <td className="mono text-ink-400">#{e.seq}</td>
                      <td className="whitespace-nowrap">{when(e.at, language())}</td>
                      <td><span className="font-medium text-ink-900">{e.actor ?? tx("System")}</span><span className="text-ink-500">{e.post ? `, ${e.post}` : ""}</span></td>
                      <td><span className="chip-ink">{actionLabel(e.action, language())}</span></td>
                      <td className="mono text-ink-700">{e.case_reference}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : (
          log.decisions.length === 0 ? <Empty title={tx("No decisions")} icon={<IconChecklist className="h-5 w-5" />}>{tx("No access decision matches.")}</Empty> : (
            <div className="panel overflow-x-auto">
              <table className="table-register">
                <thead>
                  <tr><th>{tx("When")}</th><th>{tx("Who")}</th><th>{tx("Asked")}</th>
                      <th>{tx("Case")}</th><th>{tx("Answer")}</th><th>{tx("Decided by")}</th></tr>
                </thead>
                <tbody>
                  {log.decisions.map((d) => (
                    <tr key={d.seq}>
                      <td className="whitespace-nowrap">{when(d.at, language())}</td>
                      <td><span className="font-medium text-ink-900">{d.actor ?? "-"}</span><span className="text-ink-500">{d.post ? `, ${d.post}` : ""}</span></td>
                      <td className="mono">{d.action}</td>
                      <td className="mono">{d.case_reference}</td>
                      <td>
                        <span className={d.effect === "deny" ? "chip-danger" : "chip-verified"}>{d.effect === "deny" ? tx("refused") : tx("allowed")}</span>
                      </td>
                      <td className="mono text-ink-600">{d.policy} · {d.rule}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
        {(decisions ? log.total_decisions : log.total_events) > PAGE && (
          <div className="flex justify-between">
            {n > 0 ? <a href={link({ page: String(n - 1), ...(decisions ? { view: "decisions" } : {}) })} className="btn-quiet">{tx("Newer")}</a> : <span />}
            {(n + 1) * PAGE < (decisions ? log.total_decisions : log.total_events) && (
              <a href={link({ page: String(n + 1), ...(decisions ? { view: "decisions" } : {}) })} className="btn-quiet">{tx("Older")}</a>
            )}
          </div>
        )}
      </div>
    </Shell>
  );
}
