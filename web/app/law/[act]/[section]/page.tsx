/** One section, as its source prints it, with the one before and the one after (phase E3). */
import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";

import Shell, { PageHeader } from "../../../components/Shell";
import { currentSubject, get, type LawSection } from "../../../lib/api";
import { parseLanguage, pick } from "../../../lib/i18n";
import WhichText, { NoLongerThere, TwoTexts } from "../../WhichText";
import { loadLanguage, rich } from "../../../lib/tr";

export const dynamic = "force-dynamic";

/** The printed level of a paragraph, from how it opens: (1) at the margin, (a) in, (i) further in. */
function indent(p: string): string {
  const start = p.replace(/^[⁰¹²³⁴⁵⁶⁷⁸⁹]*\s*\[?/, ""); // a footnote mark and the bracket of an amendment
  if (/^\([ivx]+\)/.test(start) && !/^\([ivx]\)/.test(start)) return "pl-12";
  if (/^\([a-z]+\)/.test(start)) return "pl-7";
  return "";
}

export default async function SectionPage({ params }: { params: Promise<{ act: string; section: string }> }) {
  await loadLanguage();
  const lang = parseLanguage((await cookies()).get("ordin_lang")?.value);
  const { act: code, section: number } = await params;
  const subject = await currentSubject();
  if (!subject) redirect("/login");
  const s = /^[a-z]{2,6}$/i.test(code) && /^\d{1,3}[a-z0-9-]{0,4}$/i.test(number) ? await get<LawSection>(`/law/${code}/${number}`) : null;
  if (!s) notFound();
  const at = `/law/${code.toLowerCase()}`;
  const amended = s.act.includes_amendments;
  const t = (en: string, hi: string, mr: string) => pick({ en, hi, mr }, lang);

  return (
    <Shell subject={subject} returnTo={`${at}/${number}`} active="law"
      voice={{ briefing: {
        en: amended ? `${s.act.title}, section ${s.number}. The text as India Code publishes it; a newer amendment may be missing.` : `${s.act.code}, section ${s.number}. The text as enacted; amendments are not included.`,
        hi: amended ? `${s.act.title}, धारा ${s.number}। इंडिया कोड पर प्रकाशित पाठ; कोई नया संशोधन इसमें न हो सकता है।` : `${s.act.code}, धारा ${s.number}। अधिनियमित पाठ; संशोधन शामिल नहीं हैं।`,
        mr: amended ? `${s.act.title}, कलम ${s.number}. इंडिया कोडवर प्रकाशित मजकूर; एखादी नवी दुरुस्ती यात नसू शकते.` : `${s.act.code}, कलम ${s.number}. अधिनियमित मजकूर; दुरुस्त्या समाविष्ट नाहीत.`,
      } }}>
      <PageHeader
        crumbs={[{ label: t("Law library", "विधि पुस्तकालय", "कायदा ग्रंथालय"), href: "/law" }, { label: s.act.code, href: at }, { label: s.number }]}
        eyebrow={`${s.act.code} · ${t("Section", "धारा", "कलम")} ${s.number}`}
        title={<span lang="en">{s.title}</span>}
        meta={<span lang="en">{s.chapter ? rich("{0} · Chapter {1}, {2}", s.act.title, s.chapter, s.chapter_title) : s.act.title}</span>}
      />
      <div className="mx-auto max-w-[60rem] space-y-6 px-6 py-6 lg:px-10">
        <WhichText act={s.act} lang={lang} />
        {/^\W*(omitted|deleted|repealed)\W*$/i.test(s.title) && <NoLongerThere notes={s.footnotes} lang={lang} />}
        {!s.pdf_match && <TwoTexts act={s.act} lang={lang} />}
        <article className="surface space-y-3 px-6 py-7 text-[1rem] leading-relaxed text-ink-900 sm:px-9" lang="en">
          {s.paragraphs.map((p, i) => (
            <p key={i} className={/^Illustrations?\.$/.test(p) ? "pt-2 font-semibold italic text-ink-600" : indent(p)}>{p}</p>
          ))}
          {s.footnotes.length > 0 && (
            <div className="space-y-1.5 border-t border-ink-100 pt-4 text-[0.8125rem] text-ink-600">
              <h2 className="font-semibold text-ink-700" lang={lang}>{t("Amendment notes, as published", "संशोधन टिप्पणियाँ, प्रकाशित रूप में", "दुरुस्ती टिपा, प्रकाशित केल्याप्रमाणे")}</h2>
              {s.footnotes.map((f, i) => <p key={i}>{f}</p>)}
            </div>
          )}
        </article>
        <nav aria-label={t("Sections", "धाराएँ", "कलमे")} className="flex justify-between gap-3">
          {s.previous ? <Link className="btn-quiet" href={`${at}/${s.previous}`}>← {s.act.code} {s.previous}</Link> : <span />}
          {s.next ? <Link className="btn-quiet" href={`${at}/${s.next}`}>{s.act.code} {s.next} →</Link> : <span />}
        </nav>
      </div>
    </Shell>
  );
}
