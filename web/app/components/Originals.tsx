/**
 * The file as it arrived (E1, ADR 0050): its digest and state beside the working copy's,
 * the download, and what stands where the pages would be when a file was not read.
 * No state; nothing here decides anything.
 */
import type { Integrity, Version } from "../lib/api";
import { isRegionalOnly, pick, regional, regionalText, type Language, type Text } from "../lib/i18n";
import { sizeLabel } from "../lib/size";
import { IconClock, IconDoc, IconLock } from "./icons";
import { when } from "./ui";

const words = (lang: Language) => {
  const r = regional(lang);
  return (en: string, hi: string, mr: string) => (r && isRegionalOnly(lang) ? regionalText({ en, hi, mr }, r) : en);
};

type State = Integrity["state"];
const STATE: Record<State, { chip: string; text: Text }> = {
  VERIFIED: { chip: "chip-verified", text: { en: "Verified", hi: "सत्यापित", mr: "सत्यापित" } },
  PENDING: { chip: "chip-signal", text: { en: "Awaiting anchor", hi: "एंकर लंबित", mr: "अँकर प्रलंबित" } },
  MISMATCH: { chip: "chip-danger", text: { en: "Mismatch", hi: "मेल नहीं खाता", mr: "जुळत नाही" } },
  DISPOSED_ANCHOR_ONLY: { chip: "chip-draft", text: { en: "Disposed, anchor only", hi: "निस्तारित, केवल एंकर", mr: "निकाली, फक्त अँकर" } },
  UNAVAILABLE: { chip: "chip-caution", text: { en: "Unavailable", hi: "उपलब्ध नहीं", mr: "उपलब्ध नाही" } },
};

/** Why there is nothing to read, for each reason the API gives. */
const NOT_READ: Record<string, Text> = {
  audio_video: {
    en: "Video and audio are not read by this system. Download the original to play it.",
    hi: "यह प्रणाली वीडियो व ऑडियो नहीं पढ़ती। चलाने के लिए मूल फ़ाइल डाउनलोड करें।",
    mr: "ही प्रणाली व्हिडिओ व ऑडिओ वाचत नाही. पाहण्यासाठी किंवा ऐकण्यासाठी मूळ फाइल डाउनलोड करा.",
  },
  over_parse_limit: {
    en: "It is larger than this system reads: 50 MB for a PDF, 25 MB for an image, text file or Word document.",
    hi: "यह प्रणाली की पढ़ने की सीमा से बड़ी है: पीडीएफ़ हेतु 50 एमबी; चित्र, टेक्स्ट या Word हेतु 25 एमबी।",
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
const OTHER_REASON: Text = {
  en: "A safe copy to read could not be made from it.",
  hi: "इससे पढ़ने योग्य सुरक्षित प्रति नहीं बनाई जा सकी।",
  mr: "तिच्यापासून वाचण्यायोग्य सुरक्षित प्रत तयार करता आली नाही.",
};
/** For a screen the API does not tell the reason to (review, court). */
const UNTOLD: Text = {
  en: "This file has no pages to show here: it is kept as it arrived, or its reading copy is still being prepared.",
  hi: "यहाँ दिखाने को कोई पृष्ठ नहीं: फ़ाइल जैसी आई वैसी रखी है, या उसकी पढ़ने की प्रति अभी तैयार हो रही है।",
  mr: "येथे दाखवण्यासाठी पाने नाहीत: फाइल जशी आली तशी जतन केली आहे, किंवा तिची वाचनाची प्रत अजून तयार होत आहे.",
};

export function NoPagesHere({ lang = "en" }: { lang?: Language }) {
  return (
    <div className="grid min-h-[18rem] place-items-center bg-paper-100 px-6 py-12 text-center">
      <div className="max-w-md">
        <span aria-hidden className="tile-assurance mx-auto h-14 w-14 rounded-2xl"><IconLock className="h-7 w-7" /></span>
        <p className="mt-4 text-sm leading-relaxed text-ink-700">{pick(UNTOLD, lang)}</p>
      </div>
    </div>
  );
}

/** Stands where the page would be, instead of an empty viewer. */
export function NoPages({ state, reason, lang = "en", children }: {
  state: "pending" | "not_read"; reason: string | null; lang?: Language; children?: React.ReactNode;
}) {
  const t = words(lang);
  const pending = state === "pending";
  const why = (reason && NOT_READ[reason]) || OTHER_REASON;
  return (
    <div className="grid min-h-[24rem] place-items-center bg-paper-100 px-6 py-12 text-center">
      <div className="max-w-md">
        <span aria-hidden className={`${pending ? "tile-upload" : "tile-assurance"} mx-auto h-14 w-14 rounded-2xl`}>
          {pending ? <IconClock className="h-7 w-7" /> : <IconLock className="h-7 w-7" />}
        </span>
        <p className="mt-4 font-display text-[1.25rem] font-semibold tracking-tight text-ink-900">
          {pending
            ? pick({ en: "Kept. A copy to read is being prepared", hi: "रखी गई। पढ़ने की प्रति तैयार हो रही है", mr: "जतन केली. वाचनाची प्रत तयार होत आहे" }, lang)
            : pick({ en: "Kept exactly as it arrived, not read", hi: "ज्यों की त्यों रखी गई, पढ़ी नहीं गई", mr: "जशी आली तशी जतन केली, वाचली नाही" }, lang)}
        </p>
        {!pending && <p className="mt-2 text-sm leading-relaxed text-ink-700">{t(why.en, why.hi, why.mr ?? why.hi)}</p>}
        <p className="mt-2 text-[0.8125rem] leading-relaxed text-ink-500">
          {pending
            ? t("The pages appear here by themselves.", "पृष्ठ यहाँ स्वयं दिखेंगे।", "पाने येथे आपोआप दिसतील.")
            : t(
                "No text or details were taken from it, so search does not look inside it. Its digest is anchored like any other document's.",
                "इससे कोई पाठ या विवरण नहीं लिया गया, इसलिए खोज इसके भीतर नहीं देखती। इसका डाइजेस्ट अन्य दस्तावेज़ों की तरह एंकर होता है।",
                "तिच्यातून कोणताही मजकूर किंवा तपशील घेतलेला नाही, म्हणून शोध तिच्या आत पाहत नाही. तिचा डायजेस्ट इतर दस्तऐवजांप्रमाणेच अँकर केला जातो.",
              )}
        </p>
        {children && <div className="mt-5">{children}</div>}
      </div>
    </div>
  );
}

/** Drawn only for a verified original: the API refuses any other (`GET .../original`). */
export function DownloadOriginal({ version, integrity, allowed, lang = "en" }: {
  version: Version; integrity: Integrity | null; allowed: boolean; lang?: Language;
}) {
  const t = words(lang);
  const original = integrity?.original;
  if (!allowed || !original?.kept) return null;
  if (original.state === "PENDING") {
    return (
      <p className="text-[0.8125rem] text-ink-500">
        {t("The original can be downloaded once it is anchored.", "एंकर होने पर मूल फ़ाइल डाउनलोड की जा सकेगी।", "अँकर झाल्यावर मूळ फाइल डाउनलोड करता येईल.")}
      </p>
    );
  }
  if (original.state !== "VERIFIED") return null;
  return (
    <div>
      <a href={`/takeaway/original/${version.id}`} className="btn-primary">
        <IconDoc className="h-4 w-4" />
        {t("Download original", "मूल फ़ाइल डाउनलोड करें", "मूळ फाइल डाउनलोड करा")}
        {original.size != null && ` · ${sizeLabel(original.size)}`}
      </a>
      <p className="mt-2 text-[0.75rem] leading-relaxed text-ink-500">
        {t(
          "The sender's own file. Nothing was removed from it and it was not scanned for malware. The download is recorded.",
          "भेजने वाले की अपनी फ़ाइल। इससे कुछ हटाया नहीं गया और इसका मैलवेयर स्कैन नहीं हुआ है। डाउनलोड दर्ज होता है।",
          "पाठवणाऱ्याची स्वतःची फाइल. तिच्यातून काहीही काढलेले नाही आणि तिचे मालवेअर स्कॅन झालेले नाही. डाउनलोडची नोंद होते.",
        )}
      </p>
    </div>
  );
}

function Row({ title, state = null, digest = null, seq, at, size, note, lang }: {
  title: string; state?: State | null; digest?: string | null; seq?: number | null; at?: string | null;
  size?: string | null; note?: string; lang: Language;
}) {
  const t = words(lang);
  const facts = [size, seq != null ? `${t("Anchor row", "एंकर पंक्ति", "अँकर ओळ")} #${seq}` : null, at ? when(at) : null].filter(Boolean);
  return (
    <div className="py-3">
      <dt className="flex items-center justify-between gap-2 text-[0.8125rem] font-semibold text-ink-900">
        {title}
        {state && <span className={STATE[state].chip}>{pick(STATE[state].text, lang)}</span>}
      </dt>
      <dd className="mt-1.5 space-y-1 text-[0.75rem] text-ink-500">
        {note && <p className="leading-relaxed">{note}</p>}
        {digest && <p className="mono break-all text-ink-700">SHA-256 {digest}</p>}
        {facts.length > 0 && <p className="num">{facts.join(" · ")}</p>}
      </dd>
    </div>
  );
}

/** Both digests, one above the other. Not drawn for a redacted copy: it has no original. */
export function OriginalCard({ version, integrity, allowed, lang = "en" }: {
  version: Version; integrity: Integrity; allowed: boolean; lang?: Language;
}) {
  const t = words(lang);
  const original = integrity.original;
  if (!original || version.is_derivative) return null;
  const reading = version.reading?.state ?? "ready";
  const known = Boolean(original.sha256);
  const arrived = t("Original, as it arrived", "मूल फ़ाइल, जैसी आई", "मूळ फाइल, जशी आली तशी");
  // The overall state covers both. With the original verified, anything else is the
  // working copy's; otherwise the API does not say how the copy stands on its own.
  const copyState = !known || original.state === "VERIFIED" ? integrity.state : null;
  return (
    <section className="surface px-5 py-4" aria-labelledby="original-heading">
      <div className="flex items-center gap-3">
        <span aria-hidden className="tile-documents h-9 w-9"><IconDoc className="h-4 w-4" /></span>
        <h2 id="original-heading" className="font-mono text-[0.68rem] font-medium uppercase tracking-[0.12em] text-ink-500">
          {pick({ en: "Original and working copy", hi: "मूल फ़ाइल व कार्य प्रति", mr: "मूळ फाइल व कार्यप्रत" }, lang)}
        </h2>
      </div>
      <dl className="mt-1 divide-y divide-paper-200">
        {known ? (
          <Row lang={lang} title={arrived} state={original.state} digest={original.sha256} seq={original.anchor_seq} at={original.anchored_at}
               size={original.size != null ? `${(original.kind ?? "").toUpperCase()} ${sizeLabel(original.size)}`.trim() : null} />
        ) : (
          <Row lang={lang} title={arrived}
               note={t("Not kept: this version was filed before original files were kept.", "नहीं रखी गई: यह संस्करण मूल फ़ाइलें रखे जाने से पहले दाखिल हुआ था।", "जतन केलेली नाही: मूळ फाइल जतन करणे सुरू होण्यापूर्वी ही आवृत्ती दाखल झाली.")} />
        )}
        {reading === "ready" ? (
          <Row lang={lang} title={t("Working copy, made safe to read", "कार्य प्रति, पढ़ने हेतु सुरक्षित की गई", "कार्यप्रत, वाचनासाठी सुरक्षित केलेली")}
               state={copyState} digest={integrity.sha256} seq={integrity.anchor_seq} at={integrity.anchored_at} />
        ) : (
          <Row lang={lang} title={t("Working copy", "कार्य प्रति", "कार्यप्रत")}
               note={reading === "pending"
                 ? t("Being prepared.", "तैयार हो रही है।", "तयार होत आहे.")
                 : t("None: this file is kept and not read.", "नहीं है: यह फ़ाइल रखी गई है, पढ़ी नहीं गई।", "नाही: ही फाइल जतन केली आहे, वाचलेली नाही.")} />
        )}
      </dl>
      <DownloadOriginal version={version} integrity={integrity} allowed={allowed} lang={lang} />
    </section>
  );
}
