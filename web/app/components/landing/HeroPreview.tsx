/**
 * An illustrative mock of a case file, in plain HTML and CSS. It is a picture, not a
 * screen: every value in it is a specimen and it says so, and it calls no API.
 */
import { IconCheck, IconChain, IconClock, IconDoc, IconLock } from "../icons";
import { msg, rich, tx } from "../../lib/tr";

const ROWS = [
  { name: msg("First information report"), lvl: "L1", state: msg("Verified"), chip: "chip-verified" },
  { name: msg("Seizure memo, item 3"), lvl: "L2", state: msg("Pending anchor"), chip: "chip-signal" },
  { name: msg("Statement of the complainant"), lvl: "L3", state: msg("Masked"), chip: "chip-ink" },
];

const CUSTODY = [
  { who: msg("Station"), what: msg("Seized and registered"), tile: "bg-ink-300" },
  { who: msg("Malkhana"), what: msg("Received into custody"), tile: "bg-amber-400" },
  { who: msg("Laboratory"), what: msg("Sent for examination"), tile: "bg-teal-400" },
];

export default function HeroPreview() {
  return (
    <div className="relative mx-auto w-full max-w-md lg:max-w-none" aria-hidden>
      {/* soft glows behind the card */}
      <div className="absolute -right-6 -top-8 h-40 w-40 rounded-full bg-accent-500/30 blur-3xl" />
      <div className="absolute -bottom-10 -left-6 h-44 w-44 rounded-full bg-signal-400/25 blur-3xl" />

      <div className="relative rotate-[0.6deg] rounded-3xl border border-white/10 bg-white p-5 text-ink-900 shadow-page sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[0.66rem] uppercase tracking-eyebrow text-ink-400">
              {tx("Case file · specimen")}
            </p>
            <p className="mt-1 font-display text-[1.25rem] font-semibold tracking-tight">
              {tx("Crime no. 0000/26")}
            </p>
            <p className="text-[0.8rem] text-ink-500">{tx("Fictional station · under investigation")}</p>
          </div>
          <span className="tile-cases h-10 w-10">
            <IconLock className="h-5 w-5" />
          </span>
        </div>

        <ul className="mt-5 space-y-2">
          {ROWS.map((r) => (
            <li
              key={r.name}
              className="flex items-center gap-3 rounded-xl border border-paper-300/80 bg-paper-100 px-3 py-2.5"
            >
              <span className="tile-documents h-8 w-8">
                <IconDoc className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[0.84rem] font-semibold">{tx(r.name)}</span>
                <span className="font-mono text-[0.66rem] uppercase tracking-[0.12em] text-ink-400">
                  {rich("Level {0}", r.lvl)}
                </span>
              </span>
              <span className={r.chip}>{tx(r.state)}</span>
            </li>
          ))}
        </ul>

        <div className="mt-5 rounded-2xl bg-ink-900 p-4 text-white">
          <div className="flex items-center justify-between">
            <p className="font-mono text-[0.66rem] uppercase tracking-eyebrow text-ink-200">
              {tx("Custody")}
            </p>
            <span className="inline-flex items-center gap-1 text-[0.72rem] text-ink-100">
              <IconChain className="h-3.5 w-3.5" />{" "}{tx("append-only")}
            </span>
          </div>
          <ol className="mt-3 space-y-2.5">
            {CUSTODY.map((c) => (
              <li key={c.who} className="flex items-center gap-3 text-[0.8rem]">
                <span className={`h-2.5 w-2.5 rounded-full ${c.tile}`} />
                <span className="font-semibold">{tx(c.who)}</span>
                <span className="text-ink-200">{tx(c.what)}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>

      {/* floating integrity chip */}
      <div className="absolute -left-3 bottom-24 hidden -rotate-2 items-center gap-2 rounded-2xl border border-paper-300 bg-white px-3 py-2 shadow-lift sm:flex lg:-left-10">
        <span className="tile-audit h-7 w-7">
          <IconCheck className="h-4 w-4" />
        </span>
        <span>
          <span className="block text-[0.74rem] font-semibold text-ink-900">{tx("Integrity: VERIFIED")}</span>
          <span className="block font-mono text-[0.62rem] text-ink-400">{tx("sha256 matches anchor")}</span>
        </span>
      </div>
      <div className="absolute -right-2 -top-4 hidden rotate-3 items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[0.72rem] font-semibold text-ink-700 shadow-lift sm:flex">
        <IconClock className="h-3.5 w-3.5 text-accent-600" />{" "}{tx("Illustrative")}
      </div>
    </div>
  );
}
