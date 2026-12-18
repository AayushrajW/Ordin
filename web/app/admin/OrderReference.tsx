/**
 * The office order behind an administrative act (ADR 0049).
 *
 * Placing, ranking, designating, granting, revoking and disposing each happen under an
 * order somebody signed ("CP/Estt/1234/2026"). This build does not know any
 * department's numbering scheme, so it asks only that one is given; the API checks the
 * same 3-80 characters after trimming and refuses with `order_reference_required`. The
 * field is a convenience, not the check.
 */
import { pick, regional, regionalText, type Language } from "../lib/i18n";

export const ORDER_REFERENCE_LABEL = {
  en: "Office order reference",
  hi: "कार्यालय आदेश संख्या",
  mr: "कार्यालयीन आदेश क्रमांक",
};

const OPTIONAL = { en: "optional", hi: "वैकल्पिक", mr: "पर्यायी" };
// The example is a reference, not prose: the same characters in every language.
const EXAMPLE = { en: "e.g. CP/Estt/1234/2026", hi: "उदा. CP/Estt/1234/2026", mr: "उदा. CP/Estt/1234/2026" };

/**
 * One short label for a compact field's placeholder. The joined bilingual label of a
 * paired language does not fit a narrow input, so the paired reader gets the regional
 * label alone (the full one stays the accessible name).
 */
function shortLabel(lang: Language): string {
  const r = regional(lang);
  return r ? regionalText(ORDER_REFERENCE_LABEL, r) : ORDER_REFERENCE_LABEL.en;
}

export default function OrderReference({
  lang, required = true, compact = false, hint, className = "",
}: { lang: Language; required?: boolean; compact?: boolean; hint?: string; className?: string }) {
  const label = pick(ORDER_REFERENCE_LABEL, lang);
  const input = (
    <input
      type="text"
      name="order_reference"
      required={required}
      minLength={3}
      maxLength={80}
      autoComplete="off"
      spellCheck={false}
      placeholder={compact ? shortLabel(lang) : pick(EXAMPLE, lang, " / ")}
      aria-label={compact ? label : undefined}
      className={`field font-mono ${compact ? "w-44 py-1.5 text-[0.8125rem]" : "w-full"}`}
    />
  );
  if (compact) return <span className={className}>{input}</span>;
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-[0.75rem] font-semibold text-ink-600">
        {label}{required ? "" : ` (${pick(OPTIONAL, lang, " / ")})`}
      </span>
      {input}
      {hint && <span className="mt-1 block text-[0.72rem] leading-snug text-ink-500">{hint}</span>}
    </label>
  );
}
