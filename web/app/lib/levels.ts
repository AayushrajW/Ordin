/** L0-L3, on the document and never on the person (policies/classification). */
export const LEVELS = [
  { en: "L0 Open", hi: "L0 खुला", hint: "FIR copy of a non-sensitive case" },
  { en: "L1 Restricted", hi: "L1 सीमित", hint: "Routine case documents" },
  { en: "L2 Confidential", hi: "L2 गोपनीय", hint: "Case diary, statements, call records" },
  { en: "L3 Protected identity", hi: "L3 संरक्षित पहचान", hint: "Victims, juveniles, informants" },
] as const;
