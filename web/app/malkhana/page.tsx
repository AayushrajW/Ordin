/**
 * The station's Malkhana register (slice 14, P6). The in-charge sees what each object is,
 * its seal and number, the case number on its packet, and every movement - and nothing
 * else of any case. The API scopes the list to the in-charge's own station.
 */
import { redirect } from "next/navigation";

import Shell, { PageHeader } from "../components/Shell";
import { Movements, NextMovement, STATE_LABEL, Whereabouts } from "../components/Custody";
import { IconBox, IconCheck, IconClock, IconArrowRight, IconLock } from "../components/icons";
import { AreaTitle, Empty, Notice, Stat } from "../components/ui";
import { currentSubject, get, type CustodyItem, type Destination } from "../lib/api";
import { FULL_AADHAAR } from "../lib/refusals";
import { loadLanguage, msg, rich, tx } from "../lib/tr";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  input: msg("Something needed was missing: a register number on receipt, whether the seal was intact, the room it is put in, to whom it went, or the order it rests on."),
  badmove: msg("That movement is not possible from where the item now stands, or the destination is not a laboratory or court."),
  registertaken: msg("That register number is already given to another item at this station."),
  refused: msg("Not recorded."),
  fullaadhaar: FULL_AADHAAR,
  unreachable: msg("The server did not answer. Nothing was recorded."),
};

const ORDER: CustodyItem["state"][] = ["awaiting", "out", "in_custody", "released", "destroyed"];

export default async function MalkhanaPage({ searchParams }: { searchParams: Promise<{ error?: string; show?: string; station?: string; find?: string }> }) {
  await loadLanguage();
  const subject = await currentSubject();
  if (!subject) redirect("/login?next=/malkhana");
  const { error, show, station, find } = await searchParams;
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const register = await get<{ station: string | null; station_id: string; items: CustodyItem[]; exploring: boolean;
                               stations: { jurisdiction_id: string; name: string }[] }>(
    `/malkhana${station && UUID.test(station) ? `?station=${station}` : ""}`);
  const destinations = register ? (await get<Destination[]>("/custody/destinations")) ?? [] : [];

  if (!register) {
    return (
      <Shell subject={subject} returnTo="/malkhana" active="malkhana">
        <PageHeader title={<AreaTitle tile="tile-malkhana" icon={<IconBox className="h-6 w-6" />}>{tx("Malkhana")}</AreaTitle>} crumbs={[{ label: tx("Malkhana") }]} />
        <div className="mx-auto max-w-[88rem] px-6 py-6 lg:px-10">
          <Empty title={tx("Not for this post")} icon={<IconBox className="h-5 w-5" />}>{tx("The Malkhana register is kept by the station's Malkhana in-charge.")}</Empty>
        </div>
      </Shell>
    );
  }

  const closed = show === "all";
  // A scanner types the number and presses Enter. Exact, and released items are found too.
  const number = (find ?? "").trim().toLowerCase().slice(0, 40);
  const items = register.items
    .filter((i) => !number || i.register_no?.toLowerCase() === number)
    .filter((i) => number || closed || (i.state !== "released" && i.state !== "destroyed"))
    .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state));
  const count = (s: CustodyItem["state"]) => register.items.filter((i) => i.state === s).length;

  return (
    <Shell subject={subject} returnTo="/malkhana" active="malkhana">
      <PageHeader
        eyebrow={tx("Case property")}
        title={
          <AreaTitle tile="tile-malkhana" icon={<IconBox className="h-6 w-6" />}>
            {rich("Malkhana{0}", register.station ? <> · <span className="em">{register.station}</span></> : "")}
          </AreaTitle>
        }
        crumbs={[{ label: tx("Malkhana") }]}
        meta={tx("Every object this station keeps, its seal, and each hand it has passed through. Entries are never changed: a mistake is answered by the next movement.")}
      />
      <div className="mx-auto max-w-[88rem] space-y-5 px-6 py-6 lg:px-10">
        {error && <Notice tone="danger" title={tx("Not recorded")}>{tx(ERRORS[error] ?? ERRORS.refused)}</Notice>}
        {register.exploring && (
          <form method="get" action="/malkhana" className="flex flex-wrap items-end gap-2">
            <Notice tone="caution" title={tx("Exploring: any station's register")}>{tx("Development only; a deployment refuses explore mode.")}</Notice>
            <select name="station" defaultValue={register.station_id} className="field w-auto">
              {register.stations.map((s) => <option key={s.jurisdiction_id} value={s.jurisdiction_id}>{s.name}</option>)}
            </select>
            <button type="submit" className="btn-quiet">{tx("Show")}</button>
          </form>
        )}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {(["awaiting", "in_custody", "out", "released"] as const).map((s) => (
            <Stat
              key={s}
              label={tx(STATE_LABEL[s].en)}
              value={s === "released" ? count("released") + count("destroyed") : count(s)}
              tile={{ awaiting: "tile bg-caution-100 text-caution-700", in_custody: "tile-malkhana", out: "tile bg-signal-100 text-signal-700", released: "tile-assurance" }[s]}
              icon={{
                awaiting: <IconClock className="h-4 w-4" />,
                in_custody: <IconLock className="h-4 w-4" />,
                out: <IconArrowRight className="h-4 w-4" />,
                released: <IconCheck className="h-4 w-4" />,
              }[s]}
            />
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="eyebrow">{number ? tx("Register number {0}", find) : closed ? tx("Every item in the register") : tx("Items held or in motion")}</p>
          <form method="get" action="/malkhana" role="search" className="flex items-center gap-2">
            <input name="find" defaultValue={find ?? ""} maxLength={40} autoComplete="off" className="field w-56 text-xs"
                   aria-label={tx("Find an item by its register number")} placeholder={tx("Scan a label, or type its number")} />
            <button type="submit" className="btn-quiet">{tx("Find")}</button>
          </form>
          <a href={closed ? "/malkhana" : "/malkhana?show=all"} className="btn-quiet">
            {closed ? tx("Hide released and destroyed") : tx("Show released and destroyed")}
          </a>
        </div>
        {items.length === 0 ? (
          <Empty title={number ? tx("No item has that register number here") : tx("Nothing here")} icon={<IconBox className="h-5 w-5" />}>{rich("{0}When an officer records a seized object in one of this station's cases, it appears here to be received.", number ? `${tx("The number is looked for in this station's register only.")} ` : "")}</Empty>
        ) : (
          <ul className="space-y-4">
            {items.map((item) => (
              <li key={item.item_id} id={`item-${item.item_id}`}
                  className="surface relative scroll-mt-6 overflow-hidden transition hover:shadow-lift space-y-3 px-5 py-4 pl-6 before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-gradient-to-b before:from-amber-300 before:to-amber-500 before:content-['']">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="tile-malkhana mt-0.5 h-10 w-10"><IconBox className="h-5 w-5" /></span>
                    <div className="min-w-0">
                      <p className="section-title">{item.description}</p>
                      <p className="mono mt-0.5 text-ink-500">
                        {rich("{0}{1}{2}{3} · seized {4}", item.case_reference, item.register_no ? ` ${tx("· register {0}", item.register_no)}` : "", item.seal_no ? ` ${tx("· seal {0}", item.seal_no)}` : "", item.quantity ? ` ${tx("· qty {0}", item.quantity)}` : "", item.seized_on)}
                      </p>
                    </div>
                  </div>
                  <span className={`${STATE_LABEL[item.state].tone}`}>{tx(STATE_LABEL[item.state].en)}</span>
                </div>
                <Whereabouts item={item} />
                <div className="rounded-xl bg-paper-100 px-4 py-3">
                  <Movements item={item} />
                </div>
                {item.register_no && item.state !== "released" && item.state !== "destroyed" && !register.exploring && (
                  <a href={`/malkhana/label/${item.item_id}`} className="inline-block text-xs font-semibold text-accent-700 underline-offset-2 hover:underline">{tx("Print a label")}</a>
                )}
                <NextMovement item={item} destinations={destinations} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </Shell>
  );
}
