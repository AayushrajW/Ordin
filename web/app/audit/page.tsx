/**
 * The auditor's view of the access logs (slice 14 P8). Cases in the auditor's area only,
 * scoped by the API inside its query. Who did what, when, to which case number, and which
 * rule decided - never a document, a name from one, or a reason someone typed.
 */
import { redirect } from "next/navigation";

import Shell, { PageHeader } from "../components/Shell";
import { Empty, Notice, when } from "../components/ui";
import { currentSubject, get } from "../lib/api";
import { actionLabel } from "../lib/actions";

export const dynamic = "force-dynamic";

type AuditLog = {
  chain: "intact" | "altered" | "unsigned";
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
        <PageHeader title="Access logs" crumbs={[{ label: "Audit" }]} />
        <div className="mx-auto max-w-[88rem] px-6 py-8 lg:px-10">
          <Empty title="Not for this post">The access logs are read by an auditor&apos;s post.</Empty>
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
      <PageHeader eyebrow="Audit" title="Access logs for your area" crumbs={[{ label: "Audit" }]}
        meta="Who did what to which case, and which rule decided each request. No document, and nothing anyone typed." />
      <div className="mx-auto max-w-[88rem] space-y-5 px-6 py-6 lg:px-10">
        {subject.exploring && (
          <Notice tone="caution" title="Exploring: you see every area">
            This page normally shows one post's slice. Development only; a deployment refuses explore mode.
          </Notice>
        )}
        {log.chain === "altered" ? (
          <Notice tone="danger" title="The audit history does not verify">
            A signed checkpoint no longer matches the chain. Report this; it means rows were changed after they were written.
          </Notice>
        ) : (
          <p className="text-xs text-ink-500">
            Chain: {log.chain === "intact" ? "every signed checkpoint verifies" : "no signing key on this machine, so checkpoints are not signed"}.
          </p>
        )}
        <form method="get" action="/audit" className="flex flex-wrap items-end gap-2">
          <label className="text-xs font-semibold text-ink-700">Case number
            <input name="case" defaultValue={caseRef ?? ""} maxLength={60} className="field mt-1 text-xs" placeholder="MUM-COL/2026/0145" />
          </label>
          <label className="text-xs font-semibold text-ink-700">Action
            <input name="action" defaultValue={action ?? ""} maxLength={60} className="field mt-1 text-xs" placeholder="document_viewed" />
          </label>
          {decisions && <input type="hidden" name="view" value="decisions" />}
          <button type="submit" className="btn-primary text-xs">Filter</button>
          <a href="/audit" className="btn-quiet text-xs">Clear</a>
        </form>
        <div className="flex gap-2 text-xs">
          <a href={link({})} className={decisions ? "btn-quiet text-xs" : "btn-primary text-xs"}>What people did ({log.total_events})</a>
          <a href={link({ view: "decisions" })} className={decisions ? "btn-primary text-xs" : "btn-quiet text-xs"}>Access decisions ({log.total_decisions})</a>
        </div>
        {!decisions ? (
          log.events.length === 0 ? <Empty title="Nothing recorded">No activity matches.</Empty> : (
            <div className="surface overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-paper-200 text-ink-500">
                  <tr><th className="px-4 py-2">#</th><th className="px-4 py-2">When</th><th className="px-4 py-2">Who</th>
                      <th className="px-4 py-2">Did</th><th className="px-4 py-2">Case</th></tr>
                </thead>
                <tbody className="divide-y divide-paper-200">
                  {log.events.map((e) => (
                    <tr key={e.seq}>
                      <td className="mono px-4 py-2 text-ink-400">{e.seq}</td>
                      <td className="px-4 py-2 whitespace-nowrap">{when(e.at)}</td>
                      <td className="px-4 py-2">{e.actor ?? "System"}<span className="text-ink-500">{e.post ? `, ${e.post}` : ""}</span></td>
                      <td className="px-4 py-2">{actionLabel(e.action)}</td>
                      <td className="mono px-4 py-2">{e.case_reference}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : (
          log.decisions.length === 0 ? <Empty title="No decisions">No access decision matches.</Empty> : (
            <div className="surface overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-paper-200 text-ink-500">
                  <tr><th className="px-4 py-2">When</th><th className="px-4 py-2">Who</th><th className="px-4 py-2">Asked</th>
                      <th className="px-4 py-2">Case</th><th className="px-4 py-2">Answer</th><th className="px-4 py-2">Decided by</th></tr>
                </thead>
                <tbody className="divide-y divide-paper-200">
                  {log.decisions.map((d) => (
                    <tr key={d.seq}>
                      <td className="px-4 py-2 whitespace-nowrap">{when(d.at)}</td>
                      <td className="px-4 py-2">{d.actor ?? "-"}<span className="text-ink-500">{d.post ? `, ${d.post}` : ""}</span></td>
                      <td className="mono px-4 py-2">{d.action}</td>
                      <td className="mono px-4 py-2">{d.case_reference}</td>
                      <td className="px-4 py-2">
                        <span className={d.effect === "deny" ? "chip-danger" : "chip-verified"}>{d.effect === "deny" ? "refused" : "allowed"}</span>
                      </td>
                      <td className="mono px-4 py-2 text-ink-600">{d.policy} · {d.rule}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
        {(decisions ? log.total_decisions : log.total_events) > PAGE && (
          <div className="flex justify-between text-xs">
            {n > 0 ? <a href={link({ page: String(n - 1), ...(decisions ? { view: "decisions" } : {}) })} className="btn-quiet text-xs">Newer</a> : <span />}
            {(n + 1) * PAGE < (decisions ? log.total_decisions : log.total_events) && (
              <a href={link({ page: String(n + 1), ...(decisions ? { view: "decisions" } : {}) })} className="btn-quiet text-xs">Older</a>
            )}
          </div>
        )}
      </div>
    </Shell>
  );
}
