/** L0-L3, on the document and never on the person (policies/classification). */
import { pick, type Language } from "./i18n";

export const LEVELS = [
  {
    en: "L0 Open", hi: "L0 खुला", mr: "L0 खुले",
    about: { en: "FIR copy of a non-sensitive case", hi: "गैर-संवेदनशील मामले की FIR की प्रति", mr: "संवेदनशील नसलेल्या प्रकरणातील FIR ची प्रत" },
  },
  {
    en: "L1 Restricted", hi: "L1 सीमित", mr: "L1 मर्यादित",
    about: { en: "Routine case documents", hi: "मामले के सामान्य दस्तावेज़", mr: "प्रकरणातील नेहमीचे दस्तऐवज" },
  },
  {
    en: "L2 Confidential", hi: "L2 गोपनीय", mr: "L2 गोपनीय",
    about: { en: "Case diary, statements, call records", hi: "केस डायरी, बयान, कॉल रिकॉर्ड", mr: "केस डायरी, जबाब, कॉल नोंदी" },
  },
  {
    en: "L3 Protected identity", hi: "L3 संरक्षित पहचान", mr: "L3 संरक्षित ओळख",
    about: { en: "Victims, juveniles, informants", hi: "पीड़ित, नाबालिग, मुखबिर", mr: "पीडित, अल्पवयीन, खबरी" },
  },
] as const;

/** "L2 Confidential". A level outside 0-3 reads as its own number. */
export function levelLabel(level: number, lang: Language = "en"): string {
  return LEVELS[level] ? pick(LEVELS[level], lang) : `L${level}`;
}

/** What is kept at that level. */
export function levelHint(level: number, lang: Language = "en"): string {
  return LEVELS[level] ? pick(LEVELS[level].about, lang) : "";
}
