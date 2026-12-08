/**
 * Hindi and English terminology for the interface (पुलिस एवं विवेचना शब्दावली).
 *
 * **This file used to claim it was "grounded in" three statutes, police regulations
 * and CCTNS standards, and it was not.** It carried section numbers that were
 * guessed, and one of them disagreed with itself: `doc_fir` read "FIR · BNS § 154" in
 * English and "धारा 154 बी.एन.एस.एस." in Hindi - two different statutes for the same
 * label, which is only possible if neither was checked.
 *
 * So the citations are gone and the document names stay. "First Information Report"
 * and "Charge Sheet" are what officers actually call these things and need no
 * statute beside them. CLAUDE.md is explicit that a statutory reference must cite a
 * source and must never be guessed; the honest option, for a build with no legal
 * reviewer, is to name the document and stop.
 */

export type Language = "en" | "hi" | "bilingual";

export const DICTIONARY = {
  // Application & Brand
  app_title: {
    en: "Evidence Registry",
    hi: "डिजिटल साक्ष्य अभिलेखागार",
  },
  app_subtitle: {
    en: "Chain of Custody & Evidence Register",
    hi: "साक्ष्य अभिरक्षा शृंखला एवं अभिलेख",
  },
  // **The key named `specimen_notice` asserted the opposite of a specimen notice.**
  // It read "OFFICIAL POLICE EVIDENCE REPOSITORY · CCTNS INTEGRATED": a claim to be
  // an official repository, integrated with a real MHA system that invariant 11
  // forbids this build from reaching at all. CLAUDE.md asks for the opposite - the
  // synthetic corpus is to be visibly synthetic - so the key now says what it is.
  specimen_notice: {
    en: "SPECIMEN DATA — NOT A REAL RECORD",
    hi: "नमूना अभिलेख — वास्तविक रिकॉर्ड नहीं",
  },

  // Navigation
  nav_cases: {
    en: "Case Files",
    hi: "मुक़दमा पंजिका",
  },
  nav_search: {
    en: "Evidence Search",
    hi: "साक्ष्य अन्वेषण व खोज",
  },
  nav_sentinel: {
    en: "Sentinel Assurance",
    hi: "प्रहरी सुरक्षा सत्यापन",
  },
  nav_health: {
    en: "System Health",
    hi: "प्रणाली स्वास्थ्य",
  },
  nav_admin: {
    en: "Administration",
    hi: "प्रशासन व नियंत्रण",
  },
  nav_settings: {
    en: "Settings & Preferences",
    hi: "विन्यास एवं वरीयताएँ",
  },

  // Roles & Hierarchy
  role_sho: {
    en: "Station House Officer (SHO)",
    hi: "थाना प्रभारी / थानाध्यक्ष",
  },
  role_si: {
    en: "Sub-Inspector (SI)",
    hi: "उप-निरीक्षक (उ.नि.)",
  },
  role_pp: {
    en: "Public Prosecutor (PP)",
    hi: "लोक अभियोजक",
  },
  role_io: {
    en: "Investigating Officer (IO)",
    hi: "विवेचना / अन्वेषण अधिकारी",
  },
  clearance_level: {
    en: "Security Clearance",
    hi: "सुरक्षा प्रमाणीकरण स्तर",
  },

  // Investigation & Lifecycle
  status_registered: {
    en: "Registered",
    hi: "पंजीकृत",
  },
  status_investigation: {
    en: "Under Investigation",
    hi: "विवेचनाधीन / अन्वेषणाधीन",
  },
  status_filed: {
    en: "Charge Sheet Filed",
    hi: "आरोप पत्र दाखिल",
  },
  status_trial: {
    en: "Under Judicial Trial",
    hi: "न्यायालय विचाराधीन",
  },
  status_closed: {
    en: "Disposed / Closed",
    hi: "निस्तारित / समाप्त",
  },

  // Evidence Types
  doc_fir: {
    en: "First Information Report (FIR)",
    hi: "प्रथम सूचना रिपोर्ट (प्र.सू.रि.)",
  },
  doc_victim_statement: {
    en: "Victim Statement",
    hi: "पीड़िता / शिकायतकर्ता का बयान",
  },
  doc_witness_statement: {
    en: "Independent Witness Statement",
    hi: "स्वतंत्र साक्षी / गवाह बयान",
  },
  doc_seizure: {
    en: "Seizure & Physical Recovery Memo",
    hi: "जब्ती एवं बरामदगी पंचनामा",
  },
  doc_property: {
    en: "Malkhana Property Register Extract",
    hi: "मालखाना संपत्ति रजिस्टर इंद्राज",
  },
  doc_forensic: {
    en: "Forensic Science Lab (FSL) Chemical Report",
    hi: "विधि विज्ञान प्रयोगशाला (FSL) रासायनिक परीक्षण आख्या",
  },
  doc_chargesheet: {
    en: "Police Final Report / Charge Sheet",
    hi: "अंतिम पुलिस आरोप पत्र / चालान",
  },

  // Integrity & Trust
  integrity_verified: {
    en: "Cryptographically Anchored",
    // Was "sealed and verified": an anchor is not a VERIFIED verdict, and "sealed"
    // (मुहरबंद) is the name of an access class.
    hi: "क्रिप्टोग्राफिक रूप से एंकर किया गया",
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
  },
  human_attestation: {
    en: "Human Attestation Mandatory",
    hi: "मानव सत्यापन अनिवार्य",
  },
  human_attestation_desc: {
    // Extraction is labelled regex patterns - there is no AI in this build - and
    // nothing here is submitted to a court.
    en: "Machine extraction is a draft. A named person verifies each value before it is marked verified.",
    hi: "स्वचालित (पैटर्न) निष्कर्षण केवल प्रारूप है। सत्यापित चिह्नित होने से पहले प्रत्येक मान की पुष्टि एक नामित व्यक्ति करता है।",
  },

  // Actions
  action_confirm_sign: {
    // Confirming a field signs nothing; "eSign" is also the name of a real service.
    en: "Confirm",
    hi: "पुष्टि करें",
  },
  action_edit: {
    en: "Edit Field",
    hi: "संशोधन करें",
  },
  action_reject: {
    en: "Reject Draft",
    hi: "अस्वीकार करें",
  },
  action_upload: {
    en: "Upload Evidence Document",
    hi: "नया साक्ष्य दस्तावेज़ अपलोड करें",
  },
  action_export: {
    en: "Export Case File",
    hi: "साक्ष्य संचिका निर्यात करें",
  },
  action_redact: {
    en: "Privacy Redaction Mode",
    hi: "निजता विलोपन / संपादन मोड",
  },
  cases_title: {
    en: "Active Case Registers",
    hi: "सक्रिय मुक़दमा पंजिका",
  },
  cases_subtitle: {
    en: "Digital Investigation Lifecycle",
    hi: "डिजिटल विवेचना एवं साक्ष्य शृंखला",
  },
  stat_cases: {
    // The value is /cases/count: the cases this subject may open, which is decided by
    // designation or grant - not every case in the jurisdiction.
    en: "Cases you may open",
    hi: "आपके लिए उपलब्ध मुक़दमे",
  },
  stat_documents: {
    en: "Evidence documents filed",
    hi: "पंजीकृत साक्ष्य दस्तावेज़",
  },
  stat_awaiting: {
    en: "Awaiting human IO attestation",
    hi: "विवेचक सत्यापन शेष",
  },
  stat_sentinel: {
    en: "Sentinel Security Assurance",
    hi: "प्रहरी सुरक्षा सत्यापन",
  },
  btn_open_workspace: {
    en: "Open Investigation Workspace",
    hi: "विवेचना कार्यक्षेत्र खोलें",
  },
  filter_documents: {
    en: "Evidence Documents",
    hi: "दस्तावेज़ पंजिका",
  },
  filter_custody: {
    en: "Chain of Custody",
    hi: "साक्ष्य अभिरक्षा शृंखला",
  },
  filter_access: {
    en: "Access Basis",
    hi: "पहुँच आधार",
  },
  filter_checklist: {
    en: "Charge Sheet Checklist",
    hi: "आरोप पत्र जाँच सूची",
  },
} as const;

export function getDictionaryTerm(key: keyof typeof DICTIONARY, lang: Language): string {
  const item = DICTIONARY[key];
  if (!item) return "";
  if (lang === "hi") return item.hi;
  if (lang === "bilingual") return `${item.en} · ${item.hi}`;
  return item.en;
}
