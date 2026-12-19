/**
 * Search.
 *
 * **Nothing on this page filters anything.** The results arrive already decided: the
 * policy predicate is compiled into the WHERE clause that produced them (invariant 1),
 * and the snippets are gated a second time by disclosure class, because passing the
 * case filter is not enough to receive text drawn from an original (threat VIC-01).
 *
 * The page says when it did not look, rather than quietly returning less. "Your search
 * found nothing" and "your search did not look there" are different facts, and only one
 * of them is a reason to stop looking.
 *
 * A plain GET form, so a search is a URL you can share with somebody who will get their
 * own answer to it — which is the whole idea.
 */
import Link from "next/link";
import { redirect } from "next/navigation";

import Shell, { PageHeader } from "../components/Shell";
import { IconArrowRight, IconCases, IconDoc, IconSearch } from "../components/icons";
import { Empty, Notice, SealedTag, StateRail, TechnicalDetails } from "../components/ui";
import { currentSubject, get, type SearchResults } from "../lib/api";
import { cookies } from "next/headers";
import { parseLanguage, regional, regionalText } from "../lib/i18n";
import { language, loadLanguage, rich, tx } from "../lib/tr";

export const dynamic = "force-dynamic";

/**
 * `ts_headline` marks matches with `<<` and `>>` — chosen in `api/search.py` precisely
 * because they are not HTML. The snippet is OCR text, which invariant 6 calls untrusted
 * data; rendering it as markup would be the injection this project spends effort
 * refusing everywhere else. So it is split on the markers and rendered as text nodes,
 * and React escapes every one of them.
 */
function Snippet({ text }: { text: string }) {
  const parts = text.split(/<<|>>/);
  return (
    <p className="mt-1.5 text-[0.8125rem] leading-relaxed text-ink-600">
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <mark key={i} className="rounded bg-accent-100 px-0.5 text-ink-900">
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </p>
  );
}

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  await loadLanguage();
  // The regional subtitle in the reader's language (ADR 0045); Hindi for an English reader, as before.
  const headerRegional = regional(parseLanguage((await cookies()).get("ordin_lang")?.value)) ?? "hi";
  const { q } = await searchParams;
  const subject = await currentSubject();
  if (!subject) redirect("/login");

  const term = (q ?? "").trim();
  const results =
    term.length >= 2 ? await get<SearchResults>(`/search/all?q=${encodeURIComponent(term)}`) : null;

  const found = (results?.cases.length ?? 0) + (results?.documents.length ?? 0);

  const SAMPLE_QUERIES = [
    { label: "complaint", desc: tx("First Information Reports") },
    { label: "seizure", desc: tx("Seizure & recovery memos") },
    { label: "forensic", desc: tx("Chemical / Medical / FSL report") },
    { label: "statement", desc: tx("Witness or victim statement") },
    { label: tx("charge sheet"), desc: tx("Final police report") },
  ];

  return (
    <Shell
      subject={subject}
      returnTo={term ? `/search?q=${encodeURIComponent(term)}` : "/search"}
      active="search"
      voice={{
        // **The term is not spoken.** VoiceAssistant's rule 1 is absolute - "It never
        // speaks an identifying value... Counts, field names, flags and states only.
        // The same reasoning as invariant 12: the screen may show it to the person
        // entitled to see it; the air may not" - and the panel repeats that promise to
        // the user. api/search.py says of this exact string: "The query itself can be a
        // victim's name, and invariant 12 keeps it out of the log." Speaking it aloud at
        // a shared desk is worse than logging it. It is on screen and in the URL
        // already; the count is what the briefing is for.
        briefing: term
          ? {
              en: `Search results. ${results?.cases.length ?? 0} cases and ` +
                `${results?.documents.length ?? 0} documents within your reach.` +
                (results?.content_withheld
                  ? " Some cases you can reach hold only redacted derivatives, which carry no text to search."
                  : ""),
              hi: `खोज परिणाम। आपकी पहुँच में ${results?.cases.length ?? 0} मुक़दमे और ` +
                `${results?.documents.length ?? 0} दस्तावेज़।` +
                (results?.content_withheld
                  ? " आपकी पहुँच के कुछ मुक़दमों में केवल विलोपित प्रतियाँ हैं, जिनमें खोजने योग्य पाठ नहीं होता।"
                  : ""),
              mr: `शोध निकाल. तुमच्या पोहोचेत ${results?.cases.length ?? 0} प्रकरणे आणि ` +
                `${results?.documents.length ?? 0} दस्तऐवज.` +
                (results?.content_withheld
                  ? " तुमच्या पोहोचेतील काही प्रकरणांत फक्त काळेकरण केलेल्या प्रती आहेत, ज्यात शोधण्याजोगा मजकूर नसतो."
                  : ""),
            }
          : {
              en: "Search. Type a case reference or a word from a document.",
              hi: "खोज। मुक़दमे का संदर्भ या किसी दस्तावेज़ का कोई शब्द लिखें।",
              mr: "शोध. प्रकरणाचा संदर्भ किंवा दस्तऐवजातील एखादा शब्द लिहा.",
            },
      }}
    >
      <PageHeader
        crumbs={[{ label: tx("Search") }]}
        eyebrow={tx("Search")}
        title={<>{rich("Find a case, or a word in a {0}", <span className="em">{tx("document")}</span>)}</>}
        hindi={regionalText({ en: "Search", hi: "खोज", mr: "शोध" }, headerRegional)}
        meta={tx("Case references and document text. What you cannot open is not in the results, the counts or the snippets.")}
      />

      <div className="mx-auto max-w-[88rem] px-6 py-6 lg:px-10">
        <div className="hero-ink rounded-3xl p-5 shadow-glow sm:p-7">
          <div aria-hidden className="hero-grid pointer-events-none absolute inset-0" />
          <p className="relative mb-3 font-mono text-[0.7rem] font-medium uppercase tracking-eyebrow text-accent-300">
            {tx("Cases and document text")}
          </p>
        <form method="get" action="/search" className="relative flex items-center gap-3 rounded-2xl bg-white py-2 pl-5 pr-2 shadow-lift ring-1 ring-white/20 focus-within:ring-4 focus-within:ring-accent-300/40">
          <span className="tile-search h-10 w-10"><IconSearch className="h-5 w-5" /></span>
          <input
            type="search"
            name="q"
            defaultValue={term}
            autoFocus
            minLength={2}
            maxLength={128}
            placeholder={tx("A case reference, or a word from a document")}
            aria-label={tx("Search cases and documents")}
            className="w-full bg-transparent py-2 text-[1.05rem] text-ink-900 outline-none placeholder:text-ink-400"
          />
          <button type="submit" className="btn-primary shrink-0 px-6 py-3">
            {tx("Search")}
          </button>
        </form>

        {/* Operational query suggestions */}
        <div className="relative mt-4 flex flex-wrap items-center gap-2 text-[0.8125rem]">
          <span className="text-[0.8125rem] font-semibold text-ink-200">
            {tx("Suggested searches:")}
          </span>
          {SAMPLE_QUERIES.map((sq) => (
            <Link
              key={sq.label}
              href={`/search?q=${encodeURIComponent(sq.label)}`}
              className={`rounded-full border px-3 py-1 font-mono text-[0.75rem] transition ${
                term.toLowerCase() === sq.label.toLowerCase()
                  ? "border-white bg-white font-semibold text-ink-900"
                  : "border-white/20 bg-white/[0.08] text-white hover:border-accent-300 hover:bg-white/[0.14]"
              }`}
              title={sq.desc}
            >
              {sq.label}
            </Link>
          ))}
        </div>
        </div>

        {results?.note && (
          <div className="mt-4">
            <Notice tone="caution" title={tx("Some of your cases were not searched")}>
              {results.note}
            </Notice>
          </div>
        )}

        {term.length >= 2 && results && found === 0 && (
          <div className="mt-6">
            <Empty title={tx("Nothing within your reach matches “{0}”", term)}>
              {tx("That is the complete answer for this identity. A case you may not open is not in these results, and this screen cannot tell you whether one exists — saying so would be the leak the search filter exists to prevent.")}
            </Empty>
          </div>
        )}

        {term.length < 2 && (
          <div className="mt-6">
            <Empty title={tx("Type at least two characters")}>
              {tx("Searching for one letter would return most of the corpus. Type a case reference, or a word from a document you are designated to read. Click any suggested term above to search.")}
            </Empty>
          </div>
        )}

        {(results?.cases.length ?? 0) > 0 && (
          <section className="mt-8">
            <div className="flex items-center justify-between border-b border-paper-200 pb-3">
              <h2 className="section-title flex items-center gap-3">
                <span className="tile-cases h-9 w-9"><IconCases className="h-4 w-4" /></span>
                {rich("Cases · {0}", results!.cases.length)}
              </h2>
              <span className="text-[0.8125rem] text-ink-500">{tx("Reachable under caller's authorization")}</span>
            </div>
            <ul className="mt-3 space-y-2">
              {results!.cases.map((c) => {
                // The record's own reference. See the case page for why substituting
                // a different case number is not a presentation choice.
                const displayRef = c.reference;
                return (
                  <li key={c.case_id}>
                    <Link
                      href={`/cases/${c.case_id}`}
                      className="surface group flex items-center justify-between gap-4 px-5 py-4 transition hover:-translate-y-px hover:border-ink-200 hover:shadow-lift"
                    >
                      <span className="tile-cases h-10 w-10"><IconCases className="h-5 w-5" /></span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-mono text-[0.95rem] font-semibold text-ink-900">
                            {displayRef}
                          </p>
                          {/* Every hit used to be labelled "Designated Record",
                              including the ones reached through a purpose-limited
                              grant - which is the single distinction this product
                              exists to make, asserted wrongly on the results page.
                              Search returns cases by reference and does not report the
                              route, so nothing is claimed here; the case page states
                              the route from the summary. */}
                        </div>
                        <div className="mt-1.5 flex items-center gap-2">
                          {""}
                          <StateRail state={c.state} lang={language()} />
                          {c.is_sealed && <SealedTag lang={language()} />}
                        </div>
                      </div>
                      <IconArrowRight className="h-4 w-4 text-ink-300 transition group-hover:translate-x-0.5 group-hover:text-accent-500" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {(results?.documents.length ?? 0) > 0 && (
          <section className="mt-8">
            <div className="flex items-center justify-between border-b border-paper-200 pb-3">
              <div className="flex items-center gap-3">
                <span className="tile-documents h-9 w-9"><IconDoc className="h-4 w-4" /></span>
                <div>
                <h2 className="section-title">{rich("Documents · {0}", results!.documents.length)}</h2>
                <p className="mt-0.5 text-[0.8125rem] text-ink-500">
                  {tx("Matched in the OCR text of an original you are designated on.")}
                </p>
                </div>
              </div>
              <span className="chip-verified">
                {tx("Original Reader • Full OCR Search")}
              </span>
            </div>
            <ul className="mt-3 space-y-2">
              {results!.documents.map((d) => (
                <li key={d.version_id}>
                  <Link
                    href={`/documents/${d.document_id}?version=${d.version_id}`}
                    className="surface group block px-5 py-4 transition hover:-translate-y-px hover:border-ink-200 hover:shadow-lift"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <span className="tile-documents h-8 w-8 rounded-lg"><IconDoc className="h-4 w-4" /></span>
                        <p className="text-[0.9rem] font-semibold text-ink-900">{d.title}</p>
                        <span className="font-mono text-[0.8125rem] text-ink-500">
                          {d.case_reference}
                        </span>
                      </div>
                      <span className="rounded bg-paper-100 px-2 py-0.5 text-[0.75rem] text-ink-600 ring-1 ring-inset ring-paper-200">
                        {rich("Version {0}", d.version_id.slice(0, 8))}
                      </span>
                    </div>
                    {d.snippet && <Snippet text={d.snippet} />}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <TechnicalDetails summary={tx("How search is authorised (Invariant 1 & Threat VIC-01)")}>
          <div className="space-y-2 text-[0.8125rem] leading-relaxed text-ink-600">
            <p>
              {rich("{0} The authorization predicate is compiled directly into the SQL WHERE clause before query execution, never filtered in memory afterwards. Result counts and pagination cannot leak the existence of unauthorized records.", <strong>{tx("Invariant 1:")}</strong>)}
            </p>
            <p>
              {rich("{0} Original OCR text constitutes raw evidentiary material. Grantees with derivative access receive redacted visual derivatives lacking an OCR text layer; their searches safely yield zero document snippets rather than leaking redacted text through search indices.", <strong>{tx("Threat VIC-01:")}</strong>)}
            </p>
          </div>
        </TechnicalDetails>
      </div>
    </Shell>
  );
}
