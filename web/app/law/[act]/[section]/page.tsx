/** One section, as the Gazette prints it, with the one before and the one after (phase E3). */
import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";

import Shell, { PageHeader } from "../../../components/Shell";
import { currentSubject, get, type LawSection } from "../../../lib/api";
import { parseLanguage, pick } from "../../../lib/i18n";
import WhichText from "../../WhichText";
import { loadLanguage, rich } from "../../../lib/tr";

export const dynamic = "force-dynamic";

/** The printed level of a paragraph, from how it opens: (1) at the margin, (a) in, (i) further in. */
function indent(p: string): string {
  if (/^\([ivx]+\)/.test(p) && !/^\([ivx]\)/.test(p)) return "pl-12";
  if (/^\([a-z]+\)/.test(p)) return "pl-7";
  return "";
}

export default async function SectionPage({ params }: { params: Promise<{ act: string; section: string }> }) {
  await loadLanguage();
  const lang = parseLanguage((await cookies()).get("ordin_lang")?.value);
  const { act: code, section: number } = await params;
  const subject = await currentSubject();
  if (!subject) redirect("/login");
  const s = /^[a-z]{3,4}$/i.test(code) && /^\d{1,3}$/.test(number) ? await get<LawSection>(`/law/${code}/${number}`) : null;
  if (!s) notFound();
  const at = `/law/${code.toLowerCase()}`;
  const t = (en: string, hi: string, mr: string) => pick({ en, hi, mr }, lang);

  return (
    <Shell subject={subject} returnTo={`${at}/${number}`} active="law"
      voice={{ briefing: {
        en: `${s.act.code}, section ${s.number}. The text as enacted; amendments are not included.`,
        hi: `${s.act.code}, धारा ${s.number}। अधिनियमित पाठ; संशोधन शामिल नहीं हैं।`,
        mr: `${s.act.code}, कलम ${s.number}. अधिनियमित मजकूर; दुरुस्त्या समाविष्ट नाहीत.`,
      } }}>
      <PageHeader
        crumbs={[{ label: t("Law library", "विधि पुस्तकालय", "कायदा ग्रंथालय"), href: "/law" }, { label: s.act.code, href: at }, { label: String(s.number) }]}
        eyebrow={`${s.act.code} · ${t("Section", "धारा", "कलम")} ${s.number}`}
        title={<span lang="en">{s.title}</span>}
        meta={<span lang="en">{rich("{0} · Chapter {1}, {2}", s.act.title, s.chapter, s.chapter_title)}</span>}
      />
      <div className="mx-auto max-w-[60rem] space-y-6 px-6 py-6 lg:px-10">
        <WhichText act={s.act} lang={lang} />
        <article className="surface space-y-3 px-6 py-7 text-[1rem] leading-relaxed text-ink-900 sm:px-9" lang="en">
          {s.paragraphs.map((p, i) => (
            <p key={i} className={/^Illustrations?\.$/.test(p) ? "pt-2 font-semibold italic text-ink-600" : indent(p)}>{p}</p>
          ))}
        </article>
        <nav aria-label={t("Sections", "धाराएँ", "कलमे")} className="flex justify-between gap-3">
          {s.number > 1 ? <Link className="btn-quiet" href={`${at}/${s.number - 1}`}>← {s.act.code} {s.number - 1}</Link> : <span />}
          {s.number < s.act.section_count ? <Link className="btn-quiet" href={`${at}/${s.number + 1}`}>{s.act.code} {s.number + 1} →</Link> : <span />}
        </nav>
      </div>
    </Shell>
  );
}
