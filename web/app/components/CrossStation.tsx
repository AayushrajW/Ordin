/**
 * The case page's two cross-station panels: moving the case to another station, and
 * bringing someone from another station in. Server-rendered forms, so they work with
 * scripting off. The API decides every one of them again.
 */
import { IconArrowRight, IconUser } from "./icons";
import { when } from "./ui";
import type { CaseAccess, CaseTransfer, Candidate } from "../lib/api";

const field = "field mt-1 text-xs";
const caption = "block text-xs font-semibold text-ink-700";

export function TransferPanel({ caseId, transfer }: { caseId: string; transfer: CaseTransfer }) {
  const next = `/cases/${caseId}`;
  return (
    <section className="panel" aria-labelledby="transfer-heading">
      <div className="panel-head justify-start">
        <span className="tile-cases h-9 w-9 shadow-sm ring-1 ring-ink-200/60"><IconArrowRight className="h-4 w-4" /></span>
        <div className="min-w-0">
          <p className="font-mono text-[0.62rem] font-medium uppercase tracking-[0.14em] text-ink-400">Cross-station</p>
          <h2 id="transfer-heading" className="panel-title">Move to another station</h2>
        </div>
      </div>
      <div className="space-y-3 px-5 py-4">
        {transfer.pending ? (
          <>
            <p className="text-xs text-ink-700">
              Waiting for <strong>{transfer.pending.to_station}</strong> to accept. Asked by {transfer.pending.requested_by},{" "}
              {when(transfer.pending.requested_at)}. Nothing moves until they do.
            </p>
            <p className="rounded-xl border-l-4 border-ink-300 bg-ink-100/50 px-3 py-2 text-xs text-ink-700">{transfer.pending.reason}</p>
            <form method="post" action="/actions/govern">
              <input type="hidden" name="intent" value="transfer-cancel" />
              <input type="hidden" name="transfer_id" value={transfer.pending.transfer_id} />
              <input type="hidden" name="next" value={next} />
              <button type="submit" className="btn-quiet w-full text-xs">Withdraw the request</button>
            </form>
          </>
        ) : (
          <form method="post" action="/actions/govern" className="space-y-2">
            <input type="hidden" name="intent" value="transfer" />
            <input type="hidden" name="case_id" value={caseId} />
            <input type="hidden" name="next" value={next} />
            <label className={caption}>
              To
              <select name="to_jurisdiction_id" required defaultValue="" className={field}>
                <option value="" disabled>Choose a station</option>
                {transfer.stations.map((s) => (
                  <option key={s.jurisdiction_id} value={s.jurisdiction_id}>{s.name}{s.division ? ` - ${s.division}` : ""}</option>
                ))}
              </select>
            </label>
            <label className={caption}>
              Why
              <textarea name="reason" required minLength={20} maxLength={1000} rows={2} className={field}
                        placeholder="At least 20 characters. The receiving SHO reads this before deciding." />
            </label>
            <button type="submit" className="btn-primary w-full text-xs">Ask them to take it <IconArrowRight className="h-3.5 w-3.5" /></button>
            <p className="text-[0.75rem] leading-snug text-ink-500">
              Their SHO accepts or declines. Once accepted the case is theirs: this station's designations end.
            </p>
          </form>
        )}
        {transfer.history.length > 0 && (
          <ul className="space-y-1.5 border-t border-paper-200 pt-3 text-[0.75rem] text-ink-500">
            {transfer.history.map((h, i) => (
              <li key={i} className="flex gap-2">
                <span aria-hidden className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-ink-300" />
                <span>{h.from} to {h.to}: <strong>{h.state}</strong>, {when(h.at)}{h.remark ? ` - ${h.remark}` : ""}</span></li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export function AccessPanel({ caseId, access, candidates, mode, query }: {
  caseId: string; access: CaseAccess; candidates: Candidate[]; mode: "assist" | "read"; query: string;
}) {
  const next = `/cases/${caseId}`;
  const both = access.may.length > 1;
  return (
    <section id="outside" className="panel scroll-mt-6" aria-labelledby="outside-heading">
      <div className="panel-head justify-start">
        <span className="tile-search h-9 w-9 shadow-sm ring-1 ring-indigo-200/60"><IconUser className="h-4 w-4" /></span>
        <div className="min-w-0">
          <p className="font-mono text-[0.62rem] font-medium uppercase tracking-[0.14em] text-ink-400">Cross-station</p>
          <h2 id="outside-heading" className="panel-title">Shared beyond this station</h2>
        </div>
      </div>
      <div className="space-y-3 px-5 py-4">
        {access.assisting.length + access.reading.length === 0 && (
          <p className="text-xs text-ink-500">Nobody holds this case except through this station.</p>
        )}
        {[...access.assisting.map((a) => ({ ...a, mode: "assist" as const })), ...access.reading.map((a) => ({ ...a, mode: "read" as const }))].map((a) => (
          <div key={a.id} className={`rounded-xl border border-paper-300/80 border-l-4 bg-paper-50 px-3 py-2.5 text-xs ${a.mode === "assist" ? "border-l-verified-400" : "border-l-signal-400"}`}>
            <p className="flex items-center justify-between gap-2">
              <strong className="text-ink-800">{a.display_name}</strong>
              <span className={a.mode === "assist" ? "chip-verified" : "chip-signal"}>{a.mode === "assist" ? "Assisting" : "Read only"}</span>
            </p>
            <p className="text-[0.75rem] text-ink-500">{a.title}{a.station ? `, ${a.station}` : ""} · until {when(a.until)}</p>
            <p className="mt-1 text-[0.75rem] text-ink-600">{a.purpose}</p>
            {access.may.includes(a.mode) && (
              <form method="post" action="/actions/govern" className="mt-1">
                <input type="hidden" name="intent" value="access-end" />
                <input type="hidden" name="case_id" value={caseId} />
                <input type="hidden" name="mode" value={a.mode} />
                <input type="hidden" name="record_id" value={a.id} />
                <input type="hidden" name="next" value={next} />
                <button type="submit" className="text-[0.75rem] font-semibold text-danger-700 underline">End now</button>
              </form>
            )}
          </div>
        ))}

        <div className="border-t border-paper-200 pt-3">
          {both && (
            <nav className="mb-3 inline-flex gap-1 rounded-full bg-paper-200 p-1 text-[0.75rem]" aria-label="Kind of access">
              <a href={`${next}?give=assist#outside`} className={mode === "assist" ? "chip-verified" : "chip-draft"}>Bring in to work it</a>
              <a href={`${next}?give=read#outside`} className={mode === "read" ? "chip-signal" : "chip-draft"}>Read-only view</a>
            </nav>
          )}
          <p className="mb-2 text-[0.75rem] leading-snug text-ink-500">
            {mode === "assist"
              ? `An officer of another station works the case with full rights, for up to ${access.limits.assist} days.`
              : `Anyone in the police sees redacted copies only, for up to ${access.limits.read} days. Prosecutors, courts and laboratories need an administrator's grant.`}
          </p>
          <form method="get" action={next} className="mb-2 flex gap-1">
            <input type="hidden" name="give" value={mode} />
            <input name="who" defaultValue={query} placeholder="Find by name, post or station" className="field text-xs" aria-label="Find a person" />
            <button type="submit" className="btn-quiet text-xs">Find</button>
          </form>
          {candidates.length === 0 ? (
            <p className="text-[0.75rem] text-ink-500">Nobody matches.</p>
          ) : (
            <form method="post" action="/actions/govern" className="space-y-2">
              <input type="hidden" name="intent" value="access-give" />
              <input type="hidden" name="case_id" value={caseId} />
              <input type="hidden" name="mode" value={mode} />
              <input type="hidden" name="next" value={next} />
              <label className={caption}>
                Person
                <select name="user_id" required defaultValue="" className={field}>
                  <option value="" disabled>Choose</option>
                  {candidates.map((c) => <option key={c.user_id} value={c.user_id}>{c.display_name} - {c.title}, {c.station}</option>)}
                </select>
              </label>
              <label className={caption}>
                Purpose
                <input name="purpose" required minLength={10} maxLength={300} className={field} placeholder="Kept with the access, and shown to them" />
              </label>
              <label className={caption}>
                For how many days
                <input type="number" name="days" required min={1} max={access.limits[mode]} defaultValue={mode === "assist" ? 14 : 7} className={`${field} w-24`} />
              </label>
              <button type="submit" className="btn-primary w-full text-xs">Give access</button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
