/**
 * The station's Malkhana register (slice 14, P6). The in-charge sees what each object is,
 * its seal and number, the case number on its packet, and every movement - and nothing
 * else of any case. The API scopes the list to the in-charge's own station.
 */
import { redirect } from "next/navigation";

import Shell, { PageHeader } from "../components/Shell";
import { Movements, NextMovement, STATE_LABEL } from "../components/Custody";
import { Empty, Notice } from "../components/ui";
import { currentSubject, get, type CustodyItem, type Destination } from "../lib/api";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  input: "Something needed was missing: a register number on receipt, whether the seal was intact, to whom it went, or the order it rests on.",
  badmove: "That movement is not possible from where the item now stands, or the destination is not a laboratory or court.",
  registertaken: "That register number is already given to another item at this station.",
  refused: "Not recorded.",
  unreachable: "The server did not answer. Nothing was recorded.",
};

const ORDER: CustodyItem["state"][] = ["awaiting", "out", "in_custody", "released", "destroyed"];

export default async function MalkhanaPage({ searchParams }: { searchParams: Promise<{ error?: string; show?: string; station?: string }> }) {
  const subject = await currentSubject();
  if (!subject) redirect("/login?next=/malkhana");
  const { error, show, station } = await searchParams;
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const register = await get<{ station: string | null; station_id: string; items: CustodyItem[]; exploring: boolean;
                               stations: { jurisdiction_id: string; name: string }[] }>(
    `/malkhana${station && UUID.test(station) ? `?station=${station}` : ""}`);
  const destinations = register ? (await get<Destination[]>("/custody/destinations")) ?? [] : [];

  if (!register) {
    return (
      <Shell subject={subject} returnTo="/malkhana" active="malkhana">
        <PageHeader title="Malkhana" crumbs={[{ label: "Malkhana" }]} />
        <div className="mx-auto max-w-[88rem] px-6 py-8 lg:px-10">
          <Empty title="Not for this post">The Malkhana register is kept by the station&apos;s Malkhana in-charge.</Empty>
        </div>
      </Shell>
    );
  }

  const closed = show === "all";
  const items = register.items
    .filter((i) => closed || (i.state !== "released" && i.state !== "destroyed"))
    .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state));
  const count = (s: CustodyItem["state"]) => register.items.filter((i) => i.state === s).length;

  return (
    <Shell subject={subject} returnTo="/malkhana" active="malkhana">
      <PageHeader
        eyebrow="Case property"
        title={`Malkhana${register.station ? ` · ${register.station}` : ""}`}
        crumbs={[{ label: "Malkhana" }]}
        meta="Every object this station keeps, its seal, and each hand it has passed through. Entries are never changed: a mistake is answered by the next movement."
      />
      <div className="mx-auto max-w-[88rem] space-y-5 px-6 py-6 lg:px-10">
        {error && <Notice tone="danger" title="Not recorded">{ERRORS[error] ?? ERRORS.refused}</Notice>}
        {register.exploring && (
          <form method="get" action="/malkhana" className="flex flex-wrap items-end gap-2">
            <Notice tone="caution" title="Exploring: any station's register">Development only; a deployment refuses explore mode.</Notice>
            <select name="station" defaultValue={register.station_id} className="field text-xs">
              {register.stations.map((s) => <option key={s.jurisdiction_id} value={s.jurisdiction_id}>{s.name}</option>)}
            </select>
            <button type="submit" className="btn-quiet text-xs">Show</button>
          </form>
        )}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {(["awaiting", "in_custody", "out", "released"] as const).map((s) => (
            <div key={s} className="surface px-4 py-3">
              <p className="text-[0.625rem] font-semibold uppercase tracking-eyebrow text-ink-500">{STATE_LABEL[s].en}</p>
              <p className="mt-1 text-2xl font-semibold text-ink-900">{s === "released" ? count("released") + count("destroyed") : count(s)}</p>
            </div>
          ))}
        </div>
        <div className="flex justify-end text-xs">
          <a href={closed ? "/malkhana" : "/malkhana?show=all"} className="btn-quiet text-xs">
            {closed ? "Hide released and destroyed" : "Show released and destroyed"}
          </a>
        </div>
        {items.length === 0 ? (
          <Empty title="Nothing here">When an officer records a seized object in one of this station&apos;s cases, it appears here to be received.</Empty>
        ) : (
          <ul className="space-y-3">
            {items.map((item) => (
              <li key={item.item_id} id={`item-${item.item_id}`} className="surface scroll-mt-6 space-y-2 px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink-900">{item.description}</p>
                    <p className="mono mt-0.5 text-[0.6875rem] text-ink-500">
                      {item.case_reference}
                      {item.register_no ? ` · register ${item.register_no}` : ""}
                      {item.seal_no ? ` · seal ${item.seal_no}` : ""}
                      {item.quantity ? ` · qty ${item.quantity}` : ""} · seized {item.seized_on}
                    </p>
                  </div>
                  <span className={`${STATE_LABEL[item.state].tone} text-[0.6875rem]`}>{STATE_LABEL[item.state].en}</span>
                </div>
                <Movements item={item} />
                <NextMovement item={item} destinations={destinations} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </Shell>
  );
}
