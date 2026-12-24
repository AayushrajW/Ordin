/**
 * What an audit row's action is called on a screen, in English, Hindi and Marathi. One list, so
 * the case page, the document page and the home page cannot word one act three ways.
 * An action missing here falls back to its own name, never to nothing.
 */
import { isRegionalOnly, regional, type Language } from "./i18n";

const LABELS: Record<string, { en: string; hi: string; mr: string }> = {
  case_created: { en: "registered the case", hi: "ने मामला पंजीकृत किया", mr: "यांनी प्रकरण नोंदवले" },
  case_state_changed: { en: "moved the case to its next stage", hi: "ने मामले को अगले चरण में भेजा", mr: "यांनी प्रकरण पुढील टप्प्यावर नेले" },
  document_uploaded: { en: "filed a document", hi: "ने दस्तावेज़ दाखिल किया", mr: "यांनी दस्तऐवज दाखल केला" },
  upload_started: { en: "began an upload", hi: "ने अपलोड शुरू किया", mr: "यांनी अपलोड सुरू केले" },
  upload_cancelled: { en: "gave up an upload", hi: "ने अपलोड रद्द किया", mr: "यांनी अपलोड रद्द केले" },
  upload_expired: { en: "did not finish an upload in time", hi: "ने अपलोड समय पर पूरा नहीं किया", mr: "यांनी अपलोड वेळेत पूर्ण केले नाही" },
  original_downloaded: { en: "downloaded the original file", hi: "ने मूल फ़ाइल डाउनलोड की", mr: "यांनी मूळ फाइल डाउनलोड केली" },
  proposal_declined: { en: "declined a proposal", hi: "ने एक प्रस्ताव अस्वीकार किया", mr: "यांनी एक प्रस्ताव नाकारला" },
  certificate_drafted: { en: "drafted the electronic-record certificate", hi: "ने इलेक्ट्रॉनिक अभिलेख प्रमाणपत्र का प्रारूप बनाया", mr: "यांनी इलेक्ट्रॉनिक अभिलेख प्रमाणपत्राचा मसुदा केला" },
  version_created: { en: "produced a redacted copy", hi: "ने गोपित प्रति बनाई", mr: "यांनी काळेकरण केलेली प्रत तयार केली" },
  document_viewed: { en: "viewed a page", hi: "ने पृष्ठ देखा", mr: "यांनी पृष्ठ पाहिले" },
  document_exported: { en: "exported a copy", hi: "ने प्रति निर्यात की", mr: "यांनी प्रत निर्यात केली" },
  case_exported: { en: "exported the case", hi: "ने मामला निर्यात किया", mr: "यांनी प्रकरण निर्यात केले" },
  field_verified: { en: "confirmed a value", hi: "ने विवरण की पुष्टि की", mr: "यांनी तपशिलाची खात्री केली" },
  field_entered: { en: "entered a value by hand", hi: "ने विवरण हाथ से दर्ज किया", mr: "यांनी तपशील हाताने नोंदवला" },
  document_reviewed: { en: "reviewed a document's authenticity", hi: "ने दस्तावेज़ की प्रामाणिकता की समीक्षा की", mr: "यांनी दस्तऐवजाच्या अस्सलतेचे पुनरावलोकन केले" },
  document_level_changed: { en: "changed a document's level", hi: "ने दस्तावेज़ का स्तर बदला", mr: "यांनी दस्तऐवजाचा स्तर बदलला" },
  identity_unmasked: { en: "opened a protected identity", hi: "ने संरक्षित पहचान खोली", mr: "यांनी संरक्षित ओळख उघडली" },
  disposal_recorded: { en: "recorded a disposal", hi: "ने निपटान दर्ज किया", mr: "यांनी विल्हेवाटीची नोंद केली" },
  // Read views and the prosecution grant alike: the audit row does not say which.
  grant_issued: { en: "gave access to the case", hi: "ने मामले की पहुँच दी", mr: "यांनी प्रकरणाचा प्रवेश दिला" },
  grant_revoked: { en: "ended someone's access", hi: "ने किसी की पहुँच समाप्त की", mr: "यांनी एखाद्याचा प्रवेश संपवला" },
  bundle_sent: { en: "sent a bundle to the court", hi: "ने न्यायालय को बंडल भेजा", mr: "यांनी न्यायालयाला संच पाठवला" },
  bundle_withdrawn: { en: "withdrew a court bundle", hi: "ने न्यायालय को भेजा बंडल वापस लिया", mr: "यांनी न्यायालयाचा संच मागे घेतला" },
  assignment_changed: { en: "changed who works the case", hi: "ने मामले के अधिकारी बदले", mr: "यांनी प्रकरणावर काम करणारे अधिकारी बदलले" },
  seal_break_glass: { en: "broke the seal", hi: "ने सील तोड़ी", mr: "यांनी सील तोडले" },
  diary_written: { en: "wrote in the case diary", hi: "ने केस डायरी में लिखा", mr: "यांनी केस डायरीत लिहिले" },
  diary_submitted: { en: "submitted a diary entry", hi: "ने डायरी प्रविष्टि जमा की", mr: "यांनी डायरी नोंद सादर केली" },
  diary_returned: { en: "returned a diary entry", hi: "ने डायरी प्रविष्टि लौटाई", mr: "यांनी डायरी नोंद परत पाठवली" },
  diary_locked: { en: "locked a diary entry", hi: "ने डायरी प्रविष्टि लॉक की", mr: "यांनी डायरी नोंद लॉक केली" },
  transfer_requested: { en: "asked another station to take the case", hi: "ने दूसरे थाने से मामला लेने का अनुरोध किया", mr: "यांनी दुसऱ्या पोलीस ठाण्याला प्रकरण घेण्याची विनंती केली" },
  case_transferred: { en: "accepted the case for their station", hi: "ने अपने थाने के लिए मामला स्वीकार किया", mr: "यांनी आपल्या पोलीस ठाण्यासाठी प्रकरण स्वीकारले" },
  transfer_declined: { en: "declined to take the case", hi: "ने मामला लेने से मना किया", mr: "यांनी प्रकरण घेण्यास नकार दिला" },
  transfer_cancelled: { en: "withdrew a transfer request", hi: "ने स्थानांतरण का अनुरोध वापस लिया", mr: "यांनी हस्तांतरण विनंती मागे घेतली" },
  person_recorded: { en: "recorded a person on the case", hi: "ने मामले में एक व्यक्ति दर्ज किया", mr: "यांनी प्रकरणात एका व्यक्तीची नोंद केली" },
  person_withdrawn: { en: "withdrew a person's record", hi: "ने एक व्यक्ति का अभिलेख वापस लिया", mr: "यांनी एका व्यक्तीची नोंद मागे घेतली" },
  custody_recorded: { en: "recorded an item's custody", hi: "ने वस्तु की अभिरक्षा दर्ज की", mr: "यांनी वस्तूच्या ताब्याची नोंद केली" },
  view_as_started: { en: "began viewing as someone else", hi: "ने किसी और के रूप में देखना शुरू किया", mr: "यांनी दुसऱ्या व्यक्तीच्या नजरेतून पाहणे सुरू केले" },
  view_as_ended: { en: "stopped viewing as someone else", hi: "ने किसी और के रूप में देखना बंद किया", mr: "यांनी दुसऱ्या व्यक्तीच्या नजरेतून पाहणे थांबवले" },
  ocr_training_requested: { en: "asked for the OCR training set", hi: "ने OCR प्रशिक्षण संग्रह बनाने का अनुरोध किया", mr: "यांनी OCR प्रशिक्षण संच तयार करण्याची विनंती केली" },
  ocr_training_built: { en: "built the OCR training set", hi: "ने OCR प्रशिक्षण संग्रह बनाया", mr: "यांनी OCR प्रशिक्षण संच तयार केला" },
  ocr_training_purged: { en: "deleted the OCR training set", hi: "ने OCR प्रशिक्षण संग्रह मिटाया", mr: "यांनी OCR प्रशिक्षण संच काढून टाकला" },
  proposal_made: { en: "sent an act for a second person's approval", hi: "ने एक कार्य दूसरे व्यक्ति की मंज़ूरी के लिए भेजा", mr: "यांनी एक कार्यवाही दुसऱ्या व्यक्तीच्या मंजुरीसाठी पाठवली" },
  proposal_approved: { en: "approved another administrator's proposal", hi: "ने दूसरे प्रशासक का प्रस्ताव मंज़ूर किया", mr: "यांनी दुसऱ्या प्रशासकाचा प्रस्ताव मंजूर केला" },
  proposal_withdrawn: { en: "withdrew a proposal", hi: "ने प्रस्ताव वापस लिया", mr: "यांनी प्रस्ताव मागे घेतला" },
};

export function actionLabel(action: string, lang: Language = "en"): string {
  const label = LABELS[action];
  if (!label) return action.replace(/_/g, " ");
  // It follows a name ("Rahul Desai filed a document"), so a paired reader gets one
  // sentence, in English: two joined would leave the second without its subject.
  const r = isRegionalOnly(lang) ? regional(lang) : null;
  return r === "mr" ? label.mr : r === "hi" ? label.hi : label.en;
}
