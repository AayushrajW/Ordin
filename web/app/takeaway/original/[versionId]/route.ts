/**
 * The file exactly as it arrived, streamed through so the browser never talks to the API.
 *
 * Like takeaway/version, a refusal says something: the API's code becomes a sentence here.
 * The length is passed on, so a download that stops short shows as a failed one.
 */
import { cookies } from "next/headers";

import { parseLanguage, pick, type Text } from "../../../lib/i18n";
import { UUID } from "../../../lib/uploadProxy";

const API_ORIGIN = process.env.ORDIN_API_ORIGIN ?? "http://127.0.0.1:8000";
const PASSED_ON = ["content-type", "content-disposition", "content-length", "x-ordin-sha256", "x-content-type-options"];

const REASONS: Record<string, Text> = {
  "not_exportable:DISPOSED_ANCHOR_ONLY": {
    en: "This version was disposed, so its original is no longer held. The anchor and the disposal record remain.",
    hi: "यह संस्करण निस्तारित हो चुका है, इसलिए इसकी मूल फ़ाइल अब नहीं है। एंकर व निस्तारण अभिलेख बने रहते हैं।",
    mr: "ही आवृत्ती निकाली काढली आहे, म्हणून तिची मूळ फाइल आता ठेवलेली नाही. अँकर व निकालीची नोंद राहते.",
  },
  "not_exportable:MISMATCH": {
    en: "The original does not match its anchored digest and was NOT handed over.",
    hi: "मूल फ़ाइल अपने एंकर किए गए डाइजेस्ट से मेल नहीं खाती, इसलिए नहीं दी गई।",
    mr: "मूळ फाइल तिच्या अँकर केलेल्या डायजेस्टशी जुळत नाही, म्हणून ती दिली नाही.",
  },
  "not_exportable:PENDING": {
    en: "The original is not anchored yet. It can be downloaded once it is.",
    hi: "मूल फ़ाइल अभी एंकर नहीं हुई है। एंकर होने पर डाउनलोड की जा सकेगी।",
    mr: "मूळ फाइल अद्याप अँकर झालेली नाही. अँकर झाल्यावर ती डाउनलोड करता येईल.",
  },
  original_not_kept: {
    en: "This version was filed before original files were kept. Only the working copy is held.",
    hi: "यह संस्करण तब दाखिल हुआ था जब मूल फ़ाइलें नहीं रखी जाती थीं। केवल कार्य प्रति उपलब्ध है।",
    mr: "मूळ फाइल जतन करणे सुरू होण्यापूर्वी ही आवृत्ती दाखल झाली. फक्त कार्यप्रत उपलब्ध आहे.",
  },
  identity_masked: {
    en: "Open the protected identity first, with a reason.",
    hi: "पहले कारण लिखकर संरक्षित पहचान खोलें।",
    mr: "आधी कारण लिहून संरक्षित ओळख उघडा.",
  },
  viewing_as_read_only: {
    en: "You are viewing as someone else. Stop viewing to download.",
    hi: "आप किसी और के रूप में देख रहे हैं। डाउनलोड के लिए वह बंद करें।",
    mr: "तुम्ही दुसऱ्या व्यक्तीच्या नजरेतून पाहत आहात. डाउनलोड करण्यासाठी ते थांबवा.",
  },
};
const NOT_YOURS: Text = { en: "Not available to you.", hi: "आपके लिए उपलब्ध नहीं।", mr: "तुमच्यासाठी उपलब्ध नाही." };
const UNVERIFIED: Text = {
  en: "The original could not be verified just now, so it was not handed over.",
  hi: "मूल फ़ाइल की अभी जाँच नहीं हो सकी, इसलिए नहीं दी गई।",
  mr: "मूळ फाइलची आत्ता पडताळणी होऊ शकली नाही, म्हणून ती दिली नाही.",
};

export async function GET(_request: Request, { params }: { params: Promise<{ versionId: string }> }) {
  const { versionId } = await params;
  if (!UUID.test(versionId)) return new Response(null, { status: 404 });
  const jar = await cookies();
  const token = jar.get("ordin_session")?.value;
  let upstream: Response | null = null;
  try {
    upstream = await fetch(`${API_ORIGIN}/versions/${versionId}/original`, {
      headers: token ? { cookie: `ordin_session=${token}` } : {},
      cache: "no-store",
    });
  } catch {
    // Said below, as a check that could not be made.
  }
  if (!upstream?.ok) {
    const body = (await upstream?.json().catch(() => null)) as { detail?: unknown } | null;
    const reason = REASONS[String(body?.detail ?? "")] ?? ([401, 404].includes(upstream?.status ?? 0) ? NOT_YOURS : UNVERIFIED);
    return new Response(pick(reason, parseLanguage(jar.get("ordin_lang")?.value)), {
      status: upstream?.status ?? 502,
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    });
  }
  const headers = new Headers({ "cache-control": "no-store, private" });
  for (const name of PASSED_ON) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(upstream.body, { status: 200, headers });
}
