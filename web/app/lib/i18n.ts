/**
 * The interface in English, Hindi and Marathi (पुलिस एवं विवेचना शब्दावली · पोलीस व तपास शब्दावली).
 *
 * Five choices, each person's own (ADR 0045): English, हिंदी, मराठी, and English with
 * either beneath it. Pages never compare `lang` by hand - they call the helpers below,
 * so a language is added here once rather than at every page (tests/test_i18n_marathi.py).
 *
 * The Marathi wording is a translation in plain police usage, not an official
 * glossary; docs/I18N-REVIEW.md lists it for review by a Marathi-speaking officer.
 *
 * **This file used to claim it was "grounded in" three statutes, police regulations
 * and CCTNS standards, and it was not.** It carried section numbers that were
 * guessed, and one of them disagreed with itself. So the citations are gone and the
 * document names stay: CLAUDE.md is explicit that a statutory reference must cite a
 * source and must never be guessed.
 */

export type Language = "en" | "hi" | "mr" | "en-hi" | "en-mr";
export type Regional = "hi" | "mr";

/** The five choices, in the order Settings shows them. */
export const LANGUAGES: readonly { value: Language; label: string }[] = [
  { value: "en", label: "English" },
  { value: "hi", label: "हिंदी" },
  { value: "mr", label: "मराठी" },
  { value: "en-hi", label: "English + हिंदी" },
  { value: "en-mr", label: "English + मराठी" },
];

export function isLanguage(value: unknown): value is Language {
  return LANGUAGES.some((l) => l.value === value);
}

/** The stored cookie, read safely. `bilingual` predates Marathi and meant English + Hindi. */
export function parseLanguage(value: string | undefined | null): Language {
  if (value === "bilingual") return "en-hi";
  return isLanguage(value) ? value : "en";
}

/** The Indian language in play, if any. */
export function regional(lang: Language): Regional | null {
  if (lang === "hi" || lang === "en-hi") return "hi";
  if (lang === "mr" || lang === "en-mr") return "mr";
  return null;
}

/** English shown first with the regional language beneath it. */
export function isPaired(lang: Language): boolean {
  return lang === "en-hi" || lang === "en-mr";
}

/** Only the regional language, no English. */
export function isRegionalOnly(lang: Language): boolean {
  return lang === "hi" || lang === "mr";
}

/** The value for `<html lang>` and for speech. */
export function htmlLang(lang: Language): string {
  return isRegionalOnly(lang) ? lang : "en";
}

export type Text = { en: string; hi: string; mr?: string };

/** The regional text, Marathi falling back to Hindi only where a string has none yet. */
export function regionalText(t: Text, r: Regional): string {
  return r === "mr" ? t.mr ?? t.hi : t.hi;
}

/** One string for the reader: English, regional, or both joined. */
export function pick(t: Text, lang: Language, joiner = " · "): string {
  const r = regional(lang);
  if (!r) return t.en;
  if (isRegionalOnly(lang)) return regionalText(t, r);
  return `${t.en}${joiner}${regionalText(t, r)}`;
}

export const DICTIONARY = {
  // Application & Brand
  app_title: {
    en: "Evidence Registry",
    hi: "डिजिटल साक्ष्य अभिलेखागार",
    mr: "डिजिटल पुरावा अभिलेखागार",
  },
  app_subtitle: {
    en: "Chain of Custody & Evidence Register",
    hi: "साक्ष्य अभिरक्षा शृंखला एवं अभिलेख",
    mr: "पुरावा ताबा साखळी व अभिलेख",
  },
  // **The key named `specimen_notice` asserted the opposite of a specimen notice.**
  // It read "OFFICIAL POLICE EVIDENCE REPOSITORY · CCTNS INTEGRATED": a claim to be
  // an official repository, integrated with a real MHA system that invariant 11
  // forbids this build from reaching at all. CLAUDE.md asks for the opposite - the
  // synthetic corpus is to be visibly synthetic - so the key now says what it is.
  specimen_notice: {
    en: "SPECIMEN DATA — NOT A REAL RECORD",
    hi: "नमूना अभिलेख — वास्तविक रिकॉर्ड नहीं",
    mr: "नमुना अभिलेख — खरा अभिलेख नाही",
  },

  // Navigation
  nav_cases: {
    en: "Case files",
    hi: "मुक़दमा पंजिका",
    mr: "गुन्हे नोंदवही",
  },
  nav_search: {
    en: "Evidence Search",
    hi: "साक्ष्य अन्वेषण व खोज",
    mr: "पुरावा शोध",
  },
  nav_sentinel: {
    en: "Sentinel Assurance",
    hi: "प्रहरी सुरक्षा सत्यापन",
    mr: "प्रहरी सुरक्षा पडताळणी",
  },
  nav_health: {
    en: "System Health",
    hi: "प्रणाली स्वास्थ्य",
    mr: "प्रणाली स्थिती",
  },
  nav_admin: {
    en: "Administration",
    hi: "प्रशासन व नियंत्रण",
    mr: "प्रशासन",
  },
  nav_settings: {
    en: "Settings & Preferences",
    hi: "विन्यास एवं वरीयताएँ",
    mr: "सेटिंग्ज व पसंती",
  },

  // Roles & Hierarchy
  role_sho: {
    en: "Station House Officer (SHO)",
    hi: "थाना प्रभारी / थानाध्यक्ष",
    mr: "ठाणे प्रभारी अधिकारी",
  },
  role_si: {
    en: "Sub-Inspector (SI)",
    hi: "उप-निरीक्षक (उ.नि.)",
    mr: "पोलीस उपनिरीक्षक (पो.उ.नि.)",
  },
  role_pp: {
    en: "Public Prosecutor (PP)",
    hi: "लोक अभियोजक",
    mr: "सरकारी अभियोक्ता",
  },
  role_io: {
    en: "Investigating Officer (IO)",
    hi: "विवेचना / अन्वेषण अधिकारी",
    mr: "तपास अधिकारी",
  },
  clearance_level: {
    en: "Security Clearance",
    hi: "सुरक्षा प्रमाणीकरण स्तर",
    mr: "सुरक्षा मंजुरी स्तर",
  },

  // Investigation & Lifecycle
  status_registered: {
    en: "Registered",
    hi: "पंजीकृत",
    mr: "नोंदवलेले",
  },
  status_investigation: {
    en: "Under Investigation",
    hi: "विवेचनाधीन / अन्वेषणाधीन",
    mr: "तपासाधीन",
  },
  status_filed: {
    en: "Charge Sheet Filed",
    hi: "आरोप पत्र दाखिल",
    mr: "दोषारोपपत्र दाखल",
  },
  status_trial: {
    en: "Under Judicial Trial",
    hi: "न्यायालय विचाराधीन",
    mr: "न्यायालयात प्रलंबित",
  },
  status_closed: {
    en: "Disposed / Closed",
    hi: "निस्तारित / समाप्त",
    mr: "निकाली / बंद",
  },

  // Evidence Types
  doc_fir: {
    en: "First Information Report (FIR)",
    hi: "प्रथम सूचना रिपोर्ट (प्र.सू.रि.)",
    mr: "प्रथम खबरी अहवाल (प्र.ख.अ.)",
  },
  doc_victim_statement: {
    en: "Victim Statement",
    hi: "पीड़िता / शिकायतकर्ता का बयान",
    mr: "पीडित / तक्रारदाराचा जबाब",
  },
  doc_witness_statement: {
    en: "Independent Witness Statement",
    hi: "स्वतंत्र साक्षी / गवाह बयान",
    mr: "स्वतंत्र साक्षीदाराचा जबाब",
  },
  doc_seizure: {
    en: "Seizure & Physical Recovery Memo",
    hi: "जब्ती एवं बरामदगी पंचनामा",
    mr: "जप्ती व हस्तगत पंचनामा",
  },
  doc_property: {
    en: "Malkhana Property Register Extract",
    hi: "मालखाना संपत्ति रजिस्टर इंद्राज",
    mr: "मालखाना मुद्देमाल नोंदवही उतारा",
  },
  doc_forensic: {
    en: "Forensic Science Lab (FSL) Chemical Report",
    hi: "विधि विज्ञान प्रयोगशाला (FSL) रासायनिक परीक्षण आख्या",
    mr: "न्यायसहायक वैज्ञानिक प्रयोगशाळा (FSL) रासायनिक अहवाल",
  },
  doc_chargesheet: {
    en: "Police Final Report / Charge Sheet",
    hi: "अंतिम पुलिस आरोप पत्र / चालान",
    mr: "अंतिम पोलीस अहवाल / दोषारोपपत्र",
  },

  // Integrity & Trust
  integrity_verified: {
    en: "Cryptographically Anchored",
    // Was "sealed and verified": an anchor is not a VERIFIED verdict, and "sealed"
    // (मुहरबंद) is the name of an access class.
    hi: "क्रिप्टोग्राफिक रूप से एंकर किया गया",
    mr: "क्रिप्टोग्राफिक पद्धतीने अँकर केलेले",
  },
  // Was `bsa_compliance`: "Admissible Evidence under BSA § 63". Admissibility is a
  // finding a court makes about a particular record in a particular proceeding. No
  // system can label its own output admissible, and CLAUDE.md puts this out of scope
  // twice over - it forbids compliance claims, and it forbids deciding outcomes.
  integrity_basis: {
    // Not "anchored at intake": anchoring is the worker's last stage, after OCR,
    // extraction and signing, and a version is PENDING until it runs.
    en: "Digest recorded at intake; anchored once the worker finishes processing",
    hi: "अंतर्ग्रहण पर डाइजेस्ट दर्ज; प्रसंस्करण पूर्ण होने पर एंकर",
    mr: "स्वीकारताना डायजेस्ट नोंदवला; प्रक्रिया पूर्ण झाल्यावर अँकर",
  },
  human_attestation: {
    en: "Human Attestation Mandatory",
    hi: "मानव सत्यापन अनिवार्य",
    mr: "मानवी पडताळणी अनिवार्य",
  },
  human_attestation_desc: {
    // Extraction is labelled regex patterns - there is no AI in this build - and
    // nothing here is submitted to a court.
    en: "Machine extraction is a draft. A named person verifies each value before it is marked verified.",
    hi: "स्वचालित (पैटर्न) निष्कर्षण केवल प्रारूप है। सत्यापित चिह्नित होने से पहले प्रत्येक मान की पुष्टि एक नामित व्यक्ति करता है।",
    mr: "स्वयंचलित (पॅटर्न) काढणी हा केवळ मसुदा आहे. पडताळलेले म्हणून चिन्हांकित होण्यापूर्वी प्रत्येक मूल्याची खात्री एक नामनिर्दिष्ट व्यक्ती करते.",
  },

  // Actions
  action_confirm_sign: {
    // Confirming a field signs nothing; "eSign" is also the name of a real service.
    en: "Confirm",
    hi: "पुष्टि करें",
    mr: "खात्री करा",
  },
  action_edit: {
    en: "Edit Field",
    hi: "संशोधन करें",
    mr: "दुरुस्ती करा",
  },
  action_reject: {
    en: "Reject Draft",
    hi: "अस्वीकार करें",
    mr: "नाकारा",
  },
  action_upload: {
    en: "Upload Evidence Document",
    hi: "नया साक्ष्य दस्तावेज़ अपलोड करें",
    mr: "नवीन पुरावा दस्तऐवज अपलोड करा",
  },
  action_export: {
    en: "Export Case File",
    hi: "साक्ष्य संचिका निर्यात करें",
    mr: "प्रकरण फाइल निर्यात करा",
  },
  action_redact: {
    en: "Privacy Redaction Mode",
    hi: "निजता विलोपन / संपादन मोड",
    mr: "गोपनीयता काळेकरण मोड",
  },
  cases_title: {
    en: "Active Case Registers",
    hi: "सक्रिय मुक़दमा पंजिका",
    mr: "सक्रिय गुन्हे नोंदवही",
  },
  cases_subtitle: {
    en: "Digital Investigation Lifecycle",
    hi: "डिजिटल विवेचना एवं साक्ष्य शृंखला",
    mr: "डिजिटल तपास व पुरावा साखळी",
  },
  stat_cases: {
    // The value is /cases/count: the cases this subject may open, which is decided by
    // designation or grant - not every case in the jurisdiction.
    en: "Cases you may open",
    hi: "आपके लिए उपलब्ध मुक़दमे",
    mr: "तुमच्यासाठी उपलब्ध प्रकरणे",
  },
  stat_documents: {
    en: "Documents",
    hi: "पंजीकृत साक्ष्य दस्तावेज़",
    mr: "नोंदवलेले पुरावा दस्तऐवज",
  },
  stat_awaiting: {
    en: "Fields awaiting review",
    hi: "विवेचक सत्यापन शेष",
    mr: "पडताळणी बाकी",
  },
  stat_sentinel: {
    en: "Sentinel Security Assurance",
    hi: "प्रहरी सुरक्षा सत्यापन",
    mr: "प्रहरी सुरक्षा पडताळणी",
  },
  btn_open_workspace: {
    en: "Open Investigation Workspace",
    hi: "विवेचना कार्यक्षेत्र खोलें",
    mr: "तपास कार्यक्षेत्र उघडा",
  },
  filter_documents: {
    en: "Evidence Documents",
    hi: "दस्तावेज़ पंजिका",
    mr: "दस्तऐवज नोंदवही",
  },
  filter_custody: {
    en: "Chain of Custody",
    hi: "साक्ष्य अभिरक्षा शृंखला",
    mr: "पुरावा ताबा साखळी",
  },
  filter_access: {
    en: "Access Basis",
    hi: "पहुँच आधार",
    mr: "प्रवेशाचा आधार",
  },
  filter_checklist: {
    en: "Charge Sheet Checklist",
    hi: "आरोप पत्र जाँच सूची",
    mr: "दोषारोपपत्र तपासणी सूची",
  },
} as const;

export function getDictionaryTerm(key: keyof typeof DICTIONARY, lang: Language): string {
  const item = DICTIONARY[key];
  if (!item) return "";
  return pick(item, lang);
}
