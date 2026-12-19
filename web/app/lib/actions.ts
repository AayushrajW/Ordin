/**
 * What an audit row's action is called on a screen, in English, Hindi and Marathi. One list, so
 * the case page, the document page and the home page cannot word one act three ways.
 * An action missing here falls back to its own name, never to nothing.
 */
import { isRegionalOnly, regional, type Language } from "./i18n";

const LABELS: Record<string, { en: string; hi: string; mr: string }> = {
  case_created: { en: "registered the case", hi: "ने मुक़दमा पंजीबद्ध किया", mr: "प्रकरण नोंदवले" },
  case_state_changed: { en: "moved the case to its next stage", hi: "ने मुक़दमे का चरण बदला", mr: "प्रकरण पुढील टप्प्यावर नेले" },
  document_uploaded: { en: "filed a document", hi: "ने दस्तावेज़ दाखिल किया", mr: "दस्तऐवज दाखल केला" },
  upload_started: { en: "began an upload", hi: "ने अपलोड आरंभ किया", mr: "अपलोड सुरू केले" },
  upload_cancelled: { en: "gave up an upload", hi: "ने अपलोड रद्द किया", mr: "अपलोड रद्द केले" },
  upload_expired: { en: "did not finish an upload in time", hi: "ने अपलोड समय पर पूरा नहीं किया", mr: "अपलोड वेळेत पूर्ण केले नाही" },
  original_downloaded: { en: "downloaded the original file", hi: "ने मूल फ़ाइल डाउनलोड की", mr: "मूळ फाइल डाउनलोड केली" },
  version_created: { en: "produced a redacted copy", hi: "ने संपादित प्रति बनाई", mr: "काळेकरण केलेली प्रत तयार केली" },
  document_viewed: { en: "viewed a page", hi: "ने पृष्ठ देखा", mr: "पृष्ठ पाहिले" },
  document_exported: { en: "exported a copy", hi: "ने प्रति निर्यात की", mr: "प्रत निर्यात केली" },
  case_exported: { en: "exported the case", hi: "ने मुक़दमा निर्यात किया", mr: "प्रकरण निर्यात केले" },
  field_verified: { en: "confirmed a value", hi: "ने मान की पुष्टि की", mr: "मूल्याची खात्री केली" },
  field_entered: { en: "entered a value by hand", hi: "ने मान स्वयं दर्ज किया", mr: "मूल्य स्वतः नोंदवले" },
  document_reviewed: { en: "reviewed a document's authenticity", hi: "ने प्रामाणिकता समीक्षा की", mr: "दस्तऐवजाच्या अस्सलतेचे पुनरावलोकन केले" },
  document_level_changed: { en: "changed a document's level", hi: "ने दस्तावेज़ का स्तर बदला", mr: "दस्तऐवजाचा स्तर बदलला" },
  identity_unmasked: { en: "opened a protected identity", hi: "ने संरक्षित पहचान खोली", mr: "संरक्षित ओळख उघडली" },
  disposal_recorded: { en: "recorded a disposal", hi: "ने निपटान दर्ज किया", mr: "निकालीची नोंद केली" },
  // Read views and the prosecution grant alike: the audit row does not say which.
  grant_issued: { en: "gave access to the case", hi: "ने मुक़दमे की पहुँच दी", mr: "प्रकरणाचा प्रवेश दिला" },
  grant_revoked: { en: "ended someone's access", hi: "ने पहुँच समाप्त की", mr: "एखाद्याचा प्रवेश संपवला" },
  bundle_sent: { en: "sent a bundle to the court", hi: "ने न्यायालय को बंडल भेजा", mr: "न्यायालयाला संच पाठवला" },
  bundle_withdrawn: { en: "withdrew a court bundle", hi: "ने न्यायालय बंडल वापस लिया", mr: "न्यायालयाचा संच मागे घेतला" },
  assignment_changed: { en: "changed who works the case", hi: "ने विवेचक बदले", mr: "प्रकरणावर काम करणारे अधिकारी बदलले" },
  seal_break_glass: { en: "broke the seal", hi: "ने मुहर तोड़ी", mr: "मोहोर तोडली" },
  diary_written: { en: "wrote in the case diary", hi: "ने केस डायरी में लिखा", mr: "केस डायरीत लिहिले" },
  diary_submitted: { en: "submitted a diary entry", hi: "ने डायरी प्रविष्टि प्रस्तुत की", mr: "डायरी नोंद सादर केली" },
  diary_returned: { en: "returned a diary entry", hi: "ने डायरी प्रविष्टि लौटाई", mr: "डायरी नोंद परत पाठवली" },
  diary_locked: { en: "locked a diary entry", hi: "ने डायरी प्रविष्टि लॉक की", mr: "डायरी नोंद लॉक केली" },
  transfer_requested: { en: "asked another station to take the case", hi: "ने मुक़दमा अन्य थाने को भेजने का अनुरोध किया", mr: "दुसऱ्या पोलीस ठाण्याला प्रकरण घेण्याची विनंती केली" },
  case_transferred: { en: "accepted the case for their station", hi: "ने मुक़दमा अपने थाने हेतु स्वीकार किया", mr: "आपल्या पोलीस ठाण्यासाठी प्रकरण स्वीकारले" },
  transfer_declined: { en: "declined to take the case", hi: "ने मुक़दमा लेने से मना किया", mr: "प्रकरण घेण्यास नकार दिला" },
  transfer_cancelled: { en: "withdrew a transfer request", hi: "ने स्थानांतरण अनुरोध वापस लिया", mr: "हस्तांतरण विनंती मागे घेतली" },
  person_recorded: { en: "recorded a person on the case", hi: "ने मामले में एक व्यक्ति दर्ज किया", mr: "प्रकरणात एका व्यक्तीची नोंद केली" },
  person_withdrawn: { en: "withdrew a person's record", hi: "ने एक व्यक्ति का अभिलेख वापस लिया", mr: "एका व्यक्तीची नोंद मागे घेतली" },
  custody_recorded: { en: "recorded an item's custody", hi: "ने अभिरक्षा प्रविष्टि की", mr: "वस्तूच्या ताब्याची नोंद केली" },
};

export function actionLabel(action: string, lang: Language = "en"): string {
  const label = LABELS[action];
  if (!label) return action.replace(/_/g, " ");
  // A one-line label: the regional text only for a reader who chose that language alone.
  const r = isRegionalOnly(lang) ? regional(lang) : null;
  return r === "mr" ? label.mr : r === "hi" ? label.hi : label.en;
}
