/**
 * Ordin Authentic Legal & Police Terminology Dictionary (प्रामाणिक विधिक एवं पुलिस शब्दावली)
 * Grounded in the Bharatiya Nagarik Suraksha Sanhita (BNSS), Bharatiya Nyaya Sanhita (BNS),
 * Bharatiya Sakshya Adhiniyam (BSA), and Police Regulations / CCTNS Standards.
 */

export type Language = "en" | "hi" | "bilingual";

export const DICTIONARY = {
  // Application & Brand
  app_title: {
    en: "Evidence Registry",
    hi: "डिजिटल साक्ष्य अभिलेखागार",
  },
  app_subtitle: {
    en: "Statutory Chain of Custody & Evidence Vault",
    hi: "विधिक साक्ष्य शृंखला एवं अपरिवर्तनीय अभिलेख",
  },
  specimen_notice: {
    en: "OFFICIAL POLICE EVIDENCE REPOSITORY · CCTNS INTEGRATED",
    hi: "अधिकृत पुलिस साक्ष्य भंडार · सीसीटीएनएस एकीकृत",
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
    en: "First Information Report (FIR · BNS § 154)",
    hi: "प्रथम सूचना रिपोर्ट (प्र.सू.रि. · धारा 154 बी.एन.एस.एस.)",
  },
  doc_victim_statement: {
    en: "Victim Statement (BNSS § 180)",
    hi: "पीड़िता / शिकायतकर्ता का बयान (धारा 180 बी.एन.एस.एस.)",
  },
  doc_witness_statement: {
    en: "Independent Witness Statement (BNSS § 180)",
    hi: "स्वतंत्र साक्षी / गवाह बयान (धारा 180 बी.एन.एस.एस.)",
  },
  doc_seizure: {
    en: "Seizure & Physical Recovery Memo (BNSS § 105)",
    hi: "जब्ती एवं बरामदगी पंचनामा (धारा 105 बी.एन.एस.एस.)",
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
    en: "Police Final Report / Charge Sheet (BNSS § 193)",
    hi: "अंतिम पुलिस आरोप पत्र / चालान (धारा 193 बी.एन.एस.एस.)",
  },

  // Integrity & Trust
  integrity_verified: {
    en: "Cryptographically Anchored",
    hi: "क्रिप्टोग्राफिक मुहरबंद व सत्यापित",
  },
  bsa_compliance: {
    en: "Admissible Evidence under BSA § 63",
    hi: "भारतीय साक्ष्य अधिनियम (धारा 63) अनुसार विधिक ग्राह्य",
  },
  human_attestation: {
    en: "Human Attestation Mandatory",
    hi: "विवेचक मानव सत्यापन एवं ई-हस्ताक्षर अनिवार्य",
  },
  human_attestation_desc: {
    en: "AI extraction is a preliminary draft. Verification by Investigating Officer required before judicial submission.",
    hi: "एआई निष्कर्षण केवल प्राथमिक प्रारूप है। न्यायालय में प्रस्तुति से पूर्व विवेचक द्वारा भौतिक सत्यापन अनिवार्य है।",
  },

  // Actions
  action_confirm_sign: {
    en: "Confirm & eSign",
    hi: "पुष्टि करें एवं ई-हस्ताक्षर करें",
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
    en: "Export Legal Docket",
    hi: "विधिक साक्ष्य संचिका निर्यात करें",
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
    en: "Bharatiya Nagarik Suraksha Sanhita (BNSS) · Digital Investigation Lifecycle",
    hi: "भारतीय नागरिक सुरक्षा संहिता (बी.एन.एस.एस.) · डिजिटल विवेचना एवं साक्ष्य शृंखला",
  },
  stat_cases: {
    en: "Cases within jurisdiction",
    hi: "अधिकार क्षेत्र अंतर्गत मुक़दमे",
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
    hi: "प्रहरी विधिक सुरक्षा सत्यापन",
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
    en: "Statutory Access Basis",
    hi: "विधिक पहुँच आधार",
  },
  filter_checklist: {
    en: "Charge Sheet Checklist (BNSS § 193)",
    hi: "आरोप पत्र जाँच सूची (धारा 193 बी.एन.एस.एस.)",
  },
} as const;

export function getDictionaryTerm(key: keyof typeof DICTIONARY, lang: Language): string {
  const item = DICTIONARY[key];
  if (!item) return "";
  if (lang === "hi") return item.hi;
  if (lang === "bilingual") return `${item.en} · ${item.hi}`;
  return item.en;
}
