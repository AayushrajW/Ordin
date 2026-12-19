import { IconAlert } from "../components/icons";
import type { LawAct } from "../lib/api";
import { pick, type Language } from "../lib/i18n";

const OUT = { rel: "noreferrer noopener", target: "_blank", className: "font-semibold underline underline-offset-2" };

function day(iso: string, lang: Language): string {
  const locale = { en: "en-IN", hi: "hi-IN-u-nu-latn", mr: "mr-IN-u-nu-latn" }[lang as "en" | "hi" | "mr"] ?? "en-IN";
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** Which text this is. On every page that shows the law, because a reader would otherwise
 *  take it for the law as it stands today: some Acts here are as enacted, the rest are as
 *  India Code had them on the day they were fetched (ADR 0057). */
export default function WhichText({ act, lang }: { act?: LawAct; lang: Language }) {
  const t = (en: string, hi: string, mr: string) => pick({ en, hi, mr }, lang, " ");
  const on = act ? day(act.text_as_of, lang) : "";
  const links = act ? [
    { to: act.source_url, name: act.includes_amendments
      ? t("India Code page", "इंडिया कोड पृष्ठ", "इंडिया कोड पृष्ठ")
      : t("Gazette of India copy", "भारत के राजपत्र की प्रति", "भारताच्या राजपत्राची प्रत") },
    { to: act.pdf_url, name: t("Official PDF", "आधिकारिक PDF", "अधिकृत PDF") },
    { to: act.hindi_url, name: t("Official Hindi text (PDF)", "आधिकारिक हिंदी पाठ (PDF)", "अधिकृत हिंदी मजकूर (PDF)") },
    { to: act.marathi_url, name: t("Official Marathi text (PDF)", "आधिकारिक मराठी पाठ (PDF)", "अधिकृत मराठी मजकूर (PDF)") },
  ].filter((l) => l.to) : [];
  return (
    <div role="note" className="flex items-start gap-3 rounded-2xl border border-caution-200 bg-caution-50 px-4 py-3 text-[0.875rem] leading-relaxed text-caution-900">
      <IconAlert className="mt-0.5 h-4 w-4 shrink-0" />
      <p>
        {!act
          ? t(
            "Official text, kept in Ordin. Each law says where its text came from and on what date. A newer amendment may be missing, so check the current law before relying on it. This is for reference, not legal advice.",
            "आधिकारिक पाठ, Ordin में रखा हुआ। हर विधि बताती है कि उसका पाठ कहाँ से और किस तिथि को लिया गया। कोई नया संशोधन इसमें न हो सकता है, इसलिए इस पर निर्भर होने से पहले वर्तमान विधि देखें। यह संदर्भ के लिए है, विधिक सलाह नहीं।",
            "अधिकृत मजकूर, Ordin मध्ये ठेवलेला. प्रत्येक कायदा त्याचा मजकूर कुठून व कोणत्या तारखेला घेतला हे सांगतो. एखादी नवी दुरुस्ती यात नसू शकते, म्हणून यावर अवलंबून राहण्यापूर्वी सध्याचा कायदा पाहा. हे संदर्भासाठी आहे, कायदेशीर सल्ला नाही.",
          )
          : act.includes_amendments
            ? t(
              `The text India Code, the Government's own law site, showed on ${on}, with the amendments it had made by then. A newer amendment may be missing, so check the current law before relying on it. This is for reference, not legal advice.`,
              `सरकार की अपनी विधि साइट इंडिया कोड पर ${on} को दिखाया गया पाठ, तब तक वहाँ जोड़े गए संशोधनों सहित। कोई नया संशोधन इसमें न हो सकता है, इसलिए इस पर निर्भर होने से पहले वर्तमान विधि देखें। यह संदर्भ के लिए है, विधिक सलाह नहीं।`,
              `सरकारच्या स्वतःच्या कायदा संकेतस्थळावर, इंडिया कोडवर, ${on} रोजी दिसलेला मजकूर, तोपर्यंत तेथे केलेल्या दुरुस्त्यांसह. एखादी नवी दुरुस्ती यात नसू शकते, म्हणून यावर अवलंबून राहण्यापूर्वी सध्याचा कायदा पाहा. हे संदर्भासाठी आहे, कायदेशीर सल्ला नाही.`,
            )
            : t(
              `The text as enacted on ${on}. Later amendments are not included, so check the current law before relying on it. This is for reference, not legal advice.`,
              `${on} को अधिनियमित पाठ। बाद के संशोधन इसमें शामिल नहीं हैं, इसलिए इस पर निर्भर होने से पहले वर्तमान विधि देखें। यह संदर्भ के लिए है, विधिक सलाह नहीं।`,
              `${on} रोजी अधिनियमित झालेला मजकूर. नंतरच्या दुरुस्त्या यात समाविष्ट नाहीत, म्हणून यावर अवलंबून राहण्यापूर्वी सध्याचा कायदा पाहा. हे संदर्भासाठी आहे, कायदेशीर सल्ला नाही.`,
            )}
        {links.map((l, i) => <span key={l.to}>{i ? " · " : " "}<a href={l.to!} {...OUT}>{l.name}</a></span>)}
      </p>
    </div>
  );
}

/** On a section whose two official copies do not agree. Ordin does not choose between them. */
export function TwoTexts({ act, lang }: { act: LawAct; lang: Language }) {
  const t = (en: string, hi: string, mr: string) => pick({ en, hi, mr }, lang, " ");
  return (
    <div role="alert" className="flex items-start gap-3 rounded-2xl border border-danger-100 bg-danger-50 px-4 py-3 text-[0.875rem] leading-relaxed text-danger-800">
      <IconAlert className="mt-0.5 h-4 w-4 shrink-0" />
      <p>
        {t(
          "India Code's web page and its own PDF do not match word for word on this section. It may be a spelling, or it may be a penalty. The web page's words are shown here; read the PDF as well before relying on them.",
          "इस धारा पर इंडिया कोड का वेब पृष्ठ और उसकी अपनी PDF शब्दशः मेल नहीं खाते। यह वर्तनी का अंतर हो सकता है, या दंड का। यहाँ वेब पृष्ठ के शब्द दिखाए गए हैं; इन पर निर्भर होने से पहले PDF भी पढ़ें।",
          "या कलमावर इंडिया कोडचे वेब पृष्ठ आणि त्याचीच PDF शब्दशः जुळत नाहीत. हा फरक शुद्धलेखनाचा असू शकतो, किंवा शिक्षेचा. येथे वेब पृष्ठाचे शब्द दाखवले आहेत; त्यावर अवलंबून राहण्यापूर्वी PDF देखील वाचा.",
        )}{" "}
        {act.pdf_url && <a href={act.pdf_url} {...OUT}>{t("Open the official PDF", "आधिकारिक PDF खोलें", "अधिकृत PDF उघडा")}</a>}
      </p>
    </div>
  );
}

/** On a section its own source heads "Omitted" or "Deleted". Some still print the old words
 *  (66A of the IT Act, struck down in 2015), so the notes that say why come before them. */
export function NoLongerThere({ notes, lang }: { notes: string[]; lang: Language }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-2xl border border-danger-500 bg-danger-50 px-4 py-3 text-[0.9375rem] leading-relaxed text-danger-800">
      <IconAlert className="mt-0.5 h-4 w-4 shrink-0" />
      <div>
        <p className="font-semibold">
          {pick({
            en: "India Code lists this section as omitted or deleted. Any words below are kept only as a record.",
            hi: "इंडिया कोड इस धारा को हटाई गई बताता है। नीचे के शब्द केवल अभिलेख के लिए रखे गए हैं।",
            mr: "इंडिया कोड हे कलम वगळलेले म्हणून दाखवतो. खालील शब्द केवळ नोंद म्हणून ठेवले आहेत.",
          }, lang, " ")}
        </p>
        {notes.map((n, i) => <p key={i} lang="en" className="mt-1 text-[0.875rem]">{n}</p>)}
      </div>
    </div>
  );
}
