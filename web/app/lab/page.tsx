/**
 * The laboratory (slice 14 P7). What was sent to this examiner's post, with its seal and
 * movements; acknowledging receipt; filing the report into the case. Nothing else of any
 * case - the API scopes every row to items sent to this post.
 */
import { redirect } from "next/navigation";

import Shell, { PageHeader } from "../components/Shell";
import { Movements, STATE_LABEL } from "../components/Custody";
import { IconClock, IconDoc, IconFlask, IconUpload } from "../components/icons";
import { AreaTitle, Empty, Notice, Stat } from "../components/ui";
import { currentSubject, get, type CustodyItem } from "../lib/api";
import { FULL_AADHAAR } from "../lib/refusals";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  input: "Choose a file, and say whether the seal was intact.",
  fullaadhaar: FULL_AADHAAR,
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
        <PageHeader title={<AreaTitle tile="tile-lab" icon={<IconFlask className="h-6 w-6" />}>Laboratory</AreaTitle>} crumbs={[{ label: "Laboratory" }]} />
        <div className="mx-auto max-w-[88rem] px-6 py-6 lg:px-10">
          <Empty title="Not for this post" icon={<IconFlask className="h-5 w-5" />}>This page is for a forensic laboratory&apos;s examiner.</Empty>
        </div>
      </Shell>
    );
  }
  const current = lab.items.filter((i) => i.with_you);
  const past = lab.items.filter((i) => !i.with_you);
  const received = current.filter((i) => i.movements.at(-1)?.kind === "lab_received").length;

  return (
    <Shell subject={subject} returnTo="/lab" active="lab">
      <PageHeader eyebrow="Forensic examination" title={<AreaTitle tile="tile-lab" icon={<IconFlask className="h-6 w-6" />}>Items sent to this <span className="em">laboratory</span></AreaTitle>} crumbs={[{ label: "Laboratory" }]}
        meta="You see the object, its seal and the number on its packet. Your report goes into the case; the case itself is not opened to you." />
      <div className="mx-auto max-w-[88rem] space-y-5 px-6 py-6 lg:px-10">
        {subject.exploring && (
          <Notice tone="caution" title="Exploring: you see every station">
            This page normally shows one post's slice. Development only; a deployment refuses explore mode.
          </Notice>
        )}
        {error && <Notice tone="danger" title="Not recorded">{ERRORS[error] ?? ERRORS.refused}</Notice>}
        {filed && <Notice tone="verified" title="Report filed">It is in the case now, for the officers to read.</Notice>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Stat label="Sent to you" value={current.length - received} tile="tile bg-caution-100 text-caution-700" icon={<IconClock className="h-4 w-4" />} />
          <Stat label="With you now" value={received} tile="tile-lab" icon={<IconFlask className="h-4 w-4" />} />
          <Stat label="Sent here before" value={past.length} tile="tile-assurance" icon={<IconDoc className="h-4 w-4" />} />
        </div>
        {current.length === 0 && <Empty title="Nothing with you now" icon={<IconFlask className="h-5 w-5" />}>Items sent here by a station&apos;s Malkhana appear here.</Empty>}
        <ul className="space-y-3">
          {current.map((item) => {
            const acknowledged = item.movements.at(-1)?.kind === "lab_received";
            return (
              <li key={item.item_id} className="surface relative space-y-3 overflow-hidden px-5 py-4 pl-6 transition hover:shadow-lift before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-gradient-to-b before:from-teal-300 before:to-teal-600 before:content-['']">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="tile-lab mt-0.5 h-10 w-10"><IconFlask className="h-5 w-5" /></span>
                    <div className="min-w-0">
                      <p className="section-title">{item.description}</p>
                      <p className="mono mt-0.5 text-ink-500">
                        {item.case_reference}{item.register_no ? ` · register ${item.register_no}` : ""}
                        {item.seal_no ? ` · seal ${item.seal_no}` : ""}
                      </p>
                    </div>
                  </div>
                  <span className={`${STATE_LABEL[item.state].tone}`}>
                    {acknowledged ? "With you" : "Sent to you"}
                  </span>
                </div>
                <div className="rounded-xl bg-paper-100 px-4 py-3">
                  <Movements item={item} />
                </div>
                {!acknowledged && (
                  <form method="post" action="/actions/govern" className="flex flex-wrap items-center gap-2 rounded-xl border border-teal-100 bg-teal-50/50 px-3 py-3">
                    <input type="hidden" name="intent" value="custody-move" />
                    <input type="hidden" name="item_id" value={item.item_id} />
                    <input type="hidden" name="kind" value="lab_received" />
                    <input type="hidden" name="next" value="/lab" />
                    <select name="seal_intact" required defaultValue="" className="field w-auto">
                      <option value="" disabled>Seal on arrival?</option>
                      <option value="true">Seal intact</option>
                      <option value="false">Seal NOT intact</option>
                    </select>
                    <input name="remark" maxLength={500} placeholder="Remark (optional)" className="field w-auto min-w-[14rem]" />
                    <button type="submit" className="btn-primary">Record receipt</button>
                  </form>
                )}
                <form method="post" action="/actions/lab-report" encType="multipart/form-data"
                      className="flex flex-wrap items-center gap-2 border-t border-paper-200 pt-3">
                  <input type="hidden" name="item_id" value={item.item_id} />
                  <input type="file" name="file" required accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,.docx,.txt" className="text-[0.8125rem] text-ink-700 file:mr-3 file:rounded-lg file:border-0 file:bg-teal-50 file:px-3 file:py-1.5 file:text-[0.8125rem] file:font-semibold file:text-teal-800 hover:file:bg-teal-100" />
                  <button type="submit" className="btn-quiet"><IconUpload className="h-4 w-4" /> File the report into the case</button>
                </form>
              </li>
            );
          })}
        </ul>
        {past.length > 0 && (
          <details className="panel">
            <summary className="flex cursor-pointer items-center gap-3 px-5 py-4 transition hover:bg-paper-100">
              <span className="tile-assurance h-9 w-9"><IconDoc className="h-4 w-4" /></span>
              <span className="section-title">Sent here before ({past.length})</span>
            </summary>
            <ul className="divide-y divide-paper-200 border-t border-paper-200">
              {past.map((item) => (
                <li key={item.item_id} className="space-y-1 px-5 py-3.5">
                  <p className="text-[0.875rem] font-semibold text-ink-900">{item.description} <span className="mono font-normal text-ink-500">{item.case_reference}</span></p>
                  <Movements item={item} />
                  {item.may_report && (
                    <form method="post" action="/actions/lab-report" encType="multipart/form-data"
                          className="flex flex-wrap items-center gap-2 pt-1">
                      <input type="hidden" name="item_id" value={item.item_id} />
                      <input type="file" name="file" required accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,.docx,.txt" className="text-[0.8125rem] text-ink-700 file:mr-3 file:rounded-lg file:border-0 file:bg-teal-50 file:px-3 file:py-1.5 file:text-[0.8125rem] file:font-semibold file:text-teal-800 hover:file:bg-teal-100" />
                      <button type="submit" className="btn-quiet">File the report (within 30 days of return)</button>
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
