/**
 * The case page's "Send to court" panel (slice 14 P7). A server-rendered form: choose a
 * court post and tick the documents; the bundle is frozen when it is sent.
 */
import { when } from "./ui";
import { IconChecklist } from "./icons";
import type { CaseBundles, DocumentRecord } from "../lib/api";
import { docClassLabel } from "../lib/docClass";
import { language, rich, tx } from "../lib/tr";

export function CourtBundlePanel({ caseId, bundles, documents }: {
  caseId: string; bundles: CaseBundles; documents: DocumentRecord[];
}) {
  const next = `/cases/${caseId}#court`;
  // The current original of each document the sender can open in full: the newest version
  // that is neither a redacted copy nor disposed. Versions are in version order, and a
  // redaction is numbered after the original it was made from.
  const choices = documents
    .filter((d) => !d.masked)
    .map((d) => ({ title: d.title, docClass: d.doc_class,
                   version: [...d.versions].reverse().find((v) => !v.is_derivative && v.lifecycle_state !== "disposed") }))
    .filter((c): c is { title: string; docClass: string | null | undefined; version: NonNullable<typeof c.version> } =>
      c.version !== undefined);
  return (
    <section id="court" className="panel scroll-mt-6" aria-labelledby="court-heading">
      <div className="panel-head justify-start">
        <span className="tile-court h-9 w-9 shadow-sm ring-1 ring-purple-200/60"><IconChecklist className="h-4 w-4" /></span>
        <div className="min-w-0">
          <p className="font-mono text-[0.62rem] font-medium uppercase tracking-[0.14em] text-ink-400">{tx("Court")}</p>
          <h2 id="court-heading" className="panel-title">{tx("Send to court")}</h2>
        </div>
      </div>
      <div className="space-y-3 px-5 py-4">
        {bundles.may_send && bundles.courts.length > 0 && choices.length > 0 ? (
          <form method="post" action="/actions/govern" className="space-y-2">
            <input type="hidden" name="intent" value="bundle-send" />
            <input type="hidden" name="case_id" value={caseId} />
            <input type="hidden" name="next" value={next} />
            <label className="block text-xs font-semibold text-ink-700">
              {tx("Court")}
              <select name="court_post_id" required defaultValue="" className="field mt-1 text-xs">
                <option value="" disabled>{tx("Choose a court")}</option>
                {bundles.courts.map((c) => (
                  <option key={c.post_id} value={c.post_id}>{c.title}, {c.organization} ({c.place})</option>
                ))}
              </select>
            </label>
            <fieldset className="max-h-48 space-y-1 overflow-y-auto rounded-xl border border-purple-100 bg-purple-50/40 px-3 py-2">
              <legend className="px-1 text-xs font-semibold text-ink-700">{tx("Documents")}</legend>
              {choices.map((c) => (
                <label key={c.version.id} className="flex items-center gap-2 rounded-lg px-1.5 py-1 text-xs text-ink-800 hover:bg-white">
                  <input type="checkbox" name="version_ids" value={c.version.id} />
                  <span className="truncate">{c.title}</span>
                  <span className="shrink-0 text-ink-500">{docClassLabel({ doc_class: c.docClass }, language())}</span>
                </label>
              ))}
            </fieldset>
            <input name="note" maxLength={500} placeholder={tx("Note to the court (optional)")} className="field text-xs" />
            <button type="submit" className="btn-primary w-full text-xs">{tx("Send this bundle")}</button>
            <p className="text-[0.75rem] leading-snug text-ink-500">
              {tx("The court reads exactly these, frozen as they are now. Protected identities stay withheld.")}
            </p>
          </form>
        ) : (
          <p className="text-xs text-ink-500">
            {!bundles.may_send
              ? tx("A bundle can be sent once the chargesheet is filed, by the SHO, the investigating officer or the prosecutor.")
              : bundles.courts.length === 0
                ? tx("No court post covers this station yet. The administrator sets one up.")
                : tx("No document can be sent yet.")}
          </p>
        )}
        {bundles.bundles.length > 0 && (
          <ul className="space-y-2 border-t border-paper-200 pt-3 text-[0.75rem] text-ink-600">
            {bundles.bundles.map((b) => (
              <li key={b.bundle_id} className="flex items-start justify-between gap-2 rounded-xl border border-paper-200 border-l-4 border-l-purple-300 bg-paper-50 px-3 py-2">
                <span>
                  {rich("{0}: {1} document{2}, {3}, {4}{5}", <strong className="text-ink-800">{b.court}</strong>, b.documents, b.documents === 1 ? "" : "s", b.sent_by, when(b.sent_at, language()), b.withdrawn ? ` ${tx("· withdrawn")}` : "")}
                </span>
                {!b.withdrawn && bundles.may_send && (
                  <form method="post" action="/actions/govern">
                    <input type="hidden" name="intent" value="bundle-withdraw" />
                    <input type="hidden" name="case_id" value={caseId} />
                    <input type="hidden" name="bundle_id" value={b.bundle_id} />
                    <input type="hidden" name="next" value={next} />
                    <button type="submit" className="text-danger-700 underline">{tx("Withdraw")}</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
