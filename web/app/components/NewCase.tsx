/**
 * Register a case in your own station. One form, offered wherever somebody may need it:
 * the case list, the empty case list, and the upload screen with nowhere to upload to.
 *
 * It used to live only inside the case list, which is not drawn when the list is empty -
 * so an officer with no case had no way to make the first one.
 */
import type { Language } from "../lib/i18n";
import { IconCases } from "./icons";

export const OFFENCE_TAGS = [
  { value: "pocso", en: "POCSO", hi: "पॉक्सो", protects: true },
  { value: "sexual_offence", en: "Sexual offence", hi: "यौन अपराध", protects: true },
  { value: "juvenile", en: "Juvenile involved", hi: "किशोर संलिप्त", protects: true },
  { value: "informant", en: "Protected informant", hi: "संरक्षित सूचनादाता", protects: true },
  { value: "it_act", en: "IT Act", hi: "आईटी अधिनियम", protects: false },
] as const;

export default function NewCase({ lang = "en", next = "/" }: { lang?: Language; next?: string }) {
  const t = (en: string, hi: string) => (lang === "hi" ? hi : en);
  return (
    <form method="post" action="/actions/govern" className="space-y-4 text-left">
      <input type="hidden" name="intent" value="create-case" />
      <input type="hidden" name="next" value={next} />
      <div className="flex items-center gap-3">
        <span className="tile-cases h-9 w-9" aria-hidden><IconCases className="h-4 w-4" /></span>
        <p className="font-mono text-[0.68rem] font-medium uppercase tracking-eyebrow text-accent-600">{t("New case", "नया मुक़दमा")}</p>
      </div>
      <label className="block text-[0.8125rem] font-semibold text-ink-700">
        {t("Case reference", "मुक़दमा संदर्भ")}
        <input name="reference" required minLength={3} maxLength={64} placeholder="C.R. 145/2026" className="field mt-1 font-mono text-sm" />
      </label>
      <fieldset className="text-[0.8125rem] text-ink-600">
        <legend className="mb-1 text-[0.8125rem] font-semibold text-ink-700">{t("This case involves", "इस मुक़दमे में")}</legend>
        <div className="grid grid-cols-2 gap-1.5">
          {OFFENCE_TAGS.map((tag) => (
            <label key={tag.value} className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-paper-300 bg-paper-100 px-2 py-1.5 transition hover:border-ink-200 has-[:checked]:border-ink-300 has-[:checked]:bg-ink-100 has-[:checked]:text-ink-900">
              <input type="checkbox" name="offence_tags" value={tag.value} className="accent-accent-600" />
              {lang === "hi" ? tag.hi : tag.en}
            </label>
          ))}
        </div>
        <p className="mt-1.5 text-[0.75rem] leading-snug text-ink-500">
          {t(
            "Any but IT Act files every document in the case as L3, protected identity.",
            "आईटी अधिनियम को छोड़, प्रत्येक दस्तावेज़ L3 (संरक्षित पहचान) होगा।",
          )}
        </p>
      </fieldset>
      <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-danger-100 bg-danger-50/50 px-2.5 py-2 text-[0.8125rem] leading-snug text-ink-700">
        <input type="checkbox" name="sealed" className="mt-0.5 accent-accent-600" />
        {t("Sealed - only open to those with sealed-records clearance", "मुहरबंद")}
      </label>
      <p className="text-[0.75rem] leading-snug text-ink-500">
        {t("Registered in your own station.", "आपके अपने थाने में पंजीबद्ध।")}
      </p>
      <button type="submit" className="btn-primary w-full">{t("Register case", "पंजीबद्ध करें")}</button>
    </form>
  );
}
