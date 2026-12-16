/**
 * Seized property (slice 14, P6): the case page's panel, and the Malkhana register's
 * rows. Server-rendered forms; the API decides every one of them again.
 */
import { when } from "./ui";
import type { CustodyItem, Destination } from "../lib/api";

const field = "field mt-1 text-xs";
const caption = "block text-xs font-semibold text-ink-700";

export const STATE_LABEL: Record<CustodyItem["state"], { en: string; tone: string }> = {
  awaiting: { en: "Awaiting the Malkhana", tone: "chip-caution" },
  in_custody: { en: "In the Malkhana", tone: "chip-verified" },
  out: { en: "Out", tone: "chip-signal" },
  released: { en: "Released", tone: "chip" },
  destroyed: { en: "Destroyed", tone: "chip" },
};

const KIND_LABEL: Record<string, string> = {
  received: "Received into the Malkhana",
  sent_out: "Sent out",
  lab_received: "Received at the laboratory",
  returned: "Returned",
  released: "Released",
  destroyed: "Destroyed",
};

export function Movements({ item }: { item: CustodyItem }) {
  if (item.movements.length === 0) {
    return <p className="text-[0.6875rem] text-ink-500">Recorded by {item.recorded_by}, {when(item.recorded_at)}. Not yet received.</p>;
  }
  return (
    <ol className="space-y-1 border-l-2 border-paper-200 pl-3 text-[0.6875rem] text-ink-600">
      <li>Recorded by {item.recorded_by}, {when(item.recorded_at)}</li>
      {item.movements.map((m, i) => (
        <li key={i}>
          <strong className="text-ink-800">{KIND_LABEL[m.kind] ?? m.kind}</strong>
          {m.party ? ` - ${m.party}` : ""}{m.reference ? ` (${m.reference})` : ""}
          {m.seal_intact === false && <span className="font-semibold text-danger-700"> · seal not intact</span>}
          {m.seal_intact === true && " · seal intact"}
          {" · "}{m.by}, {when(m.at)}
          {m.remark && <span className="block text-ink-500">{m.remark}</span>}
        </li>
      ))}
    </ol>
  );
}

export function SeizedProperty({ caseId, items, maySeize }: { caseId: string; items: CustodyItem[]; maySeize: boolean }) {
  // Today in India, not in UTC: before 05:30 IST the two disagree.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  return (
    <section id="custody" className="panel scroll-mt-6" aria-labelledby="custody-heading">
      <div className="panel-head">
        <h2 id="custody-heading" className="panel-title">Seized property</h2>
        <span className="text-[0.6875rem] text-ink-500">{items.length}</span>
      </div>
      <div className="space-y-3 px-5 py-4">
        {items.length === 0 && <p className="text-xs text-ink-500">Nothing seized in this case has been recorded.</p>}
        {items.map((item) => (
          <div key={item.item_id} className="space-y-1.5 rounded-lg border border-paper-200 px-3 py-2.5">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-semibold text-ink-900">{item.description}</p>
              <span className={`${STATE_LABEL[item.state].tone} shrink-0 text-[0.625rem]`}>{STATE_LABEL[item.state].en}</span>
            </div>
            <p className="mono text-[0.6875rem] text-ink-500">
              {item.register_no ? `Register ${item.register_no}` : "No register number yet"}
              {item.seal_no ? ` · seal ${item.seal_no}` : ""}{item.quantity ? ` · qty ${item.quantity}` : ""} · seized {item.seized_on}
            </p>
            <Movements item={item} />
          </div>
        ))}
        {maySeize && (
          <details className="rounded-lg border border-dashed border-paper-300 px-3 py-2">
            <summary className="cursor-pointer text-xs font-semibold text-ink-800">Record a seized object</summary>
            <form method="post" action="/actions/govern" className="mt-2 space-y-2">
              <input type="hidden" name="intent" value="seize" />
              {/* Made when the form is drawn: submitting it twice records one object. */}
              <input type="hidden" name="item_id" value={crypto.randomUUID()} />
              <input type="hidden" name="case_id" value={caseId} />
              <input type="hidden" name="next" value={`/cases/${caseId}#custody`} />
              <label className={caption}>
                What it is
                <input name="description" required minLength={3} maxLength={300} className={field}
                       placeholder="The object, not the people: e.g. Mobile phone, black, cracked screen" />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className={caption}>
                  Seal number
                  <input name="seal_no" maxLength={60} className={field} />
                </label>
                <label className={caption}>
                  Quantity
                  <input name="quantity" maxLength={60} className={field} />
                </label>
              </div>
              <label className={caption}>
                Seized on
                <input type="date" name="seized_on" required max={today} defaultValue={today} className={field} />
              </label>
              <button type="submit" className="btn-primary w-full text-xs">Record it for the Malkhana</button>
              <p className="text-[0.6875rem] leading-snug text-ink-500">
                The station&apos;s Malkhana in-charge is told, and receives it under a register number.
              </p>
            </form>
          </details>
        )}
      </div>
    </section>
  );
}

/** The one or few movements the register allows next, as forms. */
export function NextMovement({ item, destinations = [] }: { item: CustodyItem; destinations?: Destination[] }) {
  const next = `/malkhana#item-${item.item_id}`;
  const hidden = (
    <>
      <input type="hidden" name="intent" value="custody-move" />
      <input type="hidden" name="item_id" value={item.item_id} />
      <input type="hidden" name="next" value={next} />
    </>
  );
  const seal = (
    <label className="flex items-center gap-2 text-xs text-ink-700">
      <select name="seal_intact" required defaultValue="" className="field text-xs">
        <option value="" disabled>Seal checked?</option>
        <option value="true">Seal intact</option>
        <option value="false">Seal NOT intact</option>
      </select>
    </label>
  );
  const remark = <input name="remark" maxLength={500} placeholder="Remark (optional)" className={field} />;

  if (item.state === "awaiting") {
    return (
      <form method="post" action="/actions/govern" className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
        {hidden}
        <input type="hidden" name="kind" value="received" />
        <input name="register_no" required maxLength={40} placeholder="Malkhana register no., e.g. M-117/2026" className="field text-xs" />
        {seal}
        <button type="submit" className="btn-primary text-xs">Receive</button>
      </form>
    );
  }
  if (item.state === "out") {
    return (
      <form method="post" action="/actions/govern" className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
        {hidden}
        <input type="hidden" name="kind" value="returned" />
        <input name="party" maxLength={200} placeholder="Returned by" className="field text-xs" />
        {seal}
        <button type="submit" className="btn-primary text-xs">Take back</button>
      </form>
    );
  }
  if (item.state === "in_custody") {
    return (
      <details className="text-xs">
        <summary className="cursor-pointer font-semibold text-ink-800">Record a movement</summary>
        <form method="post" action="/actions/govern" className="mt-2 grid gap-2 sm:grid-cols-2">
          {hidden}
          <select name="kind" required defaultValue="sent_out" className="field text-xs">
            <option value="sent_out">Send out (laboratory, court, another station)</option>
            <option value="released">Release on an order</option>
            <option value="destroyed">Destroy on an order</option>
          </select>
          <select name="to_post_id" defaultValue="" className="field text-xs">
            <option value="">Send to: someone outside Ordin (type below)</option>
            {destinations.map((d) => (
              <option key={d.post_id} value={d.post_id}>{d.title}, {d.organization} ({d.place})</option>
            ))}
          </select>
          <input name="party" maxLength={200} placeholder="To whom, if not chosen above (needed to release)" className="field text-xs" />
          <input name="reference" maxLength={200} placeholder="Letter, receipt or order no. (needed to release or destroy)" className="field text-xs" />
          {remark}
          <button type="submit" className="btn-primary text-xs sm:col-span-2">Record</button>
        </form>
      </details>
    );
  }
  return null;
}
