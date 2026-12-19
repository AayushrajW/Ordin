/**
 * What a refused case registration says, wherever the new-case form sits (the home page,
 * the upload page). One list, so the two cannot drift apart.
 */
import { pick, type Language, type Text } from "./i18n";

export const CASE_REGISTRATION_ERROR_TEXT: Record<string, Text> = {
  badreference: {
    en: "A case reference needs 3 to 64 characters. Nothing was registered.",
    hi: "मामला संख्या में 3 से 64 अक्षर होने चाहिए। कुछ भी पंजीकृत नहीं हुआ।",
    mr: "प्रकरण क्रमांकात 3 ते 64 अक्षरे हवीत. काहीही नोंदवले गेले नाही.",
  },
  referenceused: {
    en: "That reference is already in use. Nothing was registered.",
    hi: "यह मामला संख्या पहले से उपयोग में है। कुछ भी पंजीकृत नहीं हुआ।",
    mr: "हा प्रकरण क्रमांक आधीच वापरात आहे. काहीही नोंदवले गेले नाही.",
  },
  rankbelow: {
    en: "An IT Act case is investigated by an Inspector or above (IT Act 2000, s.78), and registering it would make you its investigator. Ask the station writer or the SHO to register it. Nothing was registered.",
    hi: "आईटी अधिनियम के मामले की जाँच निरीक्षक या उससे ऊपर का अधिकारी करता है (IT Act 2000, s.78), और इसे पंजीकृत करने से आप ही इसके जाँच अधिकारी बन जाएँगे। थाना लेखक या थाना प्रभारी से पंजीकृत करवाएँ। कुछ भी पंजीकृत नहीं हुआ।",
    mr: "आयटी कायद्याच्या प्रकरणाचा तपास निरीक्षक किंवा त्यावरील अधिकारी करतात (IT Act 2000, s.78), आणि ते नोंदवल्यास तुम्हीच त्याचे तपास अधिकारी व्हाल. ठाणे लेखनिक किंवा ठाणे प्रभारी अधिकाऱ्यांना नोंदवायला सांगा. काहीही नोंदवले गेले नाही.",
  },
  unreadablecase: {
    en: "You could not open a case registered like that - a sealed case needs sealed-records clearance. Nothing was registered.",
    hi: "इस तरह पंजीकृत मामला आप स्वयं नहीं खोल पाएँगे - सीलबंद मामले के लिए सीलबंद अभिलेखों की मंज़ूरी चाहिए। कुछ भी पंजीकृत नहीं हुआ।",
    mr: "असे नोंदवलेले प्रकरण तुम्ही स्वतः उघडू शकणार नाही - सीलबंद प्रकरणासाठी सीलबंद अभिलेखांची मंजुरी हवी. काहीही नोंदवले गेले नाही.",
  },
  refused: {
    en: "That was refused. Nothing was registered.",
    hi: "यह अस्वीकार हुआ। कुछ भी पंजीकृत नहीं हुआ।",
    mr: "हे नाकारले गेले. काहीही नोंदवले गेले नाही.",
  },
  viewingas: {
    en: "You are viewing as someone else, which is read-only. Stop viewing (the banner at the top) to make changes.",
    hi: "आप किसी और के रूप में देख रहे हैं, जिसमें केवल पढ़ा जा सकता है। बदलाव करने के लिए ऊपर की पट्टी से इसे बंद करें।",
    mr: "तुम्ही दुसऱ्या व्यक्तीच्या नजरेतून पाहत आहात; यात फक्त वाचता येते. बदल करण्यासाठी वरील पट्टीतून ते थांबवा.",
  },
  postmaynot: {
    en: "Your post does not register cases. A writer, investigating officer or station house officer does.",
    hi: "आपका पद मामले पंजीकृत नहीं करता। यह लेखक, जाँच अधिकारी या थाना प्रभारी करते हैं।",
    mr: "तुमचे पद प्रकरणे नोंदवत नाही. ते लेखनिक, तपास अधिकारी किंवा ठाणे प्रभारी अधिकारी करतात.",
  },
  input: {
    en: "That request looked wrong. Nothing was registered.",
    hi: "अनुरोध ठीक नहीं था। कुछ भी पंजीकृत नहीं हुआ।",
    mr: "विनंती योग्य नव्हती. काहीही नोंदवले गेले नाही.",
  },
  session: {
    en: "Your session has ended. Sign in again.",
    hi: "आपका सत्र समाप्त हो गया है। फिर से साइन इन करें।",
    mr: "तुमचे सत्र संपले आहे. पुन्हा साइन इन करा.",
  },
  unreachable: {
    en: "The API did not respond.",
    hi: "सर्वर ने उत्तर नहीं दिया।",
    mr: "सर्व्हरने उत्तर दिले नाही.",
  },
};

/** The English alone, for a screen that has not yet moved to `caseRegistrationError`. */
export const CASE_REGISTRATION_ERRORS: Record<string, string> = Object.fromEntries(
  Object.entries(CASE_REGISTRATION_ERROR_TEXT).map(([code, text]) => [code, text.en]),
);

/** An unknown code says it was refused, which is what happened. */
export function caseRegistrationError(code: string, lang: Language = "en"): string {
  const known = Object.hasOwn(CASE_REGISTRATION_ERROR_TEXT, code) ? code : "refused";
  return pick(CASE_REGISTRATION_ERROR_TEXT[known], lang);
}
