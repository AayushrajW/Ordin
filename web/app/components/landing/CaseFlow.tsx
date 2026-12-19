/**
 * "How a case moves": the five places a case passes through, each in its area colour,
 * joined by a line. One true sentence each (ADR 0039, 0041).
 */
import { IconCases, IconChecklist, IconLock, IconPen, IconSpark } from "../icons";
import { msg, rich, tx } from "../../lib/tr";

type Node = {
  step: string;
  name: string;
  tile: string;
  Icon: (p: { className?: string }) => React.ReactNode;
  text: string;
};

const NODES: Node[] = [
  {
    step: "01",
    name: "Police station",
    tile: "tile-cases",
    Icon: IconCases,
    text: msg("The station registers the case, gathers its documents and files the chargesheet."),
  },
  {
    step: "02",
    name: "Malkhana",
    tile: "tile-malkhana",
    Icon: IconLock,
    text: msg("Seized property is kept against an append-only custody register."),
  },
  {
    step: "03",
    name: "Forensic laboratory",
    tile: "tile-lab",
    Icon: IconSpark,
    text: msg("The laboratory sees only the items sent to it, and files its report."),
  },
  {
    step: "04",
    name: "Prosecutor",
    tile: "tile-review",
    Icon: IconChecklist,
    text: msg("The prosecutor is given the case when the chargesheet is filed, for a purpose and until a date."),
  },
  {
    step: "05",
    name: "Court",
    tile: "tile-court",
    Icon: IconPen,
    text: msg("The court reads only the frozen bundles sent to it."),
  },
];

export default function CaseFlow() {
  return (
    <ol className="relative grid gap-5 md:grid-cols-5 md:gap-4">
      {/* the connecting line: vertical on phones, horizontal from md */}
      <span
        aria-hidden
        className="absolute bottom-8 left-[1.6rem] top-8 w-px bg-gradient-to-b from-ink-200 via-amber-300 to-purple-300 md:bottom-auto md:left-[10%] md:right-[10%] md:top-[1.6rem] md:h-px md:w-auto md:bg-gradient-to-r"
      />
      {NODES.map(({ step, name, tile, Icon, text }) => (
        <li key={step} className="relative flex gap-4 md:flex-col md:items-center md:text-center">
          <span className={`${tile} relative z-10 h-[3.2rem] w-[3.2rem] rounded-2xl shadow-card ring-4 ring-paper`}>
            <Icon className="h-6 w-6" />
          </span>
          <div className="surface flex-1 p-4 md:mt-4 md:w-full">
            <p className="font-mono text-[0.66rem] uppercase tracking-eyebrow text-ink-400">{rich("Step {0}", step)}</p>
            <h3 className="mt-1 font-display text-[1.05rem] font-semibold tracking-tight text-ink-900">{tx(name)}</h3>
            <p className="mt-1.5 text-[0.85rem] leading-relaxed text-ink-500">{tx(text)}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
