/**
 * Register a case in your own station. One form, offered wherever somebody may need it:
 * the case list, the empty case list, and the upload screen with nowhere to upload to.
 *
 * It used to live only inside the case list, which is not drawn when the list is empty -
 * so an officer with no case had no way to make the first one.
 */
import { isRegionalOnly, regional, type Language } from "../lib/i18n";
import { IconCases } from "./icons";

export const OFFENCE_TAGS = [
  { value: "pocso", en: "POCSO", hi: "पॉक्सो", mr: "पॉक्सो", protects: true },
  { value: "sexual_offence", en: "Sexual offence", hi: "यौन अपराध", mr: "लैंगिक गुन्हा", protects: true },
  { value: "juvenile", en: "Juvenile involved", hi: "किशोर संलिप्त", mr: "अल्पवयीन व्यक्तीचा सहभाग", protects: true },
  { value: "informant", en: "Protected informant", hi: "संरक्षित सूचनादाता", mr: "संरक्षित खबरी", protects: true },
  { value: "it_act", en: "IT Act", hi: "आईटी अधिनियम", mr: "आयटी कायदा", protects: false },
] as const;

export default function NewCase({ lang = "en", next = "/" }: { lang?: Language; next?: string }) {
  // English for English and paired readers, as before; the regional language alone otherwise.
  const r = regional(lang);
  const only = isRegionalOnly(lang);
  const t = (en: string, hi: string, mr: string) => (only ? (r === "mr" ? mr : hi) : en);
  return (
    <form method="post" action="/actions/govern" className="space-y-4 text-left">
      <input type="hidden" name="intent" value="create-case" />
      <input type="hidden" name="next" value={next} />
      <div className="flex items-center gap-3">
        <span className="tile-cases h-9 w-9" aria-hidden><IconCases className="h-4 w-4" /></span>
        <p className="font-mono text-[0.68rem] font-medium uppercase tracking-eyebrow text-accent-600">{t("New case", "नया मुक़दमा", "नवीन प्रकरण")}</p>
      </div>
      <label className="block text-[0.8125rem] font-semibold text-ink-700">
        {t("Case reference", "मुक़दमा संदर्भ", "प्रकरण संदर्भ")}
        <input name="reference" required minLength={3} maxLength={64} placeholder="C.R. 145/2026" className="field mt-1 font-mono text-sm" />
      </label>
      <fieldset className="text-[0.8125rem] text-ink-600">
        <legend className="mb-1 text-[0.8125rem] font-semibold text-ink-700">{t("This case involves", "इस मुक़दमे में", "या प्रकरणात समाविष्ट")}</legend>
        <div className="grid grid-cols-2 gap-1.5">
          {OFFENCE_TAGS.map((tag) => (
            <label key={tag.value} className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-paper-300 bg-paper-100 px-2 py-1.5 transition hover:border-ink-200 has-[:checked]:border-ink-300 has-[:checked]:bg-ink-100 has-[:checked]:text-ink-900">
              <input type="checkbox" name="offence_tags" value={tag.value} className="accent-accent-600" />
              {t(tag.en, tag.hi, tag.mr)}
            </label>
          ))}
        </div>
        <p className="mt-1.5 text-[0.75rem] leading-snug text-ink-500">
          {t(
            "Any but IT Act files every document in the case as L3, protected identity.",
            "आईटी अधिनियम को छोड़, प्रत्येक दस्तावेज़ L3 (संरक्षित पहचान) होगा।",
            "आयटी कायदा वगळता यांपैकी कोणतेही निवडल्यास प्रकरणातील प्रत्येक दस्तऐवज L3, संरक्षित ओळख, म्हणून दाखल होतो.",
          )}
        </p>
      </fieldset>
      <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-danger-100 bg-danger-50/50 px-2.5 py-2 text-[0.8125rem] leading-snug text-ink-700">
        <input type="checkbox" name="sealed" className="mt-0.5 accent-accent-600" />
        {t("Sealed - only open to those with sealed-records clearance", "मुहरबंद", "मोहोरबंद - फक्त मोहोरबंद अभिलेखांची मंजुरी असणाऱ्यांनाच उघडता येते")}
      </label>
      <p className="text-[0.75rem] leading-snug text-ink-500">
        {t("Registered in your own station.", "आपके अपने थाने में पंजीबद्ध।", "तुमच्या स्वतःच्या पोलीस ठाण्यात नोंदवले जाते.")}
      </p>
      <button type="submit" className="btn-primary w-full">{t("Register case", "पंजीबद्ध करें", "प्रकरण नोंदवा")}</button>
    </form>
  );
}
