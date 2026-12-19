/**
 * Why the API refused what was typed (a 422), as one of this app's own codes, and what the
 * refusals every screen shares say.
 *
 * Only the error's `type` is read, never its message or any value: the API does not echo
 * what was typed, and nothing from a response body reaches a screen (invariant 12).
 */
import { pick, type Language, type Text } from "./i18n";

export const FULL_AADHAAR_TEXT: Text = {
  en: "That text holds a full Aadhaar number. Write only its last four digits. Nothing was saved.",
  hi: "इसमें पूरा आधार नंबर लिखा है। केवल उसके अंतिम चार अंक लिखें। कुछ भी सहेजा नहीं गया।",
  mr: "यात पूर्ण आधार क्रमांक लिहिला आहे. फक्त त्याचे शेवटचे चार अंक लिहा. काहीही जतन केले नाही.",
};
/** The English alone, for a screen that has not yet moved to `FULL_AADHAAR_TEXT`. */
export const FULL_AADHAAR = FULL_AADHAAR_TEXT.en;

/** The refusals that mean the same on every screen. A screen whose own sentence says more
 *  ("Nothing was recorded") keeps its own, in its own map, and looks there first. */
const SHARED: Record<string, Text> = {
  refused: {
    en: "That was refused. Nothing changed.",
    hi: "यह अस्वीकार हुआ। कुछ भी नहीं बदला।",
    mr: "हे नाकारले गेले. काहीही बदलले नाही.",
  },
  session: {
    en: "Your session has ended. Sign in again.",
    hi: "आपका सत्र समाप्त हो गया है। फिर से साइन इन करें।",
    mr: "तुमचे सत्र संपले आहे. पुन्हा साइन इन करा.",
  },
  unreachable: {
    en: "The server did not respond.",
    hi: "सर्वर ने उत्तर नहीं दिया।",
    mr: "सर्व्हरने उत्तर दिले नाही.",
  },
  rate: {
    en: "Too many requests in a short time. Wait a moment and try again.",
    hi: "कम समय में बहुत अधिक अनुरोध हुए। थोड़ा रुककर फिर प्रयास करें।",
    mr: "कमी वेळात खूप विनंत्या झाल्या. थोडे थांबून पुन्हा प्रयत्न करा.",
  },
  viewingas: {
    en: "You are viewing as someone else, which is read-only. Stop viewing (the banner at the top) to make changes.",
    hi: "आप किसी और के रूप में देख रहे हैं, जिसमें केवल पढ़ा जा सकता है। बदलाव करने के लिए ऊपर की पट्टी से इसे बंद करें।",
    mr: "तुम्ही दुसऱ्या व्यक्तीच्या नजरेतून पाहत आहात; यात फक्त वाचता येते. बदल करण्यासाठी वरील पट्टीतून ते थांबवा.",
  },
  fullaadhaar: FULL_AADHAAR_TEXT,
};

/** A refusal code in words: the screen's own sentence, else the shared one, else "refused". */
export function refusalText(code: string, lang: Language = "en", own: Record<string, Text> = {}): string {
  const text = (Object.hasOwn(own, code) && own[code]) || (Object.hasOwn(SHARED, code) && SHARED[code])
    || (Object.hasOwn(own, "refused") && own.refused) || SHARED.refused;
  return pick(text, lang);
}

export async function typedRefusal(response: Response, otherwise: string): Promise<string> {
  const body = (await response.json().catch(() => null)) as { detail?: unknown } | null;
  const errors = Array.isArray(body?.detail) ? (body.detail as { type?: unknown }[]) : [];
  return errors.some((e) => e?.type === "full_aadhaar") ? "fullaadhaar" : otherwise;
}
