import Link from "next/link";

import { IconScale } from "../components/icons";
import { get, type LawSection } from "../lib/api";
import { pick, type Language } from "../lib/i18n";

/**
 * A way from a reference read in a document to the section's own text (phase E3).
 *
 * The library is asked, so nothing appears for a section it does not hold: a link would
 * lend a misread number the law's authority. It says what the section says, never that it
 * applies.
 */
export default async function LawLink({ value, lang }: { value: string; lang: Language }) {
  const m = /^\s*([A-Za-z]{2,6})\s*(\d{1,3}[A-Za-z]{0,2})\s*$/.exec(value);
  const at = m ? `/law/${m[1].toLowerCase()}/${m[2]}` : null;
  const section = at ? await get<LawSection>(at) : null;
  if (!at || !section) return null;
  return (
    <Link
      href={at}
      title={section.title}
      className="mt-2 inline-flex items-center gap-1.5 text-[0.8125rem] font-semibold text-ink-700 underline-offset-4 hover:text-accent-700 hover:underline"
    >
      <IconScale className="h-3.5 w-3.5" />
      {pick({ en: "Read this section", hi: "यह धारा पढ़ें", mr: "हे कलम वाचा" }, lang)}
    </Link>
  );
}
