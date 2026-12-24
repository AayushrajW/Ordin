/**
 * What the API's codes and fixed sentences are called on a screen, in English, Hindi and
 * Marathi. One list, so two screens cannot word one thing two ways.
 *
 * Every function takes the reader's language and returns one string. A value nobody has
 * translated (a label an agency edited in its policy file, a new code) comes back as it was
 * given, never as nothing and never half-translated. In a paired language (English + हिंदी)
 * the two are joined; inside a translated sentence pass "en", "hi" or "mr" for each arm:
 *
 *     t(`Before ${stateLabel(s, "en")}`, `${stateLabel(s, "hi")} से पहले`, `${stateLabel(s, "mr")} यापूर्वी`)
 *
 * tests/test_every_screen_is_translated.py checks this file against the Python and YAML the
 * codes come from.
 */
import { isRegionalOnly, pick, regional, type Language } from "./i18n";

type T = { en: string; hi: string; mr: string };
type Labels = Record<string, T>;

const has = (map: Labels, key: string): T | undefined => (Object.hasOwn(map, key) ? map[key] : undefined);
const plain = (code: string) => code.replace(/_/g, " ");

/** A code's label; an unknown code falls back to `given`, or to its own words. */
function known(map: Labels, code: string | null | undefined, lang: Language, given?: string | null): string {
  const entry = code ? has(map, code) : undefined;
  // The API's own English was changed in a policy file: show that, not a stale translation.
  if (entry && (!given || given === entry.en)) return pick(entry, lang);
  return given || (code ? plain(code) : "");
}
/** The same for a list keyed by the API's English text itself. */
function byText(map: Labels, text: string | null | undefined, lang: Language): string {
  if (!text) return "";
  const entry = has(map, text);
  return entry ? pick(entry, lang) : text;
}
const textMap = (rows: readonly T[]): Labels => Object.fromEntries(rows.map((r) => [r.en, r]));

// ---------------------------------------------------------------- the case

/** Generic procedural stages, in ordinary words: placeholders, not statutory terms (ADR 0008). */
export const STATES = [
  { key: "registered", label: "Registered", hi: "पंजीकृत", mr: "नोंदवलेले" },
  { key: "under_investigation", label: "Investigation", hi: "जाँच", mr: "तपास" },
  { key: "filed", label: "Filed", hi: "दाखिल", mr: "दाखल" },
  { key: "in_trial", label: "Trial", hi: "सुनवाई", mr: "खटला" },
  { key: "closed", label: "Closed", hi: "बंद", mr: "बंद" },
] as const;
const STATE_TEXT: Labels = Object.fromEntries(STATES.map((s) => [s.key, { en: s.label, hi: s.hi, mr: s.mr }]));
export const stateLabel = (key: string, lang: Language = "en") => known(STATE_TEXT, key, lang);

/** What a case can be marked as (domain/capabilities.OFFENCE_TAGS). */
export const OFFENCE_TAGS = [
  { value: "pocso", en: "POCSO", hi: "पॉक्सो", mr: "पॉक्सो", protects: true },
  { value: "sexual_offence", en: "Sexual offence", hi: "यौन अपराध", mr: "लैंगिक गुन्हा", protects: true },
  { value: "juvenile", en: "Juvenile involved", hi: "नाबालिग शामिल", mr: "अल्पवयीन व्यक्तीचा सहभाग", protects: true },
  { value: "informant", en: "Protected informant", hi: "संरक्षित मुखबिर", mr: "संरक्षित खबरी", protects: true },
  { value: "it_act", en: "IT Act", hi: "आईटी अधिनियम", mr: "आयटी कायदा", protects: false },
] as const;
const OFFENCE_TEXT: Labels = Object.fromEntries(OFFENCE_TAGS.map((t) => [t.value, { en: t.en, hi: t.hi, mr: t.mr }]));
export const offenceTagLabel = (tag: string, lang: Language = "en") => known(OFFENCE_TEXT, tag, lang);

/** policies/completeness: what a case is expected to hold. Keyed by the label itself, since
 *  an agency edits that file and its own wording must win. */
const CHECKLIST = textMap([
  { en: "First Information Report", hi: "प्राथमिकी (FIR)", mr: "प्रथम खबरी अहवाल (FIR)" },
  { en: "Complainant or witness statement", hi: "शिकायतकर्ता या गवाह का बयान", mr: "तक्रारदार किंवा साक्षीदाराचा जबाब" },
  { en: "Forensic report", hi: "फ़ॉरेंसिक रिपोर्ट", mr: "न्यायवैद्यक अहवाल" },
  { en: "Charge sheet", hi: "आरोप पत्र", mr: "दोषारोपपत्र" },
  { en: "Court order", hi: "न्यायालय का आदेश", mr: "न्यायालयाचा आदेश" },
]);
export const checklistLabel = (label: string, lang: Language = "en") => byText(CHECKLIST, label, lang);

/** What a person is in a case (domain/enums.PartyRole). */
export const PERSON_ROLE: Labels = {
  accused: { en: "Accused", hi: "आरोपी", mr: "आरोपी" },
  victim: { en: "Victim", hi: "पीड़ित", mr: "पीडित" },
  witness: { en: "Witness", hi: "गवाह", mr: "साक्षीदार" },
  complainant: { en: "Complainant", hi: "शिकायतकर्ता", mr: "तक्रारदार" },
  other: { en: "Other", hi: "अन्य", mr: "इतर" },
};
export const personRoleLabel = (role: string, lang: Language = "en") => known(PERSON_ROLE, role, lang);

// ---------------------------------------------------------------- posts and ranks

/** policies/capabilities: each kind of post, and what it may do. */
const POST_KIND: Record<string, { title: T; about: T }> = {
  writer: {
    title: { en: "Station Writer", hi: "थाना लेखक", mr: "ठाणे लेखनिक" },
    about: {
      en: "Opens entries and files documents for the station. Reads to L1; cannot confirm a value, or change anything once it is locked.",
      hi: "थाने के लिए प्रविष्टियाँ खोलता है और दस्तावेज़ दाखिल करता है। L1 तक पढ़ता है; किसी विवरण की पुष्टि नहीं कर सकता, और लॉक होने के बाद कुछ बदल नहीं सकता।",
      mr: "पोलीस ठाण्यासाठी नोंदी उघडतो आणि दस्तऐवज दाखल करतो. L1 पर्यंत वाचतो; कोणत्याही तपशिलाची खात्री करू शकत नाही, आणि लॉक झाल्यावर काहीही बदलू शकत नाही.",
    },
  },
  io: {
    title: { en: "Investigating Officer", hi: "जाँच अधिकारी", mr: "तपास अधिकारी" },
    about: {
      en: "Full rights on the cases assigned to them, and no other case.",
      hi: "सौंपे गए मामलों पर पूरे अधिकार; किसी अन्य मामले पर नहीं।",
      mr: "सोपवलेल्या प्रकरणांवर पूर्ण अधिकार; इतर कोणत्याही प्रकरणावर नाही.",
    },
  },
  sho: {
    title: { en: "Station House Officer", hi: "थाना प्रभारी", mr: "ठाणे प्रभारी अधिकारी" },
    about: {
      en: "Every case in the station. Assigns officers and locks the case diary.",
      hi: "थाने का हर मामला। अधिकारी नियुक्त करता है और केस डायरी लॉक करता है।",
      mr: "पोलीस ठाण्यातील प्रत्येक प्रकरण. अधिकारी नेमतो आणि केस डायरी लॉक करतो.",
    },
  },
  malkhana: {
    title: { en: "Malkhana In-charge", hi: "मालखाना प्रभारी", mr: "मालखाना प्रभारी" },
    about: {
      en: "Evidence custody entries only. Reads no case.",
      hi: "केवल साक्ष्य की अभिरक्षा की प्रविष्टियाँ। कोई मामला नहीं पढ़ता।",
      mr: "फक्त पुराव्याच्या ताब्याच्या नोंदी. कोणतेही प्रकरण वाचत नाही.",
    },
  },
  sdpo: {
    title: { en: "Sub-Divisional Police Officer", hi: "उप-मंडल पुलिस अधिकारी", mr: "उपविभागीय पोलीस अधिकारी" },
    about: {
      en: "Reads every case in the subdivision and changes nothing.",
      hi: "उप-मंडल का हर मामला पढ़ता है और कुछ नहीं बदलता।",
      mr: "उपविभागातील प्रत्येक प्रकरण वाचतो आणि काहीही बदलत नाही.",
    },
  },
  sp: {
    title: { en: "Superintendent of Police", hi: "पुलिस अधीक्षक", mr: "पोलीस अधीक्षक" },
    about: {
      en: "Reads every case in the district and changes nothing.",
      hi: "ज़िले का हर मामला पढ़ता है और कुछ नहीं बदलता।",
      mr: "जिल्ह्यातील प्रत्येक प्रकरण वाचतो आणि काहीही बदलत नाही.",
    },
  },
  dig: {
    title: { en: "Deputy Inspector General", hi: "पुलिस उप महानिरीक्षक", mr: "पोलीस उपमहानिरीक्षक" },
    about: {
      en: "Counts only. Opens a case only through a grant for it.",
      hi: "केवल संख्याएँ देखता है। कोई मामला केवल उसके लिए दी गई अनुमति से खुलता है।",
      mr: "फक्त संख्या पाहतो. एखादे प्रकरण केवळ त्यासाठी दिलेल्या परवानगीनेच उघडते.",
    },
  },
  fsl: {
    title: { en: "Forensic Examiner", hi: "फ़ॉरेंसिक परीक्षक", mr: "न्यायवैद्यक परीक्षक" },
    about: {
      en: "Sees only the items a Malkhana sent to this laboratory, records receiving them and files its report into the case. Opens no case.",
      hi: "केवल वही वस्तुएँ देखता है जो किसी मालखाने ने इस प्रयोगशाला को भेजी हैं, उनकी प्राप्ति दर्ज करता है और अपनी रिपोर्ट मामले में दाखिल करता है। कोई मामला नहीं खोलता।",
      mr: "मालखान्याने या प्रयोगशाळेला पाठवलेल्या वस्तूच पाहतो, त्या मिळाल्याची नोंद करतो आणि आपला अहवाल प्रकरणात दाखल करतो. कोणतेही प्रकरण उघडत नाही.",
    },
  },
  prosecutor: {
    title: { en: "Public Prosecutor", hi: "लोक अभियोजक", mr: "सरकारी अभियोक्ता" },
    about: {
      en: "Given a case when its chargesheet is filed, in the original; opens a protected identity with a written reason; sends documents to the court.",
      hi: "आरोप पत्र दाखिल होने पर मामला मूल दस्तावेज़ों सहित मिलता है; लिखित कारण देकर संरक्षित पहचान खोलता है; न्यायालय को दस्तावेज़ भेजता है।",
      mr: "दोषारोपपत्र दाखल झाल्यावर प्रकरण मूळ दस्तऐवजांसह मिळते; लेखी कारण देऊन संरक्षित ओळख उघडतो; न्यायालयाला दस्तऐवज पाठवतो.",
    },
  },
  court: {
    title: { en: "Court Officer", hi: "न्यायालय अधिकारी", mr: "न्यायालय अधिकारी" },
    about: {
      en: "Reads only the frozen bundles of documents sent to this court. Opens no case.",
      hi: "केवल इस न्यायालय को भेजे गए दस्तावेज़ों के बंडल पढ़ता है, जो भेजने के बाद बदलते नहीं। कोई मामला नहीं खोलता।",
      mr: "फक्त या न्यायालयाला पाठवलेले दस्तऐवजांचे संच वाचतो, जे पाठवल्यानंतर बदलत नाहीत. कोणतेही प्रकरण उघडत नाही.",
    },
  },
  unit_admin: {
    title: { en: "Unit Administrator", hi: "इकाई प्रशासक", mr: "घटक प्रशासक" },
    about: {
      en: "Places people and registers cases. Reads no case.",
      hi: "लोगों को पदों पर रखता है और मामले पंजीकृत करता है। कोई मामला नहीं पढ़ता।",
      mr: "व्यक्तींची पदांवर नेमणूक करतो आणि प्रकरणे नोंदवतो. कोणतेही प्रकरण वाचत नाही.",
    },
  },
  auditor: {
    title: { en: "Auditor", hi: "लेखा परीक्षक", mr: "लेखापरीक्षक" },
    about: {
      en: "Reads the access logs for cases in its area - who, what, when, which rule. Opens no case and no document.",
      hi: "अपने क्षेत्र के मामलों के पहुँच अभिलेख पढ़ता है - किसने, क्या, कब, किस नियम से। कोई मामला या दस्तावेज़ नहीं खोलता।",
      mr: "आपल्या क्षेत्रातील प्रकरणांच्या प्रवेश नोंदी वाचतो - कोणी, काय, केव्हा, कोणत्या नियमाने. कोणतेही प्रकरण किंवा दस्तऐवज उघडत नाही.",
    },
  },
  reviewer: {
    title: { en: "Evidence Examiner", hi: "साक्ष्य परीक्षक", mr: "पुरावा परीक्षक" },
    about: {
      en: "Reviews documents for authenticity, to L2. Opens no case.",
      hi: "L2 तक के दस्तावेज़ों की प्रामाणिकता की समीक्षा करता है। कोई मामला नहीं खोलता।",
      mr: "L2 पर्यंतच्या दस्तऐवजांच्या अस्सलतेचे पुनरावलोकन करतो. कोणतेही प्रकरण उघडत नाही.",
    },
  },
  records_officer: {
    title: { en: "Station Records Officer", hi: "थाना अभिलेख अधिकारी", mr: "ठाणे अभिलेख अधिकारी" },
    about: {
      en: "The only post that disposes of a document. Reads the station.",
      hi: "दस्तावेज़ का निपटान करने वाला एकमात्र पद। थाने के मामले पढ़ता है।",
      mr: "दस्तऐवजाची विल्हेवाट लावणारे एकमेव पद. पोलीस ठाण्यातील प्रकरणे वाचतो.",
    },
  },
};
const KIND_TITLE: Labels = Object.fromEntries(Object.entries(POST_KIND).map(([k, v]) => [k, v.title]));
const KIND_ABOUT: Labels = Object.fromEntries(Object.entries(POST_KIND).map(([k, v]) => [k, v.about]));
/** A role by its kind ("sho"). Pass the API's own title too, so an edited policy file wins. */
export const roleTitle = (kind: string, lang: Language = "en", given?: string | null) => known(KIND_TITLE, kind, lang, given);
/** What a role may do, from its kind and the API's `about`. */
export const roleAbout = (kind: string, lang: Language = "en", given?: string | null) => known(KIND_ABOUT, kind, lang, given);

/** domain/capabilities.RANK_LABELS. */
const RANK: Labels = {
  constable: { en: "Police Constable", hi: "पुलिस सिपाही", mr: "पोलीस शिपाई" },
  head_constable: { en: "Head Constable", hi: "हेड कांस्टेबल", mr: "पोलीस हवालदार" },
  asi: { en: "Assistant Sub-Inspector", hi: "सहायक उप-निरीक्षक", mr: "सहाय्यक पोलीस उपनिरीक्षक" },
  sub_inspector: { en: "Police Sub-Inspector", hi: "पुलिस उप-निरीक्षक", mr: "पोलीस उपनिरीक्षक" },
  api: { en: "Assistant Police Inspector", hi: "सहायक पुलिस निरीक्षक", mr: "सहाय्यक पोलीस निरीक्षक" },
  inspector: { en: "Police Inspector", hi: "पुलिस निरीक्षक", mr: "पोलीस निरीक्षक" },
  senior_inspector: { en: "Senior Police Inspector", hi: "वरिष्ठ पुलिस निरीक्षक", mr: "वरिष्ठ पोलीस निरीक्षक" },
  acp: { en: "Assistant Commissioner of Police", hi: "सहायक पुलिस आयुक्त", mr: "सहाय्यक पोलीस आयुक्त" },
  dcp: { en: "Deputy Commissioner of Police", hi: "पुलिस उपायुक्त", mr: "पोलीस उपायुक्त" },
  addl_cp: { en: "Additional Commissioner of Police", hi: "अपर पुलिस आयुक्त", mr: "अपर पोलीस आयुक्त" },
  joint_cp: { en: "Joint Commissioner of Police", hi: "संयुक्त पुलिस आयुक्त", mr: "पोलीस सह आयुक्त" },
  cp: { en: "Commissioner of Police", hi: "पुलिस आयुक्त", mr: "पोलीस आयुक्त" },
  dsp: { en: "Deputy Superintendent of Police", hi: "पुलिस उपाधीक्षक", mr: "पोलीस उपअधीक्षक" },
  sp: { en: "Superintendent of Police", hi: "पुलिस अधीक्षक", mr: "पोलीस अधीक्षक" },
  dig: { en: "Deputy Inspector General", hi: "पुलिस उप महानिरीक्षक", mr: "पोलीस उपमहानिरीक्षक" },
  igp: { en: "Inspector General", hi: "पुलिस महानिरीक्षक", mr: "पोलीस महानिरीक्षक" },
  dgp: { en: "Director General", hi: "पुलिस महानिदेशक", mr: "पोलीस महासंचालक" },
};
/** A rank by its code ("senior_inspector"), its full name, or the short name a rule gives ("Inspector"). */
export function rankLabel(rank: string | null | undefined, lang: Language = "en"): string {
  if (!rank) return "";
  const code = has(RANK, rank);
  if (code) return pick(code, lang);
  const entry = has(RANK, rank.toLowerCase().replace(/ /g, "_")) ?? Object.values(RANK).find((r) => r.en === rank);
  return entry ? pick({ ...entry, en: rank }, lang) : rank;
}

/** Titles config/structure.yaml and the seed give posts, beyond the role and rank names. */
const TITLES: Labels = {
  ...textMap(Object.values(RANK)),
  ...textMap(Object.values(POST_KIND).map((k) => k.title)),
  ...textMap([
    { en: "Sub-Inspector", hi: "उप-निरीक्षक", mr: "पोलीस उपनिरीक्षक" },
    { en: "Additional Commissioner", hi: "अपर पुलिस आयुक्त", mr: "अपर पोलीस आयुक्त" },
    { en: "Deputy Commissioner", hi: "पुलिस उपायुक्त", mr: "पोलीस उपायुक्त" },
    { en: "Assistant Commissioner", hi: "सहायक पुलिस आयुक्त", mr: "सहाय्यक पोलीस आयुक्त" },
  ]),
};
const PLACES = textMap([
  { en: "Mumbai Commissionerate", hi: "मुंबई पुलिस आयुक्तालय", mr: "मुंबई पोलीस आयुक्तालय" },
  { en: "South Region", hi: "दक्षिण क्षेत्र", mr: "दक्षिण प्रादेशिक विभाग" },
  { en: "Central Region", hi: "मध्य क्षेत्र", mr: "मध्य प्रादेशिक विभाग" },
  { en: "West Region", hi: "पश्चिम क्षेत्र", mr: "पश्चिम प्रादेशिक विभाग" },
]);
/** A place's own name stays as written; "Zone", "Division" and the regions are words. */
function placeText(name: string): T {
  const zone = /^Zone (\d+)$/.exec(name);
  if (zone) return { en: name, hi: `ज़ोन ${zone[1]}`, mr: `परिमंडळ ${zone[1]}` };
  const division = /^(.+) Division$/.exec(name);
  if (division) return { en: name, hi: `${division[1]} मंडल`, mr: `${division[1]} विभाग` };
  return has(PLACES, name) ?? { en: name, hi: name, mr: name };
}
export function placeName(name: string | null | undefined, lang: Language = "en"): string {
  if (!name) return "";
  const text = placeText(name);
  return text.hi === name ? name : pick(text, lang);
}
/** A post's title as the API sends it: "Station House Officer", "Deputy Commissioner, Zone 1",
 *  "Court Officer, <organization>", "Station Writer 2". An unknown title comes back unchanged. */
export function postTitle(title: string | null | undefined, lang: Language = "en"): string {
  if (!title) return "";
  const parts = /^([^,]*?)( \d+)?(?:, (.+))?$/.exec(title);
  const entry = parts ? has(TITLES, parts[1]) : undefined;
  if (!parts || !entry) return title;
  const number = parts[2] ?? "";
  const place = parts[3] ? placeText(parts[3]) : null;
  return pick({
    en: title,
    hi: `${entry.hi}${number}${place ? `, ${place.hi}` : ""}`,
    mr: `${entry.mr}${number}${place ? `, ${place.mr}` : ""}`,
  }, lang);
}

const JURISDICTION_LEVEL: Labels = {
  station: { en: "station", hi: "थाना", mr: "पोलीस ठाणे" },
  subdivision: { en: "subdivision", hi: "उप-मंडल", mr: "उपविभाग" },
  district: { en: "district", hi: "ज़िला", mr: "जिल्हा" },
  range: { en: "range", hi: "परिक्षेत्र", mr: "परिक्षेत्र" },
  state: { en: "state", hi: "राज्य", mr: "राज्य" },
};
export const jurisdictionLevelLabel = (level: string, lang: Language = "en") => known(JURISDICTION_LEVEL, level, lang);

// ---------------------------------------------------------------- documents

const LIFECYCLE: Labels = {
  active: { en: "active", hi: "सक्रिय", mr: "सक्रिय" },
  superseded: { en: "superseded", hi: "नए संस्करण से बदला गया", mr: "नवीन आवृत्तीने बदललेले" },
  disposed: { en: "disposed", hi: "निपटान हो चुका", mr: "विल्हेवाट लावलेले" },
};
export const lifecycleLabel = (state: string, lang: Language = "en") => known(LIFECYCLE, state, lang);

/** domain/extraction: the fields the machine drafts. */
const FIELD: Labels = {
  complainant_name: { en: "Complainant name", hi: "शिकायतकर्ता का नाम", mr: "तक्रारदाराचे नाव" },
  complainant_address: { en: "Complainant address", hi: "शिकायतकर्ता का पता", mr: "तक्रारदाराचा पत्ता" },
  complainant_phone: { en: "Complainant phone", hi: "शिकायतकर्ता का फ़ोन", mr: "तक्रारदाराचा फोन" },
  victim_name: { en: "Victim name", hi: "पीड़ित का नाम", mr: "पीडिताचे नाव" },
  victim_address: { en: "Victim address", hi: "पीड़ित का पता", mr: "पीडिताचा पत्ता" },
  victim_phone: { en: "Victim phone", hi: "पीड़ित का फ़ोन", mr: "पीडिताचा फोन" },
  witness_name: { en: "Witness name", hi: "गवाह का नाम", mr: "साक्षीदाराचे नाव" },
  witness_address: { en: "Witness address", hi: "गवाह का पता", mr: "साक्षीदाराचा पत्ता" },
  witness_phone: { en: "Witness phone", hi: "गवाह का फ़ोन", mr: "साक्षीदाराचा फोन" },
  officer_name: { en: "Officer name", hi: "अधिकारी का नाम", mr: "अधिकाऱ्याचे नाव" },
  case_reference: { en: "Case reference", hi: "मामला संख्या", mr: "प्रकरण क्रमांक" },
  date_of_incident: { en: "Date of incident", hi: "घटना की तारीख", mr: "घटनेची तारीख" },
  date_of_report: { en: "Date of report", hi: "शिकायत की तारीख", mr: "तक्रारीची तारीख" },
  date_of_filing: { en: "Date of filing", hi: "दाखिल करने की तारीख", mr: "दाखल केल्याची तारीख" },
};
/** A field's name. A key a person typed by hand reads as they typed it. */
export function fieldLabel(key: string, lang: Language = "en"): string {
  if (key === "statutory_reference") return pick({ en: "Statutory reference", hi: "कानूनी संदर्भ", mr: "कायदेशीर संदर्भ" }, lang);
  const reference = /^statutory_reference_(\d+)$/.exec(key);
  if (reference) {
    const n = reference[1];
    return pick({ en: `Statutory reference ${n}`, hi: `कानूनी संदर्भ ${n}`, mr: `कायदेशीर संदर्भ ${n}` }, lang);
  }
  const entry = has(FIELD, key);
  return entry ? pick(entry, lang) : plain(key).replace(/^\w/, (c) => c.toUpperCase());
}

/** domain/consistency: why a drafted value is worth a second look. The figure in the API's
 *  sentence is carried across; a sentence that no longer has one is shown as it came. */
export function anomalyText(a: { code: string; message: string }, lang: Language = "en"): string {
  const en = a.message;
  const n = /\d+/.exec(en)?.[0];
  const fixed: Labels = {
    reference_other_case: {
      en,
      hi: "इसमें किसी दूसरे मामले की संख्या है। हो सकता है यह सही उल्लेख हो; पक्का करने से पहले जाँच लें।",
      mr: "यात दुसऱ्या प्रकरणाचा क्रमांक आहे. तो खरा संदर्भ असू शकतो; कायम करण्यापूर्वी खात्री करा.",
    },
    confusable_characters: {
      en,
      hi: "इसमें ऐसे अक्षर हैं जिन्हें OCR अक्सर अंकों की जगह पढ़ लेता है।",
      mr: "यात अशी अक्षरे आहेत जी OCR अनेकदा अंकांच्या जागी वाचते.",
    },
    name_contains_digits: {
      en,
      hi: "नामों में अंक कम ही होते हैं; यह शायद स्कैन की गड़बड़ी है।",
      mr: "नावांमध्ये अंक क्वचितच असतात; ही बहुधा स्कॅनमधील चूक आहे.",
    },
  };
  const counted: Labels = {
    reference_mismatch: {
      en,
      hi: `इस मामले की संख्या से ${n} अक्षर का अंतर है — लगभग निश्चित रूप से OCR ने ग़लत पढ़ा है।`,
      mr: `या प्रकरणाच्या क्रमांकापेक्षा ${n} अक्षरांचा फरक आहे — जवळजवळ नक्कीच OCR ने चुकीचे वाचले आहे.`,
    },
    phone_length: {
      en,
      hi: `${n} अंक हैं — भारतीय नंबर में दस होते हैं, इसलिए स्कैन में शायद कोई अंक छूट गया या दो बार आ गया। पृष्ठ देखें।`,
      mr: `${n} अंक आहेत — भारतीय क्रमांकात दहा असतात, त्यामुळे स्कॅनमध्ये बहुधा एखादा अंक सुटला किंवा दोनदा आला. पान तपासा.`,
    },
    low_ocr_confidence: {
      en,
      hi: `OCR को इस पाठ पर भरोसा कम था (सबसे कमज़ोर शब्द ${n}%)। पक्का करने से पहले पृष्ठ से मिलाएँ।`,
      mr: `OCR ला या मजकुराबद्दल खात्री नव्हती (सर्वात कमी खात्रीचा शब्द ${n}%). कायम करण्यापूर्वी पानाशी ताडून पाहा.`,
    },
  };
  const entry = has(fixed, a.code) ?? (n ? has(counted, a.code) : undefined);
  return entry ? pick(entry, lang) : en;
}

/** The five answers an integrity check can give (invariant 5). Never collapsed to a tick. */
export const VERIFICATION: Labels = {
  VERIFIED: { en: "Verified", hi: "सत्यापित", mr: "पडताळलेले" },
  MISMATCH: { en: "Mismatch", hi: "मेल नहीं खाता", mr: "जुळत नाही" },
  PENDING: { en: "Awaiting anchor", hi: "एंकर होना बाकी", mr: "अँकर होणे बाकी" },
  DISPOSED_ANCHOR_ONLY: { en: "Disposed, anchor only", hi: "निपटान हो चुका, केवल एंकर बाकी", mr: "विल्हेवाट लावली, फक्त अँकर शिल्लक" },
  UNAVAILABLE: { en: "Unavailable", hi: "उपलब्ध नहीं", mr: "उपलब्ध नाही" },
};
export const verificationLabel = (state: string, lang: Language = "en") => known(VERIFICATION, state, lang);

/** domain/integrity and infra/verification: the sentence beside the state. */
const VERIFICATION_DETAIL = textMap([
  { en: "the original file does not match its recorded digest", hi: "मूल फ़ाइल अपने दर्ज डाइजेस्ट से मेल नहीं खाती", mr: "मूळ फाइल तिच्या नोंदवलेल्या डायजेस्टशी जुळत नाही" },
  { en: "the original's record does not match its anchor", hi: "मूल फ़ाइल का अभिलेख उसके एंकर से मेल नहीं खाता", mr: "मूळ फाइलची नोंद तिच्या अँकरशी जुळत नाही" },
  { en: "the original file could not be read", hi: "मूल फ़ाइल पढ़ी नहीं जा सकी", mr: "मूळ फाइल वाचता आली नाही" },
  { en: "original kept; its anchor is not yet written", hi: "मूल फ़ाइल रखी गई है; उसका एंकर अभी नहीं लिखा गया", mr: "मूळ फाइल जतन केली आहे; तिचा अँकर अद्याप लिहिलेला नाही" },
  { en: "the original file matches its anchored digest", hi: "मूल फ़ाइल अपने एंकर किए गए डाइजेस्ट से मेल खाती है", mr: "मूळ फाइल तिच्या अँकर केलेल्या डायजेस्टशी जुळते" },
  { en: "disposed without a complete anchor and disposition record", hi: "निपटान हुआ, पर एंकर और निपटान का अभिलेख पूरा नहीं है", mr: "विल्हेवाट लावली, पण अँकर आणि विल्हेवाटीची नोंद पूर्ण नाही" },
  { en: "digest recorded; anchor not yet written", hi: "डाइजेस्ट दर्ज है; एंकर अभी नहीं लिखा गया", mr: "डायजेस्ट नोंदवला आहे; अँकर अद्याप लिहिलेला नाही" },
  { en: "anchored, but the stored bytes could not be read", hi: "एंकर हो चुका है, पर रखी गई फ़ाइल पढ़ी नहीं जा सकी", mr: "अँकर झाले आहे, पण साठवलेली फाइल वाचता आली नाही" },
  { en: "stored bytes do not match the anchored digest", hi: "रखी गई फ़ाइल एंकर किए गए डाइजेस्ट से मेल नहीं खाती", mr: "साठवलेली फाइल अँकर केलेल्या डायजेस्टशी जुळत नाही" },
  { en: "version record does not match the anchored digest", hi: "संस्करण का अभिलेख एंकर किए गए डाइजेस्ट से मेल नहीं खाता", mr: "आवृत्तीची नोंद अँकर केलेल्या डायजेस्टशी जुळत नाही" },
  { en: "disposed, but the version record does not match the anchored digest", hi: "निपटान हुआ, पर संस्करण का अभिलेख एंकर किए गए डाइजेस्ट से मेल नहीं खाता", mr: "विल्हेवाट लावली, पण आवृत्तीची नोंद अँकर केलेल्या डायजेस्टशी जुळत नाही" },
  { en: "stored bytes match SHA-256 but not the recorded SHA3-512 digest", hi: "रखी गई फ़ाइल SHA-256 से मेल खाती है, पर दर्ज SHA3-512 डाइजेस्ट से नहीं", mr: "साठवलेली फाइल SHA-256 शी जुळते, पण नोंदवलेल्या SHA3-512 डायजेस्टशी नाही" },
  { en: "stored bytes match the anchored digest", hi: "रखी गई फ़ाइल एंकर किए गए डाइजेस्ट से मेल खाती है", mr: "साठवलेली फाइल अँकर केलेल्या डायजेस्टशी जुळते" },
  { en: "filed before original files were kept: only the working copy is held", hi: "मूल फ़ाइलें रखना शुरू होने से पहले दाखिल: केवल पढ़ने की प्रति रखी है", mr: "मूळ फाइल जतन करणे सुरू होण्यापूर्वी दाखल: फक्त वाचनाची प्रत ठेवली आहे" },
  { en: "a redacted copy: it has no original file of its own", hi: "यह गोपित प्रति है: इसकी अपनी कोई मूल फ़ाइल नहीं", mr: "ही काळेकरण केलेली प्रत आहे: तिची स्वतःची मूळ फाइल नाही" },
]);
const DISPOSED_DETAIL: T = {
  en: "disposed; anchor and disposition record verified, bytes not retained",
  hi: "निपटान हो चुका; एंकर और निपटान का अभिलेख जाँचा गया, फ़ाइल नहीं रखी गई",
  mr: "विल्हेवाट लावली; अँकर आणि विल्हेवाटीची नोंद तपासली, फाइल ठेवलेली नाही",
};
export function verificationDetail(detail: string | null | undefined, lang: Language = "en"): string {
  // The API's sentence for a disposal opens with a legal judgement this screen does not repeat.
  if (detail?.endsWith(DISPOSED_DETAIL.en)) return pick(DISPOSED_DETAIL, lang);
  // An anchor the version recorded, now missing or replaced (ADR 0060). The numbers are row numbers.
  const lost = /^(original: )?the anchor recorded at row (\d+) (?:is missing|was replaced by row (\d+))$/.exec(detail ?? "");
  if (lost) {
    const [, original, row, other] = lost;
    const whose = original ? pick({ en: "The original's ", hi: "मूल फ़ाइल का ", mr: "मूळ फाइलचा " }, lang) : "";
    return whose + (other
      ? pick({ en: `anchor recorded at row ${row} was replaced by row ${other}`, hi: `पंक्ति ${row} पर दर्ज एंकर को पंक्ति ${other} से बदला गया`, mr: `ओळ ${row} वर नोंदवलेला अँकर ओळ ${other} ने बदलला गेला` }, lang)
      : pick({ en: `anchor recorded at row ${row} is missing`, hi: `पंक्ति ${row} पर दर्ज एंकर गायब है`, mr: `ओळ ${row} वर नोंदवलेला अँकर गहाळ आहे` }, lang));
  }
  return byText(VERIFICATION_DETAIL, detail, lang);
}

// ---------------------------------------------------------------- processing

/** domain/enums.JobStage, as the worker does them. */
export const STAGE: Labels = {
  queued: { en: "Waiting its turn", hi: "अपनी बारी की प्रतीक्षा में", mr: "आपल्या पाळीच्या प्रतीक्षेत" },
  validate: { en: "Checking the file", hi: "फ़ाइल जाँची जा रही है", mr: "फाइल तपासली जात आहे" },
  working_copy: { en: "Making a safe copy to read", hi: "पढ़ने के लिए सुरक्षित प्रति बनाई जा रही है", mr: "वाचनासाठी सुरक्षित प्रत तयार होत आहे" },
  ocr: { en: "Reading the pages", hi: "पृष्ठ पढ़े जा रहे हैं", mr: "पाने वाचली जात आहेत" },
  extract: { en: "Finding the details to check", hi: "जाँचने लायक विवरण खोजे जा रहे हैं", mr: "तपासण्याचे तपशील शोधले जात आहेत" },
  sign: { en: "Signing the record", hi: "अभिलेख पर हस्ताक्षर हो रहे हैं", mr: "अभिलेखावर स्वाक्षरी होत आहे" },
  anchor: { en: "Anchoring the digest", hi: "डाइजेस्ट एंकर हो रहा है", mr: "डायजेस्ट अँकर होत आहे" },
  redact: { en: "Making the redacted copy", hi: "गोपित प्रति बनाई जा रही है", mr: "काळेकरण केलेली प्रत तयार होत आहे" },
  done: { en: "Done", hi: "पूरा हुआ", mr: "पूर्ण झाले" },
};
export const stageLabel = (stage: string, lang: Language = "en") => known(STAGE, stage, lang);

const JOB_STATUS: Labels = {
  pending: { en: "waiting", hi: "प्रतीक्षा में", mr: "प्रतीक्षेत" },
  running: { en: "running", hi: "चल रहा है", mr: "सुरू आहे" },
  succeeded: { en: "done", hi: "पूरा हुआ", mr: "पूर्ण झाले" },
  failed: { en: "failed", hi: "विफल", mr: "अयशस्वी" },
};
export const jobStatusLabel = (status: string, lang: Language = "en") => known(JOB_STATUS, status, lang);

/** Why a stage stopped. Other codes name a software fault and stay as they are. */
const STAGE_ERROR: Labels = {
  attempts_exhausted: { en: "every attempt failed", hi: "हर प्रयास विफल रहा", mr: "प्रत्येक प्रयत्न अयशस्वी झाला" },
  text_source_unavailable: { en: "the page reader was not available", hi: "पृष्ठ पढ़ने वाला प्रोग्राम उपलब्ध नहीं था", mr: "पाने वाचणारा प्रोग्राम उपलब्ध नव्हता" },
  reading_stopped: { en: "reading it kept failing, so it was stopped", hi: "इसे पढ़ना बार-बार विफल हुआ, इसलिए रोक दिया गया", mr: "ते वाचणे वारंवार अयशस्वी झाले, म्हणून थांबवले" },
};
export const stageErrorText = (code: string | null | undefined, lang: Language = "en") => byCode(STAGE_ERROR, code, lang);
function byCode(map: Labels, code: string | null | undefined, lang: Language): string {
  const entry = code ? has(map, code) : undefined;
  return entry ? pick(entry, lang) : code ?? "";
}

/** Why an original is kept and not read (domain/enums.NotRead and the sanitiser's refusals). */
const NOT_READ: Labels = {
  audio_video: {
    en: "Video and audio are not read by this system. Download the original to play it.",
    hi: "यह प्रणाली वीडियो व ऑडियो नहीं पढ़ती। चलाने के लिए मूल फ़ाइल डाउनलोड करें।",
    mr: "ही प्रणाली व्हिडिओ व ऑडिओ वाचत नाही. पाहण्यासाठी किंवा ऐकण्यासाठी मूळ फाइल डाउनलोड करा.",
  },
  over_parse_limit: {
    en: "It is larger than this system reads: 50 MB for a PDF, 25 MB for an image, text file or Word document.",
    hi: "यह प्रणाली की पढ़ने की सीमा से बड़ी है: पीडीएफ़ के लिए 50 एमबी; चित्र, टेक्स्ट या Word के लिए 25 एमबी।",
    mr: "ही प्रणालीच्या वाचन मर्यादेपेक्षा मोठी आहे: पीडीएफसाठी 50 एमबी; चित्र, टेक्स्ट किंवा Word साठी 25 एमबी.",
  },
  reading_stopped: {
    en: "Reading it kept failing, so it was stopped.",
    hi: "इसे पढ़ना बार-बार विफल हुआ, इसलिए रोक दिया गया।",
    mr: "ती वाचणे वारंवार अयशस्वी झाले, म्हणून थांबवले.",
  },
  encrypted_pdf: {
    en: "The PDF needs a password to open.",
    hi: "यह पीडीएफ़ खोलने के लिए पासवर्ड चाहिए।",
    mr: "ही पीडीएफ उघडण्यासाठी पासवर्ड लागतो.",
  },
  exceeds_page_limit: {
    en: "It has more than the 200 pages this system reads.",
    hi: "इसमें 200 से अधिक पृष्ठ हैं, जो प्रणाली की पढ़ने की सीमा है।",
    mr: "यात 200 पेक्षा जास्त पाने आहेत; प्रणाली तेवढीच वाचते.",
  },
};
const NOT_READ_OTHER: T = {
  en: "A safe copy to read could not be made from it.",
  hi: "इससे पढ़ने योग्य सुरक्षित प्रति नहीं बनाई जा सकी।",
  mr: "तिच्यापासून वाचण्यायोग्य सुरक्षित प्रत तयार करता आली नाही.",
};
export const notReadReason = (code: string | null | undefined, lang: Language = "en") =>
  pick((code && has(NOT_READ, code)) || NOT_READ_OTHER, lang);

// ---------------------------------------------------------------- custody, review, disposal

const CUSTODY_STATE: Labels = {
  awaiting: { en: "Awaiting the Malkhana", hi: "मालखाने में जमा होना बाकी", mr: "मालखान्यात जमा होणे बाकी" },
  in_custody: { en: "In the Malkhana", hi: "मालखाने में", mr: "मालखान्यात" },
  out: { en: "Out", hi: "बाहर भेजी गई", mr: "बाहेर पाठवलेली" },
  released: { en: "Released", hi: "सौंप दी गई", mr: "सुपूर्द केलेली" },
  destroyed: { en: "Destroyed", hi: "नष्ट की गई", mr: "नष्ट केलेली" },
};
export const custodyStateLabel = (state: string, lang: Language = "en") => known(CUSTODY_STATE, state, lang);

/** "Room 2 · rack 4 · shelf B": where an item is kept. The names are as they were typed. */
export function custodyPlaceText(p: { room: string; rack: string | null; shelf: string | null }, lang: Language = "en"): string {
  const said = (rack: string, shelf: string) =>
    [p.room, p.rack && `${rack} ${p.rack}`, p.shelf && `${shelf} ${p.shelf}`].filter(Boolean).join(" · ");
  // The room, rack and shelf numbers are the same in both, so a paired reader gets them once.
  const r = isRegionalOnly(lang) ? regional(lang) : null;
  return r === "hi" ? said("रैक", "खाना") : r === "mr" ? said("रॅक", "कप्पा") : said("rack", "shelf");
}

const CUSTODY_MOVE: Labels = {
  received: { en: "Received into the Malkhana", hi: "मालखाने में जमा हुई", mr: "मालखान्यात जमा झाली" },
  placed: { en: "Placed", hi: "जगह पर रखी गई", mr: "जागेवर ठेवली" },
  sent_out: { en: "Sent out", hi: "बाहर भेजी गई", mr: "बाहेर पाठवली" },
  lab_received: { en: "Received at the laboratory", hi: "प्रयोगशाला में मिली", mr: "प्रयोगशाळेत मिळाली" },
  returned: { en: "Returned", hi: "वापस आई", mr: "परत आली" },
  released: { en: "Released", hi: "सौंप दी गई", mr: "सुपूर्द केली" },
  destroyed: { en: "Destroyed", hi: "नष्ट की गई", mr: "नष्ट केली" },
};
export const custodyMoveLabel = (kind: string, lang: Language = "en") => known(CUSTODY_MOVE, kind, lang);

const REVIEW_STATE: Labels = {
  pending: { en: "Not yet reviewed", hi: "समीक्षा बाकी", mr: "पुनरावलोकन बाकी" },
  accepted: { en: "Accepted", hi: "स्वीकृत", mr: "स्वीकारले" },
  doubtful: { en: "Doubtful", hi: "संदेहास्पद", mr: "संशयास्पद" },
  rejected: { en: "Rejected", hi: "अस्वीकृत", mr: "नाकारले" },
};
export const reviewStateLabel = (state: string, lang: Language = "en") => known(REVIEW_STATE, state, lang);

/** domain/review.CHECKLIST: what a reviewer looks at. */
const REVIEW_CHECK: Labels = {
  source_known: { en: "Where it came from is known and recorded", hi: "यह कहाँ से आया, यह पता है और दर्ज है", mr: "ते कोठून आले हे माहीत आहे आणि नोंदवले आहे" },
  legible: { en: "Every page is legible and complete", hi: "हर पृष्ठ पढ़ने योग्य और पूरा है", mr: "प्रत्येक पान वाचण्यायोग्य आणि पूर्ण आहे" },
  markings_present: { en: "Stamps, signatures or seals expected on it are present", hi: "अपेक्षित मुहर, हस्ताक्षर या सील मौजूद हैं", mr: "अपेक्षित शिक्के, सह्या किंवा सील त्यावर आहेत" },
  consistent_with_case: { en: "Consistent with the rest of the case record", hi: "मामले के बाकी अभिलेख से मेल खाता है", mr: "प्रकरणाच्या इतर अभिलेखाशी सुसंगत आहे" },
  no_signs_of_alteration: { en: "No visible signs of alteration or tampering", hi: "बदलाव या छेड़छाड़ के कोई निशान नहीं दिखते", mr: "बदल किंवा छेडछाडीच्या कोणत्याही खुणा दिसत नाहीत" },
};
export const reviewCheckLabel = (key: string, lang: Language = "en", given?: string) => known(REVIEW_CHECK, key, lang, given);

const DISPOSAL_BASIS: Labels = {
  erroneous_upload: { en: "erroneous upload", hi: "ग़लती से अपलोड", mr: "चुकून अपलोड" },
  superseded_original: { en: "superseded original", hi: "बदली जा चुकी मूल प्रति", mr: "बदललेली मूळ प्रत" },
  court_order: { en: "court order", hi: "न्यायालय का आदेश", mr: "न्यायालयाचा आदेश" },
  retention_expiry: { en: "retention expiry", hi: "रखने की अवधि समाप्त", mr: "जतन करण्याची मुदत संपली" },
};
export const disposalBasisLabel = (basis: string, lang: Language = "en") => known(DISPOSAL_BASIS, basis, lang);

// ---------------------------------------------------------------- whole sentences

/** Sentences the API sends with no code beside them, matched whole. */
const API_SENTENCES = textMap([
  {
    en: "Some cases you can reach are not included in the document search. You receive redacted derivatives of those, which carry no text layer — so there is nothing of yours to search, rather than results being hidden.",
    hi: "आपकी पहुँच के कुछ मामले दस्तावेज़ खोज में शामिल नहीं हैं। उनकी आपको गोपित प्रतियाँ मिलती हैं, जिनमें खोजने योग्य पाठ नहीं होता — इसलिए वहाँ खोजने को कुछ है ही नहीं; परिणाम छिपाए नहीं गए हैं।",
    mr: "तुम्हाला उपलब्ध असलेली काही प्रकरणे दस्तऐवज शोधात समाविष्ट नाहीत. त्यांच्या काळेकरण केलेल्या प्रती तुम्हाला मिळतात, ज्यांत शोधण्यायोग्य मजकूर नसतो — म्हणून तेथे शोधण्यासारखे काहीच नाही; निकाल लपवलेले नाहीत.",
  },
  {
    en: "Hash-chained in the same database; not an independent attestation (AR-4).",
    hi: "उसी डेटाबेस में हैश-शृंखला से जुड़ा है; यह स्वतंत्र प्रमाणन नहीं है (AR-4)।",
    mr: "त्याच डेटाबेसमध्ये हॅश-साखळीने जोडलेले आहे; हे स्वतंत्र प्रमाणीकरण नाही (AR-4).",
  },
  {
    en: "Procedural configuration, not statute. This build carries no statutory deadlines because none of them has a citation behind it, and the policy loader refuses a deadline with no source.",
    hi: "यह कार्यप्रणाली की सेटिंग है, क़ानून नहीं। इसमें कोई क़ानूनी समय सीमा नहीं है, क्योंकि किसी का स्रोत दर्ज नहीं है, और स्रोत के बिना समय सीमा स्वीकार नहीं की जाती।",
    mr: "ही कार्यपद्धतीची रचना आहे, कायदा नाही. यात कोणतीही कायदेशीर मुदत नाही, कारण कोणत्याही मुदतीचा स्रोत नोंदवलेला नाही, आणि स्रोताशिवाय मुदत स्वीकारली जात नाही.",
  },
  {
    en: "Counts only. Opening a case needs your post's read access or a grant for that case.",
    hi: "केवल संख्याएँ। मामला खोलने के लिए आपके पद को पढ़ने का अधिकार या उस मामले की अनुमति चाहिए।",
    mr: "फक्त संख्या. प्रकरण उघडण्यासाठी तुमच्या पदाला वाचनाचा अधिकार किंवा त्या प्रकरणाची परवानगी हवी.",
  },
  {
    en: "Prosecution after the chargesheet was filed",
    hi: "आरोप पत्र दाखिल होने के बाद अभियोजन",
    mr: "दोषारोपपत्र दाखल झाल्यानंतर खटला चालवणे",
  },
  // lib/api.ts: why a write did not go through.
  { en: "Your session has ended.", hi: "आपका सत्र समाप्त हो गया है।", mr: "तुमचे सत्र संपले आहे." },
  { en: "Not available to you.", hi: "आपके लिए उपलब्ध नहीं।", mr: "तुमच्यासाठी उपलब्ध नाही." },
  { en: "The request was refused.", hi: "अनुरोध अस्वीकार हुआ।", mr: "विनंती नाकारली गेली." },
  { en: "The API did not respond.", hi: "सर्वर ने उत्तर नहीं दिया।", mr: "सर्व्हरने उत्तर दिले नाही." },
]);
/** A fixed sentence from the API (a search note, a grant's system-written purpose, a failed
 *  write's `reason`). Text a person wrote matches nothing here and is shown as written. */
export const apiSentence = (text: string | null | undefined, lang: Language = "en") => byText(API_SENTENCES, text, lang);
