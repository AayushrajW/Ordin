/**
 * Ask about this case (phase E2): five questions, each answered exactly from the case's
 * own records. No model and nothing generated. A typed sentence is matched to one of them
 * by actions/ask, which keeps the sentence out of the address.
 */
import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";

import { STATE_LABEL, placeText } from "../../../components/Custody";
import Shell, { PageHeader } from "../../../components/Shell";
import { IconArrowRight, IconBox, IconChain, IconChecklist, IconDoc, IconSearch, IconUser } from "../../../components/icons";
import { Empty, Notice, stateLabel, when } from "../../../components/ui";
import { currentSubject, get, type CaseAnswer, type CaseRecord } from "../../../lib/api";
import { parseLanguage, pick, regional, regionalText, type Language } from "../../../lib/i18n";

export const dynamic = "force-dynamic";

type T = (en: string, hi: string, mr: string) => string;
const ANSWERED = ["who", "missing", "where", "people"] as const;
type Answered = (typeof ANSWERED)[number];

const ROLE: Record<string, { en: string; hi: string; mr: string }> = {
  accused: { en: "Accused", hi: "आरोपी", mr: "आरोपी" },
  victim: { en: "Victim", hi: "पीड़ित", mr: "पीडित" },
  witness: { en: "Witness", hi: "गवाह", mr: "साक्षीदार" },
  complainant: { en: "Complainant", hi: "शिकायतकर्ता", mr: "तक्रारदार" },
};

const questions = (t: T) => [
  { id: "who", icon: IconUser, text: t("Who is on this case?", "इस मामले पर कौन है?", "या प्रकरणावर कोण आहे?") },
  { id: "missing", icon: IconChecklist, text: t("What is still missing?", "अभी क्या बाकी है?", "अजून काय बाकी आहे?") },
  { id: "where", icon: IconBox, text: t("Where is each seized object?", "हर जब्त वस्तु कहाँ है?", "प्रत्येक जप्त वस्तू कुठे आहे?") },
  { id: "people", icon: IconDoc, text: t("Which documents mention whom?", "किस दस्तावेज़ में किसका उल्लेख है?", "कोणत्या दस्तऐवजात कोणाचा उल्लेख आहे?") },
  { id: "integrity", icon: IconChain, text: t("Has anything been altered?", "क्या कुछ बदला गया है?", "काही बदलले आहे का?") },
];

export default async function AskPage({ params, searchParams }: {
  params: Promise<{ caseId: string }>; searchParams: Promise<{ q?: string }>;
}) {
  const lang: Language = parseLanguage((await cookies()).get("ordin_lang")?.value);
  const { caseId } = await params;
  const { q } = await searchParams;
  const subject = await currentSubject();
  if (!subject) redirect(`/login?next=/cases/${caseId}/ask`);
  const record = await get<CaseRecord>(`/cases/${caseId}`);
  if (!record) notFound();

  const t: T = (en, hi, mr) => pick({ en, hi, mr }, lang);
  const asked = ANSWERED.find((a) => a === q);
  const answer = asked ? await get<CaseAnswer>(`/cases/${caseId}/answers/${asked}`) : null;

  return (
    <Shell subject={subject} returnTo={`/cases/${caseId}/ask`} active="cases">
      <PageHeader
        crumbs={[
          { label: t("Cases", "मामले", "प्रकरणे"), href: "/cases" },
          { label: record.reference, href: `/cases/${caseId}` },
          { label: t("Ask", "पूछें", "विचारा") },
        ]}
        eyebrow={record.reference}
        title={<>Ask about this <span className="em">case</span></>}
        hindi={regionalText({ en: "Ask about this case", hi: "इस मामले के बारे में पूछें", mr: "या प्रकरणाबद्दल विचारा" }, regional(lang) ?? "hi")}
        meta={t(
          "Answers are read from the case's own records. Nothing is generated, and nothing is sent outside Ordin.",
          "उत्तर मामले के अपने अभिलेखों से पढ़े जाते हैं। कुछ भी गढ़ा नहीं जाता, और कुछ भी Ordin से बाहर नहीं भेजा जाता।",
          "उत्तरे प्रकरणाच्या स्वतःच्या नोंदींतून वाचली जातात. काहीही रचले जात नाही, आणि काहीही Ordin बाहेर पाठवले जात नाही.",
        )}
      />
      <div className="mx-auto max-w-[88rem] space-y-6 px-6 py-6 lg:px-10">
        <form method="post" action="/actions/ask" className="surface flex items-center gap-3 py-2 pl-5 pr-2 focus-within:ring-4 focus-within:ring-accent-100">
          <input type="hidden" name="case_id" value={caseId} />
          <IconSearch className="h-5 w-5 shrink-0 text-ink-400" />
          <input
            name="text" required maxLength={300} autoComplete="off"
            placeholder={t("Where is the seized phone kept?", "जब्त फ़ोन कहाँ रखा है?", "जप्त फोन कुठे ठेवला आहे?")}
            aria-label={t("Your question", "आपका प्रश्न", "तुमचा प्रश्न")}
            className="w-full min-w-0 bg-transparent py-2 text-[1.05rem] text-ink-900 outline-none placeholder:text-ink-400"
          />
          <button type="submit" className="btn-primary shrink-0 px-6 py-3">{t("Ask", "पूछें", "विचारा")}</button>
        </form>

        <ul className="flex flex-wrap gap-2" aria-label={t("Questions with an answer", "जिन प्रश्नों का उत्तर है", "उत्तर असलेले प्रश्न")}>
          {questions(t).map(({ id, icon: Icon, text }) => (
            <li key={id}>
              <Link
                href={id === "integrity" ? `/cases/${caseId}/integrity` : `/cases/${caseId}/ask?q=${id}`}
                aria-current={id === asked ? "true" : undefined}
                className={`${id === asked ? "btn-primary" : "btn-quiet"} inline-flex items-center gap-2`}
              >
                <Icon className="h-4 w-4" /> {text}
              </Link>
            </li>
          ))}
        </ul>

        {q === "unknown" && (
          <Notice tone="signal" title={t("Ordin has no answer to that", "Ordin के पास इसका उत्तर नहीं है", "Ordin कडे याचे उत्तर नाही")}>
            {t(
              "It answers only the questions above. It never says whether someone is guilty, how a case will end, or which law applies.",
              "यह केवल ऊपर के प्रश्नों का उत्तर देता है। यह कभी नहीं बताता कि कोई दोषी है, मामला कैसे समाप्त होगा, या कौन सी विधि लागू है।",
              "ते फक्त वरील प्रश्नांची उत्तरे देते. कोणी दोषी आहे का, प्रकरण कसे संपेल, किंवा कोणता कायदा लागू होतो हे ते कधीही सांगत नाही.",
            )}{" "}
            <Link href="/law" className="font-semibold underline underline-offset-2">{t("Read the law itself", "विधि स्वयं पढ़ें", "कायदा स्वतः वाचा")}</Link>
          </Notice>
        )}
        {(q === "failed" || (asked && !answer)) && (
          <Notice tone="danger" title={t("No answer came back", "कोई उत्तर नहीं आया", "उत्तर आले नाही")}>
            {t("This case's records did not open for your post, or the server did not answer.",
               "इस मामले के अभिलेख आपके पद के लिए नहीं खुले, या सर्वर ने उत्तर नहीं दिया।",
               "या प्रकरणाच्या नोंदी तुमच्या पदासाठी उघडल्या नाहीत, किंवा सर्व्हरने उत्तर दिले नाही.")}
          </Notice>
        )}
        {answer && <AnswerBody answer={answer} caseId={caseId} t={t} lang={lang} />}
      </div>
    </Shell>
  );
}

function AnswerBody({ answer, caseId, t, lang }: { answer: CaseAnswer; caseId: string; t: T; lang: Language }) {
  if (answer.withheld === "level") {
    return (
      <Notice tone="caution" title={t("Not counted for your post", "आपके पद के लिए नहीं गिना गया", "तुमच्या पदासाठी मोजलेले नाही")}>
        {t("The count covers every document in the case. Your post may not read every level, so the count would tell you about ones it may not.",
           "गिनती में मामले का हर दस्तावेज़ आता है। आपका पद हर स्तर नहीं पढ़ सकता, इसलिए गिनती उन दस्तावेज़ों के बारे में बता देती।",
           "मोजणीत प्रकरणातील प्रत्येक दस्तऐवज येतो. तुमचे पद प्रत्येक स्तर वाचू शकत नाही, त्यामुळे मोजणी त्या दस्तऐवजांबद्दल सांगून टाकेल.")}
      </Notice>
    );
  }
  if (answer.withheld === "names") {
    return (
      <Notice tone="caution" title={t("Names are not listed for this case", "इस मामले में नाम सूचीबद्ध नहीं हैं", "या प्रकरणात नावे दिलेली नाहीत")}>
        {t("The case may protect someone's identity. Open the document itself, with a written reason if it asks for one.",
           "मामला किसी की पहचान की रक्षा कर सकता है। दस्तावेज़ स्वयं खोलें, और माँगे जाने पर लिखित कारण दें।",
           "प्रकरण कोणाची तरी ओळख जपत असू शकते. दस्तऐवज स्वतः उघडा, आणि मागितल्यास लेखी कारण द्या.")}
      </Notice>
    );
  }
  switch (answer.question as Answered) {
    case "who": return <Who answer={answer} t={t} />;
    case "missing": return <Missing answer={answer} t={t} caseId={caseId} />;
    case "where": return <Where answer={answer} t={t} caseId={caseId} />;
    case "people": return <People answer={answer} t={t} lang={lang} />;
  }
}

function Who({ answer, t }: { answer: CaseAnswer; t: T }) {
  if (answer.officers.length === 0) {
    return <Empty title={t("Nobody is assigned to this case", "इस मामले पर कोई नियुक्त नहीं है", "या प्रकरणावर कोणाचीही नेमणूक नाही")} icon={<IconUser className="h-5 w-5" />} />;
  }
  return (
    <ul className="grid gap-3 md:grid-cols-2">
      {answer.officers.map((o) => (
        <li key={`${o.display_name}-${o.since}`} className="surface px-5 py-4">
          <p className="font-semibold text-ink-900">{o.display_name}</p>
          <p className="text-[0.8125rem] text-ink-500">{o.title} · {t("since", "से", "पासून")} {when(o.since)}</p>
        </li>
      ))}
    </ul>
  );
}

function Missing({ answer, t, caseId }: { answer: CaseAnswer; t: T; caseId: string }) {
  if (answer.stages.length === 0) {
    return <Empty title={t("No checklist applies to the next stage", "अगले चरण के लिए कोई जाँच सूची नहीं है", "पुढील टप्प्यासाठी तपासणी सूची नाही")} icon={<IconChecklist className="h-5 w-5" />} />;
  }
  return (
    <div className="space-y-4">
      {answer.stages.map((s) => {
        const of = s.satisfied + s.missing.length;
        return (
          <section key={s.target_state} className="surface space-y-3 px-5 py-4">
            <h2 className="section-title">{t("Before", "इससे पहले", "यापूर्वी")}: {stateLabel(s.target_state)}</h2>
            {/* The percentage, and what it is a percentage of. */}
            <p className="text-sm text-ink-700">
              {s.percent !== null && <strong className="num">{s.percent}%</strong>}{" "}
              {t(`${s.satisfied} of ${of} things on the checklist are here.`,
                 `जाँच सूची की ${of} में से ${s.satisfied} चीज़ें यहाँ हैं।`,
                 `तपासणी सूचीतील ${of} पैकी ${s.satisfied} गोष्टी येथे आहेत.`)}
            </p>
            <ul className="space-y-1.5">
              {s.missing.map((m) => (
                <li key={m.doc_class} className="flex flex-wrap items-center gap-2 text-sm text-ink-800">
                  <span className={m.blocking ? "chip-caution" : "chip"}>
                    {m.blocking ? t("Needed", "आवश्यक", "आवश्यक") : t("Expected", "अपेक्षित", "अपेक्षित")}
                  </span>
                  {m.label} · {m.present} / {m.required}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      <p className="text-[0.8125rem] text-ink-500">
        {t("The checklist is this department's configuration, not law. It counts documents; it does not judge them.",
           "जाँच सूची इस विभाग की व्यवस्था है, विधि नहीं। यह दस्तावेज़ गिनती है; उनका आकलन नहीं करती।",
           "तपासणी सूची ही या विभागाची रचना आहे, कायदा नाही. ती दस्तऐवज मोजते; त्यांचे मूल्यमापन करत नाही.")}{" "}
        <Link href={`/cases/${caseId}#documents`} className="font-semibold underline underline-offset-2">{t("Documents held", "उपलब्ध दस्तावेज़", "उपलब्ध दस्तऐवज")}</Link>
      </p>
    </div>
  );
}

function Where({ answer, t, caseId }: { answer: CaseAnswer; t: T; caseId: string }) {
  if (answer.items.length === 0) {
    return <Empty title={t("Nothing seized in this case is recorded", "इस मामले में कोई जब्त वस्तु दर्ज नहीं है", "या प्रकरणात कोणतीही जप्त वस्तू नोंदलेली नाही")} icon={<IconBox className="h-5 w-5" />} />;
  }
  return (
    <ul className="space-y-2">
      {answer.items.map((i) => (
        <li key={i.item_id}>
          <Link href={`/cases/${caseId}#custody`} className="surface flex flex-wrap items-center justify-between gap-3 px-5 py-4 transition hover:shadow-lift">
            <span className="min-w-0">
              <span className="block font-semibold text-ink-900">{i.description}</span>
              <span className="block text-[0.8125rem] text-ink-500">
                {i.place ? placeText(i.place) : i.last_party ?? ""}{(i.place || i.last_party) && i.register_no ? " · " : ""}
                {i.register_no && `${t("register", "पंजी", "नोंद")} ${i.register_no}`}
              </span>
            </span>
            <span className={STATE_LABEL[i.state].tone}>{STATE_LABEL[i.state].en}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function People({ answer, t, lang }: { answer: CaseAnswer; t: T; lang: Language }) {
  const left = [
    answer.unread && t(`${answer.unread} not read yet`, `${answer.unread} अभी पढ़े नहीं गए`, `${answer.unread} अद्याप वाचलेले नाहीत`),
    answer.not_opened && t(`${answer.not_opened} protected and not opened by you`, `${answer.not_opened} संरक्षित, आपने नहीं खोले`, `${answer.not_opened} संरक्षित, तुम्ही उघडलेले नाहीत`),
    answer.not_reached && t(`${answer.not_reached} beyond this answer's limit`, `${answer.not_reached} इस उत्तर की सीमा से बाहर`, `${answer.not_reached} या उत्तराच्या मर्यादेबाहेर`),
  ].filter(Boolean);
  return (
    <div className="space-y-4">
      {answer.people.length === 0 && (
        <Empty title={t("No people are recorded on this case", "इस मामले में कोई व्यक्ति दर्ज नहीं है", "या प्रकरणात कोणतीही व्यक्ती नोंदलेली नाही")} icon={<IconUser className="h-5 w-5" />} />
      )}
      {answer.people.map((p) => (
        <section key={`${p.role}-${p.display_name}`} className="surface space-y-2 px-5 py-4">
          <h2 className="section-title flex flex-wrap items-center gap-2">
            {p.display_name} <span className="chip">{ROLE[p.role] ? pick(ROLE[p.role], lang) : p.role}</span>
          </h2>
          {p.documents.length === 0 ? (
            <p className="text-sm text-ink-500">{t("Not named in any document that was searched.", "खोजे गए किसी दस्तावेज़ में नाम नहीं है।", "शोधलेल्या कोणत्याही दस्तऐवजात नाव नाही.")}</p>
          ) : (
            <ul className="space-y-1">
              {p.documents.map((d) => (
                <li key={d.document_id}>
                  <Link href={`/documents/${d.document_id}`} className="group inline-flex items-center gap-2 text-sm font-medium text-accent-700 hover:underline">
                    {d.title} <span className="num text-ink-500">×{d.times}</span>
                    <IconArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
      <p className="text-[0.8125rem] text-ink-500">
        {t(`${answer.searched} documents searched.`, `${answer.searched} दस्तावेज़ खोजे गए।`, `${answer.searched} दस्तऐवज शोधले.`)}
        {left.length > 0 && ` ${t("Not searched", "नहीं खोजे गए", "शोधलेले नाहीत")}: ${left.join(", ")}.`}{" "}
        {t("A surname on its own counts as a mention, so two people who share one can both be listed. Check the page.",
           "अकेला उपनाम भी उल्लेख गिना जाता है, इसलिए एक ही उपनाम वाले दो लोग सूची में आ सकते हैं। पृष्ठ देखें।",
           "केवळ आडनावही उल्लेख म्हणून मोजले जाते, त्यामुळे समान आडनावाच्या दोन व्यक्ती यादीत येऊ शकतात. पान तपासा.")}
      </p>
    </div>
  );
}
