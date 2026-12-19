/**
 * Dates and times as a person reads them, in their language, on an Indian clock.
 *
 * The API stores UTC; a station's wall clock is India Standard Time, which has no
 * summer time, so the shift is a constant. Month names are written here rather than asked
 * of `Intl`: Node and the browser ship different Hindi and Marathi data, and a page that
 * says one thing on the server and another in the browser fails to hydrate. Digits are
 * always Latin, because that is how registers, seals and case numbers are written.
 *
 * A paired reader (English + हिंदी) gets the date once, in English: the same figures twice
 * help nobody. Inside a translated sentence pass "en", "hi" or "mr" to match the sentence.
 */
import { isRegionalOnly, regional, type Language } from "./i18n";

const IST_MS = 5.5 * 3600_000;

const MONTHS = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  hi: ["जनवरी", "फ़रवरी", "मार्च", "अप्रैल", "मई", "जून", "जुलाई", "अगस्त", "सितंबर", "अक्टूबर", "नवंबर", "दिसंबर"],
  mr: ["जानेवारी", "फेब्रुवारी", "मार्च", "एप्रिल", "मे", "जून", "जुलै", "ऑगस्ट", "सप्टेंबर", "ऑक्टोबर", "नोव्हेंबर", "डिसेंबर"],
} as const;

const one = (lang: Language): "en" | "hi" | "mr" => (isRegionalOnly(lang) ? regional(lang) ?? "en" : "en");
const two = (n: number) => String(n).padStart(2, "0");

/**
 * `short` 19 Dec, 14:30 IST · `full` 19 Dec 2026, 14:30 IST · `date` 19 Dec 2026 ·
 * `time` 14:30:05 IST. A plain `2026-12-19` from the API is a day, and reads as that day.
 */
export function formatDate(
  iso: string | null | undefined, lang: Language = "en", form: "short" | "full" | "date" | "time" = "full",
): string {
  const at = iso ? new Date(iso).getTime() : NaN;
  if (Number.isNaN(at)) return "";
  const d = new Date(at + IST_MS);
  const day = `${two(d.getUTCDate())} ${MONTHS[one(lang)][d.getUTCMonth()]}`;
  const clock = `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
  if (form === "date") return `${day} ${d.getUTCFullYear()}`;
  if (form === "time") return `${clock}:${two(d.getUTCSeconds())} IST`;
  return `${day}${form === "full" ? ` ${d.getUTCFullYear()}` : ""}, ${clock} IST`;
}

/** Day, month and time, the everyday form: "19 Dec, 14:30 IST". */
export function when(iso: string | null | undefined, lang: Language = "en"): string {
  return formatDate(iso, lang, "short");
}

type Span = { unit: "moment" | "min" | "hour" | "day"; n: number };

function span(ms: number): Span {
  const mins = Math.round(Math.abs(ms) / 60000);
  if (mins < 1) return { unit: "moment", n: 0 };
  if (mins < 60) return { unit: "min", n: mins };
  if (mins < 60 * 48) return { unit: "hour", n: Math.round(mins / 60) };
  return { unit: "day", n: Math.round(mins / 1440) };
}

/** How long, with no "ago": for "waiting 3 days". */
export function elapsed(iso: string | null | undefined, lang: Language = "en", now = Date.now()): string {
  const at = iso ? new Date(iso).getTime() : NaN;
  if (Number.isNaN(at)) return "";
  const { unit, n } = span(at - now);
  return {
    en: { moment: "moments", min: `${n} min`, hour: `${n} h`, day: `${n} days` },
    hi: { moment: "कुछ क्षण", min: `${n} मिनट`, hour: `${n} ${n === 1 ? "घंटा" : "घंटे"}`, day: `${n} दिन` },
    mr: { moment: "काही क्षण", min: `${n} ${n === 1 ? "मिनिट" : "मिनिटे"}`, hour: `${n} तास`, day: `${n} दिवस` },
  }[one(lang)][unit];
}

/** "5 min ago", "in 3 days". Hindi and Marathi inflect the unit, so each is written out. */
export function relative(iso: string | null | undefined, lang: Language = "en", now = Date.now()): string {
  const at = iso ? new Date(iso).getTime() : NaN;
  if (Number.isNaN(at)) return "";
  const { unit, n } = span(at - now);
  const future = at > now;
  const l = one(lang);
  if (l === "hi") {
    const stem = { moment: "कुछ ही क्षणों", min: `${n} मिनट`, hour: `${n} घंटे`, day: `${n} दिन` }[unit];
    return future ? `${stem} में` : unit === "moment" ? "अभी-अभी" : `${stem} पहले`;
  }
  if (l === "mr") {
    const stem = {
      moment: "काही क्षणां", min: `${n} ${n === 1 ? "मिनिटा" : "मिनिटां"}`,
      hour: `${n} ${n === 1 ? "तासा" : "तासां"}`, day: `${n} दिवसां`,
    }[unit];
    return future ? `${stem}त` : unit === "moment" ? "आत्ताच" : `${stem}पूर्वी`;
  }
  return future ? `in ${elapsed(iso, "en", now)}` : `${elapsed(iso, "en", now)} ago`;
}
