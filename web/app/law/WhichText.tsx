import { IconAlert } from "../components/icons";
import type { LawAct } from "../lib/api";
import { pick, type Language } from "../lib/i18n";

/** Which text this is. On every page that shows the law, because the text is the one enacted
 *  and a reader would otherwise take it for the law as it stands today. */
export default function WhichText({ act, lang }: { act?: LawAct; lang: Language }) {
  return (
    <div role="note" className="flex items-start gap-3 rounded-2xl border border-caution-200 bg-caution-50 px-4 py-3 text-[0.875rem] leading-relaxed text-caution-900">
      <IconAlert className="mt-0.5 h-4 w-4 shrink-0" />
      <p>
        {pick({
          en: "The text as enacted on 25 December 2023. Later amendments are not included, so check the current law before relying on it. This is for reference, not legal advice.",
          hi: "25 दिसंबर 2023 को अधिनियमित पाठ। बाद के संशोधन इसमें शामिल नहीं हैं, इसलिए इस पर निर्भर होने से पहले वर्तमान विधि देखें। यह संदर्भ के लिए है, विधिक सलाह नहीं।",
          mr: "25 डिसेंबर 2023 रोजी अधिनियमित झालेला मजकूर. नंतरच्या दुरुस्त्या यात समाविष्ट नाहीत, म्हणून यावर अवलंबून राहण्यापूर्वी सध्याचा कायदा पाहा. हे संदर्भासाठी आहे, कायदेशीर सल्ला नाही.",
        }, lang, " ")}
        {act && (
          <>
            {" "}
            <a href={act.source_url} rel="noreferrer noopener" target="_blank" className="font-semibold underline underline-offset-2">
              {pick({ en: "Gazette of India copy", hi: "भारत के राजपत्र की प्रति", mr: "भारताच्या राजपत्राची प्रत" }, lang)}
            </a>
            {" · "}
            <a href={act.hindi_url} rel="noreferrer noopener" target="_blank" className="font-semibold underline underline-offset-2">
              {pick({ en: "Official Hindi text (large PDF)", hi: "आधिकारिक हिंदी पाठ (बड़ी PDF)", mr: "अधिकृत हिंदी मजकूर (मोठी PDF)" }, lang)}
            </a>
          </>
        )}
      </p>
    </div>
  );
}
