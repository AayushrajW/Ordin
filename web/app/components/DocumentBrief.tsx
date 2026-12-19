/**
 * One document at a glance (ADR 0053): what was found on it, what was not, who and which
 * sections it names, and the sentences worth reading first. Passages are the document's own
 * words, cut at their recorded position; nothing is rewritten, and no model is involved.
 *
 * A value a person confirmed and one the machine proposed never look alike here.
 */
import Link from "next/link";
import type { ReactNode } from "react";

import type { DocumentBriefData, KeyPassage, Why } from "../lib/briefTypes";
import { formatDate } from "../lib/dates";
import { docClassLabel } from "../lib/docClass";
import { pick, type Language } from "../lib/i18n";
import { fieldLabel, notReadReason, personRoleLabel } from "../lib/labels";
import { IconCheck, IconDoc } from "./icons";

type T = (en: string, hi: string, mr: string) => string;
const link = "font-semibold text-accent-700 underline-offset-2 hover:underline";

export function DocumentBrief({ brief, lang }: { brief: DocumentBriefData; lang: Language }) {
  const t: T = (en, hi, mr) => pick({ en, hi, mr }, lang);
  const at = (page: number | null) => `/documents/${brief.document_id}?version=${brief.version_id}${page === null ? "" : `&page=${page + 1}`}`;
  const onPage = (page: number | null) => page !== null && (
    <Link href={at(page)} className="num text-[0.75rem] text-ink-500 hover:text-accent-700 hover:underline">
      {t(`page ${page + 1}`, `पृष्ठ ${page + 1}`, `पृष्ठ ${page + 1}`)}
    </Link>
  );
  const fields = brief.fields.filter((f) => !f.superseded);
  const confirmed = fields.filter((f) => f.status === "verified");
  const proposed = fields.filter((f) => f.status !== "verified");

  return (
    <section id="brief" className="panel mb-6 scroll-mt-6" aria-labelledby="doc-brief-heading">
      <div className="panel-head">
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden className="tile-documents h-9 w-9 shadow-sm"><IconDoc className="h-4 w-4" /></span>
          <div className="min-w-0">
            <h2 id="doc-brief-heading" className="panel-title">{t("Document at a glance", "दस्तावेज़ एक नज़र में", "दस्तऐवज एका दृष्टिक्षेपात")}</h2>
            <p className="panel-sub">
              {docClassLabel(brief, lang)}
              {brief.page_count !== null && ` · ${t(`${brief.page_count} ${brief.page_count === 1 ? "page" : "pages"}`, `${brief.page_count} पृष्ठ`, `${brief.page_count} पृष्ठे`)}`}
              {` · ${t("filed", "दाखिल", "दाखल")} ${formatDate(brief.filed_at, lang, "date")}`}{brief.filed_by && `, ${brief.filed_by}`}
            </p>
          </div>
        </div>
      </div>

      {!brief.was_read ? (
        <p className="px-5 py-5 text-sm text-ink-700">
          {brief.failed
            ? t("Reading this document failed, so nothing on it has been looked for.", "इस दस्तावेज़ को पढ़ा नहीं जा सका, इसलिए इसमें कुछ भी खोजा नहीं गया।", "हा दस्तऐवज वाचता आला नाही, त्यामुळे त्यात काहीही शोधलेले नाही.")
            : brief.reading.state === "not_read"
              ? notReadReason(brief.reading.reason, lang)
              : t("Not read yet. This fills in by itself when it has been.", "अभी पढ़ा नहीं गया। पढ़े जाने पर यह अपने आप भर जाएगा।", "अद्याप वाचलेला नाही. वाचून झाल्यावर हे आपोआप भरेल.")}
        </p>
      ) : (
        <div className="grid gap-x-8 gap-y-6 px-5 py-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="min-w-0">
            <Heading>{t("Worth reading first", "पहले यह पढ़ें", "आधी हे वाचा")}</Heading>
            {brief.withheld ? (
              <p className="mt-2 text-sm text-ink-600">
                {t("This case protects someone's identity, so no sentences are quoted here. Read them on the page itself.",
                   "यह मामला किसी की पहचान की रक्षा करता है, इसलिए यहाँ कोई वाक्य नहीं दिया गया। उन्हें पृष्ठ पर ही पढ़ें।",
                   "हे प्रकरण कोणाची तरी ओळख जपते, त्यामुळे येथे कोणतेही वाक्य दिलेले नाही. ती पानावरच वाचा.")}
              </p>
            ) : brief.passages.length === 0 ? (
              <p className="mt-2 text-sm text-ink-600">
                {t("No full sentence was read on this document.", "इस दस्तावेज़ में कोई पूरा वाक्य नहीं पढ़ा गया।", "या दस्तऐवजात एकही पूर्ण वाक्य वाचले गेले नाही.")}
              </p>
            ) : (
              <ol className="mt-2 space-y-3">
                {brief.passages.map((p) => (
                  <li key={p.char_start} className="rounded-xl border-l-4 border-l-sky-300 bg-paper-50 px-4 py-3">
                    <blockquote className="whitespace-pre-line break-words text-[0.9rem] leading-relaxed text-ink-900"><Marked passage={p} /></blockquote>
                    <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.75rem] text-ink-500">
                      {reasons(p.why, t, lang).map((r) => <span key={r} className="chip whitespace-normal">{r}</span>)}
                      {onPage(p.page)}
                    </p>
                  </li>
                ))}
              </ol>
            )}
            <p className="mt-3 text-[0.75rem] text-ink-500">
              {t("Quoted word for word as the page was read, and chosen by fixed rules, not judged. Check them against the page.",
                 "पृष्ठ जैसा पढ़ा गया, वैसा ही शब्दशः दिया गया है, और तय नियमों से चुना गया है, किसी राय से नहीं। पृष्ठ से मिलाकर देखें।",
                 "पान जसे वाचले गेले तसेच शब्दशः दिले आहे, आणि ठरलेल्या नियमांनी निवडले आहे, मताने नाही. पानाशी पडताळून पाहा.")}
              {brief.characters_not_searched > 0 && ` ${t("The end of this very long text was not searched.", "इस बहुत लंबे पाठ का अंतिम भाग खोजा नहीं गया।", "या खूप लांब मजकुराचा शेवटचा भाग शोधलेला नाही.")}`}
            </p>
          </div>

          <div className="min-w-0 space-y-5">
            <div>
              <Heading>{t("Confirmed by a person", "व्यक्ति द्वारा पुष्ट", "व्यक्तीने खात्री केलेले")} ({confirmed.length})</Heading>
              {confirmed.length === 0 && <p className="mt-1.5 text-[0.8125rem] text-ink-500">{t("Nothing yet.", "अभी कुछ नहीं।", "अद्याप काही नाही.")}</p>}
              <ul className="mt-1.5 space-y-1">
                {confirmed.map((f) => (
                  <li key={f.field_id} className="flex items-baseline gap-2 text-sm">
                    <IconCheck className="h-3.5 w-3.5 shrink-0 translate-y-0.5 text-verified-600" />
                    <Value label={fieldLabel(f.field_key, lang)} value={f.value} t={t} />
                  </li>
                ))}
              </ul>
            </div>

            {proposed.length > 0 && (
              <div className="rounded-xl border border-dashed border-caution-400 bg-caution-50/50 px-4 py-3">
                <Heading>{t("Read by the machine, not confirmed", "मशीन ने पढ़ा, पुष्टि बाकी", "यंत्राने वाचले, खात्री बाकी")} ({proposed.length})</Heading>
                <ul className="mt-1.5 space-y-1">
                  {proposed.map((f) => (
                    <li key={f.field_id} className="text-sm text-ink-600">
                      <Link href={`/documents/${brief.document_id}?version=${brief.version_id}&field=${f.field_id}`} className="hover:underline">
                        <Value label={fieldLabel(f.field_key, lang)} value={f.value} t={t} />
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div>
              <Heading>{t("Usually on this kind of document, not found", "ऐसे दस्तावेज़ में आमतौर पर होता है, नहीं मिला", "अशा दस्तऐवजात सहसा असते, आढळले नाही")}</Heading>
              <p className="mt-1.5 text-sm text-ink-800">
                {brief.usually_found === 0
                  ? t("No list is set for this kind of document.", "इस प्रकार के दस्तावेज़ के लिए कोई सूची तय नहीं है।", "या प्रकारच्या दस्तऐवजासाठी यादी ठरवलेली नाही.")
                  : brief.not_found.length === 0
                    ? t(`All ${brief.usually_found} were found.`, `सभी ${brief.usually_found} मिले।`, `सर्व ${brief.usually_found} आढळले.`)
                    : brief.not_found.map((keys) => keys.map((k) => fieldLabel(k, lang)).join(" / ")).join(", ")}
              </p>
              {brief.not_found.length > 0 && (
                <p className="mt-1 text-[0.75rem] text-ink-500">
                  {t("It may be on the page and not have been read. Look before treating it as absent.", "हो सकता है यह पृष्ठ पर हो, पर पढ़ा न गया हो। न मानने से पहले देख लें।", "ते पानावर असू शकते, पण वाचले गेले नसेल. नाही असे समजण्यापूर्वी पाहा.")}
                </p>
              )}
            </div>

            {brief.people.length > 0 && (
              <div>
                <Heading>{t("People mentioned", "जिन लोगों का उल्लेख है", "उल्लेख असलेल्या व्यक्ती")}</Heading>
                <ul className="mt-1.5 space-y-1 text-sm">
                  {brief.people.map((p) => (
                    <li key={p.person_id ?? p.char_start} className="flex flex-wrap items-baseline gap-x-2">
                      <strong className="text-ink-900">{p.display_name}</strong>
                      <span className="text-ink-500">{personRoleLabel(p.role, lang)} · <span className="num">×{p.times}</span></span>
                      {onPage(p.page)}
                      {p.person_id === null && (
                        <Link href={`/cases/${brief.case_id}#people`} className="text-[0.75rem] font-semibold text-caution-700 hover:underline">
                          {t("not recorded on the case", "मामले में दर्ज नहीं", "प्रकरणात नोंद नाही")}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {brief.sections.length > 0 && (
              <div>
                <Heading>{t("Sections of law written on it", "इस पर लिखी कानून की धाराएँ", "यावर लिहिलेली कायद्याची कलमे")}</Heading>
                <ul className="mt-1.5 flex flex-wrap gap-2 text-sm">
                  {brief.sections.map((s) => (
                    <li key={s.char_start}>
                      {s.code && s.number !== null
                        ? <Link href={`/law/${s.code.toLowerCase()}/${s.number}`} className={link}>{s.code} {s.number}</Link>
                        : <span className="text-ink-600">{s.written} <span className="text-[0.75rem]">({t("no such section in the library", "पुस्तकालय में ऐसी धारा नहीं", "ग्रंथालयात असे कलम नाही")})</span></span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function Heading({ children }: { children: ReactNode }) {
  return <h3 className="text-[0.8125rem] font-semibold text-ink-700">{children}</h3>;
}

function Value({ label, value, t }: { label: string; value: string | null; t: T }) {
  return (
    <span className="min-w-0 break-words">
      <span className="text-ink-500">{label}: </span>
      <span className="font-medium text-ink-900">{value ?? t("protected, read it on the page", "संरक्षित, पृष्ठ पर पढ़ें", "संरक्षित, पानावर वाचा")}</span>
    </span>
  );
}

/** The passage with the words that chose it marked, by position and never by searching. */
function Marked({ passage }: { passage: KeyPassage }) {
  const out: ReactNode[] = [];
  // API offsets count characters; JavaScript's count half of some of them.
  const letters = Array.from(passage.text);
  let from = 0;
  for (const w of passage.why.filter((x) => x.kind !== "account").sort((a, b) => a.char_start - b.char_start)) {
    const start = Math.max(from, w.char_start - passage.char_start);
    const end = Math.min(letters.length, w.char_end - passage.char_start);
    if (end <= start) continue;
    out.push(letters.slice(from, start).join(""), <mark key={start} className="rounded bg-amber-100 px-0.5 text-ink-900">{letters.slice(start, end).join("")}</mark>);
    from = end;
  }
  out.push(letters.slice(from).join(""));
  return <>{out}{passage.cut && " …"}</>;
}

function reasons(why: Why[], t: T, lang: Language): string[] {
  const text = (w: Why): string => {
    switch (w.kind) {
      case "person": return `${w.display_name} (${personRoleLabel(w.role ?? "other", lang)})`;
      case "object": return `${t("Seized object", "जब्त वस्तु", "जप्त वस्तू")}: ${w.item}`;
      case "section": return `${t("Section", "धारा", "कलम")}: ${w.written}`;
      case "reference": return t("Case reference", "मामला संदर्भ", "प्रकरण संदर्भ");
      case "account": return t("What the document says", "दस्तावेज़ क्या कहता है", "दस्तऐवज काय सांगतो");
      case "date": return t("A date", "एक तारीख", "एक तारीख");
    }
  };
  return [...new Set(why.map(text))];
}
