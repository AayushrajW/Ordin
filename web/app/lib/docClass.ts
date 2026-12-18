/**
 * The document classes `document.doc_class` may hold (the DB constraint and
 * DOC_CLASSES), and their display names.
 *
 * **Every screen reads the stored class through this module, never the filename.** The
 * case page used to guess a type from words in the title, so `complaint-0001.pdf`,
 * stored as `other`, was labelled "FIR" beside a checklist reporting that no FIR was
 * present - two answers on one screen, and the guessed one was wrong.
 *
 * Names only - no section numbers, which nobody on this build has a citation for.
 */
import { isRegionalOnly, regional, regionalText, type Language } from "./i18n";

export type DocClass = "fir" | "statement" | "forensic_report" | "charge_sheet" | "court_order" | "case_diary" | "cdr" | "other";

export const DOC_CLASS_LABEL: Record<DocClass, { en: string; hi: string; mr: string; short: string }> = {
  fir: { en: "First Information Report", hi: "प्राथमिकी (प्र.सू.रि.)", mr: "प्रथम खबरी अहवाल (प्र.ख.अ.)", short: "FIR" },
  statement: { en: "Statement", hi: "बयान", mr: "जबाब", short: "Statement" },
  forensic_report: { en: "Forensic Report", hi: "विधि विज्ञान आख्या", mr: "न्यायसहायक वैज्ञानिक अहवाल", short: "Forensic" },
  charge_sheet: { en: "Charge Sheet", hi: "आरोप पत्र", mr: "दोषारोपपत्र", short: "Charge sheet" },
  court_order: { en: "Court Order", hi: "न्यायालय आदेश", mr: "न्यायालयाचा आदेश", short: "Court order" },
  case_diary: { en: "Case Diary", hi: "केस डायरी", mr: "केस डायरी", short: "Case diary" },
  cdr: { en: "Call Detail Records", hi: "कॉल विवरण", mr: "कॉल तपशील नोंदी", short: "CDR" },
  other: { en: "Other", hi: "अन्य", mr: "इतर", short: "Other" },
};

export function docClassOf(d: { doc_class?: string | null }): DocClass {
  const k = d.doc_class ?? "other";
  return (k in DOC_CLASS_LABEL ? k : "other") as DocClass;
}

/** The regional name alone for a regional-only reader; otherwise English (paired readers too). */
export function docClassLabel(d: { doc_class?: string | null }, lang: Language = "en", short = false): string {
  const entry = DOC_CLASS_LABEL[docClassOf(d)];
  const r = regional(lang);
  if (r && isRegionalOnly(lang)) return regionalText(entry, r);
  return short ? entry.short : entry.en;
}
