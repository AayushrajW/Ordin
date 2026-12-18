/**
 * Disposal by the administrator (slice 14 P8, ADR 0042). The administrator reads no
 * evidence, so versions are listed by class, number, level and date - never by title,
 * which is the uploaded file's name and can be a victim's. The checks are the records
 * officer's, on the server: anchored first, never a locked diary entry.
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import Shell, { PageHeader } from "../../components/Shell";
import { IconAlert, IconDoc, IconLock, IconTrash } from "../../components/icons";
import { AreaTitle, Empty, Notice, when } from "../../components/ui";
import { currentSubject, get, type AdminCase } from "../../lib/api";
import { docClassLabel } from "../../lib/docClass";
import { parseLanguage } from "../../lib/i18n";
import OrderReference from "../OrderReference";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Versions = {
  case_reference: string;
  versions: { version_id: string; doc_class: string; level: number; version_no: number; filed_at: string;
              lifecycle_state: string; redacted: boolean; anchored: boolean; locked_diary_entry: boolean }[];
};

const ERRORS: Record<string, string> = {
  not_anchored: "That version has no anchor yet. A version is disposed of only once it has been anchored.",
  already_disposed: "That version was already disposed of.",
  locked_diary_entry: "A locked case-diary entry is never disposed of; it is superseded by a correction.",
  confirm: "Type the version label exactly to confirm.",
  order_reference_required: "Give the office order reference the disposal is made under (3 to 80 characters).",
  proposal_pending: "A disposal of that version is already waiting for a second administrator's approval.",
  out_of_scope: "That case is outside your area. An administrator whose area includes its station has to act.",
  self_administration: "An administrator cannot act on their own account.",
  refused: "Not disposed of. Nothing changed.",
};

export default async function AdminDisposal({ searchParams }: { searchParams: Promise<{ case?: string; error?: string; done?: string; proposed?: string }> }) {
  const subject = await currentSubject();
  if (!subject) redirect("/login?next=/admin/disposal");
  const { case: caseId, error, done, proposed } = await searchParams;
  const lang = parseLanguage((await cookies()).get("ordin_lang")?.value);
  const cases = await get<AdminCase[]>("/admin/cases");
  if (!cases) redirect("/");
  const chosen = caseId && UUID.test(caseId) ? await get<Versions>(`/admin/cases/${caseId}/versions`) : null;

  return (
    <Shell subject={subject} returnTo="/admin/disposal" active="admin">
      <PageHeader eyebrow="Administration" title={<AreaTitle tile="tile-assurance" icon={<IconTrash className="h-6 w-6" />}>Dispose of a <span className="em">document</span></AreaTitle>}
        crumbs={[{ label: "Administration", href: "/admin" }, { label: "Disposal" }]}
        meta="Destroys a version's stored bytes and its extracted text, keeping its anchor and the record of why. It cannot be undone, so a second administrator approves it before anything is destroyed." />
      <div className="mx-auto max-w-[88rem] space-y-5 px-6 py-6 lg:px-10">
        {error && <Notice tone="danger" title="Not disposed of">{ERRORS[error] ?? ERRORS.refused}</Notice>}
        {done && <Notice tone="verified" title="Disposed of">The version now verifies as disposed, with its basis recorded.</Notice>}
        {proposed && (
          <Notice tone="signal" title="Sent for a second administrator's approval">
            Nothing is destroyed yet. Another administrator whose area includes this case approves it under{" "}
            <a href="/admin#proposals" className="font-semibold underline underline-offset-2">Waiting for a second administrator</a>;
            until then you may withdraw it there. It lapses by itself if nobody approves it.
          </Notice>
        )}
        <div className="relative flex gap-3 overflow-hidden rounded-2xl border border-danger-100 bg-danger-50/70 py-3.5 pl-5 pr-4 text-[0.8125rem] text-danger-800 shadow-card before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-danger-500 before:content-['']">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-danger-100 text-danger-700"><IconAlert className="h-4 w-4" /></span>
          <p className="pt-1">It cannot be undone. Versions are listed by class, number, level and date, never by title.</p>
        </div>
        <form method="get" action="/admin/disposal" className="surface flex flex-wrap items-end gap-3 px-5 py-4">
          <label className="text-[0.75rem] font-semibold text-ink-600">Case
            <select name="case" required defaultValue={caseId ?? ""} className="field mt-1 min-w-[16rem]">
              <option value="" disabled>Choose a case</option>
              {cases.map((c) => <option key={c.case_id} value={c.case_id}>{c.reference}</option>)}
            </select>
          </label>
          <button type="submit" className="btn-primary">Show its versions</button>
        </form>
        {chosen && (chosen.versions.length === 0 ? <Empty title="No document" icon={<IconDoc className="h-5 w-5" />}>This case holds no document.</Empty> : (
          <ul className="space-y-3">
            {chosen.versions.map((v) => {
              const label = `v${v.version_no}`;
              const disposable = v.lifecycle_state !== "disposed" && v.anchored && !v.locked_diary_entry;
              return (
                <li key={v.version_id} className="surface space-y-3 px-5 py-4 text-[0.875rem] transition hover:shadow-lift">
                  <div className="flex items-start gap-3">
                    <span className={v.lifecycle_state === "disposed" ? "tile-assurance h-10 w-10" : "tile-documents h-10 w-10"}>
                      {v.locked_diary_entry ? <IconLock className="h-5 w-5" /> : <IconDoc className="h-5 w-5" />}
                    </span>
                    <div className="min-w-0">
                      <p className="font-semibold text-ink-900">
                        {docClassLabel({ doc_class: v.doc_class })} · {label}{v.redacted ? " · redacted copy" : ""} · L{v.level}
                      </p>
                      <p className="text-ink-500">
                        Filed {when(v.filed_at)} · {v.lifecycle_state}
                        {v.anchored ? " · anchored" : " · not yet anchored"}{v.locked_diary_entry ? " · locked diary entry" : ""}
                      </p>
                    </div>
                  </div>
                  {disposable && (
                    <form method="post" action="/actions/admin" className="flex flex-wrap items-end gap-2 rounded-xl border border-danger-100 bg-danger-50/40 px-3 py-3">
                      <input type="hidden" name="action" value="dispose" />
                      <input type="hidden" name="version_id" value={v.version_id} />
                      <input type="hidden" name="case_id" value={caseId} />
                      <input type="hidden" name="label" value={label} />
                      <select name="basis" required defaultValue="" className="field w-auto">
                        <option value="" disabled>Choose the basis</option>
                        <option value="erroneous_upload">Erroneous upload</option>
                        <option value="superseded_original">Superseded original</option>
                        <option value="court_order">Court order</option>
                        <option value="retention_expiry">Retention expiry (no retention schedule is configured in this build)</option>
                      </select>
                      <OrderReference lang={lang} compact />
                      <input name="confirm" required pattern={label} placeholder={`Type ${label} to confirm`} className="field w-auto" />
                      <button type="submit" className="btn-danger"><IconTrash className="h-4 w-4" /> Propose disposal</button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        ))}
      </div>
    </Shell>
  );
}
