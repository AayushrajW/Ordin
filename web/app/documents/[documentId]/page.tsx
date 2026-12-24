/**
 * The document workbench.
 *
 * Three panes. Left: the extracted fields, each with the OCR engine's own confidence and
 * any consistency anomaly the system found — a reference one character away from the
 * case it is filed in, a phone number with a digit missing — and, where it can, a
 * suggested correction a person may accept. Centre: the page, rendered, verified and
 * watermarked on the server, with the selected field's words highlighted. Right: the
 * integrity verdict, the OCR record, and the custody trail.
 *
 * `?mode=redact` turns the same screen into a redaction preview: every region the
 * detection engine found — labelled, repeated in the narrative, matched through an OCR
 * error, or caught by a pattern — drawn over the page before anything is burned.
 *
 * **Nothing here decides anything.** Every write is a form post the API re-authorizes.
 * A suggestion is a button that records a human value under the name of whoever presses
 * it; the system proposes and a person commits (invariant 9). The page works with
 * scripting disabled: selection and mode live in the URL.
 */
import { Suspense } from "react";
import { cookies } from "next/headers";
import Shell, { PageHeader } from "../../components/Shell";
import {
  IconAlert,
  IconChain,
  IconCheck,
  IconChecklist,
  IconClock,
  IconDoc,
  IconEye,
  IconLock,
  IconPen,
  IconPulse,
  IconRedact,
  IconSpark,
  IconUpload,
  IconX,
} from "../../components/icons";
import { Confidence, Empty, Notice, TechnicalDetails, TrustStrip, relative, when } from "../../components/ui";
import { docClassLabel } from "../../lib/docClass";
import { getDictionaryTerm, isPaired, isRegionalOnly, parseLanguage, pick, regional, regionalText, type Language, type Text } from "../../lib/i18n";
import {
  apiAnswers,
  currentSubject,
  get,
  type Activity,
  type DisposalPending,
  type DocumentRecord,
  type ExtractedField,
  type Integrity,
  type OcrText,
  type Processing,
  type PlanFinding,
  type RedactionPlan,
  type SpanBoxes,
  type Version,
  type VersionProgress,
} from "../../lib/api";
import { LEVELS, levelHint, levelLabel } from "../../lib/levels";
import { DocumentBrief } from "../../components/DocumentBrief";
import type { DocumentBriefData } from "../../lib/briefTypes";
import UnmaskForm from "../../components/UnmaskForm";
import AutoRefresh from "../../components/AutoRefresh";
import ProcessingPanel from "../../components/ProcessingPanel";
import { DownloadOriginal, NoPages, OriginalCard } from "../../components/Originals";
import { actionLabel } from "../../lib/actions";
import { FULL_AADHAAR } from "../../lib/refusals";
import LawLink from "../../law/LawLink";
import { language, loadLanguage, msg, rich, tx } from "../../lib/tr";
import { fieldLabel, verificationDetail, apiSentence, anomalyText } from "../../lib/labels";

export const dynamic = "force-dynamic";

/** English, or the regional language alone for a regional-only reader. Paired readers
 *  see English here, as they always have; `pick` is used where they see both. */
function tr(lang: Language, en: string, hi: string, mr: string): string {
  const r = regional(lang);
  return r && isRegionalOnly(lang) ? regionalText({ en, hi, mr }, r) : en;
}

const ERRORS: Record<string, string> = {
  refused: msg("Not available to you. Nothing was changed."),
  nothingtoreprocess: msg("No stage of this version has run out of attempts, so there is nothing to retry."),
  session: msg("Your session has ended. Choose an identity."),
  unreachable: msg("The API did not respond."),
  input: msg("That entry looked wrong. Nothing was written."),
  rate: msg("Too many requests in a short time. Wait a moment and try again."),
  nothinglocated:
    msg("Nothing identifying could be located on the page, so no derivative was made. A copy that removed nothing must never be handed on as redacted."),
  alreadyopen: msg("You can already open this case, so there is nothing to declare."),
  // A disposal refused for these two reasons used to report "alreadyopen".
  lockeddiary: msg("This is a locked case-diary entry. It is superseded by a correction, never disposed of. Nothing was changed."),
  alreadydisposed: msg("This version was already disposed. Nothing was changed."),
  viewingas: msg("You are viewing as someone else, which is read-only. Stop viewing (the banner at the top) to make changes."),
  postmaynot: msg("Your post does not do that here. Nothing was changed."),
  fullaadhaar: FULL_AADHAAR,
  reason: msg("Write the reason: at least 10 characters for a level, 20 to open an identity. Nothing was changed."),
  masked: msg("Open the protected identity first, with a reason. Nothing was changed."),
  belowfloor: msg("This kind of document, in this case, cannot be held at that level. Nothing was changed."),
  levelsame: msg("The document is already at that level."),
  confirm: msg("The confirmation did not match the version. Nothing was destroyed."),
  orderreference: msg("Give the order reference, 3 to 80 characters. Nothing was proposed."),
  orderreferencerequired: msg("Give the order reference, 3 to 80 characters. Nothing was proposed."),
  proposalpending: msg("A disposal of this version is already waiting for a decision. Nothing was changed."),
  proposalexpired: msg("That proposal waited more than seven days and has expired. Nothing was destroyed."),
  proposallapsed: msg("The case has moved, or the proposer no longer holds the post, so the proposal has lapsed. Nothing was destroyed."),
  proposaldone: msg("That proposal was already decided or withdrawn. Nothing was changed."),
  secondperson: msg("The person who proposed a disposal cannot also approve it. Nothing was destroyed."),
  notyours: msg("Only the person who proposed it can withdraw it. Nothing was changed."),
  notanchored:
    msg("This version has no anchor yet, so it cannot be disposed. Destroying bytes that were never attested to leaves an absence nobody can explain."),
};

const BASIS_LABEL: Record<string, string> = {
  erroneous_upload: msg("Erroneous upload"),
  superseded_original: msg("Superseded original"),
  court_order: msg("Court order"),
  retention_expiry: msg("Retention expiry (no retention schedule is configured in this build)"),
};

const humanKey = (key: string) => fieldLabel(key, language());

const RULES: Record<string, string> = {
  "propagate.exact": msg("Exact mention"),
  "propagate.ocr_tolerant": msg("Matched through an OCR error"),
  "propagate.partial_name": msg("Name referred to again in the text"),
  "propagate.address_street": msg("Street address fragment"),
  "pattern.aadhaar.verhoeff": msg("Aadhaar number · checksum valid"),
  "pattern.aadhaar.ocr_repaired": msg("Aadhaar number · misread repaired"),
  "pattern.aadhaar_shaped": msg("Aadhaar-shaped number"),
  "pattern.mobile_in": msg("Mobile number"),
  "pattern.email": msg("E-mail address"),
  "pattern.pan": "PAN",
  "pattern.vehicle_in": msg("Vehicle registration"),
};

const KIND_TONE: Record<string, { ring: string; chip: string; label: string }> = {
  name: { ring: "ring-danger-500", chip: "chip-danger", label: "Name" },
  address: { ring: "ring-caution-500", chip: "chip-caution", label: msg("Address") },
  phone: { ring: "ring-signal-500", chip: "chip-signal", label: msg("Phone") },
  aadhaar: { ring: "ring-accent-400", chip: "chip-accent", label: msg("Aadhaar") },
  pan: { ring: "ring-accent-400", chip: "chip-accent", label: "PAN" },
  email: { ring: "ring-signal-500", chip: "chip-signal", label: "E-mail" },
  vehicle: { ring: "ring-ink-500", chip: "chip-draft", label: msg("Vehicle") },
  other: { ring: "ring-ink-500", chip: "chip-draft", label: msg("Other") },
};

const sourceLabel = (source: string | null) =>
  !source ? "Pattern" : source.startsWith("party:") ? tx("Case party · {0}", source.slice(6)) : humanKey(source);

const ACTIONS: Record<string, { label: string; icon: React.ReactNode }> = {
  field_verified: { label: msg("committed a value"), icon: <IconCheck className="h-3.5 w-3.5" /> },
  field_entered: { label: msg("entered a value by hand"), icon: <IconPen className="h-3.5 w-3.5" /> },
  document_viewed: { label: msg("viewed the page"), icon: <IconEye className="h-3.5 w-3.5" /> },
  document_uploaded: { label: msg("filed the document"), icon: <IconUpload className="h-3.5 w-3.5" /> },
  version_created: { label: msg("produced a redacted derivative"), icon: <IconRedact className="h-3.5 w-3.5" /> },
  document_exported: { label: msg("exported a copy"), icon: <IconEye className="h-3.5 w-3.5" /> },
  original_downloaded: { label: msg("downloaded the original file"), icon: <IconDoc className="h-3.5 w-3.5" /> },
  certificate_drafted: { label: msg("drafted the electronic-record certificate"), icon: <IconDoc className="h-3.5 w-3.5" /> },
  // Not "lawful": a disposal is one officer choosing a basis from a list, checked
  // against nothing. Lawfulness is a legal finding, like admissibility.
  disposal_recorded: { label: msg("recorded a disposal"), icon: <IconLock className="h-3.5 w-3.5" /> },
};

const INTEGRITY: Record<Integrity["state"], { tone: string; icon: React.ReactNode; title: string }> = {
  VERIFIED: { tone: "border-verified-100 bg-verified-50 text-verified-700", icon: <IconCheck className="h-5 w-5" />, title: msg("Verified") },
  PENDING: { tone: "border-signal-100 bg-signal-50 text-signal-700", icon: <IconClock className="h-5 w-5" />, title: msg("Awaiting anchor") },
  MISMATCH: { tone: "border-danger-100 bg-danger-50 text-danger-700", icon: <IconX className="h-5 w-5" />, title: msg("Mismatch — possible tampering") },
  DISPOSED_ANCHOR_ONLY: { tone: "border-ink-200 bg-ink-100 text-ink-700", icon: <IconLock className="h-5 w-5" />, title: msg("Disposed (basis recorded)") },
  UNAVAILABLE: { tone: "border-caution-100 bg-caution-50 text-caution-700", icon: <IconAlert className="h-5 w-5" />, title: msg("Unavailable") },
};

/** The integrity card in deep colour, so the state is read before anything else on the
 * right. White text throughout; every background is 600 or darker. Presentation only. */
const INTEGRITY_CARD: Record<Integrity["state"], string> = {
  VERIFIED: "from-verified-700 via-verified-800 to-verified-900",
  PENDING: "from-signal-600 via-signal-700 to-signal-900",
  MISMATCH: "from-danger-600 via-danger-700 to-danger-900",
  DISPOSED_ANCHOR_ONLY: "from-slate-600 via-slate-700 to-slate-900",
  UNAVAILABLE: "from-caution-700 via-caution-800 to-caution-900",
};

/** A small titled card header with its area tile. Presentation only. */
/**
 * The five integrity states as the briefing speaks them to a Hindi or Marathi reader
 * (invariant 5): a disposed document is not a mismatched one, and a pending anchor is not
 * an unavailable one, in any language.
 */
const INTEGRITY_SPOKEN: Record<"hi" | "mr", Record<string, string>> = {
  hi: {
    VERIFIED: "सत्यापित",
    MISMATCH: "मेल नहीं खाता",
    DISPOSED_ANCHOR_ONLY: "विधिवत निपटाया गया, केवल एंकर की जाँच",
    PENDING: "एंकर लंबित",
    UNAVAILABLE: "उपलब्ध नहीं",
    unknown: "अज्ञात",
    checking: "अभी जाँची जा रही है",
  },
  mr: {
    VERIFIED: "सत्यापित",
    MISMATCH: "जुळत नाही",
    DISPOSED_ANCHOR_ONLY: "विधिवत निकाली, फक्त अँकरची तपासणी",
    PENDING: "अँकर प्रलंबित",
    UNAVAILABLE: "उपलब्ध नाही",
    unknown: "अज्ञात",
    checking: "अजून तपासली जात आहे",
  },
};

function CardHead({ tile, icon, label }: { tile: string; icon: React.ReactNode; label: string }) {
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden className={`${tile} h-9 w-9`}>{icon}</span>
      <p className="font-mono text-[0.68rem] font-medium uppercase tracking-[0.12em] text-ink-500">{label}</p>
    </div>
  );
}

/** Group consecutive identical (actor, action) rows: forty views read as one line. */
function grouped(rows: Activity[]) {
  const out: (Activity & { count: number })[] = [];
  for (const row of rows) {
    const last = out.at(-1);
    if (last && last.actor === row.actor && last.action === row.action) last.count += 1;
    else out.push({ ...row, count: 1 });
  }
  return out;
}

function Box({ b, w, h, className, style }: {
  b: { x0: number; y0: number; x1: number; y1: number }; w: number; h: number;
  className: string; style?: React.CSSProperties;
}) {
  return (
    <span
      aria-hidden
      className={`pointer-events-none absolute ${className}`}
      style={{
        left: `${(b.x0 / w) * 100}%`, top: `${(b.y0 / h) * 100}%`,
        width: `${((b.x1 - b.x0) / w) * 100}%`, height: `${((b.y1 - b.y0) / h) * 100}%`,
        ...style,
      }}
    />
  );
}

function FieldCard({
  f, selected, href, here, versionId, lang = "en", canWrite = true,
}: { f: ExtractedField; selected: boolean; href: string; here: string; versionId: string; lang?: Language; canWrite?: boolean }) {
  const warnings = f.anomalies.filter((a) => a.severity === "warning");
  const infos = f.anomalies.filter((a) => a.severity === "info");
  const verified = f.status === "verified";

  const fieldLabel = (function() {
    const k = f.field_key.toLowerCase();
    if (isRegionalOnly(lang)) {
      const r = regional(lang) === "mr" ? 1 : 0;
      if (k.includes("fir") || k.includes("complaint")) return ["प्रथम सूचना रिपोर्ट (FIR) संख्या", "प्रथम खबरी अहवाल (FIR) क्रमांक"][r];
      if (k.includes("police_station") || k.includes("ps")) return ["संबंधित थाना", "संबंधित पोलीस ठाणे"][r];
      if (k.includes("act") || k.includes("section")) return ["उल्लिखित धाराएँ", "नमूद कलमे"][r];
      if (k.includes("complainant")) return ["वादी / शिकायतकर्ता", "फिर्यादी / तक्रारदार"][r];
      if (k.includes("victim")) return ["पीड़िता / आहत", "पीडित / जखमी"][r];
      if (k.includes("accused")) return ["नामित अभियुक्त / आरोपी", "नाव असलेले आरोपी"][r];
      if (k.includes("witness")) return ["स्वतंत्र गवाह / साक्षी", "स्वतंत्र साक्षीदार"][r];
      if (k.includes("date") || k.includes("time")) return ["घटना दिनांक व समय", "घटनेची तारीख व वेळ"][r];
      if (k.includes("place") || k.includes("location") || k.includes("seizure")) return ["घटना स्थल / बरामदगी स्थान", "घटनास्थळ / जप्तीचे ठिकाण"][r];
      if (k.includes("io") || k.includes("officer")) return ["विवेचना अधिकारी (IO)", "तपास अधिकारी (IO)"][r];
    }
    return humanKey(f.field_key);
  })();

  if (f.superseded) {
    // Kept, not deleted: the machine's reading is the evidence the extractor erred.
    return (
      <li className="rounded-2xl border border-dashed border-paper-300 bg-paper-100 px-4 py-2.5">
        <p className="flex items-center justify-between gap-3 text-[0.75rem] text-ink-500">
          <span>{tr(lang, "Machine read", "मशीन द्वारा पठित", "यंत्राने वाचलेले")} <span className="mono text-ink-500 line-through decoration-ink-300">{f.value}</span></span>
          <span className="shrink-0">{tr(lang, "superseded by a person", "मानव द्वारा संशोधित", "व्यक्तीने दुरुस्त केलेले")}</span>
        </p>
      </li>
    );
  }
  const flagged = !verified && warnings.length > 0;
  // **Compact unless selected.** Every card used to carry its provider, span, pattern,
  // three buttons and two lines of fine print, so one field filled the column and five
  // needed a long scroll. Unselected fields are now rows; the selected one opens.
  if (!selected) {
    return (
      <li>
        <a
          href={href}
          className={`group flex items-center gap-3 rounded-2xl border border-l-4 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(18,22,63,0.04)] transition hover:-translate-y-px hover:border-sky-300 hover:shadow-card ${
            flagged ? "border-caution-200 border-l-caution-400" : verified ? "border-paper-300/80 border-l-verified-400" : "border-paper-300/80 border-l-paper-400"
          }`}
        >
          <span className="min-w-0 flex-1">
            <span className="block font-mono text-[0.66rem] font-medium uppercase tracking-[0.1em] text-ink-400">{fieldLabel}</span>
            <span className={`block truncate text-[0.9rem] font-semibold ${flagged ? "text-caution-700" : "text-ink-900"}`}>{f.value}</span>
          </span>
          {verified ? (
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-verified-50 text-verified-600" title={tx("Verified")}>
              <IconCheck className="h-3.5 w-3.5" />
            </span>
          ) : flagged ? (
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-caution-50 text-caution-600" title={tx("Needs a closer look")}>
              <IconAlert className="h-3.5 w-3.5" />
            </span>
          ) : (
            <span className="h-2 w-2 shrink-0 rounded-full bg-paper-400" title={tx("Draft")} />
          )}
        </a>
      </li>
    );
  }

  return (
    <li className={`overflow-hidden rounded-2xl border bg-white shadow-lift ring-1 ${flagged ? "border-caution-300 ring-caution-200" : "border-accent-300 ring-accent-200/70"}`}>
      <div className={`h-1 w-full bg-gradient-to-r ${flagged ? "from-caution-300 to-caution-500" : verified ? "from-verified-300 to-verified-500" : "from-accent-300 to-accent-500"}`} aria-hidden />
      <div className="px-5 pb-3 pt-4">
        <div className="flex items-start justify-between gap-3">
          <p className="text-[0.8125rem] font-semibold text-ink-500">{fieldLabel}</p>
          {verified ? (
            <span className="chip-verified"><IconCheck className="h-3 w-3" /> {tr(lang, "Verified", "सत्यापित", "पडताळलेले")}</span>
          ) : flagged ? (
            <span className="chip-caution"><IconAlert className="h-3 w-3" /> {tr(lang, "Check", "जाँचें", "तपासा")}</span>
          ) : (
            <span className="chip-draft">{tr(lang, "Draft", "प्रारूप", "मसुदा")}</span>
          )}
        </div>
        <p className={`mt-1.5 break-words font-display text-[1.35rem] font-semibold leading-snug tracking-tight ${flagged ? "text-caution-700" : "text-ink-900"}`}>
          {f.value}
        </p>
        {f.field_key.startsWith("statutory_reference") && <LawLink value={f.value} lang={lang} />}
        <div className="mt-1.5">
          {f.source === "human" ? (
            <span className="flex items-center gap-1 text-[0.75rem] text-ink-500"><IconPen className="h-3 w-3" /> {tr(lang, "Entered by a person", "व्यक्ति द्वारा प्रविष्ट", "व्यक्तीने नोंदवलेले")}</span>
          ) : (
            <Confidence value={f.ocr_confidence} lang={lang} />
          )}
        </div>
      </div>

      {!verified && warnings.map((a) => (
        <div key={a.code} className="border-l-4 border-t border-caution-100 border-l-caution-400 bg-caution-50/70 px-5 py-3">
          <p className="flex gap-2 text-[0.8125rem] leading-relaxed text-caution-800">
            <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {anomalyText(a, language())}
          </p>
          {a.suggestion && (
            <form method="post" action="/actions/field" className="mt-2">
              <input type="hidden" name="intent" value="enter" />
              <input type="hidden" name="version_id" value={versionId} />
              <input type="hidden" name="field_key" value={f.field_key} />
              <input type="hidden" name="value" value={a.suggestion} />
              <input type="hidden" name="next" value={here} />
              <button type="submit" className="btn-quiet w-full justify-between py-1.5 text-[0.8125rem]">
                <span className="flex items-center gap-1.5"><IconSpark className="h-3.5 w-3.5 text-accent-500" /> {tr(lang, "Use suggested value", "सुझाया गया मान दर्ज करें", "सुचवलेले मूल्य नोंदवा")}</span>
                <span className="mono font-semibold text-ink-900">{a.suggestion}</span>
              </button>
            </form>
          )}
        </div>
      ))}
      {!verified && infos.map((a) => (
        <p key={a.code} className="border-l-4 border-t border-signal-100 border-l-signal-400 bg-signal-50/70 px-5 py-3 text-[0.8125rem] leading-relaxed text-signal-700">
          {anomalyText(a, language())}
        </p>
      ))}

      <div className="border-t border-paper-200 bg-paper-100/60 px-5 py-3.5">
        {!canWrite && !verified ? (
          <p className="text-[0.8125rem] text-ink-500">{tx("Awaiting an investigating officer. Your post reads this value and does not confirm it.")}</p>
        ) : !verified ? (
          <div className="space-y-2">
            <div className="flex gap-2">
              <form method="post" action="/actions/field" className="flex-1">
                <input type="hidden" name="intent" value="verify" />
                <input type="hidden" name="field_id" value={f.id} />
                <input type="hidden" name="next" value={here} />
                {/* "Confirm & eSign" named a real service; confirming signs nothing - it
                    is an attributed update plus an audit row. */}
                <button type="submit" className="btn-primary w-full py-2 text-[0.8125rem]">
                  <IconCheck className="h-4 w-4" /> {isPaired(lang) ? pick({ en: "Confirm", hi: "पुष्टि", mr: "खात्री" }, lang) : tr(lang, "Confirm", "पुष्टि करें", "खात्री करा")}
                </button>
              </form>
              <form method="post" action="/actions/field">
                <input type="hidden" name="intent" value="enter" />
                <input type="hidden" name="version_id" value={versionId} />
                <input type="hidden" name="field_key" value={f.field_key} />
                <input type="hidden" name="value" value="[DISCARDED / REJECTED]" />
                <input type="hidden" name="next" value={here} />
                <button type="submit" className="btn-quiet px-3 py-2 text-[0.8125rem] text-danger-700 hover:border-danger-500/40 hover:bg-danger-50" title={tr(lang, "Reject this reading", "अस्वीकार", "हे वाचन नाकारा")}>
                  <IconX className="h-3.5 w-3.5" /> {tr(lang, "Reject", "अस्वीकार", "नाकारा")}
                </button>
              </form>
            </div>
            {/* **Edit used to edit nothing**: it re-submitted the machine's own value as
                a human entry, with no input. It now opens one, pre-filled. The machine's
                reading is kept as the evidence the extractor erred. */}
            <details className="group rounded-xl border border-paper-300 bg-white">
              <summary className="flex cursor-pointer items-center gap-1.5 px-3 py-2 text-[0.8125rem] font-semibold text-ink-700">
                <IconPen className="h-3.5 w-3.5" /> {tr(lang, "Correct the value", "मान संशोधित करें", "मूल्य दुरुस्त करा")}
              </summary>
              <form method="post" action="/actions/field" className="space-y-2 border-t border-paper-200 px-3 py-2.5">
                <input type="hidden" name="intent" value="enter" />
                <input type="hidden" name="version_id" value={versionId} />
                <input type="hidden" name="field_key" value={f.field_key} />
                <input type="hidden" name="next" value={here} />
                <input name="value" required defaultValue={f.value} className="field text-sm" aria-label={tx("Corrected {0}", fieldLabel)} />
                <button type="submit" className="btn-primary w-full py-1.5 text-[0.8125rem]">
                  {tr(lang, "Record corrected value", "संशोधित मान दर्ज करें", "दुरुस्त मूल्य नोंदवा")}
                </button>
              </form>
            </details>
          </div>
        ) : (
          <p className="flex items-center gap-1.5 text-[0.8125rem] text-verified-700">
            <IconCheck className="h-3.5 w-3.5" /> {tr(lang, "Confirmed by a named person.", "नामित व्यक्ति द्वारा पुष्टि।", "नामनिर्दिष्ट व्यक्तीने खात्री केली.")}
          </p>
        )}
        <details className="mt-2.5 text-[0.75rem]">
          <summary className="cursor-pointer font-medium text-ink-500 hover:text-ink-800">{tr(lang, "Where this came from", "विवरण", "हे कुठून आले")}</summary>
          <dl className="mt-2 grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-1">
            <dt className="text-ink-400">{tr(lang, "Provider", "प्रदाता", "प्रदाता")}</dt>
            <dd className="mono text-ink-700">{f.provider ?? "—"}{f.model ? ` · ${f.model}` : ""}</dd>
            <dt className="text-ink-400">{tr(lang, "Source span", "मूल स्थान", "मूळ स्थान")}</dt>
            <dd className="mono text-ink-700">
              {f.source_span_start === null ? tr(lang, "none — typed by a person", "मानव प्रविष्टि", "नाही — व्यक्तीने टाइप केलेले") : tx("chars {0}–{1}", f.source_span_start, f.source_span_end)}
            </dd>
            <dt className="text-ink-400">{tr(lang, "Method", "पैटर्न", "पद्धत")}</dt>
            <dd className="text-ink-700">{f.source === "human" ? tx("typed by a person") : f.confidence === null ? "—" : tx("deterministic pattern")}</dd>
          </dl>
          <p className="mt-2 leading-relaxed text-ink-500">
            {tr(lang, "Confirming records your name against this value and appends a hash-chained audit row. Nothing is signed.", "पुष्टि करने पर आपका नाम इस मान के साथ दर्ज होता है; कोई हस्ताक्षर नहीं होता।", "खात्री केल्यावर या मूल्यासोबत तुमचे नाव नोंदवले जाते आणि हॅश-साखळीतील एक लेखापरीक्षण नोंद जोडली जाते. कशावरही स्वाक्षरी होत नाही.")}
          </p>
        </details>
      </div>
    </li>
  );
}

function PlanPanel({ plan, versionId, here }: { plan: RedactionPlan | null; versionId: string; here: string }) {
  if (!plan) return <Empty title={tx("Preview unavailable")} />;
  const regions = plan.findings.reduce((n, f) => n + f.boxes.length, 0);
  const byKind = plan.findings.reduce<Record<string, number>>((acc, f) => ({ ...acc, [f.kind]: (acc[f.kind] ?? 0) + 1 }), {});
  const narrative = plan.findings.filter((f) => !f.labelled).length;
  return (
    <div className="space-y-4">
      <div className="panel border-t-4 border-t-rose-300/80">
        <div className="px-5 py-4">
          <div className="flex items-center gap-3">
            <span aria-hidden className="tile-alerts h-9 w-9"><IconRedact className="h-4 w-4" /></span>
            <p className="eyebrow">{tx("Redaction preview")}</p>
          </div>
          <p className="num mt-3 font-display text-[2.2rem] font-semibold leading-none tracking-tight text-ink-900">
            {plan.findings.length} <span className="text-base font-medium text-ink-500">{rich("mentions · {0} regions", regions)}</span>
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {Object.entries(byKind).map(([kind, n]) => (
              <span key={kind} className="chip-ink">{tx(KIND_TONE[kind]?.label ?? kind)} · {n}</span>
            ))}
          </div>
          {narrative > 0 && (
            <p className="mt-3 text-[0.8125rem] leading-relaxed text-ink-600">
              {rich("{0} of these are outside the labelled fields — repeated in the narrative, matched through an OCR error, or caught by a pattern. Field-only redaction would have left them readable.", <span className="font-semibold text-accent-700">{narrative}</span>)}
            </p>
          )}
        </div>
        <form method="post" action="/actions/field" className="border-t border-paper-300 bg-paper-100 px-5 py-4">
          <input type="hidden" name="intent" value="redact" />
          <input type="hidden" name="version_id" value={versionId} />
          <input type="hidden" name="next" value={here} />
          <button type="submit" disabled={regions === 0} className="btn-primary w-full">
            <IconRedact className="h-4 w-4" />{" "}{rich("Burn {0} regions into a new version", regions)}
          </button>
          <p className="mt-2 text-center text-[0.75rem] leading-snug text-ink-500">
            {tx("Content removed, page rasterised, container rebuilt. The original is untouched.")}
          </p>
        </form>
      </div>

      <ul className="space-y-2">
        {plan.findings.map((f: PlanFinding, i) => (
          <li key={i} className="surface flex items-center gap-3 rounded-2xl px-4 py-3 transition hover:shadow-lift">
            <span className={KIND_TONE[f.kind]?.chip ?? "chip-draft"}>{tx(KIND_TONE[f.kind]?.label ?? f.kind)}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[0.8125rem] font-semibold text-ink-800">{tx(RULES[f.rule_id] ?? f.rule_id)}</span>
              <span className="block truncate text-[0.75rem] text-ink-500">
                {sourceLabel(f.source)} · {f.labelled ? tx("labelled line") : tx("elsewhere on the page")}
              </span>
            </span>
            <span className="num text-[0.75rem] text-ink-500">{Math.round(f.confidence * 100)}%</span>
          </li>
        ))}
      </ul>
      {plan.unlocated > 0 && (
        <Notice tone="caution" title={tx("{0} found in the text but not on the page", plan.unlocated)}>
          {tx("The OCR record has no word box for them, so they cannot be burned out. Read the page yourself before handing the derivative on.")}
        </Notice>
      )}
      <p className="px-1 text-[0.75rem] leading-relaxed text-ink-500">
        {tx("Found from the case's recorded parties, the labelled fields and identifier patterns. A name nobody recorded and no pattern describes is not found — there is no entity recognition in this build (accepted risk AR-6).")}
      </p>
    </div>
  );
}

/** Above this the verdict is drawn when it arrives instead of holding the page back. */
const CHECK_WITH_PAGE_BYTES = 25 * 1024 * 1024;

function IntegrityCard({ integrity, version }: { integrity: Integrity; version: Version }) {
  return (
    <div className={`relative overflow-hidden rounded-3xl bg-gradient-to-br px-5 py-5 text-white shadow-lift ${INTEGRITY_CARD[integrity.state]}`}>
      <div aria-hidden className="hero-grid pointer-events-none absolute inset-0" />
      <div aria-hidden className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-white/10 blur-2xl" />
      <div className="relative flex items-center gap-3">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-white/15 ring-1 ring-white/25">{INTEGRITY[integrity.state].icon}</span>
        <div className="min-w-0">
          <p className="font-mono text-[0.66rem] font-medium uppercase tracking-[0.14em] text-white/80">{tx("Integrity · checked now")}</p>
          <p className="font-display text-[1.45rem] font-semibold leading-tight tracking-tight">{tx(INTEGRITY[integrity.state].title)}</p>
        </div>
      </div>
      <p className="relative mt-3 text-[0.8125rem] leading-relaxed text-white/90">{verificationDetail(integrity.detail, language())}.</p>
      <dl className="relative mt-3 space-y-1.5 border-t border-white/15 pt-3 text-[0.8125rem]">
        <div className="flex justify-between gap-2">
          <dt className="opacity-70">SHA-256</dt>
          <dd className="mono font-semibold">{integrity.sha256.slice(0, 16)}…</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="opacity-70">{tx("Version")}</dt>
          <dd className="font-semibold">v{version.version_no} ({version.is_derivative ? tx("Redacted") : tx("Original")})</dd>
        </div>
        {/* "Ledger anchor: TX-0000042" dressed a row number in a
            distributed-ledger costume. `anchor_seq` is a bigint identity
            column in `anchor_record` in this system's own Postgres; calling
            it a transaction id invites the reader to believe a second party
            witnessed it. Shown as what it is. */}
        <div className="flex justify-between gap-2">
          <dt className="opacity-70">{tx("Anchor row")}</dt>
          <dd className="mono font-semibold">
            {integrity.anchor_seq ? `#${integrity.anchor_seq}` : tx("Pending")}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="opacity-70">{tx("Status")}</dt>
          <dd className="font-semibold">{integrity.state === "VERIFIED" ? tx("Verified") : integrity.state}</dd>
        </div>
        {integrity.anchored_at && (
          <div className="flex justify-between gap-2">
            <dt className="opacity-70">{tx("Anchored")}</dt>
            <dd>{relative(integrity.anchored_at, language())}</dd>
          </div>
        )}
      </dl>
      <p className="relative mt-2 text-[0.75rem] leading-snug text-white/85">{apiSentence(integrity.note, language())}</p>
      <p className="mono relative mt-2 break-all rounded-lg bg-black/15 px-2.5 py-1.5 text-[0.72rem] text-white/90">{integrity.sha256}</p>
      {/* CLAUDE.md, by name: "The local hash-chain is not a blockchain...
          only the Fabric adapter may use ledger or chain vocabulary." This
          read "anchored to the immutable ledger" two lines under
          {'{'}integrity.note{'}'}, which is the API saying the opposite - that the
          anchor store is hash-chained in the same database as the records it
          attests to and is not an independent attestation (AR-4). The panel
          contradicted itself, and the more impressive half was the false one. */}
      <div className="relative mt-3 rounded-xl bg-white/10 px-3 py-2 text-[0.75rem] leading-relaxed text-white/90 ring-1 ring-white/15">
        {tx("Document bytes are never placed on the anchor store; it holds digests, identifiers and timestamps only. The store is a hash chain in this system’s own database, so it detects alteration after the fact — it does not prevent it, and it is not witnessed by anyone else.")}
      </div>
    </div>
  );
}

type LateVerdict = { verdict: Promise<Integrity | null>; version: Version; allowed: boolean; lang: Language };

/** Said when a check was asked for and no answer came: nothing is known, so nothing is claimed. */
function NotChecked({ lang }: { lang: Language }) {
  return (
    <Notice tone="caution" title={tr(lang, "The check could not be made just now", "जाँच अभी नहीं हो सकी", "तपासणी आत्ता होऊ शकली नाही")}>
      {tr(lang, "Reload to try again.", "फिर प्रयास हेतु पृष्ठ दोबारा खोलें।", "पुन्हा प्रयत्न करण्यासाठी पान पुन्हा उघडा.")}
    </Notice>
  );
}

async function IntegrityLater({ verdict, version, allowed, lang }: LateVerdict) {
  const integrity = await verdict;
  if (!integrity) return <NotChecked lang={lang} />;
  return (
    <>
      <IntegrityCard integrity={integrity} version={version} />
      <OriginalCard version={version} integrity={integrity} allowed={allowed} lang={lang} />
    </>
  );
}

async function DownloadLater({ verdict, ...rest }: LateVerdict) {
  return <DownloadOriginal {...rest} integrity={await verdict} />;
}

function Checking({ lang, here }: { lang: Language; here: string }) {
  return (
    <div className="text-[0.8125rem] leading-relaxed text-ink-600" role="status">
      <p className="flex items-center gap-2 font-semibold text-ink-800">
        <IconClock className="h-4 w-4 text-accent-600" />
        {pick({ en: "Checking every byte now", hi: "हर बाइट की जाँच हो रही है", mr: "प्रत्येक बाइटची तपासणी सुरू आहे" }, lang)}
      </p>
      <p className="mt-1">
        {tr(lang, "A large file takes a little longer. The result appears here.", "बड़ी फ़ाइल में थोड़ा अधिक समय लगता है। परिणाम यहीं दिखेगा।", "मोठ्या फाइलला थोडा जास्त वेळ लागतो. निकाल येथे दिसेल.")}
      </p>
      <noscript>
        <a className="font-semibold text-accent-700 underline" href={`${here}&check=1`}>
          {tr(lang, "Show the result", "परिणाम दिखाएँ", "निकाल दाखवा")}
        </a>
      </noscript>
    </div>
  );
}

export default async function DocumentPage({
  params,
  searchParams,
}: {
  params: Promise<{ documentId: string }>;
  searchParams: Promise<{ field?: string; error?: string; version?: string; mode?: string; uploaded?: string; duplicate?: string; reprocessing?: string; redacted?: string; compare?: string; disposed?: string; disposal?: string; page?: string; check?: string }>;
}) {
  await loadLanguage();
  const { documentId } = await params;
  const { field: selectedId, error, version: wantedVersion, mode: rawMode, uploaded, duplicate, reprocessing, redacted, compare: compareId, disposed, disposal, page: wantedPage, check } = await searchParams;
  const subject = await currentSubject();
  const jar = await cookies();
  const lang = parseLanguage(jar.get("ordin_lang")?.value);
  const document = subject ? await get<DocumentRecord>(`/documents/${documentId}`) : null;
  const caseReference = document?.case_id
    ? (await get<{ reference: string }>(`/cases/${document.case_id}`))?.reference ?? null
    : null;

  if (!document && subject && !(await apiAnswers())) {
    return (
      <Shell subject={subject} returnTo={`/documents/${documentId}`} active="cases">
        <PageHeader title={tx("The server did not answer")} crumbs={[{ label: tx("Case files"), href: "/" }]} />
        <div className="mx-auto max-w-[88rem] px-6 py-6 lg:px-10">
          <Empty title={tx("Nothing could be loaded")}>{tx("Reload in a moment. This says nothing about whether the document exists.")}</Empty>
        </div>
      </Shell>
    );
  }
  if (!document) {
    return (
      <Shell subject={subject} returnTo={`/documents/${documentId}`} active="cases">
        <PageHeader title={tx("Not available")} crumbs={[{ label: tx("Case files"), href: "/" }, { label: tx("Unavailable") }]} />
        <div className="mx-auto max-w-[88rem] px-6 py-6 lg:px-10">
          <Empty title={tx("There is no document here for this identity")}>
            {tx("It does not exist, or you may not receive it — deliberately indistinguishable.")}
          </Empty>
        </div>
      </Shell>
    );
  }

  // The newest *original* by default: an officer works the real document, and the
  // derivative is something produced from it. A grantee only has derivatives.
  const versions = document.versions;
  if (document.masked) {
    const mayOpen = subject?.capabilities?.includes("identity.unmask") ?? false;
    const shown = (document.masked_fields ?? []).filter((f) => f.value !== null);
    const hidden = (document.masked_fields ?? []).length - shown.length;
    return (
      <Shell subject={subject} returnTo={`/documents/${documentId}`} active="cases"
             voice={{ briefing: {
               en: `${docClassLabel(document, "en")}. This document protects an identity and has not been opened.`,
               hi: `${docClassLabel(document, "hi")}। यह दस्तावेज़ किसी की पहचान की रक्षा करता है और खोला नहीं गया है।`,
               mr: `${docClassLabel(document, "mr")}. हा दस्तऐवज एखाद्याची ओळख सुरक्षित ठेवतो आणि उघडलेला नाही.`,
             } }}>
        <PageHeader
          title={
            <span className="flex items-center gap-3.5">
              <span aria-hidden className="tile-alerts h-12 w-12 rounded-2xl shadow-card ring-1 ring-rose-200/70"><IconLock className="h-6 w-6" /></span>
              {docClassLabel(document, lang)}
            </span>
          }
          crumbs={[{ label: tx("Case files"), href: "/" }, { label: caseReference ?? tx("Case"), href: `/cases/${document.case_id}` }, { label: tx("Protected document") }]}
          meta={<TrustStrip disclosure="masked" lang={lang} />}
        />
        <div className="mx-auto grid max-w-5xl gap-6 px-6 py-6 md:grid-cols-[minmax(0,1fr)_20rem] lg:px-10">
          <div className="space-y-4">
            {error && <Notice tone="danger" title={tx(ERRORS[error] ?? ERRORS.refused)} />}
            {duplicate && <Notice tone="caution" title={tx("Already in this case")}>{tx("Those exact bytes are already held here, so nothing new was stored.")}</Notice>}
            {uploaded && !duplicate && <Notice tone="verified" title={tx("Filed, and protected")}>{tx("Stored and queued. Its content is masked for everyone, including you, until opened with a reason.")}</Notice>}
            <section className="panel border-l-4 border-l-rose-300 px-6 py-6" aria-labelledby="open-heading">
              <h2 id="open-heading" className="flex items-center gap-3 font-display text-xl font-semibold tracking-tight text-ink-900">
                <span aria-hidden className="tile-alerts h-10 w-10"><IconLock className="h-5 w-5" /></span>
                {tr(lang, "This document protects someone's identity", "यह दस्तावेज़ किसी की पहचान की रक्षा करता है", "हा दस्तऐवज एखाद्या व्यक्तीची ओळख संरक्षित ठेवतो")}
              </h2>
              <p className="mb-5 mt-1 text-[0.875rem] leading-relaxed text-ink-500">
                {tx("The page, its text, its file name and anything naming a person are withheld.")}
              </p>
              {mayOpen ? (
                <UnmaskForm documentId={documentId} next={`/documents/${documentId}`} what="this document" lang={lang} />
              ) : (
                <p className="text-sm text-ink-600">{tx("Your post does not open protected identities.")}</p>
              )}
            </section>
          </div>
          <aside className="surface h-fit px-5 py-4">
            <span aria-hidden className="tile-documents mb-3 h-9 w-9"><IconDoc className="h-4 w-4" /></span>
            <h2 className="section-title">{tx("What may be read without opening it")}</h2>
            {shown.length === 0 ? (
              <p className="mt-3 text-[0.8125rem] text-ink-500">{tx("Nothing yet. Safe details appear here once the document has been read.")}</p>
            ) : (
              <dl className="mt-2 divide-y divide-paper-200">
                {shown.map((f) => (
                  <div key={f.field_key} className="py-2">
                    <dt className="text-[0.75rem] text-ink-500">{humanKey(f.field_key)}</dt>
                    <dd className="text-sm text-ink-800">{f.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {hidden > 0 && <p className="mt-3 text-[0.8125rem] text-ink-500">{rich("{0} more {1} withheld.", hidden, hidden === 1 ? tx("value is") : tx("values are"))}</p>}
          </aside>
        </div>
      </Shell>
    );
  }
  if (versions.length === 0) {
    return (
      <Shell subject={subject} returnTo={`/documents/${documentId}`} active="cases">
        <PageHeader title={tx("No versions")} crumbs={[{ label: tx("Case files"), href: "/" }, { label: tx("Unavailable") }]} />
        <div className="mx-auto max-w-[88rem] px-6 py-6 lg:px-10">
          <Empty title={tx("This document has no available versions")}>
            {tx("The document exists but no version is available to this identity.")}
          </Empty>
        </div>
      </Shell>
    );
  }
  const version =
    versions.find((v) => v.id === wantedVersion) ??
    [...versions].reverse().find((v) => !v.is_derivative) ??
    versions.at(-1)!;
  const original = document.disclosure === "original";
  // What this post may do; a reader of derivatives may do nothing to a document.
  const may = new Set(original ? subject?.capabilities ?? [] : []);
  // Kept but not read (video, audio, too large), or not read yet: there are no pages.
  const reading = version.reading ?? { state: "ready" as const, reason: null, message: null };
  const readable = reading.state === "ready" || version.lifecycle_state === "disposed";
  const mayDownload = original && !subject?.viewing_as;
  const mode = rawMode === "redact" && may.has("document.redact") && !version.is_derivative && readable ? "redact" : "review";

  // **A check re-reads every stored byte**, so for a large original it takes seconds. The
  // page does not wait for it: the verdict arrives in its own card. `?check=1` waits, for
  // a browser with scripting off, where a late card would never be put in place.
  const verdict = get<Integrity>(`/versions/${version.id}/integrity`);
  const verdictLater = !check && version.lifecycle_state !== "disposed" && (version.original_size ?? 0) > CHECK_WITH_PAGE_BYTES;
  const [fields, ocr, integrity, activity, processing, progress, brief, proposal] = await Promise.all([
    get<ExtractedField[]>(`/versions/${version.id}/fields`).then((f) => f ?? []),
    get<OcrText>(`/versions/${version.id}/text`),
    verdictLater ? Promise.resolve(null) : verdict,
    original ? get<Activity[]>(`/documents/${documentId}/activity`).then((a) => a ?? []) : Promise.resolve([] as Activity[]),
    original && !version.is_derivative ? get<Processing>(`/versions/${version.id}/processing`) : Promise.resolve(null),
    version.is_derivative ? Promise.resolve(null) : get<VersionProgress>(`/versions/${version.id}/progress`),
    original && !version.is_derivative ? get<DocumentBriefData>(`/versions/${version.id}/brief`) : Promise.resolve(null),
    original && version.lifecycle_state !== "disposed"
      ? get<DisposalPending | null>(`/versions/${version.id}/disposal-proposal`) : Promise.resolve(null),
  ]);
  const working = progress !== null && progress.status !== "done" && progress.status !== "failed";
  // The stage that stopped the pipeline, if it ran out of attempts.
  const stalled = processing?.exhausted
    ? processing.stages.find((st) => st.status !== "succeeded" && st.attempts > 0) ??
      processing.stages.find((st) => st.status !== "succeeded") ??
      null
    : null;
  const plan = mode === "redact" ? await get<RedactionPlan>(`/versions/${version.id}/redaction-plan`) : null;

  const selected =
    // A superseded draft is never the working selection: after a commit, the screen
    // moves on to the next field still waiting for someone.
    fields.find((f) => f.id === selectedId && !f.superseded) ??
    fields.find((f) => f.status === "draft" && !f.superseded && f.anomalies.length) ??
    fields.find((f) => f.status === "draft" && !f.superseded) ??
    fields[0] ??
    null;
  const spans = mode === "review" && selected ? await get<SpanBoxes>(`/fields/${selected.id}/spans`) : null;

  const compare =
    compareId && compareId !== version.id
      ? versions.find((v) => v.id === compareId) ?? null
      : null;
  const compareFields = compare
    ? await get<ExtractedField[]>(`/versions/${compare.id}/fields`).then((f) => f ?? [])
    : [];

  // **Page navigation.** The scan used to be rendered at `spans?.page_no ?? 0` with no
  // way to reach any other page, so a two-hundred page charge sheet showed page one and
  // nothing said the rest existed. The document was in the system and unreadable through
  // the product.
  //
  // Selecting a field still jumps to the page its span is on - that is the useful
  // default - but an explicit ?page wins, and the count comes from the API rather than
  // being guessed. Clamped, because a hand-typed page number out of range would
  // otherwise 404 the image inside an otherwise working screen.
  const pageInfo = await get<{ page_count: number }>(`/versions/${version.id}/pages`);
  const pageCount = Math.max(1, pageInfo?.page_count ?? 1);
  const requested = wantedPage !== undefined ? Number(wantedPage) : null;
  const pageNo = Math.min(
    pageCount - 1,
    Math.max(
      0,
      requested !== null && Number.isInteger(requested) ? requested : spans?.page_no ?? 0,
    ),
  );
  // Boxes are drawn in the page's own coordinate space, so they belong on the page the
  // span is on and nowhere else. Without this, paging away from a selected field painted
  // its highlights over unrelated text.
  const boxesOnThisPage = spans !== null && spans.page_no === pageNo;

  const base = `/documents/${documentId}?version=${version.id}`;
  const here = `${base}${mode === "redact" ? "&mode=redact" : ""}${selected ? `&field=${selected.id}` : ""}`;
  const pageHref = (n: number) => `${here}&page=${n}`;
  const open = fields.filter((f) => f.status === "draft" && !f.superseded);
  const drafts = open.length;
  const flagged = open.filter((f) => f.anomalies.some((a) => a.severity === "warning")).length;
  const pageW = plan?.page_width || spans?.page_width || 595;
  const pageH = plan?.page_height || spans?.page_height || 842;

  // **Field names, flags and counts — never a value.** A voice assistant that reads a
  // complainant's name into a room has disclosed it to everyone in that room, which no
  // access decision on the screen ever authorised.
  const flags = open
    .flatMap((f) => f.anomalies.filter((a) => a.severity === "warning").map((a) => ({ f, a })))
    .map(({ f, a }) => `${humanKey(f.field_key).toLowerCase()}: ${anomalyText(a, language())}`);
  // The integrity state spoken in the reader's language. The flag messages come from the
  // API in English, so a Hindi or Marathi briefing gives their count and leaves the
  // wording to the screen rather than reading English words in a regional voice.
  const integrityState = integrity?.state ?? (verdictLater ? "still being checked" : "unknown");
  const integritySpoken = (r: "hi" | "mr") => INTEGRITY_SPOKEN[r][verdictLater ? "checking" : integrityState] ?? integrityState;
  const mentions = plan?.findings.length ?? 0;
  const regions = plan?.findings.reduce((n, f) => n + f.boxes.length, 0) ?? 0;
  const unlabelled = plan?.findings.filter((f) => !f.labelled).length ?? 0;
  const briefing: Text = version.is_derivative
    ? {
        en: `${document.title}. Redacted derivative, version ${version.version_no}. Content removed ` +
          `and the page rasterised; no text layer and no fields. Integrity: ${integrityState}.`,
        hi: `${document.title}। विलोपित प्रति, संस्करण ${version.version_no}। सामग्री हटाई गई ` +
          `और पृष्ठ को चित्र में बदला गया; कोई पाठ परत नहीं, कोई फ़ील्ड नहीं। अखंडता: ${integritySpoken("hi")}।`,
        mr: `${document.title}. काळेकरण केलेली प्रत, आवृत्ती ${version.version_no}. मजकूर काढून टाकला ` +
          `आणि पान प्रतिमेत रूपांतरित केले; मजकूर स्तर नाही, फील्ड नाहीत. अखंडता: ${integritySpoken("mr")}.`,
      }
    : mode === "redact"
      ? {
          en: `Redaction preview for ${document.title}. ${mentions} mentions, ${regions} regions. ` +
            `${unlabelled} of them are outside the labelled fields. Nothing is removed until you press the button yourself.`,
          hi: `${document.title} का विलोपन पूर्वावलोकन। ${mentions} उल्लेख, ${regions} क्षेत्र। ` +
            `इनमें से ${unlabelled} चिह्नित फ़ील्ड के बाहर हैं। जब तक आप स्वयं बटन नहीं दबाते, कुछ भी नहीं हटाया जाता।`,
          mr: `${document.title} चे काळेकरण पूर्वावलोकन. ${mentions} उल्लेख, ${regions} भाग. ` +
            `त्यापैकी ${unlabelled} नोंदवलेल्या फील्डबाहेर आहेत. तुम्ही स्वतः बटण दाबेपर्यंत काहीही काढले जात नाही.`,
        }
      : {
          en: `${document.title}, version ${version.version_no}. Integrity: ${integrityState}. ` +
            `${drafts} ${drafts === 1 ? "field" : "fields"} awaiting a human` +
            (flagged ? `, ${flagged} flagged.` : ".") +
            (flags.length ? ` First flag — ${flags[0]}` : ""),
          hi: `${document.title}, संस्करण ${version.version_no}। अखंडता: ${integritySpoken("hi")}। ` +
            `${drafts} फ़ील्ड मानवीय पुष्टि की प्रतीक्षा में` +
            (flagged ? `, ${flagged} पर चेतावनी; विवरण स्क्रीन पर है।` : "।"),
          mr: `${document.title}, आवृत्ती ${version.version_no}. अखंडता: ${integritySpoken("mr")}. ` +
            `${drafts} फील्ड मानवी पडताळणीच्या प्रतीक्षेत` +
            (flagged ? `, ${flagged} वर इशारा; तपशील स्क्रीनवर आहे.` : "."),
        };

  const index = selected ? open.findIndex((f) => f.id === selected.id) : -1;
  const voiceCommands = [
    { phrase: "read the flags", aliases: ["what is wrong", "read flags"],
      say: flags.length
        ? {
            en: flags.join(". "),
            hi: `इस संस्करण पर ${flags.length} चेतावनियाँ हैं। उनका विवरण स्क्रीन पर अंग्रेज़ी में है।`,
            mr: `या आवृत्तीवर ${flags.length} इशारे आहेत. त्यांचा तपशील स्क्रीनवर इंग्रजीत आहे.`,
          }
        : {
            en: "Nothing is flagged on this version.",
            hi: "इस संस्करण पर कोई चेतावनी नहीं है।",
            mr: "या आवृत्तीवर कोणताही इशारा नाही.",
          },
      label: tx("Read the flags") },
    ...(original && !version.is_derivative
      ? [
          { phrase: "redact", aliases: ["show redaction", "redaction preview"],
            href: `${base}&mode=redact`, label: tx("Redaction preview") },
          { phrase: "review fields", aliases: ["review"], href: base, label: tx("Review fields") },
        ]
      : []),
    ...(index >= 0 && index + 1 < open.length
      ? [{ phrase: "next field", href: `${base}&field=${open[index + 1].id}`, label: tx("Next field") }]
      : []),
    ...(index > 0
      ? [{ phrase: "previous field", href: `${base}&field=${open[index - 1].id}`, label: tx("Previous field") }]
      : []),
    ...versions.map((v) => ({
      phrase: v.is_derivative ? tx("show the redacted version") : tx("show the original"),
      href: `/documents/${documentId}?version=${v.id}`,
      label: v.is_derivative ? tx("Show redacted") : tx("Show original"),
    })),
    { phrase: "back to the case", aliases: ["back to case"], href: document.case_id ? `/cases/${document.case_id}` : "/", label: tx("Case files") },
  ];

  return (
    <Shell subject={subject} returnTo={here} active="cases"
           voice={{ briefing, commands: voiceCommands }}>
      <PageHeader
        crumbs={[
          { label: tr(lang, "Case files", "मुक़दमा पंजिका", "गुन्हे नोंदवही"), href: "/" },
          ...(document.case_id
            ? [{ label: caseReference ?? tr(lang, "Case", "मामला", "प्रकरण"), href: `/cases/${document.case_id}` }]
            : []),
          { label: document.title },
        ]}
        eyebrow={version.is_derivative ? tr(lang, "Evidence passport · redacted", "साक्ष्य पासपोर्ट · संपादित प्रति", "पुरावा पासपोर्ट · काळेकरण केलेली प्रत") : tr(lang, "Evidence passport", "साक्ष्य पासपोर्ट", "पुरावा पासपोर्ट")}
        title={
          <span className="flex items-center gap-3.5">
            <span aria-hidden className="tile-documents h-12 w-12 shrink-0 rounded-2xl shadow-card ring-1 ring-sky-200/70">
              {version.is_derivative ? <IconRedact className="h-6 w-6" /> : <IconDoc className="h-6 w-6" />}
            </span>
            <span className="min-w-0 break-words">{document.title}</span>
          </span>
        }
        hindi={(() => {
          // Regional-only readers get the longer line; paired readers the short one.
          const r = regional(lang);
          if (!r) return undefined;
          const long = isRegionalOnly(lang);
          return regionalText(
            version.is_derivative
              ? { en: "", hi: long ? "संपादित प्रति · विलोपित" : "संपादित प्रति", mr: "काळेकरण केलेली प्रत" }
              : { en: "", hi: long ? "मूल दस्तावेज़ · अभिलेख" : "मूल दस्तावेज़", mr: long ? "मूळ दस्तऐवज · अभिलेख" : "मूळ दस्तऐवज" },
            r,
          );
        })()}
        meta={
          <div className="space-y-2">
            <span className="flex flex-wrap items-center gap-2">
              {versions.map((v) => (
                <a key={v.id} href={`/documents/${documentId}?version=${v.id}`}
                   className={`chip px-3 py-1 font-mono transition ${v.id === version.id ? "bg-ink-900 text-white shadow-card ring-1 ring-inset ring-ink-900" : "bg-white text-ink-600 ring-1 ring-inset ring-paper-300 hover:ring-ink-300"}`}>
                  v{v.version_no} · {v.is_derivative ? tr(lang, "redacted", "संपादित", "काळेकरण") : tr(lang, "original", "मूल", "मूळ")}
                </a>
              ))}
            </span>
            {""}
            <TrustStrip
              integrity={integrity?.state}
              disclosure={document.disclosure}
              disposed={version.lifecycle_state === "disposed"} lang={lang}
            />
          </div>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {document.case_id && (
              <a
                href={`/cases/${document.case_id}/integrity?docId=${documentId}`}
                className="btn-primary"
              >
                <IconChain className="h-4 w-4" />
                {pick({ en: "Integrity record", hi: "अखंडता अभिलेख", mr: "अखंडता अभिलेख" }, lang)}
              </a>
            )}
            {/* Authenticity review (slice 12): the separate Review screen, for the
                original. Shown to readers of originals; the API decides who may decide. */}
            {original && !version.is_derivative && (
              <a href={`/review/${version.id}`} className="btn-quiet">
                <IconEye className="h-4 w-4 text-violet-700" />
                {tr(lang, "Authenticity review", "प्रामाणिकता समीक्षा", "सत्यतेचे पुनरावलोकन")}
              </a>
            )}
            {readable && <a href={`/takeaway/version/${version.id}`} className="btn-quiet">
              <IconUpload className="h-4 w-4 text-ink-500" />
              {isPaired(lang) ? pick({ en: "Export Version", hi: "संचिका निर्यात", mr: "आवृत्ती निर्यात" }, lang) : tr(lang, "Export this version", "यह संस्करण निर्यात करें", "ही आवृत्ती निर्यात करा")}
            </a>}
            {!readable ? (
              <span className="chip-draft"><IconLock className="h-3 w-3" /> {reading.state === "pending" ? tr(lang, "Copy being prepared", "प्रति तैयार हो रही है", "प्रत तयार होत आहे") : tr(lang, "Kept, not read", "रखी गई, पढ़ी नहीं गई", "जतन केली, वाचली नाही")}</span>
            ) : may.has("document.redact") && !version.is_derivative ? (
              <nav className="flex rounded-xl bg-paper-200 p-1 ring-1 ring-inset ring-paper-300/70" aria-label={tx("Mode")}>
                <a href={`${base}`} className={`rounded-lg px-3.5 py-1.5 text-[0.8125rem] font-semibold transition ${mode === "review" ? "bg-white text-ink-900 shadow-card" : "text-ink-500 hover:text-ink-800"}`}>
                  {isPaired(lang) ? pick({ en: "Review Fields", hi: "क्षेत्र सत्यापन", mr: "नोंदींची पडताळणी" }, lang) : tr(lang, "Review fields", "क्षेत्र सत्यापन", "नोंदींची पडताळणी")}{drafts ? ` · ${drafts}` : ""}
                </a>
                <a href={`${base}&mode=redact`} className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[0.8125rem] font-semibold transition ${mode === "redact" ? "bg-white text-ink-900 shadow-card" : "text-ink-500 hover:text-ink-800"}`}>
                  <IconRedact className="h-3.5 w-3.5" /> {pick({ en: "Redact", hi: "निजता विलोपन", mr: "काळेकरण" }, lang)}
                </a>
              </nav>
            ) : (
              <span className="chip-signal"><IconLock className="h-3 w-3" /> {original && !version.is_derivative ? tr(lang, "Read only", "केवल पठन", "केवळ वाचन") : original ? tr(lang, "Derivative", "संपादित प्रति", "काळेकरण केलेली प्रत") : tr(lang, "You receive the redacted derivative only", "केवल संपादित प्रति उपलब्ध", "तुम्हाला फक्त काळेकरण केलेली प्रत मिळते")}</span>
            )}
          </div>
        }
      />

      <div className="mx-auto max-w-[96rem] px-6 py-6 lg:px-8">
        {/* A permanent banner restated "drafts until verified" on every visit; that is
            said once, beside the fields it is about (see the field column header). */}

        <div className="mb-4 space-y-2">
          {error && <Notice tone="danger" title={ERRORS[error] ?? tx("The request was refused.")} />}
          {uploaded && duplicate ? (
            // **Identical bytes were already in this case.** Nothing new was stored and
            // no stage re-ran; only an `other` document can have been given a class.
            <Notice tone="caution" title={tx("Already in this case — nothing new was stored")}>
              {rich("These exact bytes were filed here before, so this is the existing version. A document filed as “Other” takes the class you chose; one that already has a class keeps it. Its class is now {0}.", <strong>{docClassLabel(document, lang)}</strong>)}
            </Notice>
          ) : uploaded && (
            <Notice tone="signal" title={tr(lang, "Filed", "दाखिल हुआ", "दाखल झाले")}>
              {tr(lang,
                "The file is kept exactly as it arrived, and its digest is recorded.",
                "फ़ाइल जैसी आई वैसी ही रखी गई है और उसका डाइजेस्ट दर्ज है।",
                "फाइल जशी आली तशी जतन केली आहे आणि तिचा डायजेस्ट नोंदवला आहे.")}
            </Notice>
          )}
          {working && <ProcessingPanel key={version.id} versionId={version.id} initial={progress} lang={lang} />}
          {reprocessing && !processing?.exhausted && (
            <Notice tone="signal" title={tx("Queued for another attempt")}>
              {tx("The worker picks it up within a few seconds.")}
            </Notice>
          )}
          {document.unmasked_until && (
            <Notice tone="caution" title={tx("Protected identity, open to you until {0}", when(document.unmasked_until, lang))}>
              {tx("The reason you gave is kept, and your supervising officer was told (the administrator, where nobody holds that post).")}
            </Notice>
          )}
          {redacted && (
            <Notice tone="verified" title={tx("Redacted derivative produced")}>
              {tx("This is the version a purpose-limited grantee receives. The removed content is gone from the page itself, not covered — the original is untouched and still yours to read.")}
            </Notice>
          )}
          {/* Worded from what the API reported. It keeps the bytes when another
              surviving version shares the content address. */}
          {disposed && (
            <Notice tone="verified" title={tx("Disposal recorded")}>
              {disposed === "destroyed"
                ? tx("The stored bytes and the derived text are destroyed; the anchor and the reason remain.")
                : disposed === "retained"
                ? tx("The derived text is removed. The stored bytes were retained because another version in this case uses the same content.")
                : tx("The derived text is removed. The stored bytes are destroyed unless another record holds the same content; this page does not say which, because that would disclose records you may not see.")}{" "}{tx("Integrity on this version is DISPOSED_ANCHOR_ONLY — that is not a mismatch.")}
            </Notice>
          )}
          {disposal && (
            <Notice tone="verified" title={disposal === "proposed" ? tx("Disposal proposed") : disposal === "declined" ? tx("Disposal declined") : tx("Proposal withdrawn")}>
              {disposal === "proposed"
                ? tx("Nothing is destroyed yet. The SHO of the case's station has been told, and decides.")
                : tx("Nothing was destroyed, and the proposer has been told.")}
            </Notice>
          )}
          {integrity?.state === "MISMATCH" && (
            <Notice tone="danger" title={tx("The stored bytes no longer match the anchored digest")}>
              {tx("This version may have been altered after it was filed. The page is withheld rather than shown as though it were evidence.")}
            </Notice>
          )}
        </div>

        {compare && (
          <section className="panel mb-6">
            <div className="border-b border-paper-300/70 px-5 py-3.5">
              <h2 className="panel-title flex items-center gap-3">
                <span aria-hidden className="tile-documents h-9 w-9"><IconDoc className="h-4 w-4" /></span>
                {tx("Version comparison")}
              </h2>
              <p className="mt-1 text-[0.8125rem] text-ink-500">
                {rich("v{0} → v{1}. Hashes and field keys, not a pixel diff.", compare.version_no, version.version_no)}
              </p>
            </div>
            <dl className="grid gap-4 px-5 py-4 sm:grid-cols-2 text-sm">
              <div>
                <dt className="eyebrow">{rich("v{0} digest", compare.version_no)}</dt>
                <dd className="mono mt-1 break-all text-[0.8125rem] text-ink-700">{compare.sha256}</dd>
              </div>
              <div>
                <dt className="eyebrow">{rich("v{0} digest", version.version_no)}</dt>
                <dd className="mono mt-1 break-all text-[0.8125rem] text-ink-700">{version.sha256}</dd>
              </div>
              <div>
                <dt className="eyebrow">{tx("Hash")}</dt>
                <dd className="mt-1 text-ink-800">{compare.sha256 === version.sha256 ? tx("Identical") : tx("Different")}</dd>
              </div>
              <div>
                <dt className="eyebrow">{tx("Kind")}</dt>
                <dd className="mt-1 text-ink-800">
                  {compare.is_derivative ? tx("redacted") : tx("original")} → {version.is_derivative ? tx("redacted") : tx("original")}
                </dd>
              </div>
            </dl>
            {original && (
              <p className="border-t border-paper-200 px-5 py-3 text-[0.8125rem] text-ink-500">
                {rich("Field keys on v{0}: {1}. On v{2}: {3}. Verification never carries forward to a new version.", version.version_no, fields.filter((f) => !f.superseded).length, compare.version_no, compareFields.filter((f) => !f.superseded).length)}
              </p>
            )}
          </section>
        )}

        {brief && mode !== "redact" && <DocumentBrief brief={brief} lang={lang} />}

        <div className="grid gap-6 xl:grid-cols-[20rem_minmax(0,1fr)] 2xl:grid-cols-[20rem_minmax(0,1fr)_18rem]">
          {/* ---- left ---------------------------------------------------------- */}
          <section className="min-w-0 space-y-3 xl:max-h-[calc(100vh-13rem)] xl:overflow-y-auto xl:pr-1">
            {mode === "redact" ? (
              <PlanPanel plan={plan} versionId={version.id} here={here} />
            ) : version.is_derivative ? (
              <div className="surface border-l-4 border-l-sky-300 px-5 py-4 text-sm">
                <div className="flex items-center gap-3">
                  <span aria-hidden className="tile-documents h-9 w-9"><IconRedact className="h-4 w-4" /></span>
                  <p className="eyebrow">{tx("Redacted derivative")}</p>
                </div>
                <p className="mt-2 leading-relaxed text-ink-700">
                  {tx("Identifying content was removed from this version and the page was rasterised. It carries no text layer and no extracted fields — there is nothing here to read back out.")}
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 px-1">
                  <h2 className="section-title flex flex-wrap items-center gap-2.5">
                    <span aria-hidden className="tile-review h-9 w-9 shadow-sm"><IconChecklist className="h-4 w-4" /></span>
                    {tr(lang, "Extracted fields", "निष्कर्षित क्षेत्र", "काढलेल्या नोंदी")}
                    {isPaired(lang) && (
                      <span lang={regional(lang) ?? undefined} className="hi ml-2 text-[0.8125rem] font-normal text-ink-500">
                        {regionalText({ en: "Extracted fields", hi: "निकाले गए क्षेत्र", mr: "काढलेल्या नोंदी" }, regional(lang) ?? "hi")}
                      </span>
                    )}
                  </h2>
                  <span className="shrink-0 rounded-full bg-white px-2.5 py-1 text-[0.78rem] text-ink-500 shadow-card ring-1 ring-paper-300/70">
                    <span className="num font-display text-[0.95rem] font-semibold text-ink-900">{drafts}</span> {tr(lang, "awaiting", "सत्यापन शेष", "पडताळणी बाकी")}{flagged ? <span className="text-caution-700"> · {flagged} {tr(lang, "flagged", "जाँच योग्य", "तपासण्याजोगे")}</span> : null}
                  </span>
                </div>
                {/* There is no AI in this build: fields come from labelled patterns. */}
                <p className="px-1 text-[0.8125rem] leading-relaxed text-ink-500">
                  {tr(lang,
                    "Machine-read values are drafts until you confirm them. Select one to see where it was read from.",
                    "मशीन-पठित मान प्रारूप हैं; आपकी पुष्टि तक सत्यापित नहीं।",
                    "यंत्राने वाचलेली मूल्ये तुम्ही खात्री करेपर्यंत मसुदा आहेत; तोपर्यंत ती पडताळलेली नाहीत.")}
                </p>
                {ocr?.requires_manual_entry && (
                  <Notice tone="caution" title={tr(lang, "OCR confidence too low to extract", "ओसीआर विश्वसनीयता कम — हस्तलिखित प्रविष्टि अपेक्षित", "OCR विश्वसनीयता कमी — हाताने नोंद अपेक्षित")}>
                    {tr(lang,
                      "A page a human must read is not a page to run patterns over. Enter the values by hand below.",
                      "जिस पृष्ठ को मानव द्वारा पढ़ा जाना अनिवार्य है, उस पर स्वचालित निष्कर्ष नहीं निकाला जाता। कृपया मान नीचे स्वयं दर्ज करें।",
                      "जे पान व्यक्तीनेच वाचणे आवश्यक आहे, त्यावर स्वयंचलित काढणी चालवली जात नाही. कृपया मूल्ये खाली स्वतः नोंदवा.")}
                  </Notice>
                )}
                {processing?.exhausted && (
                  // **Never read is not read-and-empty.** This screen said "No labelled
                  // value was found on this page" for a scan OCR had failed on five
                  // times. The code shown is the pipeline's enumerated error, never text.
                  <div role="alert" className="rounded-2xl border border-danger-100 border-l-4 border-l-danger-500 bg-danger-50 px-4 py-3 text-sm text-danger-700">
                    <p className="font-semibold">
                      {rich("Processing stopped{0}", stalled ? ` ${tx("at {0}", stalled.stage.toUpperCase())}` : "")}
                    </p>
                    <p className="mt-1 text-[0.8125rem] opacity-90">
                      {rich("The worker gave up after {0} attempts{1}. This page has not been read, so nothing below is a finding about it.", stalled?.attempts ?? tx("repeated"), stalled?.error_code ? <> (<span className="mono">{stalled.error_code}</span>)</> : null)}
                    </p>
                    <form method="post" action="/actions/govern" className="mt-2.5">
                      <input type="hidden" name="intent" value="reprocess" />
                      <input type="hidden" name="version_id" value={version.id} />
                      <input type="hidden" name="next" value={here} />
                      <button type="submit" className="btn-quiet text-[0.8125rem]">{tx("Retry processing")}</button>
                    </form>
                  </div>
                )}
                {reading.state === "not_read" && fields.length === 0 && (
                  <p className="surface-quiet px-4 py-3 text-[0.8125rem] leading-relaxed text-ink-600">
                    {tr(lang,
                      "This file was not read, so there are no machine-read values. This is not a finding about what it holds.",
                      "यह फ़ाइल पढ़ी नहीं गई, इसलिए कोई मशीन-पठित मान नहीं है। यह उसकी सामग्री के बारे में निष्कर्ष नहीं है।",
                      "ही फाइल वाचलेली नाही, म्हणून यंत्राने वाचलेली मूल्ये नाहीत. हा तिच्यातील मजकुराबद्दलचा निष्कर्ष नाही.")}
                  </p>
                )}
                {reading.state !== "not_read" && fields.length === 0 && !ocr?.requires_manual_entry && !processing?.exhausted && (() => {
                  // "Read, nothing found" only once extraction has actually run; a
                  // queued version said it before the worker had touched it.
                  const extracted = processing
                    ? processing.stages.some((st) => st.stage === "extract" && st.status === "succeeded")
                    : Boolean(ocr);
                  return (
                    <Empty title={extracted ? tr(lang, "No fields extracted", "कोई क्षेत्र नहीं मिला", "कोणतीही नोंद सापडली नाही") : tr(lang, "Processing", "प्रक्रिया जारी", "प्रक्रिया सुरू आहे")}>
                      {extracted ? tx("No labelled value was found on this page.") : tx("The worker is reading this version. This page updates by itself.")}
                      {!extracted && !working && <AutoRefresh />}
                    </Empty>
                  );
                })()}
                <ul className="space-y-2.5">
                  {fields.map((f) => (
                    <FieldCard key={f.id} f={f} selected={selected?.id === f.id}
                               href={`${base}&field=${f.id}`} here={here} versionId={version.id} lang={lang} canWrite={may.has("field.write")} />
                  ))}
                </ul>
                {may.has("field.write") && <form method="post" action="/actions/field" className="space-y-2 rounded-2xl border border-dashed border-accent-200 bg-gradient-to-b from-accent-50/50 to-white px-5 py-4">
                  <p className="flex items-center gap-2.5 text-[0.875rem] font-semibold text-ink-800">
                    <span aria-hidden className="tile-upload h-8 w-8"><IconPen className="h-4 w-4" /></span>
                    {tx("Record a value by hand")}
                  </p>
                  <p className="text-[0.8125rem] leading-relaxed text-ink-500">
                    {rich("Saved as a new field with {0}. The machine's reading stays exactly as it was — it is the evidence that the extractor needs fixing.", <span className="mono">{tx("source=human")}</span>)}
                  </p>
                  <input type="hidden" name="intent" value="enter" />
                  <input type="hidden" name="version_id" value={version.id} />
                  <input type="hidden" name="next" value={here} />
                  <input name="field_key" required placeholder={tx("Field, e.g. complainant name")} className="field" />
                  <input name="value" required placeholder={tx("Value as it appears on the page")} className="field" />
                  <button type="submit" className="btn-quiet w-full"><IconPen className="h-4 w-4" />{" "}{tx("Record and commit")}</button>
                </form>}
              </>
            )}
          </section>

          {/* ---- centre ------------------------------------------------------- */}
          <section className="relative min-w-0 overflow-hidden rounded-3xl border border-paper-300/80 bg-gradient-to-b from-paper-200 to-paper-300/60 p-4 shadow-card lg:p-6">
            <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-sky-200/30 blur-3xl" />
            {readable && <div className="relative mb-4 flex flex-wrap items-center justify-between gap-2 text-[0.8125rem] text-ink-600">
              <span className="flex items-center gap-2 rounded-full bg-white/90 px-3 py-1 shadow-card ring-1 ring-paper-300/70">
                <span className={`dot ${mode === "redact" ? "bg-danger-500" : "bg-accent-500"}`} />
                {mode === "redact"
                  ? tx("Preview — nothing is burned until you commit")
                  : version.is_derivative
                    ? tx("Redacted derivative — content removed and page rasterised")
                    : spans && spans.boxes.length
                    ? tx("{0} word box{1} for {2}", spans.boxes.length, /* the plural is English alone */ spans.boxes.length === 1 ? "" : `e${"s"}`, selected ? humanKey(selected.field_key).toLowerCase() : tx("the field"))
                    : tx("Select a field to see where it was read from")}
              </span>
              <span className="flex items-center gap-1.5 rounded-full bg-white/90 px-3 py-1 shadow-card ring-1 ring-paper-300/70"><IconEye className="h-3.5 w-3.5 text-sky-700" />{" "}{tx("watermarked to you · view logged")}</span>
            </div>}
            <div className="relative mx-auto max-w-[52rem]">
              {readable && <p className="mb-2 text-center font-mono text-[0.72rem] font-medium uppercase tracking-[0.14em] text-ink-500">
                {/* The page on screen, not the selected field's span page. */}
                {rich("Page · पृष्ठ {0}", (pageNo + 1).toString().padStart(2, "0"))}
              </p>}
              <div className="relative overflow-hidden rounded-lg border border-paper-300 bg-white shadow-page ring-1 ring-black/5">
                {integrity?.state === "MISMATCH" ? (
                  <div className="grid aspect-[595/842] place-items-center bg-danger-50 text-danger-700">
                    <p className="flex items-center gap-2 text-sm font-semibold"><IconX className="h-5 w-5" />{" "}{tx("Page withheld — integrity mismatch")}</p>
                  </div>
                ) : version.lifecycle_state === "disposed" ? (
                  <div className="grid aspect-[595/842] place-items-center bg-paper-100 text-ink-500">
                    <div className="text-center">
                      <IconLock className="mx-auto h-8 w-8 text-ink-400" />
                      <p className="mt-2 text-sm font-semibold">{tx("Disposed")}</p>
                      <p className="mt-1 text-[0.8125rem] text-ink-500">{tx("Anchor and reason remain.")}</p>
                    </div>
                  </div>
                ) : reading.state !== "ready" ? (
                  <NoPages state={reading.state} reason={reading.reason} lang={lang}>
                    {reading.state === "not_read" && (
                      <Suspense fallback={<Checking lang={lang} here={here} />}>
                        <DownloadLater verdict={verdict} version={version} allowed={mayDownload} lang={lang} />
                      </Suspense>
                    )}
                  </NoPages>
                ) : (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/scan/${version.id}?page=${pageNo}`} alt={tx("Page {0} of {1}", pageNo + 1, document.title)} className="block w-full" />
                    {mode === "review" && boxesOnThisPage && spans?.boxes.map((b, i) => (
                      <Box key={i} b={b} w={spans.page_width} h={spans.page_height}
                           className="rounded-[2px] bg-accent-300/35 ring-2 ring-accent-400 mix-blend-multiply animate-pulse-ring" />
                    ))}
                    {mode === "redact" && plan?.findings.flatMap((f, i) =>
                      f.boxes.map((b, j) => (
                        <Box key={`${i}-${j}`} b={b} w={pageW} h={pageH}
                             className={`rounded-[2px] bg-ink-950/85 ring-2 ${KIND_TONE[f.kind]?.ring ?? "ring-ink-500"}`} />
                      )),
                    )}
                  </>
                )}
              </div>

              {/* Page navigation. Plain links, so it works with scripting disabled like
                  the rest of this screen, and it is hidden entirely for a one-page
                  document rather than showing a dead control. */}
              {integrity?.state !== "MISMATCH"
                && version.lifecycle_state !== "disposed"
                && pageCount > 1 && (
                <nav
                  aria-label={tx("Document pages")}
                  className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-paper-300/80 bg-white/95 px-4 py-2.5 shadow-card"
                >
                  {pageNo > 0 ? (
                    <a href={pageHref(pageNo - 1)} className="btn-quiet text-[0.8125rem]" rel="prev">
                      {tx("Previous")}
                    </a>
                  ) : (
                    <span className="text-[0.8125rem] text-ink-400">{tx("Previous")}</span>
                  )}
                  <p className="text-[0.8125rem] text-ink-600" aria-live="polite">
                    {rich("Page {0} of {1}{2}", <span className="mono font-semibold text-ink-900">{pageNo + 1}</span>, <span className="mono font-semibold text-ink-900">{pageCount}</span>, boxesOnThisPage && (
                      <span className="ml-2 text-accent-700">{tx("· selected field is here")}</span>
                    ))}
                    {spans && !boxesOnThisPage && (
                      <a href={pageHref(spans.page_no)} className="ml-2 text-accent-700 underline decoration-dotted underline-offset-2">
                        {tx("go to selected field")}
                      </a>
                    )}
                  </p>
                  {pageNo < pageCount - 1 ? (
                    <a href={pageHref(pageNo + 1)} className="btn-quiet text-[0.8125rem]" rel="next">
                      {tx("Next")}
                    </a>
                  ) : (
                    <span className="text-[0.8125rem] text-ink-400">{tx("Next")}</span>
                  )}
                </nav>
              )}
            </div>
          </section>

          {/* ---- right -------------------------------------------------------- */}
          <aside className="grid min-w-0 content-start items-start gap-4 md:grid-cols-2 xl:col-span-2 2xl:col-span-1 2xl:grid-cols-1">
            {integrity ? (
              <>
                <IntegrityCard integrity={integrity} version={version} />
                <OriginalCard version={version} integrity={integrity} allowed={mayDownload} lang={lang} />
              </>
            ) : verdictLater && (
              <Suspense fallback={<div className="surface px-5 py-4"><Checking lang={lang} here={here} /></div>}>
                <IntegrityLater verdict={verdict} version={version} allowed={mayDownload} lang={lang} />
              </Suspense>
            )}

            <div className="surface px-5 py-4">
              <CardHead tile="tile-documents" icon={<IconDoc className="h-4 w-4" />} label={tx("Evidence passport")} />
              <dl className="mt-3 divide-y divide-paper-200 text-[0.8125rem]">
                <div className="flex justify-between gap-3 py-2">
                  <dt className="text-ink-400">{tx("Version")}</dt>
                  <dd className="font-semibold text-ink-800">v{version.version_no}</dd>
                </div>
                <div className="flex justify-between gap-3 py-2">
                  <dt className="text-ink-400">{tx("Lifecycle")}</dt>
                  <dd className="text-ink-800">{version.lifecycle_state}</dd>
                </div>
                <div className="flex justify-between gap-3 py-2">
                  <dt className="text-ink-400">{tx("You receive")}</dt>
                  <dd className="text-ink-800">{document.disclosure}</dd>
                </div>
                {document.level != null && (
                  <div className="flex justify-between gap-3 py-2">
                    <dt className="text-ink-400">{tx("Level")}</dt>
                    <dd className="font-semibold text-ink-800">{levelLabel(document.level, lang)}</dd>
                  </div>
                )}
              </dl>
              {versions.length > 1 && (
                <div className="mt-3 border-t border-paper-200 pt-3">
                  <p className="font-mono text-[0.66rem] font-medium uppercase tracking-[0.12em] text-ink-500">{tx("Lineage")}</p>
                  <ol className="mt-2 space-y-1.5 border-l-2 border-sky-200 pl-3">
                    {versions.map((v) => (
                      <li key={v.id} className="flex items-center justify-between gap-2 text-[0.8125rem]">
                        <a href={`/documents/${documentId}?version=${v.id}`} className={v.id === version.id ? "font-semibold text-ink-900" : "text-ink-600 hover:text-ink-900"}>
                          v{v.version_no} · {v.is_derivative ? tx("redacted") : tx("original")}
                        </a>
                        {v.id !== version.id && (
                          <a href={`${base}&compare=${v.id}`} className="text-[0.75rem] font-semibold text-accent-700 hover:underline">
                            {tx("Compare")}
                          </a>
                        )}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>

            <div className="surface px-5 py-4">
              <CardHead tile="tile-assurance" icon={<IconSpark className="h-4 w-4" />} label={tx("Text source")} />
              <p className="mt-3 text-[0.875rem] font-semibold text-ink-900">
                {version.is_derivative
                  ? tx("None — a rasterised derivative has no text layer")
                  : reading.state === "not_read"
                    ? tr(lang, "None: this file is kept and not read", "कोई नहीं: फ़ाइल रखी गई है, पढ़ी नहीं गई", "नाही: ही फाइल जतन केली आहे, वाचलेली नाही")
                    : ocr?.method === "tesseract_ocr"
                    ? tx("Tesseract OCR over the rendered page")
                    : ocr?.method ?? tx("Queued for the worker")}
              </p>
              {ocr?.mean_confidence != null && <div className="mt-2"><Confidence value={ocr.mean_confidence} label={tx("Mean")} lang={lang} /></div>}
              <p className="mt-2 text-[0.75rem] leading-relaxed text-ink-500">
                {tx("Extracted text is data, never instruction. Nothing on this page can change workflow state or influence an access decision.")}
              </p>
            </div>

            {original && (
              <div className="panel">
                <div className="flex items-center gap-3 border-b border-paper-300/70 px-5 py-3">
                  <span aria-hidden className="tile-audit h-9 w-9"><IconPulse className="h-4 w-4" /></span>
                  <h2 className="panel-title">{tx("Custody trail")}</h2>
                </div>
                {activity.length === 0 ? (
                  <p className="px-5 py-4 text-[0.8125rem] text-ink-500">{tx("No recorded activity yet.")}</p>
                ) : (
                  <ol className="relative max-h-80 space-y-3 overflow-y-auto px-5 py-4">
                    {grouped(activity).slice(0, 14).map((a) => (
                      <li key={a.seq} className="flex gap-3">
                        <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">
                          {ACTIONS[a.action]?.icon ?? <IconClock className="h-3.5 w-3.5" />}
                        </span>
                        <span className="min-w-0 text-[0.8125rem] leading-snug">
                          <span className="font-semibold text-ink-800">{a.actor ?? tx("System")}</span>{" "}
                          <span className="text-ink-600">{ACTIONS[a.action] && !isRegionalOnly(lang) ? ACTIONS[a.action].label : actionLabel(a.action, lang)}</span>
                          {a.count > 1 && <span className="text-ink-400"> · ×{a.count}</span>}
                          <span className="mt-0.5 block text-[0.75rem] text-ink-500">{when(a.at, lang)} · #{a.seq}</span>
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
                <p className="border-t border-paper-200 bg-paper-100 px-5 py-2.5 text-[0.75rem] leading-snug text-ink-500">
                  {tx("Append-only; each row commits to the one before it. The application role holds no UPDATE or DELETE on this table.")}
                </p>
              </div>
            )}
            {/* **Two deliberate steps, behind a closed disclosure.** This was a single
                red button beside a dropdown. It destroys bytes irreversibly, and AR-15
                records that two-person approval was cut — so the interface is the only
                friction left between an officer and permanent erasure, and it had none.
                Typing the version number is not security (the API neither sees nor
                checks it); it is the pause, and it is the part of the design that is
                honest about being a pause. Works with scripting off: `required` and
                `pattern` are the browser's own. */}
            {document.level != null && (may.has("document.level.raise") || may.has("document.level.lower")) && (
              <details className="surface-quiet px-5 py-4 md:col-span-2 2xl:col-span-1">
                <summary className="flex cursor-pointer items-center gap-2.5 text-[0.875rem] font-semibold text-ink-700">
                  <span aria-hidden className="tile-assurance h-8 w-8"><IconLock className="h-4 w-4" /></span>
                  {tx("Change level")}
                </summary>
                <form method="post" action="/actions/govern" className="mt-3 space-y-2">
                  <input type="hidden" name="intent" value="level" />
                  <input type="hidden" name="document_id" value={documentId} />
                  <input type="hidden" name="next" value={here} />
                  <label className="block text-[0.8125rem] font-semibold text-ink-600">
                    {tx("New level")}
                    <select name="level" required defaultValue="" className="field mt-1 text-sm">
                      <option value="" disabled>{tx("Choose")}</option>
                      {LEVELS.map((l, i) =>
                        i !== document.level && may.has(i > (document.level ?? 0) ? "document.level.raise" : "document.level.lower") ? (
                          <option key={l.en} value={i}>{levelLabel(i, lang)} - {levelHint(i, lang)}</option>
                        ) : null,
                      )}
                    </select>
                  </label>
                  <label className="block text-[0.8125rem] font-semibold text-ink-600">
                    {tx("Reason, kept with the document")}
                    <textarea name="reason" required minLength={10} maxLength={1000} rows={2} className="field mt-1 text-sm" />
                  </label>
                  <button type="submit" className="btn-primary w-full">{tx("Change level")}</button>
                </form>
              </details>
            )}
            {proposal && (
              <div className="surface-quiet border-l-4 border-l-danger-300 px-5 py-4 md:col-span-2 2xl:col-span-1">
                <p className="flex items-center gap-2.5 text-[0.875rem] font-semibold text-danger-700">
                  <span aria-hidden className="tile-alerts h-8 w-8"><IconAlert className="h-4 w-4" /></span>
                  {tx("Disposal waiting for a decision")}
                </p>
                <dl className="mt-3 space-y-1 text-[0.8125rem] text-ink-600">
                  <div><dt className="inline font-semibold">{tx("Proposed by")}:</dt> <dd className="inline">{proposal.proposed_by}, {when(proposal.proposed_at, lang)}</dd></div>
                  <div><dt className="inline font-semibold">{tx("Basis")}:</dt> <dd className="inline">{tx(BASIS_LABEL[proposal.basis] ?? "Other")}</dd></div>
                  <div><dt className="inline font-semibold">{tx("Order")}:</dt> <dd className="mono inline">{proposal.order_reference}</dd></div>
                  <div><dt className="inline font-semibold">{tx("Expires")}:</dt> <dd className="inline">{when(proposal.expires_at, lang)}</dd></div>
                </dl>
                {proposal.may_decide && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <form method="post" action="/actions/govern">
                      <input type="hidden" name="intent" value="disposal-approve" />
                      <input type="hidden" name="proposal_id" value={proposal.proposal_id} />
                      <input type="hidden" name="version_id" value={version.id} />
                      <input type="hidden" name="next" value={here} />
                      <button type="submit" className="btn-danger">{rich("Approve: destroy v{0}", version.version_no)}</button>
                    </form>
                    <form method="post" action="/actions/govern">
                      <input type="hidden" name="intent" value="disposal-decline" />
                      <input type="hidden" name="proposal_id" value={proposal.proposal_id} />
                      <input type="hidden" name="version_id" value={version.id} />
                      <input type="hidden" name="next" value={here} />
                      <button type="submit" className="btn-quiet">{tx("Decline")}</button>
                    </form>
                  </div>
                )}
                {proposal.may_withdraw && (
                  <form method="post" action="/actions/govern" className="mt-3">
                    <input type="hidden" name="intent" value="disposal-withdraw" />
                    <input type="hidden" name="proposal_id" value={proposal.proposal_id} />
                    <input type="hidden" name="version_id" value={version.id} />
                    <input type="hidden" name="next" value={here} />
                    <button type="submit" className="btn-quiet">{tx("Withdraw the proposal")}</button>
                  </form>
                )}
                {!proposal.may_decide && !proposal.may_withdraw && (
                  <p className="mt-3 text-[0.75rem] text-ink-500">{tx("The SHO of the case's station decides.")}</p>
                )}
              </div>
            )}
            {!proposal && may.has("document.dispose") && !document.diary_entry && !version.is_derivative && version.lifecycle_state !== "disposed" && (
              <details className="surface-quiet border-l-4 border-l-danger-300 px-5 py-4 md:col-span-2 2xl:col-span-1">
                <summary className="flex cursor-pointer items-center gap-2.5 text-[0.875rem] font-semibold text-danger-700">
                  <span aria-hidden className="tile-alerts h-8 w-8"><IconAlert className="h-4 w-4" /></span>
                  {tx("Disposal")}
                </summary>
                <form method="post" action="/actions/govern" className="mt-3 space-y-2">
                  <p className="text-[0.8125rem] leading-relaxed text-ink-500">
                    {rich("Proposes destroying the stored bytes (kept only if another version shares them) and the derived text of {0}. Nothing happens until the SHO of the case's station approves. {1} The digest, the anchor and the disposal record survive, so the version will verify as disposed rather than as missing.", <span className="mono font-semibold">v{version.version_no}</span>, <strong>{tx("Once approved, it cannot be undone.")}</strong>)}
                  </p>
                  <input type="hidden" name="intent" value="dispose" />
                  <input type="hidden" name="version_id" value={version.id} />
                  <input type="hidden" name="next" value={here} />
                  <label className="block text-[0.8125rem] font-semibold text-ink-600">
                    {tx("Basis")}
                    <select name="basis" className="field mt-1 text-sm" required defaultValue="">
                      <option value="" disabled>
                        {tx("Choose the basis")}
                      </option>
                      <option value="erroneous_upload">{tx("Erroneous upload")}</option>
                      <option value="superseded_original">{tx("Superseded original")}</option>
                      <option value="court_order">{tx("Court order")}</option>
                      <option value="retention_expiry">{tx("Retention expiry (no retention schedule is configured in this build)")}</option>
                    </select>
                  </label>
                  <label className="block text-[0.8125rem] font-semibold text-ink-600">
                    {tx("Order reference")}
                    <input type="text" name="order_reference" required minLength={3} maxLength={80} autoComplete="off"
                      placeholder={tx("e.g. the court order's number")} className="field mt-1 text-sm" />
                  </label>
                  <label className="block text-[0.8125rem] font-semibold text-ink-600">
                    {rich("Type {0} to confirm", <span className="mono">v{version.version_no}</span>)}
                    <input
                      type="text"
                      name="confirm"
                      required
                      pattern={`v${version.version_no}`}
                      autoComplete="off"
                      placeholder={`v${version.version_no}`}
                      className="field mt-1 w-28 text-sm"
                      aria-label={tx("Type v{0} to confirm irreversible disposal", version.version_no)}
                    />
                  </label>
                  <button type="submit" className="btn-danger w-full">
                    {rich("Propose destroying v{0}", version.version_no)}
                  </button>
                </form>
              </details>
            )}

          </aside>
        </div>
      </div>
    </Shell>
  );
}
