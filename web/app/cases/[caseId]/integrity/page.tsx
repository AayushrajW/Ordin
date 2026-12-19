/**
 * Evidence Integrity Record — what this case holds, and whether it still verifies.
 *
 * **This page was a forged statutory form, and that is why it was rewritten.** It
 * rendered "Government of India · Ministry of Home Affairs · State Police Department"
 * over a "Schedule: Part A & Part B [Under Section 63(4)(c) of the Bharatiya Sakshya
 * Adhiniyam, 2023]", declared itself court-admissible, named a real police station and
 * a real court ("Kotwali North / Varanasi Metro", "CJM Court, District Varanasi") where
 * the seed uses fictional people and numbers, carried a hardcoded "FIR No. 142/2026 · GD #88",
 * and stamped the output with "eSign 3.0 / Digital Signature Certificate (DSC)" — over
 * `SimulatedESignProvider`, a soft HMAC.
 *
 * Every one of those is something CLAUDE.md forbids by name: no fabricated compliance
 * claims or certifications in UI copy, never name a stand-in after the real thing,
 * never guess a section number, and the product does not give legal advice.
 *
 * What is left is the part that was always real: digests, the per-version verdicts of
 * `GET /versions/{id}/integrity`, and the custody trail.
 *
 * **Three faults in the first rewrite, fixed here.** It dropped every document whose
 * title began `crypt-` or `sentinel-` — a title is just the upload filename, so anyone
 * could hide a document from its own integrity record, and the one Sentinel tampers
 * with (INTEG-01, a MISMATCH) was among those hidden. It checked only the highest
 * version of each document, which after a redaction is the derivative, so an altered
 * original was never checked at all. And it counted a disposed document among those
 * that "do not currently verify", which is the misreport invariant 5 exists to forbid.
 * Every version the API returns is now checked and listed, and only the states that
 * need someone's attention are counted as needing it.
 */
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import Shell, { PageHeader } from "../../../components/Shell";
import { IconAlert, IconChain, IconCheck, IconClock, IconDoc, IconLock, IconPulse, IconX } from "../../../components/icons";
import {
  currentSubject,
  get,
  type Activity,
  type CaseRecord,
  type CaseSummary,
  type DocumentRecord,
  type Integrity,
  type Version,
} from "../../../lib/api";
import { isRegionalOnly, parseLanguage, regional } from "../../../lib/i18n";
import { loadLanguage, tx, language } from "../../../lib/tr";
import { actionLabel } from "../../../lib/actions";
import { verificationDetail } from "../../../lib/labels";

export const dynamic = "force-dynamic";

/** The five states of `verify()`, rendered as what they are. Never collapsed to a tick.
 *
 * DISPOSED_ANCHOR_ONLY says a disposal was *recorded*, not that it was lawful: a
 * disposal here is one officer choosing a basis, which the system records and cannot
 * judge. Lawfulness is the same kind of finding as admissibility. */
const VERDICT: Record<Integrity["state"], { en: string; hi: string; mr: string; tone: string }> = {
  VERIFIED: { en: "Matches its anchored digest", hi: "एंकर किए गए डाइजेस्ट से मेल खाता है", mr: "अँकर केलेल्या डायजेस्टशी जुळते", tone: "text-verified-700" },
  MISMATCH: { en: "DOES NOT match its anchored digest", hi: "एंकर किए गए डाइजेस्ट से मेल नहीं खाता", mr: "अँकर केलेल्या डायजेस्टशी जुळत नाही", tone: "text-danger-700" },
  PENDING: { en: "Not yet anchored", hi: "अभी एंकर नहीं हुआ", mr: "अद्याप अँकर झालेले नाही", tone: "text-signal-700" },
  DISPOSED_ANCHOR_ONLY: { en: "Disposed (disposal recorded); anchor retained", hi: "निपटान दर्ज; एंकर सुरक्षित", mr: "विल्हेवाट नोंदवली; अँकर जतन", tone: "text-ink-600" },
  UNAVAILABLE: { en: "Stored bytes could not be read", hi: "संग्रहीत बाइट पढ़े नहीं जा सके", mr: "साठवलेले बाइट वाचता आले नाहीत", tone: "text-caution-700" },
};

/** How each state looks: the card, the chip and the edge of a version row. Presentation only. */
const LOOK: Record<Integrity["state"], { word: string; hi: string; mr: string; card: string; chip: string; edge: string }> = {
  VERIFIED: { word: "Verified", hi: "सत्यापित", mr: "पडताळलेले", card: "from-verified-700 via-verified-800 to-verified-900", chip: "chip-verified", edge: "border-l-verified-400" },
  MISMATCH: { word: "Mismatch", hi: "बेमेल", mr: "जुळत नाही", card: "from-danger-600 via-danger-700 to-danger-900", chip: "chip-danger", edge: "border-l-danger-500" },
  PENDING: { word: "Pending", hi: "लंबित", mr: "प्रलंबित", card: "from-signal-600 via-signal-700 to-signal-900", chip: "chip-signal", edge: "border-l-signal-400" },
  DISPOSED_ANCHOR_ONLY: { word: "Disposed", hi: "निस्तारित", mr: "विल्हेवाट लावलेले", card: "from-slate-600 via-slate-700 to-slate-900", chip: "chip-draft", edge: "border-l-slate-400" },
  UNAVAILABLE: { word: "Unavailable", hi: "अनुपलब्ध", mr: "अनुपलब्ध", card: "from-caution-700 via-caution-800 to-caution-900", chip: "chip-caution", edge: "border-l-caution-400" },
};

const STATE_ICON: Record<Integrity["state"], React.ReactNode> = {
  VERIFIED: <IconCheck className="h-7 w-7" />,
  MISMATCH: <IconX className="h-7 w-7" />,
  PENDING: <IconClock className="h-7 w-7" />,
  DISPOSED_ANCHOR_ONLY: <IconLock className="h-7 w-7" />,
  UNAVAILABLE: <IconAlert className="h-7 w-7" />,
};

/** States that need a person to look. Disposal is a recorded outcome, not a fault. */
const NEEDS_ATTENTION: ReadonlySet<string> = new Set(["MISMATCH", "UNAVAILABLE", "PENDING"]);

type Checked = { version: Version; integrity: Integrity | null };

export default async function IntegrityRecordPage({
  params,
  searchParams,
}: {
  params: Promise<{ caseId: string }>;
  searchParams: Promise<{ docId?: string }>;
}) {
  await loadLanguage();
  const { caseId } = await params;
  const { docId } = await searchParams;

  const subject = await currentSubject();
  if (!subject) redirect("/login");

  const jar = await cookies();
  const lang = parseLanguage(jar.get("ordin_lang")?.value);
  // Regional text replaces English only for a reader who chose the regional language
  // alone; English + regional readers keep the English here, as before.
  const r = isRegionalOnly(lang) ? regional(lang) : null;
  const regionalOnly = r !== null;
  const t = (en: string, hi: string, mr: string) => (r === "mr" ? mr : r === "hi" ? hi : en);
  const rt = (x: { hi: string; mr: string }) => (r === "mr" ? x.mr : x.hi);

  const [record, summary, documents, activity] = await Promise.all([
    get<CaseRecord>(`/cases/${caseId}`),
    get<CaseSummary>(`/cases/${caseId}/summary`),
    get<DocumentRecord[]>(`/cases/${caseId}/documents`),
    get<Activity[]>(`/cases/${caseId}/activity`),
  ]);

  if (!record || !documents) notFound();

  // Every document the API returned, and every version of each. The API has already
  // applied disclosure: a grantee is given derivatives only, so this cannot reach an
  // original they may not receive.
  const selected = docId ? documents.filter((d) => d.id === docId) : documents;
  const checked = await Promise.all(
    selected.map(async (doc) => ({
      doc,
      versions: await Promise.all(
        doc.versions.map(
          async (version): Promise<Checked> => ({
            version,
            integrity: await get<Integrity>(`/versions/${version.id}/integrity`),
          })
        )
      ),
    }))
  );

  const allVersions = checked.flatMap((c) => c.versions);
  const generatedAt = new Date().toISOString().replace("T", " ").slice(0, 19) + " UTC";
  // A missing verdict needs attention too: the check was not made, so nothing is known.
  const attention = allVersions.filter(
    (v) => !v.integrity || NEEDS_ATTENTION.has(v.integrity.state)
  ).length;
  const mismatches = allVersions.filter((v) => v.integrity?.state === "MISMATCH").length;
  // The headline is the worst state among the verdicts below, never better than any of
  // them. A missing verdict counts as UNAVAILABLE: nothing is known about it.
  const counts = (Object.keys(VERDICT) as Integrity["state"][]).map((state) => ({
    state,
    n: allVersions.filter((v) => (v.integrity?.state ?? "UNAVAILABLE") === state).length,
  }));
  const countOf = (state: Integrity["state"]) => counts.find((c) => c.state === state)?.n ?? 0;
  const headline: Integrity["state"] | null =
    allVersions.length === 0
      ? null
      : countOf("MISMATCH") > 0
      ? "MISMATCH"
      : countOf("UNAVAILABLE") > 0
      ? "UNAVAILABLE"
      : countOf("PENDING") > 0
      ? "PENDING"
      : countOf("VERIFIED") > 0
      ? "VERIFIED"
      : "DISPOSED_ANCHOR_ONLY";

  return (
    <Shell subject={subject} returnTo={`/cases/${caseId}/integrity`} active="cases">
      <PageHeader
        crumbs={[
          { label: tx("Case files"), href: "/" },
          { label: record.reference, href: `/cases/${caseId}` },
          { label: t("Integrity record", "अखंडता अभिलेख", "अखंडता अभिलेख") },
        ]}
        eyebrow={t("Evidence integrity record", "अखंडता अभिलेख", "पुरावा अखंडता अभिलेख")}
        title={
          <span className="flex flex-wrap items-center gap-3.5">
            <span aria-hidden className="tile-audit h-12 w-12 rounded-2xl shadow-card ring-1 ring-emerald-200/70"><IconChain className="h-6 w-6" /></span>
            <span className="font-mono text-[1.7rem] font-semibold tracking-[-0.01em] sm:text-[2.05rem]">{record.reference}</span>
          </span>
        }
        meta={
          <p className="text-xs text-ink-600" lang={r ?? undefined}>
            {t(
              "Every version available to you, checked at the moment this page was built.",
              "आपको उपलब्ध प्रत्येक संस्करण, इस पृष्ठ के बनते समय जाँचा गया।",
              "तुम्हाला उपलब्ध असलेली प्रत्येक आवृत्ती, हे पान तयार होताना तपासली गेली."
            )}
          </p>
        }
        actions={
          <Link href={`/cases/${caseId}`} className="btn-quiet">
            {t("Back to case", "मामले पर लौटें", "प्रकरणाकडे परत जा")}
          </Link>
        }
      />

      <div className="mx-auto max-w-[70rem] space-y-5 px-6 py-6 lg:px-10">
        {headline && (
          <section
            aria-labelledby="verdict-heading"
            className={`relative overflow-hidden rounded-3xl bg-gradient-to-br ${LOOK[headline].card} px-6 py-7 text-white shadow-lift sm:px-8`}
          >
            <div aria-hidden className="hero-grid pointer-events-none absolute inset-0" />
            <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-white/10 blur-3xl" />
            <div className="relative flex flex-wrap items-center justify-between gap-6">
              <div className="flex items-center gap-5">
                <span aria-hidden className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-white/15 ring-1 ring-white/25 backdrop-blur">
                  {STATE_ICON[headline]}
                </span>
                <div>
                  <p className="font-mono text-[0.7rem] font-medium uppercase tracking-[0.16em] text-white/80">
                    {t("Across the versions available to you", "उपलब्ध संस्करणों की स्थिति", "उपलब्ध आवृत्त्यांची स्थिती")}
                  </p>
                  <h2 id="verdict-heading" className="mt-1 font-display text-[2.6rem] font-semibold leading-none tracking-[-0.02em] sm:text-[3.2rem]">
                    {regionalOnly ? rt(LOOK[headline]) : LOOK[headline].word}
                  </h2>
                  <p className="mt-2 max-w-xl text-[0.85rem] leading-snug text-white/90">
                    {regionalOnly
                      ? rt(VERDICT[headline])
                      : headline === "VERIFIED"
                      ? countOf("DISPOSED_ANCHOR_ONLY") > 0
                        ? tx("Every version below matches its anchored digest, or is disposed with its anchor retained.")
                        : tx("Every version below matches its anchored digest.")
                      : headline === "DISPOSED_ANCHOR_ONLY"
                      ? tx("Every version below is disposed, with its disposal recorded and its anchor retained.")
                      : headline === "MISMATCH"
                      ? tx("{0} {1} not match the anchored digest. Read each state below.", mismatches, mismatches === 1 ? tx("version does") : tx("versions do"))
                      : headline === "PENDING"
                      ? tx("At least one version below is not yet anchored. A pending anchor is a normal state, not a missing record.")
                      : tx("At least one version below could not be read, or returned no verdict.")}
                  </p>
                </div>
              </div>
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5" aria-label={t("Versions by state", "स्थितिवार संस्करण", "स्थितीनुसार आवृत्त्या")}>
                {counts.map(({ state, n }) => (
                  <li key={state} className={`rounded-2xl px-3 py-2 ring-1 ${n > 0 ? "bg-white/15 ring-white/30" : "bg-white/5 ring-white/10"}`}>
                    <p className="num font-display text-[1.5rem] font-semibold leading-none">{n}</p>
                    <p className="mt-1 font-mono text-[0.6rem] uppercase tracking-[0.12em] text-white/85">{regionalOnly ? rt(LOOK[state]) : LOOK[state].word}</p>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}

        {/* What this is, said before anything else, so it cannot be mistaken for
            something it is not. The page it replaced asserted the opposite. */}
        <div className="rounded-2xl border border-paper-300/80 border-l-4 border-l-ink-400 bg-paper-100 px-5 py-4 text-xs leading-relaxed text-ink-600">
          <p>
            <strong className="text-ink-800">
              {t("This is not a certificate.", "यह प्रमाणपत्र नहीं है।", "हे प्रमाणपत्र नाही.")}
            </strong>{" "}
            {r === "mr"
              ? "हा एक अहवाल आहे: या प्रकरणात काय आहे आणि प्रत्येक आवृत्ती तिच्यासाठी नोंदवलेल्या डायजेस्टशी अजूनही जुळते का. तो स्वीकारार्हता, अनुपालन किंवा पुराव्याला किती महत्त्व द्यावे याबद्दल कोणताही दावा करत नाही — ते निर्णय न्यायालयाचे आहेत, प्रणालीचे नाहीत."
              : regionalOnly
              ? "यह एक रिपोर्ट है: इस मामले में क्या रखा है और क्या प्रत्येक संस्करण अपने दर्ज डाइजेस्ट से मेल खाता है। यह स्वीकार्यता, अनुपालन या साक्ष्य के महत्व के बारे में कोई दावा नहीं करता।"
              : "It is a report of what this case holds and whether each version still matches the digest recorded for it. It makes no claim about admissibility, compliance, or the weight any of it should carry — those are judgements for a court, not outputs of a system."}
          </p>
          <p className="mt-2">
            {r === "mr"
              ? "स्वाक्षरी SimulatedESignProvider तयार करते — प्रत्येक आवृत्तीचा डायजेस्ट तिच्या प्रकरण, दस्तऐवज व स्वाक्षरीकर्त्याशी जोडणारा एक सॉफ्ट HMAC, डिजिटल स्वाक्षरी प्रमाणपत्र नाही. अँकर भांडार ही याच प्रणालीच्या स्वतःच्या डेटाबेसमधील हॅश साखळी आहे: ती नंतर झालेला बदल ओळखते, तो रोखत नाही, आणि बाहेरील कोणीही तिचा साक्षीदार नाही."
              : regionalOnly
              ? "हस्ताक्षर SimulatedESignProvider बनाता है — एक सॉफ़्ट HMAC, डिजिटल हस्ताक्षर प्रमाणपत्र नहीं। एंकर भंडार इसी प्रणाली के अपने डेटाबेस में एक हैश शृंखला है: यह बाद में हुए परिवर्तन का पता लगाता है, उसे रोकता नहीं, और कोई बाहरी साक्षी इसे नहीं देखता।"
              : "Signatures are produced by SimulatedESignProvider, a soft HMAC binding each version's digest to its case, document and signer — not a Digital Signature Certificate. The anchor store is a hash chain inside this system's own database, so it detects alteration after the fact; it does not prevent it, and it is not witnessed by anyone else."}
          </p>
        </div>

        <div className="panel">
          <div className="panel-head">
            <h2 className="panel-title flex items-center gap-3">
              <span aria-hidden className="tile-documents h-9 w-9 shadow-sm"><IconDoc className="h-4 w-4" /></span>
              {t("Documents", "दस्तावेज़", "दस्तऐवज")}
              <span className="text-xs font-normal text-ink-500">
                ({checked.length} · {allVersions.length} {t(allVersions.length === 1 ? "version" : "versions", "संस्करण", allVersions.length === 1 ? "आवृत्ती" : "आवृत्त्या")})
              </span>
            </h2>
            <p className="mono rounded-full bg-paper-100 px-3 py-1 text-[0.72rem] text-ink-500 ring-1 ring-inset ring-paper-300/70">{generatedAt}</p>
          </div>

          {checked.length === 0 ? (
            <p className="px-5 py-6 text-sm text-ink-500">
              {docId
                ? t(
                    "That document is not in this case, or is not available to you.",
                    "यह दस्तावेज़ इस मामले में आपको उपलब्ध नहीं है।",
                    "तो दस्तऐवज या प्रकरणात नाही, किंवा तुम्हाला उपलब्ध नाही."
                  )
                : t(
                    "This case holds no document available to you.",
                    "इस मामले में आपको उपलब्ध कोई दस्तावेज़ नहीं है।",
                    "या प्रकरणात तुम्हाला उपलब्ध असा कोणताही दस्तऐवज नाही."
                  )}
            </p>
          ) : (
            <ul className="divide-y divide-paper-200">
              {checked.map(({ doc, versions }) => (
                <li key={doc.id} className="px-5 py-4">
                  <p className="flex items-center gap-3 text-sm font-semibold text-ink-900">
                    <span aria-hidden className="tile-documents h-8 w-8"><IconDoc className="h-4 w-4" /></span>
                    {doc.title}
                  </p>
                  {versions.length === 0 ? (
                    <p className="mt-1.5 text-xs text-ink-500">
                      {t("No version available to you.", "कोई संस्करण उपलब्ध नहीं।", "तुम्हाला कोणतीही आवृत्ती उपलब्ध नाही.")}
                    </p>
                  ) : (
                    <ul className="mt-3 space-y-2 sm:pl-11">
                      {versions.map(({ version, integrity }) => {
                        const verdict = integrity ? VERDICT[integrity.state] : null;
                        return (
                          <li key={version.id} className={`rounded-xl border border-paper-300/70 border-l-4 bg-paper-100/70 px-3.5 py-2.5 ${LOOK[integrity?.state ?? "UNAVAILABLE"].edge}`}>
                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                              <span className="mono text-[0.75rem] text-ink-600">
                                v{version.version_no}
                                {version.is_derivative
                                  ? t(" · redacted derivative", " · संपादित प्रति", " · काळेकरण केलेली प्रत")
                                  : t(" · original", " · मूल", " · मूळ")}
                              </span>
                              <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${verdict?.tone ?? "text-caution-700"}`}>
                                <span className={LOOK[integrity?.state ?? "UNAVAILABLE"].chip}>{integrity?.state ?? tx("UNAVAILABLE")}</span>
                                {integrity?.state === "VERIFIED" ? (
                                  <IconCheck className="mr-1 inline h-3.5 w-3.5" />
                                ) : integrity?.state === "DISPOSED_ANCHOR_ONLY" ? (
                                  <IconLock className="mr-1 inline h-3.5 w-3.5" />
                                ) : null}
                                {verdict
                                  ? t(verdict.en, verdict.hi, verdict.mr)
                                  : t("No verdict was returned", "जाँच का परिणाम नहीं मिला", "तपासणीचा निकाल मिळाला नाही")}
                              </span>
                            </div>
                            <p className="mono mt-1 break-all text-[0.75rem] text-ink-500">
                              {version.sha256}
                            </p>
                            {integrity?.detail && (
                              <p className="mt-0.5 text-[0.75rem] text-ink-500">{verificationDetail(integrity.detail, lang)}</p>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}

          {attention > 0 && (
            <p
              className={`border-t border-paper-200 px-5 py-3 text-xs ${
                mismatches > 0 ? "bg-danger-50 text-danger-700" : "bg-caution-50 text-caution-700"
              }`}
            >
              {r === "mr"
                ? `${attention} ${attention === 1 ? "आवृत्तीकडे" : "आवृत्त्यांकडे"} लक्ष देणे आवश्यक आहे — ${mismatches} डायजेस्टशी जुळत नाहीत. वर प्रत्येकीची स्थिती पाहा.`
                : regionalOnly
                ? `${attention} संस्करण पर ध्यान आवश्यक है — ${mismatches} डाइजेस्ट से मेल नहीं खाते। ऊपर प्रत्येक की स्थिति देखें।`
                : `${attention} ${attention === 1 ? "version needs" : "versions need"} attention` +
                  (mismatches > 0
                    ? ` — ${mismatches} ${mismatches === 1 ? "does" : "do"} not match the anchored digest.`
                    : " — not yet anchored, or not readable; none mismatches.") +
                  " Read each state above rather than treating this record as a clean bill."}
            </p>
          )}
        </div>

        {activity && activity.length > 0 && (
          <div className="panel">
            <h2 className="panel-title flex items-center gap-3 border-b border-paper-300/70 px-5 py-3.5">
              <span aria-hidden className="tile-audit h-9 w-9 shadow-sm"><IconPulse className="h-4 w-4" /></span>
              {t("Custody", "अभिरक्षा", "ताबा")}
            </h2>
            <ol className="divide-y divide-paper-200">
              {activity.slice(0, 20).map((a) => (
                <li
                  key={a.seq}
                  className="flex items-center justify-between gap-3 px-5 py-2.5 text-xs"
                >
                  <span className="flex items-center gap-2.5">
                    <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-emerald-500 ring-4 ring-emerald-50" />
                    <span className="font-semibold text-ink-800">{a.actor ?? tx("System")}</span>
                    <span className="text-ink-600"> {actionLabel(a.action, language())}</span>
                  </span>
                  <span className="mono shrink-0 text-[0.75rem] text-ink-500">#{a.seq}</span>
                </li>
              ))}
            </ol>
            <p className="flex items-center gap-2 border-t border-paper-200 bg-paper-100 px-5 py-2.5 text-[0.75rem] text-ink-500">
              <IconChain className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
              {t(
                "Append-only hash chain. Actions and identifiers only — never document text.",
                "केवल-वर्धित हैश शृंखला। केवल कार्यवाही एवं पहचानकर्ता — कभी दस्तावेज़ का पाठ नहीं।",
                "फक्त भर घालता येणारी हॅश साखळी. फक्त कृती व ओळख क्रमांक — दस्तऐवजाचा मजकूर कधीच नाही."
              )}
            </p>
          </div>
        )}

        <p className="px-1 text-[0.75rem] leading-relaxed text-ink-500">
          {/* "द्वारा तैयार" said "prepared by" - attributing authorship of a record the
              system computed. "के लिए" is "for", which is what the English says. */}
          {t("Generated for", "इनके लिए तैयार:", "यांच्यासाठी तयार:")}{" "}
          <span className="font-semibold text-ink-700">{subject.display_name}</span>
          {summary?.route === "grant"
            ? t(
                " — reaching this case by grant, so it lists only the versions they may receive.",
                " — अनुदान के माध्यम से, इसलिए केवल वे संस्करण जो इन्हें मिल सकते हैं।",
                " — विशेष परवानगीद्वारे हे प्रकरण पाहत आहेत, म्हणून त्यांना मिळू शकतील त्याच आवृत्त्या यात आहेत."
              )
            : "."}
        </p>
      </div>
    </Shell>
  );
}
