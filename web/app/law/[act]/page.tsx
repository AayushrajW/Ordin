/** One Act's contents: its chapters and every section's title (phase E3). */
import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";

import Shell, { PageHeader } from "../../components/Shell";
import { currentSubject, get, type LawContents } from "../../lib/api";
import { parseLanguage, pick } from "../../lib/i18n";
import WhichText from "../WhichText";
import { loadLanguage, rich } from "../../lib/tr";

export const dynamic = "force-dynamic";

export default async function ActPage({ params }: { params: Promise<{ act: string }> }) {
  await loadLanguage();
  const lang = parseLanguage((await cookies()).get("ordin_lang")?.value);
  const { act: code } = await params;
  const subject = await currentSubject();
  if (!subject) redirect("/login");
  const body = /^[a-z]{2,6}$/i.test(code) ? await get<LawContents>(`/law/${code}`) : null;
  if (!body) notFound();
  const { act, chapters } = body;
  // India Code's section records carry no chapter, so those Acts are one list.
  const chaptered = Boolean(chapters[0]?.chapter);
  const t = (en: string, hi: string, mr: string) => pick({ en, hi, mr }, lang);

  return (
    <Shell subject={subject} returnTo={`/law/${code}`} active="law"
      voice={{ briefing: {
        en: chaptered ? `${act.code}. ${act.section_count} sections in ${chapters.length} chapters.` : `${act.title}. ${act.section_count} sections.`,
        hi: chaptered ? `${act.code}। ${chapters.length} अध्यायों में ${act.section_count} धाराएँ।` : `${act.title}। ${act.section_count} धाराएँ।`,
        mr: chaptered ? `${act.code}. ${chapters.length} प्रकरणांत ${act.section_count} कलमे.` : `${act.title}. ${act.section_count} कलमे.`,
      } }}>
      <PageHeader
        crumbs={[{ label: t("Law library", "विधि पुस्तकालय", "कायदा ग्रंथालय"), href: "/law" }, { label: act.code }]}
        eyebrow={`${t("Act", "अधिनियम", "अधिनियम")} ${act.act_no}`}
        title={<span lang="en">{act.title}</span>}
        meta={`${act.section_count} ${t("sections", "धाराएँ", "कलमे")}${chaptered ? ` · ${chapters.length} ${t("chapters", "अध्याय", "प्रकरणे")}` : ""}`}
      />
      <div className="mx-auto max-w-[88rem] space-y-6 px-6 py-6 lg:px-10">
        <WhichText act={act} lang={lang} />
        {chapters.map((c) => (
          <section key={c.chapter} className="panel" lang="en">
            <div className="panel-head">
              {chaptered ? <h2 className="panel-title">{rich("Chapter {0}{1}", c.chapter, <span className="ml-2 font-sans text-[0.8rem] font-medium text-ink-500">{c.title}</span>)}</h2>
                : <h2 className="panel-title" lang={lang}>{t("Sections", "धाराएँ", "कलमे")}</h2>}
            </div>
            <ol className="grid gap-x-8 px-5 py-3 md:grid-cols-2">
              {c.sections.map((s) => (
                <li key={s.number}>
                  <Link href={`/law/${code.toLowerCase()}/${s.number}`} className="flex gap-3 rounded-lg px-2 py-2 text-[0.9rem] text-ink-800 hover:bg-accent-50 hover:text-ink-900">
                    <span className="num w-12 shrink-0 text-right font-mono text-ink-500">{s.number}</span>
                    <span>{s.title}</span>
                  </Link>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
    </Shell>
  );
}
