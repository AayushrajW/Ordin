/**
 * The law library: BNS, BNSS and BSA, searchable, in the Gazette's own words (phase E3).
 *
 * It shows what a section says, never whether it applies. Nothing typed here is sent
 * outside Ordin, and the term is not spoken: it can describe a case.
 */
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import Shell, { PageHeader } from "../components/Shell";
import { IconArrowRight, IconScale, IconSearch } from "../components/icons";
import { Empty } from "../components/ui";
import { currentSubject, get, type LawAct, type LawHit } from "../lib/api";
import { parseLanguage, pick, regional, regionalText } from "../lib/i18n";
import WhichText from "./WhichText";
import { loadLanguage, rich, tx } from "../lib/tr";

export const dynamic = "force-dynamic";

export default async function LawPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await loadLanguage();
  const lang = parseLanguage((await cookies()).get("ordin_lang")?.value);
  const { q } = await searchParams;
  const subject = await currentSubject();
  if (!subject) redirect("/login");

  const term = (q ?? "").trim().slice(0, 128);
  const acts = (await get<LawAct[]>("/law")) ?? [];
  const hits = term.length >= 2 ? await get<LawHit[]>(`/law/search?q=${encodeURIComponent(term)}`) : null;
  const t = (en: string, hi: string, mr: string) => pick({ en, hi, mr }, lang);

  return (
    <Shell
      subject={subject}
      returnTo={term ? `/law?q=${encodeURIComponent(term)}` : "/law"}
      active="law"
      voice={{
        briefing: hits
          ? { en: `Law library. ${hits.length} sections found.`, hi: `विधि पुस्तकालय। ${hits.length} धाराएँ मिलीं।`, mr: `कायदा ग्रंथालय. ${hits.length} कलमे सापडली.` }
          : { en: "Law library. Search the three criminal laws, or open one.", hi: "विधि पुस्तकालय। तीनों आपराधिक विधियों में खोजें, या एक खोलें।", mr: "कायदा ग्रंथालय. तिन्ही फौजदारी कायद्यांत शोधा, किंवा एक उघडा." },
      }}
    >
      <PageHeader
        crumbs={[{ label: t("Law library", "विधि पुस्तकालय", "कायदा ग्रंथालय") }]}
        eyebrow={t("Reference", "संदर्भ", "संदर्भ")}
        title={<>{rich("What the {0} says", <span className="em">{tx("law")}</span>)}</>}
        hindi={regionalText({ en: "Law library", hi: "विधि पुस्तकालय", mr: "कायदा ग्रंथालय" }, regional(lang) ?? "hi")}
        meta={t(
          "The three criminal laws of 2023, section by section, as printed in the Gazette.",
          "2023 की तीनों आपराधिक विधियाँ, धारा दर धारा, राजपत्र में छपे रूप में।",
          "2023 चे तिन्ही फौजदारी कायदे, कलमवार, राजपत्रात छापल्याप्रमाणे.",
        )}
      />
      <div className="mx-auto max-w-[88rem] space-y-6 px-6 py-6 lg:px-10">
        <form method="get" action="/law" role="search" className="surface flex items-center gap-3 py-2 pl-5 pr-2 focus-within:ring-4 focus-within:ring-accent-100">
          <span className="tile-court h-10 w-10"><IconSearch className="h-5 w-5" /></span>
          <input
            type="search" name="q" defaultValue={term} minLength={2} maxLength={128}
            placeholder={t("A section, such as BNS 103, or a word", "कोई धारा, जैसे BNS 103, या कोई शब्द", "एखादे कलम, जसे BNS 103, किंवा एखादा शब्द")}
            aria-label={t("Search the law", "विधि में खोजें", "कायद्यात शोधा")}
            className="w-full min-w-0 bg-transparent py-2 text-[1.05rem] text-ink-900 outline-none placeholder:text-ink-400"
          />
          <button type="submit" className="btn-primary shrink-0 px-6 py-3">{t("Search", "खोजें", "शोधा")}</button>
        </form>
        <WhichText lang={lang} />

        {hits && hits.length === 0 && (
          <Empty title={t("No section holds all of those words", "किसी धारा में ये सभी शब्द नहीं हैं", "कोणत्याही कलमात हे सर्व शब्द नाहीत")}>
            {t(
              "The text is in English. Try fewer words, or the law's own word: it says information in a cognizable case, not FIR.",
              "पाठ अंग्रेज़ी में है। कम शब्द लिखें, या विधि का अपना शब्द: वह FIR नहीं, information in a cognizable case कहती है।",
              "मजकूर इंग्रजीत आहे. कमी शब्द वापरा, किंवा कायद्याचा स्वतःचा शब्द: तो FIR नव्हे, information in a cognizable case म्हणतो.",
            )}
          </Empty>
        )}
        {hits && hits.length > 0 && (
          <section aria-label={t("Sections found", "मिली धाराएँ", "सापडलेली कलमे")}>
            <h2 className="section-title">{hits.length}{hits.length === 50 ? "+" : ""} {t("sections", "धाराएँ", "कलमे")}</h2>
            <ul className="mt-3 space-y-2">
              {hits.map((h) => (
                <li key={`${h.code}-${h.number}`}>
                  <Link href={`/law/${h.code.toLowerCase()}/${h.number}`} className="surface group flex items-start gap-4 px-5 py-4 transition hover:-translate-y-px hover:shadow-lift">
                    <span className="chip-ink mt-0.5 shrink-0 font-mono">{h.code} {h.number}</span>
                    <span className="min-w-0 flex-1" lang="en">
                      <span className="block font-semibold text-ink-900">{h.title}</span>
                      <span className="mt-1 block text-[0.8125rem] leading-relaxed text-ink-500">{h.snippet}</span>
                    </span>
                    <IconArrowRight className="mt-1 h-4 w-4 shrink-0 text-ink-300 transition group-hover:translate-x-0.5 group-hover:text-accent-500" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {!hits && (
          <ul className="grid gap-4 md:grid-cols-3">
            {acts.map((a) => (
              <li key={a.code}>
                <Link href={`/law/${a.code.toLowerCase()}`} className="docket block h-full p-6">
                  <span className="tile-court h-11 w-11"><IconScale className="h-5 w-5" /></span>
                  <p className="mt-4 font-mono text-[0.8rem] font-semibold text-accent-700">{a.code}</p>
                  <h2 className="mt-1 font-display text-[1.25rem] font-semibold leading-snug text-ink-900" lang="en">{a.title}</h2>
                  <p className="mt-2 text-[0.8125rem] text-ink-500">
                    {t("Act", "अधिनियम", "अधिनियम")} {a.act_no} · {a.section_count} {t("sections", "धाराएँ", "कलमे")}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Shell>
  );
}
