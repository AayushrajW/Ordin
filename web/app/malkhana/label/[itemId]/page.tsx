/**
 * A label for one seized object's packet: its register number as a barcode, and what the
 * packet already says in ink. It goes where anybody can read it, so it does not describe
 * the object and names nobody.
 */
import { notFound, redirect } from "next/navigation";

import Shell, { PageHeader } from "../../../components/Shell";
import { Empty } from "../../../components/ui";
import { currentSubject, get, type CustodyItem } from "../../../lib/api";
import { code128 } from "../../../lib/code128";
import PrintButton from "./PrintButton";
import { loadLanguage, rich, tx } from "../../../lib/tr";

export const dynamic = "force-dynamic";

const QUIET = 12;

export default async function LabelPage({ params }: { params: Promise<{ itemId: string }> }) {
  await loadLanguage();
  const { itemId } = await params;
  const subject = await currentSubject();
  if (!subject) redirect("/login?next=/malkhana");
  // The keeper's own register decides what can be labelled: anything else is not found.
  const register = await get<{ station: string | null; items: CustodyItem[] }>("/malkhana");
  const item = register?.items.find((i) => i.item_id === itemId);
  if (!register || !item?.register_no) notFound();
  const code = code128(item.register_no);

  return (
    <Shell subject={subject} returnTo="/malkhana" active="malkhana">
      <div className="print:hidden">
        <PageHeader
          crumbs={[{ label: tx("Malkhana"), href: "/malkhana" }, { label: tx("Label") }]}
          title={<>{rich("Packet {0}", <span className="em">{tx("label")}</span>)}</>}
          meta={tx("Print it and fix it to the sealed packet. Scanning it into Find an item on the register opens this entry. It does not replace the seal.")}
          actions={code ? <PrintButton /> : undefined}
        />
      </div>
      <div className="mx-auto max-w-[88rem] px-6 py-6 lg:px-10">
        {code ? (
          <div className="label-sheet w-[90mm] max-w-full border border-ink-900 bg-white p-[4mm] text-black">
            <p className="text-[9pt] font-semibold">{rich("{0} · Malkhana", register.station)}</p>
            <svg
              viewBox={`0 0 ${code.width + QUIET * 2} 46`} role="img" aria-label={tx("Barcode: {0}", item.register_no)}
              className="mt-[2mm] block h-[18mm] w-full" preserveAspectRatio="none" shapeRendering="crispEdges"
            >
              {code.bars.map(([x, w]) => <rect key={x} x={x + QUIET} y={0} width={w} height={46} fill="#000" />)}
            </svg>
            <p className="mt-[1mm] text-center font-mono text-[14pt] font-bold">{item.register_no}</p>
            <dl className="mt-[2mm] grid grid-cols-2 gap-x-[3mm] text-[8pt]">
              <div><dt className="inline font-semibold">{tx("Case:")}{" "}</dt><dd className="inline font-mono">{item.case_reference}</dd></div>
              <div><dt className="inline font-semibold">{tx("Seized:")}{" "}</dt><dd className="inline">{item.seized_on}</dd></div>
              {item.seal_no && <div><dt className="inline font-semibold">{tx("Seal:")}{" "}</dt><dd className="inline font-mono">{item.seal_no}</dd></div>}
            </dl>
          </div>
        ) : (
          <Empty title={tx("This register number cannot be a barcode")}>
            {tx("It holds a letter outside the English alphabet, which this kind of barcode cannot carry. Write the number on the packet by hand.")}
          </Empty>
        )}
      </div>
    </Shell>
  );
}
