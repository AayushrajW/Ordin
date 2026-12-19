/**
 * Seized property (slice 14, P6): the case page's panel, and the Malkhana register's
 * rows. Server-rendered forms; the API decides every one of them again.
 */
import { when } from "./ui";
import { IconBox, IconLock } from "./icons";
import type { CustodyItem, CustodyPlace, Destination } from "../lib/api";
import { language, msg, rich, tx } from "../lib/tr";

const field = "field mt-1 text-xs";
const caption = "block text-xs font-semibold text-ink-700";

export const STATE_LABEL: Record<CustodyItem["state"], { en: string; tone: string }> = {
  awaiting: { en: msg("Awaiting the Malkhana"), tone: "chip-caution" },
  in_custody: { en: msg("In the Malkhana"), tone: "chip-verified" },
  out: { en: "Out", tone: "chip-signal" },
  released: { en: "Released", tone: "chip" },
  destroyed: { en: "Destroyed", tone: "chip" },
};

const KIND_LABEL: Record<string, string> = {
  received: msg("Received into the Malkhana"),
  placed: msg("Placed"),
  sent_out: msg("Sent out"),
  lab_received: msg("Received at the laboratory"),
  returned: msg("Returned"),
  released: msg("Released"),
  destroyed: msg("Destroyed"),
};

export function placeText(p: CustodyPlace): string {
  return [p.room, p.rack && `rack ${p.rack}`, p.shelf && `shelf ${p.shelf}`].filter(Boolean).join(" · ");
}

/** Where it is now. Said to be unrecorded rather than left out: the question is the point. */
export function Whereabouts({ item }: { item: CustodyItem }) {
  if (item.state !== "in_custody") return null;
  return item.place ? (
    <p className="flex items-center gap-1.5 text-[0.8125rem] font-semibold text-ink-800">
      <IconBox className="h-3.5 w-3.5 text-amber-700" /> {placeText(item.place)}
    </p>
  ) : (
    <p className="text-[0.8125rem] text-ink-500">{tx("Place in the Malkhana not recorded")}</p>
  );
}

export function Movements({ item }: { item: CustodyItem }) {
  if (item.movements.length === 0) {
    return <p className="text-[0.75rem] text-ink-500">{rich("Recorded by {0}, {1}. Not yet received.", item.recorded_by, when(item.recorded_at, language()))}</p>;
  }
  return (
    <ol className="space-y-1 border-l-2 border-amber-200 pl-3 text-[0.75rem] text-ink-600">
      <li>{rich("Recorded by {0}, {1}", item.recorded_by, when(item.recorded_at, language()))}</li>
      {item.movements.map((m, i) => (
        <li key={i}>
          <strong className="text-ink-800">{tx(KIND_LABEL[m.kind] ?? m.kind)}</strong>
          {m.party ? ` - ${m.party}` : ""}{m.reference ? ` (${m.reference})` : ""}
          {m.place ? ` - ${placeText(m.place)}` : ""}
          {m.seal_intact === false && <span className="font-semibold text-danger-700">{" "}{tx("· seal not intact")}</span>}
          {m.seal_intact === true && ` ${tx("· seal intact")}`}
          {" · "}{m.by}, {when(m.at, language())}
          {m.remark && <span className="block text-ink-500">{m.remark}</span>}
        </li>
      ))}
    </ol>
  );
}

/** On the case: only when it is known. A reader outside the police is never told, and cannot
 *  tell "not recorded" from "not yours", so the page does not guess which. */
function CaseWhereabouts({ item }: { item: CustodyItem }) {
  return item.place ? <Whereabouts item={item} /> : null;
}

export function SeizedProperty({ caseId, items, maySeize }: { caseId: string; items: CustodyItem[]; maySeize: boolean }) {
  // Today in India, not in UTC: before 05:30 IST the two disagree.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  return (
    <section id="custody" className="panel scroll-mt-6" aria-labelledby="custody-heading">
      <div className="panel-head">
        <div className="flex min-w-0 items-center gap-3">
          <span className="tile-malkhana h-9 w-9 shadow-sm ring-1 ring-amber-200/60"><IconLock className="h-4 w-4" /></span>
          <div className="min-w-0">
            <p className="font-mono text-[0.62rem] font-medium uppercase tracking-[0.14em] text-ink-400">{tx("Malkhana")}</p>
            <h2 id="custody-heading" className="panel-title">{tx("Seized property")}</h2>
          </div>
        </div>
        <span className="num rounded-full bg-amber-50 px-2.5 py-0.5 font-display text-[0.95rem] font-semibold text-amber-800 ring-1 ring-inset ring-amber-200/70">{items.length}</span>
      </div>
      <div className="space-y-3 px-5 py-4">
        {items.length === 0 && <p className="text-xs text-ink-500">{tx("Nothing seized in this case has been recorded.")}</p>}
        {items.map((item) => (
          <div key={item.item_id} className="space-y-1.5 rounded-xl border border-paper-200 border-l-4 border-l-amber-300 bg-paper-50/70 px-3 py-2.5">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-semibold text-ink-900">{item.description}</p>
              <span className={`${STATE_LABEL[item.state].tone} shrink-0 text-[0.75rem]`}>{tx(STATE_LABEL[item.state].en)}</span>
            </div>
            <p className="mono text-[0.75rem] text-ink-500">
              {rich("{0}{1}{2} · seized {3}", item.register_no ? tx("Register {0}", item.register_no) : tx("No register number yet"), item.seal_no ? ` ${tx("· seal {0}", item.seal_no)}` : "", item.quantity ? ` ${tx("· qty {0}", item.quantity)}` : "", item.seized_on)}
            </p>
            <CaseWhereabouts item={item} />
            <Movements item={item} />
          </div>
        ))}
        {maySeize && (
          <details className="rounded-xl border border-dashed border-amber-300 bg-amber-50/40 px-3 py-2">
            <summary className="cursor-pointer text-xs font-semibold text-ink-800">{tx("Record a seized object")}</summary>
            <form method="post" action="/actions/govern" className="mt-2 space-y-2">
              <input type="hidden" name="intent" value="seize" />
              {/* Made when the form is drawn: submitting it twice records one object. */}
              <input type="hidden" name="item_id" value={crypto.randomUUID()} />
              <input type="hidden" name="case_id" value={caseId} />
              <input type="hidden" name="next" value={`/cases/${caseId}#custody`} />
              <label className={caption}>
                {tx("What it is")}
                <input name="description" required minLength={3} maxLength={300} className={field}
                       placeholder={tx("The object, not the people: e.g. Mobile phone, black, cracked screen")} />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className={caption}>
                  {tx("Seal number")}
                  <input name="seal_no" maxLength={60} className={field} />
                </label>
                <label className={caption}>
                  {tx("Quantity")}
                  <input name="quantity" maxLength={60} className={field} />
                </label>
              </div>
              <label className={caption}>
                {tx("Seized on")}
                <input type="date" name="seized_on" required max={today} defaultValue={today} className={field} />
              </label>
              <button type="submit" className="btn-primary w-full text-xs">{tx("Record it for the Malkhana")}</button>
              <p className="text-[0.75rem] leading-snug text-ink-500">
                {tx("The station's Malkhana in-charge is told, and receives it under a register number.")}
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
        <option value="" disabled>{tx("Seal checked?")}</option>
        <option value="true">{tx("Seal intact")}</option>
        <option value="false">{tx("Seal NOT intact")}</option>
      </select>
    </label>
  );
  const remark = <input name="remark" maxLength={500} placeholder={tx("Remark (optional)")} className={field} />;
  const place = (needed: boolean) => (
    <fieldset className="grid grid-cols-3 gap-2 sm:col-span-full">
      <legend className="sr-only">{tx("Where it is put")}</legend>
      <input name="room" required={needed} maxLength={40} defaultValue={needed ? item.place?.room : undefined} aria-label={tx("Room")}
             placeholder={needed ? tx("Room") : tx("Room (optional)")} className="field text-xs" />
      <input name="rack" maxLength={40} aria-label={tx("Rack")} placeholder={tx("Rack")} className="field text-xs" />
      <input name="shelf" maxLength={40} aria-label={tx("Shelf")} placeholder={tx("Shelf")} className="field text-xs" />
    </fieldset>
  );

  if (item.state === "awaiting") {
    return (
      <form method="post" action="/actions/govern" className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
        {hidden}
        <input type="hidden" name="kind" value="received" />
        <input name="register_no" required maxLength={40} placeholder={tx("Malkhana register no., e.g. M-117/2026")} className="field text-xs" />
        {seal}
        <button type="submit" className="btn-primary text-xs">{tx("Receive")}</button>
        {place(false)}
      </form>
    );
  }
  if (item.state === "out") {
    return (
      <form method="post" action="/actions/govern" className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
        {hidden}
        <input type="hidden" name="kind" value="returned" />
        <input name="party" maxLength={200} placeholder={tx("Returned by")} className="field text-xs" />
        {seal}
        <button type="submit" className="btn-primary text-xs">{tx("Take back")}</button>
        {place(false)}
      </form>
    );
  }
  if (item.state === "in_custody") {
    return (
      <div className="flex flex-wrap items-start gap-x-6 gap-y-2">
      <details className="text-xs">
        <summary className="cursor-pointer font-semibold text-ink-800">{item.place ? tx("Move to another shelf") : tx("Say where it is")}</summary>
        <form method="post" action="/actions/govern" className="mt-2 grid gap-2">
          {hidden}
          <input type="hidden" name="kind" value="placed" />
          {place(true)}
          <button type="submit" className="btn-primary text-xs">{tx("Record the place")}</button>
        </form>
      </details>
      <details className="text-xs">
        <summary className="cursor-pointer font-semibold text-ink-800">{tx("Record a movement")}</summary>
        <form method="post" action="/actions/govern" className="mt-2 grid gap-2 sm:grid-cols-2">
          {hidden}
          <select name="kind" required defaultValue="sent_out" className="field text-xs">
            <option value="sent_out">{tx("Send out (laboratory, court, another station)")}</option>
            <option value="released">{tx("Release on an order")}</option>
            <option value="destroyed">{tx("Destroy on an order")}</option>
          </select>
          <select name="to_post_id" defaultValue="" className="field text-xs">
            <option value="">{tx("Send to: someone outside Ordin (type below)")}</option>
            {destinations.map((d) => (
              <option key={d.post_id} value={d.post_id}>{d.title}, {d.organization} ({d.place})</option>
            ))}
          </select>
          <input name="party" maxLength={200} placeholder={tx("To whom, if not chosen above (needed to release)")} className="field text-xs" />
          <input name="reference" maxLength={200} placeholder={tx("Letter, receipt or order no. (needed to release or destroy)")} className="field text-xs" />
          {remark}
          <button type="submit" className="btn-primary text-xs sm:col-span-2">{tx("Record")}</button>
        </form>
      </details>
      </div>
    );
  }
  return null;
}
