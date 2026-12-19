/**
 * The case at a glance (ADR 0053): what needs somebody, how far the file is from its next
 * stage and why, and what is on record. Every figure is counted by the API from the case's
 * own records, and every line leads to where it lives. Nothing here is generated.
 *
 * A draft is only ever a count here. The dates and references shown are the ones a person
 * confirmed, and say so.
 */
import Link from "next/link";
import type { ReactNode } from "react";

import type { BriefEvent, CaseBriefData, ExpectedClass, WaitingDocument } from "../lib/briefTypes";
import { formatDate, when } from "../lib/dates";
import { docClassLabel } from "../lib/docClass";
import { pick, type Language } from "../lib/i18n";
import {
  checklistLabel, custodyMoveLabel, custodyStateLabel, fieldLabel, offenceTagLabel, personRoleLabel, postTitle, stateLabel,
} from "../lib/labels";
import { IconAlert, IconArrowRight, IconCheck, IconChecklist, IconClock } from "./icons";

type T = (en: string, hi: string, mr: string) => string;
type At = (hash: string) => string;
type Tone = "danger" | "caution" | "signal";

const DOT: Record<Tone, string> = { danger: "bg-danger-500", caution: "bg-caution-400", signal: "bg-signal-500" };
const link = "font-semibold text-ink-800 underline-offset-2 hover:text-accent-700 hover:underline";

export function CaseBrief({ brief, lang }: { brief: CaseBriefData; lang: Language }) {
  const t: T = (en, hi, mr) => pick({ en, hi, mr }, lang);
  const at: At = (hash) => `/cases/${brief.case_id}#${hash}`;
  const todo = attention(brief, t, at);
  const { waiting, objects } = brief;

  return (
    <section id="brief" className="panel scroll-mt-6" aria-labelledby="brief-heading">
      <div className="panel-head">
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden className="tile-cases h-9 w-9 shadow-sm"><IconChecklist className="h-4 w-4" /></span>
          <div className="min-w-0">
            <h2 id="brief-heading" className="panel-title">{t("Case at a glance", "मामला एक नज़र में", "प्रकरण एका दृष्टिक्षेपात")}</h2>
            <p className="panel-sub">
              {t("Counted from this case's own records. Nothing here is generated.",
                 "इसी मामले के अभिलेखों से गिना गया। यहाँ कुछ भी गढ़ा नहीं गया है।",
                 "याच प्रकरणाच्या नोंदींतून मोजलेले. येथे काहीही रचलेले नाही.")}
            </p>
          </div>
        </div>
        <p className="text-right text-[0.8125rem] text-ink-600">
          <strong className="text-ink-900">{stateLabel(brief.state, lang)}</strong>
          <span className="block text-[0.75rem] text-ink-500">
            {brief.state_since
              ? t(`since ${formatDate(brief.state_since, "en", "date")}`, `${formatDate(brief.state_since, "hi", "date")} से`,
                  `${formatDate(brief.state_since, "mr", "date")} पासून`)
              : t("since when is not recorded", "कब से है, यह दर्ज नहीं", "कधीपासून, याची नोंद नाही")}
          </span>
        </p>
      </div>

      <div className="space-y-6 px-5 py-5">
        <div>
          <Heading>{t("What needs somebody", "किन बातों पर ध्यान देना है", "कशाकडे लक्ष द्यायचे आहे")}</Heading>
          {todo.length === 0 ? (
            <p className="mt-2 flex items-center gap-2 text-sm text-ink-700">
              <IconCheck className="h-4 w-4 shrink-0 text-verified-600" />
              {t("Nothing is waiting in what your post can read.", "आपका पद जो पढ़ सकता है, उसमें कुछ भी बाकी नहीं है।",
                 "तुमचे पद जे वाचू शकते, त्यात काहीही बाकी नाही.")}
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-paper-200">
              {todo.map((item) => (
                <li key={item.key}>
                  <a href={item.href} className="group flex items-start gap-3 py-2 text-sm text-ink-800 hover:text-accent-700">
                    <span aria-hidden className={`dot mt-2 shrink-0 ${DOT[item.tone]}`} />
                    <span className="min-w-0 flex-1">{item.text}</span>
                    <IconArrowRight className="mt-1 h-3.5 w-3.5 shrink-0 text-ink-300 group-hover:text-accent-600" />
                  </a>
                </li>
              ))}
            </ul>
          )}
          {waiting.not_opened > 0 && (
            <p className="mt-2 text-[0.75rem] text-ink-500">
              {t(`Protected documents you have not opened: ${waiting.not_opened}. Nothing about what is in them is counted here.`,
                 `संरक्षित दस्तावेज़ जो आपने नहीं खोले: ${waiting.not_opened}। उनके भीतर क्या है, वह यहाँ नहीं गिना गया।`,
                 `तुम्ही न उघडलेले संरक्षित दस्तऐवज: ${waiting.not_opened}. त्यांत काय आहे ते येथे मोजलेले नाही.`)}
            </p>
          )}
          {waiting.not_readable > 0 && (
            <p className="mt-1 text-[0.75rem] text-ink-500">
              {t(`Documents kept here but not read by the system: ${waiting.not_readable}.`,
                 `दस्तावेज़ जो सुरक्षित रखे गए हैं, पर सिस्टम उन्हें नहीं पढ़ता: ${waiting.not_readable}।`,
                 `जतन केलेले, पण प्रणाली वाचत नाही असे दस्तऐवज: ${waiting.not_readable}.`)}
            </p>
          )}
        </div>

        {brief.story.length > 0 && (
          <div>
            <Heading>{t("What the documents say", "दस्तावेज़ क्या कहते हैं", "दस्तऐवज काय सांगतात")}</Heading>
            <ul className="mt-2 space-y-3">
              {brief.story.map((d) => (
                <li key={d.version_id} className="border-l-2 border-sky-300 pl-4">
                  <Link href={`/documents/${d.document_id}?version=${d.version_id}`} className={`text-[0.8125rem] ${link}`}>
                    {docClassLabel(d, lang)} · {d.title}
                  </Link>
                  {d.passages.map((p, i) => <blockquote key={i} className="mt-1 whitespace-pre-line break-words text-sm leading-relaxed text-ink-800">{p}</blockquote>)}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[0.75rem] text-ink-500">
              {t("Sentences from each document, word for word as they were read, chosen by fixed rules. Open the document for the rest.",
                 "हर दस्तावेज़ के वाक्य, जैसे पढ़े गए वैसे ही शब्दशः, तय नियमों से चुने गए। बाकी के लिए दस्तावेज़ खोलें।",
                 "प्रत्येक दस्तऐवजातील वाक्ये, वाचली तशीच शब्दशः, ठरलेल्या नियमांनी निवडलेली. उरलेल्यासाठी दस्तऐवज उघडा.")}
            </p>
            <Capped shown={brief.story.length} total={brief.story_documents} t={t} />
          </div>
        )}

        <Stages brief={brief} t={t} lang={lang} at={at} />

        <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
          <Fact label={t("Documents you can see", "दस्तावेज़ जो आप देख सकते हैं", "तुम्ही पाहू शकता ते दस्तऐवज")} href={at("documents")} count={brief.documents}>
            {brief.by_class.length === 0
              ? t("None filed yet.", "अभी कोई दाखिल नहीं।", "अद्याप एकही दाखल नाही.")
              : brief.by_class.map((c) => <Line key={c.doc_class} left={docClassLabel(c, lang)} right={c.count} />)}
          </Fact>

          <Fact label={t("People", "लोग", "व्यक्ती")} href={at("people")} count={brief.people.length}>
            {brief.people.length === 0 && t("Nobody is recorded yet.", "अभी कोई दर्ज नहीं है।", "अद्याप कोणाचीही नोंद नाही.")}
            {brief.people.map((p) => (
              <Line key={p.person_id} left={personRoleLabel(p.role, lang)} right={p.display_name ?? t("Name protected", "नाम संरक्षित", "नाव संरक्षित")} />
            ))}
            {brief.names_withheld && (
              <span className="mt-1 block text-[0.75rem] text-ink-500">
                {t("This case protects someone's identity, so names and file titles are not shown here. Read them in the document, with a written reason.",
                   "यह मामला किसी की पहचान की रक्षा करता है, इसलिए नाम और फ़ाइलों के शीर्षक यहाँ नहीं दिखते। उन्हें दस्तावेज़ में, लिखित कारण देकर पढ़ें।",
                   "हे प्रकरण कोणाची तरी ओळख जपते, त्यामुळे नावे आणि फाइलींची शीर्षके येथे दिसत नाहीत. ती दस्तऐवजात, लेखी कारण देऊन वाचा.")}
              </span>
            )}
          </Fact>

          <Fact label={t("Officers", "अधिकारी", "अधिकारी")} href={`/cases/${brief.case_id}/ask?q=who`} count={brief.officers.length}>
            {brief.officers.length === 0
              ? t("Nobody is assigned.", "कोई नियुक्त नहीं है।", "कोणाचीही नेमणूक नाही.")
              : brief.officers.map((o) => (
                <Line key={`${o.display_name}-${o.since}`} left={o.display_name} right={postTitle(o.title, lang)} />
              ))}
          </Fact>

          <Fact label={t("Seized objects", "जब्त वस्तुएँ", "जप्त वस्तू")} href={at("custody")} count={objects.total}>
            {objects.total === 0 && t("None recorded.", "कोई दर्ज नहीं।", "एकाचीही नोंद नाही.")}
            {Object.entries(objects.by_state).map(([state, n]) => <Line key={state} left={custodyStateLabel(state, lang)} right={n} />)}
            {objects.no_place !== null && objects.no_place > 0 && (
              <Line left={t("Of these, place not recorded", "इनमें से, जगह दर्ज नहीं", "यांपैकी, जागेची नोंद नाही")} right={objects.no_place} />
            )}
          </Fact>
        </dl>

        {brief.offence_tags.length > 0 && (
          <p className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs text-ink-500">{t("Marked as", "इस रूप में चिह्नित", "अशी नोंद")}</span>
            {brief.offence_tags.map((tag) => <span key={tag} className="chip-ink whitespace-normal">{offenceTagLabel(tag, lang)}</span>)}
          </p>
        )}

        <div>
          <Heading>{t("Dates and references a person confirmed", "तारीखें और संदर्भ, जिनकी किसी व्यक्ति ने पुष्टि की", "व्यक्तीने खात्री केलेल्या तारखा आणि संदर्भ")}</Heading>
          {brief.facts.length === 0 ? (
            <p className="mt-2 text-[0.8125rem] text-ink-500">
              {t("None yet. A value the machine read is not shown here until a person confirms it.",
                 "अभी कोई नहीं। मशीन का पढ़ा विवरण यहाँ तब तक नहीं दिखता, जब तक कोई व्यक्ति उसकी पुष्टि न करे।",
                 "अद्याप एकही नाही. यंत्राने वाचलेल्या तपशिलाची व्यक्तीने खात्री केल्याशिवाय तो येथे दिसत नाही.")}
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-paper-200">
              {brief.facts.map((f) => (
                <li key={f.field_id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2 text-sm">
                  <span className="min-w-0">
                    <span className="text-ink-500">{fieldLabel(f.field_key, lang)}: </span>
                    <strong className="break-words text-ink-900">
                      {f.value ?? t("protected, read it in the document", "संरक्षित, दस्तावेज़ में पढ़ें", "संरक्षित, दस्तऐवजात वाचा")}
                    </strong>
                  </span>
                  <span className="text-[0.75rem] text-ink-500">
                    <Link href={`/documents/${f.document_id}?version=${f.version_id}&field=${f.field_id}`} className={link}>
                      {f.title ?? docClassLabel(f, lang)}
                    </Link>
                    {f.verified_by && ` · ${f.verified_by}`}
                    {f.verified_at && ` · ${when(f.verified_at, lang)}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <Capped shown={brief.facts.length} total={brief.facts_total} t={t} />
        </div>

        <details>
          <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-ink-800 hover:text-accent-700">
            <IconClock className="h-4 w-4 text-ink-400" />
            {t(`What happened, newest first (${brief.timeline_total})`, `क्या-क्या हुआ, सबसे नया पहले (${brief.timeline_total})`,
               `काय काय घडले, सर्वात नवीन आधी (${brief.timeline_total})`)}
          </summary>
          <ol className="mt-3 space-y-2 border-l-2 border-paper-300 pl-4 text-sm">
            {brief.timeline.map((e, i) => (
              <li key={i} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <time dateTime={e.at} className="num text-[0.75rem] text-ink-500">{formatDate(e.at, lang, e.day_only ? "date" : "full")}</time>
                <span className="min-w-0 text-ink-800">{eventText(e, t, lang, at)}</span>
              </li>
            ))}
          </ol>
          <Capped shown={brief.timeline.length} total={brief.timeline_total} t={t} />
        </details>
      </div>
    </section>
  );
}

/** The few things somebody has to do, the ones that cannot put themselves right first. */
function attention(b: CaseBriefData, t: T, at: At) {
  const w = b.waiting;
  const out: { key: string; tone: Tone; text: string; href: string }[] = [];
  // Straight to the document when it is the only one; otherwise to the list of them.
  const to = (test: (d: WaitingDocument) => boolean): string => {
    const found = w.documents.filter(test);
    const only = found.length === 1 && w.documents_total === w.documents.length ? found[0] : null;
    return only ? `/documents/${only.document_id}?version=${only.version_id}` : at("documents");
  };
  const add = (n: number, key: string, tone: Tone, text: string, href: string) => {
    if (n > 0) out.push({ key, tone, text, href });
  };
  const awaiting = b.objects.by_state.awaiting ?? 0;
  const noPlace = b.objects.no_place ?? 0;

  add(w.failed, "failed", "danger",
    t(`Documents that could not be read, after every attempt: ${w.failed}`, `दस्तावेज़ जो हर प्रयास के बाद भी पढ़े नहीं जा सके: ${w.failed}`,
      `प्रत्येक प्रयत्नानंतरही वाचता न आलेले दस्तऐवज: ${w.failed}`), to((d) => d.failed));
  add(w.reviews_doubtful, "doubtful", "danger",
    t(`Documents a reviewer marked doubtful: ${w.reviews_doubtful}`, `दस्तावेज़ जो समीक्षा में संदेहास्पद पाए गए: ${w.reviews_doubtful}`,
      `पुनरावलोकनात संशयास्पद ठरवलेले दस्तऐवज: ${w.reviews_doubtful}`), to((d) => d.review === "doubtful"));
  add(b.officers.length === 0 && b.state !== "closed" ? 1 : 0, "officer", "caution",
    t("No officer is assigned to this case", "इस मामले पर कोई अधिकारी नियुक्त नहीं है", "या प्रकरणावर कोणत्याही अधिकाऱ्याची नेमणूक नाही"),
    `/cases/${b.case_id}/ask?q=who`);
  add(w.drafts, "drafts", "caution",
    t(`Values the machine read, waiting for a person to confirm: ${w.drafts}`, `मशीन के पढ़े विवरण, जिनकी किसी व्यक्ति को पुष्टि करनी है: ${w.drafts}`,
      `यंत्राने वाचलेले तपशील, ज्यांची व्यक्तीने खात्री करायची आहे: ${w.drafts}`), to((d) => d.drafts > 0));
  add(w.reviews_pending, "reviews", "caution",
    t(`Documents waiting for an authenticity review: ${w.reviews_pending}`, `दस्तावेज़ जिनकी प्रामाणिकता की समीक्षा बाकी है: ${w.reviews_pending}`,
      `सत्यतेचे पुनरावलोकन बाकी असलेले दस्तऐवज: ${w.reviews_pending}`), to((d) => d.review === "pending"));
  add(awaiting, "awaiting", "caution",
    t(`Seized objects not yet received into the Malkhana: ${awaiting}`, `जब्त वस्तुएँ जो अभी मालखाने में जमा नहीं हुईं: ${awaiting}`,
      `अद्याप मालखान्यात जमा न झालेल्या जप्त वस्तू: ${awaiting}`), at("custody"));
  add(noPlace, "place", "caution",
    t(`Objects in the Malkhana with no place recorded: ${noPlace}`, `मालखाने की वस्तुएँ जिनकी जगह दर्ज नहीं है: ${noPlace}`,
      `मालखान्यातील ज्या वस्तूंच्या जागेची नोंद नाही: ${noPlace}`), at("custody"));
  add(w.unread, "unread", "signal",
    t(`Documents not read yet: ${w.unread}`, `दस्तावेज़ जो अभी पढ़े नहीं गए: ${w.unread}`, `अद्याप न वाचलेले दस्तऐवज: ${w.unread}`),
    to((d) => d.unread));
  return out;
}

/** The percentage, and exactly what it is a percentage of. */
function Stages({ brief, t, lang, at }: { brief: CaseBriefData; t: T; lang: Language; at: At }) {
  const { completeness } = brief;
  if (completeness.withheld) {
    return (
      <p className="surface-quiet px-4 py-3 text-[0.8125rem] text-ink-600">
        {t("How complete the file is cannot be shown to your post. The count covers every document in the case, and would tell you about ones your post may not read.",
           "फ़ाइल कितनी पूरी है, यह आपके पद को नहीं दिखाया जा सकता। गिनती में मामले का हर दस्तावेज़ आता है, और वह ऐसे दस्तावेज़ों के बारे में भी बता देती जिन्हें आपका पद नहीं पढ़ सकता।",
           "फाइल किती पूर्ण आहे हे तुमच्या पदाला दाखवता येत नाही. मोजणीत प्रकरणातील प्रत्येक दस्तऐवज येतो, आणि तुमचे पद वाचू शकत नाही अशा दस्तऐवजांबद्दलही तिने सांगितले असते.")}
      </p>
    );
  }
  if (completeness.stages.length === 0) {
    return (
      <p className="text-[0.8125rem] text-ink-500">
        {t("No checklist is set for the next stage, so no percentage is given.", "अगले चरण के लिए कोई जाँच सूची तय नहीं है, इसलिए कोई प्रतिशत नहीं दिया गया।",
           "पुढील टप्प्यासाठी तपासणी सूची ठरवलेली नाही, म्हणून टक्केवारी दिलेली नाही.")}
      </p>
    );
  }
  const names = (rows: ExpectedClass[], as: Language) => rows.map((m) => checklistLabel(m.label, as)).join(", ");
  return (
    <div className="space-y-4">
      {completeness.stages.map((s) => {
        const heading = t(`Before this stage: ${stateLabel(s.target_state, "en")}`, `इस चरण से पहले: ${stateLabel(s.target_state, "hi")}`,
                          `या टप्प्यापूर्वी: ${stateLabel(s.target_state, "mr")}`);
        return (
          <div key={s.target_state}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <Heading>{heading}</Heading>
              {s.percent !== null && <span className="num font-display text-[1.75rem] font-semibold leading-none text-ink-900">{s.percent}%</span>}
            </div>
            <div role="progressbar" aria-valuenow={s.percent ?? 0} aria-valuemin={0} aria-valuemax={100} aria-label={heading}
                 className="mt-2 h-2 w-full overflow-hidden rounded-full bg-paper-200 ring-1 ring-inset ring-paper-300/70">
              <div className={`h-full rounded-full ${s.missing.length === 0 ? "bg-verified-500" : "bg-caution-400"}`} style={{ width: `${s.percent ?? 0}%` }} />
            </div>
            <p className="mt-2 text-sm text-ink-700">
              {s.missing.length === 0
                ? t(`${s.satisfied} of ${s.total} on the checklist are here. Nothing on it is missing.`,
                    `जाँच सूची के ${s.total} में से ${s.satisfied} यहाँ हैं। सूची का कुछ भी बाकी नहीं है।`,
                    `तपासणी सूचीतील ${s.total} पैकी ${s.satisfied} येथे आहेत. सूचीतील काहीही बाकी नाही.`)
                : t(`${s.satisfied} of ${s.total} on the checklist are here. Missing: ${names(s.missing, "en")}.`,
                    `जाँच सूची के ${s.total} में से ${s.satisfied} यहाँ हैं। बाकी: ${names(s.missing, "hi")}।`,
                    `तपासणी सूचीतील ${s.total} पैकी ${s.satisfied} येथे आहेत. बाकी: ${names(s.missing, "mr")}.`)}
            </p>
            <ul className="mt-2 space-y-1 text-[0.8125rem]">
              {s.present.map((m) => (
                <li key={m.doc_class} className="flex items-center gap-2 text-ink-600">
                  <IconCheck className="h-3.5 w-3.5 shrink-0 text-verified-600" /> {checklistLabel(m.label, lang)}
                </li>
              ))}
              {s.missing.map((m) => (
                <li key={m.doc_class} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-ink-800">
                  <IconAlert className={`h-3.5 w-3.5 shrink-0 ${m.blocking ? "text-caution-600" : "text-ink-400"}`} />
                  {checklistLabel(m.label, lang)}
                  <span className="num text-ink-500">{m.present} / {m.required}</span>
                  <span className={`${m.blocking ? "chip-caution" : "chip-draft"} whitespace-normal`}>
                    {m.blocking ? t("The case cannot move without it", "इसके बिना मामला आगे नहीं बढ़ेगा", "याशिवाय प्रकरण पुढे जाणार नाही")
                                : t("Expected, does not stop the case", "अपेक्षित, पर मामला नहीं रुकता", "अपेक्षित, पण प्रकरण थांबत नाही")}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      <p className="text-[0.75rem] text-ink-500">
        {t("The checklist is this department's configuration, not law. It counts documents; it does not judge them.",
           "जाँच सूची इस विभाग की अपनी व्यवस्था है, कानून नहीं। यह दस्तावेज़ गिनती है; उन्हें परखती नहीं।",
           "तपासणी सूची ही या विभागाची स्वतःची रचना आहे, कायदा नाही. ती दस्तऐवज मोजते; त्यांचे मूल्यमापन करत नाही.")}{" "}
        <a href={at("documents")} className={link}>{t("Documents held", "उपलब्ध दस्तावेज़", "उपलब्ध दस्तऐवज")}</a>
      </p>
    </div>
  );
}

function eventText(e: BriefEvent, t: T, lang: Language, at: At): ReactNode {
  switch (e.kind) {
    case "registered":
      return t("Case registered", "मामला दर्ज हुआ", "प्रकरण नोंदवले");
    case "filed":
      return (
        <>
          {t("Document filed", "दस्तावेज़ दाखिल हुआ", "दस्तऐवज दाखल झाला")}:{" "}
          <Link href={`/documents/${e.document_id}`} className={link}>{e.detail ?? docClassLabel(e, lang)}</Link>
        </>
      );
    case "seized":
      return (
        <>
          {t("Object seized", "वस्तु जब्त हुई", "वस्तू जप्त केली")}:{" "}
          <a href={at("custody")} className={link}>{e.detail ?? t("description protected", "विवरण संरक्षित", "वर्णन संरक्षित")}</a>
        </>
      );
    case "moved":
      return (
        <>
          {t("Seized object", "जब्त वस्तु", "जप्त वस्तू")}:{" "}
          <a href={at("custody")} className={link}>{custodyMoveLabel(e.detail ?? "", lang)}</a>
        </>
      );
    case "stage":
      return e.detail
        ? t(`Stage changed, now: ${stateLabel(e.detail, "en")}`, `चरण बदला, अब: ${stateLabel(e.detail, "hi")}`, `टप्पा बदलला, आता: ${stateLabel(e.detail, "mr")}`)
        : t("Stage changed", "चरण बदला", "टप्पा बदलला");
  }
}

function Heading({ children }: { children: ReactNode }) {
  return <h3 className="text-sm font-semibold text-ink-900">{children}</h3>;
}

function Fact({ label, href, count, children }: { label: string; href: string; count: number; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="flex items-baseline justify-between gap-3 border-b border-paper-300/70 pb-1.5">
        <a href={href} className={`text-sm ${link}`}>{label}</a>
        <span className="num font-display text-lg font-semibold text-ink-900">{count}</span>
      </dt>
      <dd className="mt-1.5 text-[0.8125rem] text-ink-600">{children}</dd>
    </div>
  );
}

function Line({ left, right }: { left: ReactNode; right: ReactNode }) {
  return (
    <span className="flex items-baseline justify-between gap-3 py-0.5">
      <span className="min-w-0 break-words">{left}</span>
      <span className="num text-right font-medium text-ink-800">{right}</span>
    </span>
  );
}

function Capped({ shown, total, t }: { shown: number; total: number; t: T }) {
  if (total <= shown) return null;
  return (
    <p className="mt-2 text-[0.75rem] text-ink-500">
      {t(`Showing ${shown} of ${total}.`, `${total} में से ${shown} दिखाए गए हैं।`, `${total} पैकी ${shown} दाखवले आहेत.`)}
    </p>
  );
}
