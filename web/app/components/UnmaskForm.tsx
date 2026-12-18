/**
 * The written reason a protected identity costs. Works without scripting.
 *
 * The API decides who may and refuses everybody else (`identity.unmask`); this is drawn
 * only for a post it would accept.
 */
import { isRegionalOnly, regional, regionalText, type Language } from "../lib/i18n";

export default function UnmaskForm({ documentId, caseId, next, what, lang = "en" }: {
  /** One document, or - when absent - the diary of `caseId`. */
  documentId?: string;
  caseId?: string;
  next: string;
  what: string;
  lang?: Language;
}) {
  // A regional-only reader sees the regional line; everyone else (paired readers too) English.
  const r = regional(lang);
  const t = (en: string, hi: string, mr: string) => (r && isRegionalOnly(lang) ? regionalText({ en, hi, mr }, r) : en);
  return (
    <form method="post" action="/actions/govern" className="space-y-3 rounded-2xl border border-rose-100 bg-gradient-to-b from-rose-50/60 to-white p-4 text-left">
      <input type="hidden" name="intent" value="unmask" />
      {documentId && <input type="hidden" name="document_id" value={documentId} />}
      {caseId && <input type="hidden" name="case_id" value={caseId} />}
      <input type="hidden" name="next" value={next} />
      <label className="block text-[0.8125rem] font-semibold text-ink-700">
        {t(`Why do you need to open ${what}?`, "इसे खोलने का कारण", "हे उघडण्याचे कारण")}
        <textarea
          name="reason" required minLength={20} maxLength={1000} rows={3}
          placeholder={t("At least 20 characters. Do not name the protected person here.", "कम से कम 20 अक्षर। यहाँ संरक्षित व्यक्ति का नाम न लिखें।", "किमान 20 अक्षरे. येथे संरक्षित व्यक्तीचे नाव लिहू नका.")}
          className="field mt-1 text-sm"
        />
      </label>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="block text-[0.8125rem] font-semibold text-ink-700">
          {t("Open for", "अवधि", "कालावधी")}
          <select name="minutes" defaultValue="60" className="field mt-1 text-sm">
            <option value="15">{t("15 minutes", "15 मिनट", "15 मिनिटे")}</option>
            <option value="60">{t("1 hour", "1 घंटा", "1 तास")}</option>
            <option value="240">{t("4 hours", "4 घंटे", "4 तास")}</option>
            <option value="480">{t("8 hours", "8 घंटे", "8 तास")}</option>
          </select>
        </label>
        <button type="submit" className="btn-primary">{t("Open with this reason", "कारण सहित खोलें", "या कारणासह उघडा")}</button>
      </div>
      <p className="border-t border-rose-100 pt-3 text-[0.75rem] leading-relaxed text-ink-500">
        {t(
          "Your name, the time and this reason are kept for good, and your supervising officer is told now (the administrator, where nobody holds that post).",
          "आपका नाम, समय और कारण स्थायी रूप से दर्ज होंगे, और आपके पर्यवेक्षक को तुरंत सूचना जाएगी।",
          "तुमचे नाव, वेळ आणि हे कारण कायमस्वरूपी नोंदवले जाते, आणि तुमच्या पर्यवेक्षक अधिकाऱ्याला आत्ताच कळवले जाते (हे पद कोणाकडे नसेल तेथे प्रशासकाला).",
        )}
      </p>
    </form>
  );
}
