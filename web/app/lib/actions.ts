/**
 * What an audit row's action is called on a screen, in English and Hindi. One list, so
 * the case page, the document page and the home page cannot word one act three ways.
 * An action missing here falls back to its own name, never to nothing.
 */
import type { Language } from "./i18n";

const LABELS: Record<string, { en: string; hi: string }> = {
  case_created: { en: "registered the case", hi: "ने मुक़दमा पंजीबद्ध किया" },
  case_state_changed: { en: "moved the case to its next stage", hi: "ने मुक़दमे का चरण बदला" },
  document_uploaded: { en: "filed a document", hi: "ने दस्तावेज़ दाखिल किया" },
  version_created: { en: "produced a redacted copy", hi: "ने संपादित प्रति बनाई" },
  document_viewed: { en: "viewed a page", hi: "ने पृष्ठ देखा" },
  document_exported: { en: "exported a copy", hi: "ने प्रति निर्यात की" },
  case_exported: { en: "exported the case", hi: "ने मुक़दमा निर्यात किया" },
  field_verified: { en: "confirmed a value", hi: "ने मान की पुष्टि की" },
  field_entered: { en: "entered a value by hand", hi: "ने मान स्वयं दर्ज किया" },
  document_reviewed: { en: "reviewed a document's authenticity", hi: "ने प्रामाणिकता समीक्षा की" },
  document_level_changed: { en: "changed a document's level", hi: "ने दस्तावेज़ का स्तर बदला" },
  identity_unmasked: { en: "opened a protected identity", hi: "ने संरक्षित पहचान खोली" },
  disposal_recorded: { en: "recorded a disposal", hi: "ने निपटान दर्ज किया" },
  // Read views and the prosecution grant alike: the audit row does not say which.
  grant_issued: { en: "gave access to the case", hi: "ने मुक़दमे की पहुँच दी" },
  grant_revoked: { en: "ended someone's access", hi: "ने पहुँच समाप्त की" },
  bundle_sent: { en: "sent a bundle to the court", hi: "ने न्यायालय को बंडल भेजा" },
  bundle_withdrawn: { en: "withdrew a court bundle", hi: "ने न्यायालय बंडल वापस लिया" },
  assignment_changed: { en: "changed who works the case", hi: "ने विवेचक बदले" },
  seal_break_glass: { en: "broke the seal", hi: "ने मुहर तोड़ी" },
  diary_written: { en: "wrote in the case diary", hi: "ने केस डायरी में लिखा" },
  diary_submitted: { en: "submitted a diary entry", hi: "ने डायरी प्रविष्टि प्रस्तुत की" },
  diary_returned: { en: "returned a diary entry", hi: "ने डायरी प्रविष्टि लौटाई" },
  diary_locked: { en: "locked a diary entry", hi: "ने डायरी प्रविष्टि लॉक की" },
  transfer_requested: { en: "asked another station to take the case", hi: "ने मुक़दमा अन्य थाने को भेजने का अनुरोध किया" },
  case_transferred: { en: "accepted the case for their station", hi: "ने मुक़दमा अपने थाने हेतु स्वीकार किया" },
  transfer_declined: { en: "declined to take the case", hi: "ने मुक़दमा लेने से मना किया" },
  transfer_cancelled: { en: "withdrew a transfer request", hi: "ने स्थानांतरण अनुरोध वापस लिया" },
  custody_recorded: { en: "recorded an item's custody", hi: "ने अभिरक्षा प्रविष्टि की" },
};

export function actionLabel(action: string, lang: Language = "en"): string {
  const label = LABELS[action];
  if (!label) return action.replace(/_/g, " ");
  return lang === "hi" ? label.hi : label.en;
}
