/**
 * The laboratory (slice 14 P7). What was sent to this examiner's post, with its seal and
 * movements; acknowledging receipt; filing the report into the case. Nothing else of any
 * case - the API scopes every row to items sent to this post.
 */
import { redirect } from "next/navigation";

import Shell, { PageHeader } from "../components/Shell";
import { Movements, STATE_LABEL } from "../components/Custody";
import { Empty, Notice } from "../components/ui";
import { currentSubject, get, type CustodyItem } from "../lib/api";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  input: "Choose a file, and say whether the seal was intact.",
  notwithyou: "That item is no longer with this laboratory, so a report cannot be filed against it.",
  toolarge: "The file is too large.",
  unreadable: "The file could not be read. Send a PDF, an image or a Word document.",
  badmove: "That is not possible for this item now.",
  already: "Receipt of this item is already recorded.",
  refused: "Not recorded.",
  unreachable: "The server did not answer. Nothing was recorded.",
};

export default async function LabPage({ searchParams }: { searchParams: Promise<{ error?: string; filed?: string }> }) {
  const subject = await currentSubject();
  if (!subject) redirect("/login?next=/lab");
  const { error, filed } = await searchParams;
  const lab = await get<{ items: (CustodyItem & { with_you: boolean; may_report: boolean })[] }>("/lab");

  if (!lab) {
    return (
      <Shell subject={subject} returnTo="/lab" active="lab">
        <PageHeader title="Laboratory" crumbs={[{ label: "Laboratory" }]} />
        <div className="mx-auto max-w-[88rem] px-6 py-8 lg:px-10">
          <Empty title="Not for this post">This page is for a forensic laboratory&apos;s examiner.</Empty>
        </div>
      </Shell>
    );
  }
  const current = lab.items.filter((i) => i.with_you);
  const past = lab.items.filter((i) => !i.with_you);

  return (
    <Shell subject={subject} returnTo="/lab" active="lab">
      <PageHeader eyebrow="Forensic examination" title="Items sent to this laboratory" crumbs={[{ label: "Laboratory" }]}
        meta="You see the object, its seal and the number on its packet. Your report goes into the case; the case itself is not opened to you." />
      <div className="mx-auto max-w-[88rem] space-y-5 px-6 py-6 lg:px-10">
        {subject.exploring && (
          <Notice tone="caution" title="Exploring: you see every station">
            This page normally shows one post's slice. Development only; a deployment refuses explore mode.
          </Notice>
        )}
        {error && <Notice tone="danger" title="Not recorded">{ERRORS[error] ?? ERRORS.refused}</Notice>}
        {filed && <Notice tone="verified" title="Report filed">It is in the case now, for the officers to read.</Notice>}
        {current.length === 0 && <Empty title="Nothing with you now">Items sent here by a station&apos;s Malkhana appear here.</Empty>}
        <ul className="space-y-3">
          {current.map((item) => {
            const acknowledged = item.movements.at(-1)?.kind === "lab_received";
            return (
              <li key={item.item_id} className="surface space-y-3 px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-ink-900">{item.description}</p>
                    <p className="mono text-[0.6875rem] text-ink-500">
                      {item.case_reference}{item.register_no ? ` · register ${item.register_no}` : ""}
                      {item.seal_no ? ` · seal ${item.seal_no}` : ""}
                    </p>
                  </div>
                  <span className={`${STATE_LABEL[item.state].tone} text-[0.6875rem]`}>
                    {acknowledged ? "With you" : "Sent to you"}
                  </span>
                </div>
                <Movements item={item} />
                {!acknowledged && (
                  <form method="post" action="/actions/govern" className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="intent" value="custody-move" />
                    <input type="hidden" name="item_id" value={item.item_id} />
                    <input type="hidden" name="kind" value="lab_received" />
                    <input type="hidden" name="next" value="/lab" />
                    <select name="seal_intact" required defaultValue="" className="field text-xs">
                      <option value="" disabled>Seal on arrival?</option>
                      <option value="true">Seal intact</option>
                      <option value="false">Seal NOT intact</option>
                    </select>
                    <input name="remark" maxLength={500} placeholder="Remark (optional)" className="field text-xs" />
                    <button type="submit" className="btn-primary text-xs">Record receipt</button>
                  </form>
                )}
                <form method="post" action="/actions/lab-report" encType="multipart/form-data"
                      className="flex flex-wrap items-center gap-2 border-t border-paper-200 pt-3">
                  <input type="hidden" name="item_id" value={item.item_id} />
                  <input type="file" name="file" required accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,.docx,.txt" className="text-xs" />
                  <button type="submit" className="btn-quiet text-xs">File the report into the case</button>
                </form>
              </li>
            );
          })}
        </ul>
        {past.length > 0 && (
          <details className="surface px-5 py-3">
            <summary className="cursor-pointer text-xs font-semibold text-ink-800">Sent here before ({past.length})</summary>
            <ul className="mt-3 space-y-3">
              {past.map((item) => (
                <li key={item.item_id} className="space-y-1">
                  <p className="text-xs font-semibold text-ink-900">{item.description} <span className="mono font-normal text-ink-500">{item.case_reference}</span></p>
                  <Movements item={item} />
                  {item.may_report && (
                    <form method="post" action="/actions/lab-report" encType="multipart/form-data"
                          className="flex flex-wrap items-center gap-2 pt-1">
                      <input type="hidden" name="item_id" value={item.item_id} />
                      <input type="file" name="file" required accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,.docx,.txt" className="text-xs" />
                      <button type="submit" className="btn-quiet text-xs">File the report (within 30 days of return)</button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </Shell>
  );
}
