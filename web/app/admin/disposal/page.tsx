/**
 * Disposal by the administrator (slice 14 P8, ADR 0042). The administrator reads no
 * evidence, so versions are listed by class, number, level and date - never by title,
 * which is the uploaded file's name and can be a victim's. The checks are the records
 * officer's, on the server: anchored first, never a locked diary entry.
 */
import { redirect } from "next/navigation";

import Shell, { PageHeader } from "../../components/Shell";
import { Empty, Notice, when } from "../../components/ui";
import { currentSubject, get, type AdminCase } from "../../lib/api";
import { docClassLabel } from "../../lib/docClass";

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
  refused: "Not disposed of. Nothing changed.",
};

export default async function AdminDisposal({ searchParams }: { searchParams: Promise<{ case?: string; error?: string; done?: string }> }) {
  const subject = await currentSubject();
  if (!subject) redirect("/login?next=/admin/disposal");
  const { case: caseId, error, done } = await searchParams;
  const cases = await get<AdminCase[]>("/admin/cases");
  if (!cases) redirect("/");
  const chosen = caseId && UUID.test(caseId) ? await get<Versions>(`/admin/cases/${caseId}/versions`) : null;

  return (
    <Shell subject={subject} returnTo="/admin/disposal" active="admin">
      <PageHeader eyebrow="Administration" title="Dispose of a document"
        crumbs={[{ label: "Administration", href: "/admin" }, { label: "Disposal" }]}
        meta="Destroys a version's stored bytes and its extracted text, keeping its anchor and the record of why. It cannot be undone." />
      <div className="mx-auto max-w-[88rem] space-y-5 px-6 py-6 lg:px-10">
        {error && <Notice tone="danger" title="Not disposed of">{ERRORS[error] ?? ERRORS.refused}</Notice>}
        {done && <Notice tone="verified" title="Disposed of">The version now verifies as disposed, with its basis recorded.</Notice>}
        <form method="get" action="/admin/disposal" className="flex flex-wrap items-end gap-2">
          <label className="text-[0.75rem] font-semibold text-ink-600">Case
            <select name="case" required defaultValue={caseId ?? ""} className="field mt-1 min-w-[16rem]">
              <option value="" disabled>Choose a case</option>
              {cases.map((c) => <option key={c.case_id} value={c.case_id}>{c.reference}</option>)}
            </select>
          </label>
          <button type="submit" className="btn-primary">Show its versions</button>
        </form>
        {chosen && (chosen.versions.length === 0 ? <Empty title="No document">This case holds no document.</Empty> : (
          <ul className="space-y-3">
            {chosen.versions.map((v) => {
              const label = `v${v.version_no}`;
              const disposable = v.lifecycle_state !== "disposed" && v.anchored && !v.locked_diary_entry;
              return (
                <li key={v.version_id} className="surface space-y-2 px-5 py-4 text-[0.875rem]">
                  <p className="font-semibold text-ink-900">
                    {docClassLabel({ doc_class: v.doc_class })} · {label}{v.redacted ? " · redacted copy" : ""} · L{v.level}
                  </p>
                  <p className="text-ink-500">
                    Filed {when(v.filed_at)} · {v.lifecycle_state}
                    {v.anchored ? " · anchored" : " · not yet anchored"}{v.locked_diary_entry ? " · locked diary entry" : ""}
                  </p>
                  {disposable && (
                    <form method="post" action="/actions/admin" className="flex flex-wrap items-end gap-2">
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
                      <input name="confirm" required pattern={label} placeholder={`Type ${label} to confirm`} className="field w-auto" />
                      <button type="submit" className="btn-danger">Dispose of it</button>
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
