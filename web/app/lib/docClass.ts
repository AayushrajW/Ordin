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
import { pick, type Language } from "./i18n";

export type DocClass = "fir" | "statement" | "forensic_report" | "charge_sheet" | "court_order" | "case_diary" | "cdr" | "other";

export const DOC_CLASS_LABEL: Record<DocClass, { en: string; hi: string; mr: string; short: string }> = {
  fir: { en: "First Information Report", hi: "प्राथमिकी (FIR)", mr: "प्रथम खबरी अहवाल (FIR)", short: "FIR" },
  statement: { en: "Statement", hi: "बयान", mr: "जबाब", short: "Statement" },
  forensic_report: { en: "Forensic Report", hi: "फ़ॉरेंसिक रिपोर्ट", mr: "न्यायवैद्यक अहवाल", short: "Forensic" },
  charge_sheet: { en: "Charge Sheet", hi: "आरोप पत्र", mr: "दोषारोपपत्र", short: "Charge sheet" },
  court_order: { en: "Court Order", hi: "न्यायालय का आदेश", mr: "न्यायालयाचा आदेश", short: "Court order" },
  case_diary: { en: "Case Diary", hi: "केस डायरी", mr: "केस डायरी", short: "Case diary" },
  cdr: { en: "Call Detail Records", hi: "कॉल रिकॉर्ड (CDR)", mr: "कॉल नोंदी (CDR)", short: "CDR" },
  other: { en: "Other", hi: "अन्य", mr: "इतर", short: "Other" },
};

export function docClassOf(d: { doc_class?: string | null }): DocClass {
  const k = d.doc_class ?? "other";
  return (k in DOC_CLASS_LABEL ? k : "other") as DocClass;
}

/** The class in the reader's language; both, joined, for a paired reader. `short` shortens the English. */
export function docClassLabel(d: { doc_class?: string | null }, lang: Language = "en", short = false): string {
  const entry = DOC_CLASS_LABEL[docClassOf(d)];
  return pick(short ? { ...entry, en: entry.short } : entry, lang);
}
