/**
 * The case dashboard, and the front door for anyone already signed in.
 *
 * Without a session this redirects to `/welcome`, the landing page that leads to the
 * real login at `/login` (ADR 0024) — or
 * to `/awaiting-placement` when the account is authenticated but holds no post.
 *
 * Holds the quick-action launcher (upload, search, integrity record, Sentinel), the
 * exhibit classification table, the custody trail and the case status tabs.
 *
 * The integrity record used to be called a "BSA § 63 Certificate" here and on every
 * screen that linked to it. It is a report of what each document's digest is and
 * whether it still matches — not a certificate, and not a statement about any statute.
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import Shell, { ClearancePips } from "./components/Shell";
import DashboardView from "./components/DashboardView";
import NewCase from "./components/NewCase";
import { CASE_REGISTRATION_ERRORS } from "./lib/caseErrors";
import { IconArrowRight, IconCases, IconChain, IconDoc, IconEye, IconLock, IconPen, IconRedact, IconUpload, IconSearch, IconPulse } from "./components/icons";
import { Empty, Notice, TechnicalDetails, Bi, STATES, stateLabel } from "./components/ui";
import { getDictionaryTerm, isPaired, isRegionalOnly, parseLanguage, regional, type Text } from "./lib/i18n";
import {
  authStatus,
  currentSubject,
  get,
  type CaseRecord,
  type CaseSummary,
  type Completeness,
  type DocumentRecord,
  type Activity,
  type Supervision,
  type IncomingTransfer,
} from "./lib/api";
import { loadLanguage, msg, rich, tx } from "./lib/tr";

export const dynamic = "force-dynamic";

const PROMISES = [
  {
    icon: <IconLock className="h-4 w-4" />,
    title: msg("Authorization inside every query"),
    // "Seven dimensions, evaluated in the database" - purpose is the seventh, and no
    // predicate reads it: a grant admits on being unexpired, unrevoked and not
    // self-issued. Its purpose is stored and shown, not tested.
    body: msg("Designation, organization, jurisdiction, clearance, seal and grant expiry are evaluated in the database; a grant's purpose is recorded and shown, not tested. A case you may not open is not in the list, the count, the search or the autocomplete."),
  },
  {
    icon: <IconRedact className="h-4 w-4" />,
    title: msg("Redaction that destroys, not covers"),
    // An absolute detection claim the detector disclaims (domain/pii.py, AR-6):
    // there is no entity recognition, so a name nobody recorded is not found.
    body: msg("Every recorded party and labelled value, and any phone, ID or e-mail pattern, is found wherever it appears — including the narrative — and burned out of the page. A name nobody recorded is not found."),
  },
  {
    icon: <IconChain className="h-4 w-4" />,
    title: msg("A hash-chained record of custody"),
    // "Every view" was false: the OCR-text and field reads write no row.
    body: msg("Uploads, rendered page views, field commits, exports, redactions and case changes each append an audit row that commits to the one before it."),
  },
  {
    // Was "Statutory Admissibility (BSA § 63)" over "anchored to a cryptographic
    // Merkle root for legal admissibility in judicial trials". Three errors in one
    // tile: admissibility is a court's finding and not a feature, there is no Merkle
    // tree (the chain is linear), and "root" implied an external commitment that
    // does not exist. The five states below are the thing that is actually built.
    icon: <IconEye className="h-4 w-4" />,
    title: msg("Verification returns a state, not a tick"),
    body: msg("VERIFIED, MISMATCH, PENDING, DISPOSED_ANCHOR_ONLY or UNAVAILABLE — because a disposed document is not a tampered one, and one awaiting its anchor is not missing."),
  },
];


/** Each stage of the journey in its own hue; the label always says which stage it is. */
const JOURNEY_TONE: Record<string, { card: string; dot: string; text: string }> = {
  registered: { card: "border-ink-200 bg-ink-100/50", dot: "bg-ink-700 text-white", text: "text-ink-700" },
  under_investigation: { card: "border-sky-200 bg-sky-50", dot: "bg-sky-700 text-white", text: "text-sky-800" },
  filed: { card: "border-violet-200 bg-violet-50", dot: "bg-violet-700 text-white", text: "text-violet-800" },
  in_trial: { card: "border-purple-200 bg-purple-50", dot: "bg-purple-700 text-white", text: "text-purple-800" },
  closed: { card: "border-slate-200 bg-slate-50", dot: "bg-slate-600 text-white", text: "text-slate-700" },
};

/** A stat card: the area's colour tile, a mono label and the number in Fraunces. */
function StatCard({
  tile, icon, label, value, hint, caution = false,
}: { tile: string; icon: React.ReactNode; label: React.ReactNode; value: React.ReactNode; hint?: React.ReactNode; caution?: boolean }) {
  return (
    <div className="surface relative overflow-hidden px-5 py-5">
      <div className="flex items-start justify-between gap-3">
        <p className="font-mono text-[0.68rem] font-medium uppercase tracking-eyebrow text-ink-400">{label}</p>
        <span className={`${tile} h-10 w-10`}>{icon}</span>
      </div>
      <p className={`num mt-2 font-display text-[2rem] font-semibold leading-none tracking-tight sm:text-[2.4rem] ${caution ? "text-caution-600" : "text-ink-900"}`}>{value}</p>
      {hint && <p className="mt-2.5 text-[0.75rem] leading-snug text-ink-500">{hint}</p>}
    </div>
  );
}

export default async function Home({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await loadLanguage();
  const { error } = await searchParams;
  const subject = await currentSubject();
  if (!subject) {
    const status = await authStatus();
    redirect(status?.must_change_password ? "/account/password" : status?.authenticated ? "/awaiting-placement" : "/welcome");
  }
  // A reviewer post reaches no case; its work is the Review screen (slice 12).
  if (subject.is_reviewer) redirect("/review");
  // A Malkhana in-charge reads no case; the register is its home.
  if (subject.capabilities?.includes("custody.keep") && !subject.exploring) redirect("/malkhana");
  if (subject.capabilities?.includes("custody.examine") && !subject.exploring) redirect("/lab");
  if (subject.capabilities?.includes("case.bundle.read") && !subject.exploring) redirect("/court");
  if (subject.capabilities?.includes("audit.read") && !subject.exploring) redirect("/audit");

  const jar = await cookies();
  const lang = parseLanguage(jar.get("ordin_lang")?.value);
  // `r` is set only for a reader who chose Hindi or Marathi alone; `tr` picks which.
  const r = isRegionalOnly(lang) ? regional(lang) : null;
  const tr = (hi: string, mr: string) => (r === "mr" ? mr : hi);
  const pairedWith = isPaired(lang) ? regional(lang) : null;

  // **null is a failure, [] is an answer.** `get` returns null on any error, and
  // this used to coalesce it to [] - so an unreachable API told the user they held
  // no designation and no grant.
  const may = new Set(subject.capabilities ?? []);
  const [fetchedCases, counted, supervision, incoming] = await Promise.all([
    get<CaseRecord[]>("/cases?limit=50"),
    get<{ count: number }>("/cases/count"),
    may.has("supervision.counts") ? get<Supervision>("/supervision/overview") : Promise.resolve(null),
    may.has("case.transfer") ? get<IncomingTransfer[]>("/transfers/incoming") : Promise.resolve(null),
  ]);
  const cases = fetchedCases ?? [];
  // Everything per case at once, not one kind of request after another: each is a
  // fraction of a second, and waiting on them in series made the home page the slowest.
  const [summaries, completenessList, documentsList] = await Promise.all([
    Promise.all(cases.map((c) => get<CaseSummary>(`/cases/${c.id}/summary`))),
    Promise.all(cases.map((c) => get<Completeness>(`/cases/${c.id}/completeness`))),
    Promise.all(cases.map((c) => get<DocumentRecord[]>(`/cases/${c.id}/documents`).then((d) => d ?? []))),
  ]);

  // **Activity across every case, not one.** The panel read a single case - the
  // specimen reference if present, else whichever came first - so an officer with
  // several cases never saw what happened on the others. Each case's rows come through
  // its own authorized endpoint; capped at ten cases to bound the requests.
  const primaryCase = cases[0];
  const perCase = await Promise.all(
    cases.slice(0, 10).map(async (c) =>
      ((await get<Activity[]>(`/cases/${c.id}/activity`)) ?? []).map((a) => ({ ...a, caseRef: c.reference })),
    ),
  );
  const activities = perCase.flat().sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);

  // An administrator reads nothing - unless this development machine lets them explore.
  const adminOnly = subject.is_administrative && !subject.exploring;

  const documents = summaries.reduce((n, s) => n + (s?.documents ?? 0), 0);
  // The banner sums drafts across every case; its button opens a case that has some,
  // not the hard-picked primary case, which may have none.
  const draftCase = cases[summaries.findIndex((s) => (s?.drafts_awaiting ?? 0) > 0)] ?? primaryCase;
  const drafts = summaries.reduce((n, s) => n + (s?.drafts_awaiting ?? 0), 0);
  const originalReader = summaries.some((s) => s?.disclosure === "original");

  // How many of the listed cases sit at each stage (Sentinel's fixtures are not casework).
  const journey: Record<string, number> = {};
  for (const c of cases) {
    if (c.reference.startsWith("SNT-")) continue;
    journey[c.state] = (journey[c.state] ?? 0) + 1;
  }
  // A greeting by the hour on a station wall clock (IST).
  const hour = Number(new Date().toLocaleString("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }));
  const greeting = hour < 12 ? tx("Good morning") : hour < 17 ? tx("Good afternoon") : tx("Good evening");

  const reachable = counted?.count ?? cases.length;
  // The signed-in officer's own name and post, as before: the reader is that person.
  const briefing: Text = {
    en:
      `Case files. ${reachable} ${reachable === 1 ? "case is" : "cases are"} within reach of ` +
      `${subject.display_name}, ${subject.title}. ${documents} documents. ` +
      (originalReader ? `${drafts} fields awaiting a human.` : "You receive redacted derivatives only."),
    hi:
      `मुक़दमा पंजिका। ${subject.display_name}, ${subject.title} की पहुँच में ${reachable} ` +
      `${reachable === 1 ? "मुक़दमा है" : "मुक़दमे हैं"}। ${documents} दस्तावेज़। ` +
      (originalReader ? `${drafts} फ़ील्ड मानवीय पुष्टि की प्रतीक्षा में।` : "आपको केवल विलोपित प्रतियाँ मिलती हैं।"),
    mr:
      `गुन्हे नोंदवही. ${subject.display_name}, ${subject.title} यांच्या पोहोचेत ${reachable} ` +
      `${reachable === 1 ? "प्रकरण आहे" : "प्रकरणे आहेत"}. ${documents} दस्तऐवज. ` +
      (originalReader ? `${drafts} फील्ड मानवी पडताळणीच्या प्रतीक्षेत.` : "तुम्हाला फक्त काळेकरण केलेल्या प्रती मिळतात."),
  };

  return (
    <Shell
      subject={subject}
      returnTo="/"
      active="cases"
      voice={{
        briefing,
        commands: cases.slice(0, 3).map((c, i) => ({
          phrase: i === 0 ? tx("open the case") : tx("open case {0}", i + 1),
          aliases: i === 0 ? [tx("open first case")] : [],
          href: `/cases/${c.id}`,
          label: `Open ${c.reference}`,
        })),
      }}
    >
      {/* ── Greeting band: who you are and what is within reach today ───────────── */}
      <div className="mx-auto max-w-[88rem] px-6 pt-6 lg:px-10">
        <section className="hero-ink animate-rise rounded-3xl shadow-glow" aria-labelledby="home-greeting">
          <div aria-hidden className="hero-grid pointer-events-none absolute inset-0" />
          <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-accent-500/20 blur-3xl" />
          <div className="relative px-6 py-8 sm:px-8 lg:px-10 lg:py-10">
            <div className="flex flex-wrap items-start justify-between gap-6">
              <div className="min-w-0 max-w-3xl">
                <p className="font-mono text-[0.7rem] font-medium uppercase tracking-eyebrow text-accent-300">
                  {getDictionaryTerm("nav_cases", lang)}
                  {pairedWith ? <span lang={pairedWith} className="hi ml-2 normal-case tracking-normal text-ink-200">{pairedWith === "mr" ? "प्रकरण नोंदवही" : "मामला पंजिका"}</span> : null}
                  {r ? <span className="ml-2 normal-case tracking-normal text-ink-200">{tr("· मुक़दमा पंजिका एवं अन्वेषण संचिका", "· प्रकरण नोंदवही व तपास फाइल")}</span> : null}
                </p>
                <h1 id="home-greeting" className="mt-3 font-display text-[2rem] font-semibold leading-[1.1] tracking-[-0.02em] text-white sm:text-[2.6rem]">
                  {r ? tr("नमस्ते, ", "नमस्कार, ") : `${greeting}, `}
                  <span className="font-display font-medium italic text-accent-300">{subject.display_name}</span>
                </h1>
                <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[0.9rem] text-ink-200">
                  <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.07] px-3 py-1 font-medium text-white">
                    {r ? tr(`पद: ${subject.title}`, `पद: ${subject.title}`) : subject.title}
                  </span>
                  <span className="inline-flex items-center gap-2">
                    {r ? tr("सुरक्षा स्तर", "सुरक्षा स्तर") : "Clearance"} <ClearancePips level={subject.clearance_level} dark />
                  </span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {subject.is_administrative && (
                  <a href="/admin" className="btn border border-white/15 bg-white/[0.08] px-3.5 py-2 text-xs text-white hover:bg-white/[0.14]">
                    <IconLock className="h-3.5 w-3.5 text-ink-200" />
                    {r ? tr("प्रशासन", "प्रशासन") : "Administration"}
                  </a>
                )}
                {/* An administrator reads no case, so search and upload can do nothing
                    for them; the buttons were offered anyway. */}
                {!adminOnly && (
                  <>
                    <a href="/search" className="btn border border-white/15 bg-white/[0.08] px-3.5 py-2 text-xs text-white hover:bg-white/[0.14]">
                      <IconSearch className="h-3.5 w-3.5 text-ink-200" />
                      {r ? tr("खोज", "शोधा") : "Search"}
                    </a>
                    {/* For every post that files documents, with or without a case yet: the
                        upload screen offers to register one. Hiding it left an officer with
                        no case no way to find out how to start. */}
                    {may.has("document.upload") && (
                      <a href="/upload" className="btn-primary px-4 py-2 text-xs">
                        <IconUpload className="h-3.5 w-3.5 text-accent-100" />
                        {r ? tr("साक्ष्य अपलोड", "पुरावा अपलोड करा") : "Upload evidence"}
                      </a>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Today's counts, as the page already has them - nothing computed here. */}
            {!adminOnly && (
              <dl className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:max-w-3xl">
                <div className="rounded-2xl border border-white/10 bg-white/[0.06] px-4 py-3 backdrop-blur">
                  <dt className="text-[0.75rem] font-medium text-ink-200">{r ? tr("खुले मुक़दमे", "तुमच्यासाठी खुली प्रकरणे") : "Cases open to you"}</dt>
                  <dd className="num mt-1 font-display text-[1.75rem] font-semibold leading-none text-white">{counted?.count ?? cases.length}</dd>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.06] px-4 py-3 backdrop-blur">
                  <dt className="text-[0.75rem] font-medium text-ink-200">{r ? tr("दस्तावेज़", "दस्तऐवज") : "Documents"}</dt>
                  <dd className="num mt-1 font-display text-[1.75rem] font-semibold leading-none text-white">{documents}</dd>
                </div>
                {originalReader && (
                  <div className="rounded-2xl border border-white/10 bg-white/[0.06] px-4 py-3 backdrop-blur">
                    <dt className="text-[0.75rem] font-medium text-ink-200">{r ? tr("समीक्षा शेष", "व्यक्तीच्या पडताळणीची प्रतीक्षा") : "Awaiting a person"}</dt>
                    <dd className="num mt-1 font-display text-[1.75rem] font-semibold leading-none text-accent-300">{drafts}</dd>
                  </div>
                )}
              </dl>
            )}
          </div>
        </section>
      </div>

      {subject.exploring && (
        <div className="mx-auto max-w-[88rem] px-6 pt-6 lg:px-10">
          <Notice tone="caution" title={tx("Exploring: this administrator has every post's access")}>
            {tx("Set by ORDIN_ADMIN_EXPLORE on this development machine so the whole product can be seen from one account. What you open and change is recorded against your name. A deployment refuses to start with it on, and there an administrator opens no case.")}
          </Notice>
        </div>
      )}
      {adminOnly ? (
        // **An administrator decides who may look, and does not look** (ADR 0025).
        // This screen showed them an officer's dashboard of zeros, called them a
        // "grantee", and said "redacted derivatives only" - all wrong for the role.
        <div className="mx-auto max-w-[88rem] px-6 py-6 lg:px-10">
          <section className="panel">
            <div className="grid gap-8 px-6 py-8 md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-center">
              <span className="tile-audit h-14 w-14 rounded-2xl"><IconLock className="h-6 w-6" /></span>
              <div>
                <p className="eyebrow">{r ? tr("प्रशासक", "प्रशासक") : "Administrator"}</p>
                <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight text-ink-900">
                  {r ? tr("आप तय करते हैं कि कौन देखे — स्वयं नहीं देखते।", "कोण पाहू शकेल हे तुम्ही ठरवता — तुम्ही स्वतः पाहत नाही.") : <>{rich("You decide who may look. You do {0} look.", <span className="em">{tx("not")}</span>)}</>}
                </h2>
                <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-500">
                  {r
                    ? tr("प्रशासनिक पद किसी मुक़दमे तक नहीं पहुँचता। खाते स्थापित करें, मुक़दमे पंजीबद्ध करें और अधिकारी नामित करें।", "प्रशासकीय पद कोणतेही प्रकरण उघडत नाही — येथे किंवा इतरत्र. प्रकरण यादी, शोध आणि प्रत्येक दस्तऐवज तुम्हाला नाकारणारे तेच धोरण ठरवते. प्रशासन विभागातून खाती नेमा, प्रकरणे नोंदवा आणि अधिकारी नियुक्त करा.")
                    : "An administrative post opens no case record, here or anywhere: the case list, search and every document are decided by the same policy that refuses you. Place accounts, register cases and designate officers from Administration."}
                </p>
              </div>
              <a href="/admin" className="btn-primary self-start px-4 py-2 text-sm md:self-center">
                <IconLock className="h-4 w-4 text-accent-100" />
                {r ? tr("प्रशासन खोलें", "प्रशासन उघडा") : "Open Administration"}
                <IconArrowRight className="h-3.5 w-3.5" />
              </a>
            </div>
          </section>
        </div>
      ) : (
      <div className="mx-auto max-w-[88rem] space-y-8 px-6 py-6 lg:px-10">
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <StatCard
            tile="tile-cases"
            icon={<IconCases className="h-5 w-5" />}
            label={<Bi en={getDictionaryTerm("stat_cases", "en")} hi={getDictionaryTerm("stat_cases", "hi")} mr={getDictionaryTerm("stat_cases", "mr")} lang={lang} />}
            value={counted?.count ?? cases.length}
            hint={r ? tr("नीति द्वारा क्वेरी के भीतर निर्धारित", "क्वेरीच्या आतच धोरणाद्वारे ठरवलेले") : "Decided by policy inside the query"}
          />
          <StatCard
            tile="tile-documents"
            icon={<IconDoc className="h-5 w-5" />}
            label={<Bi en={getDictionaryTerm("stat_documents", "en")} hi={getDictionaryTerm("stat_documents", "hi")} mr={getDictionaryTerm("stat_documents", "mr")} lang={lang} />}
            value={documents}
            hint={originalReader ? (r ? tr("मूल साक्ष्य एवं विलोपित प्रतियाँ", "मूळ दस्तऐवज व त्यांच्या काळेकरण केलेल्या प्रती") : "Originals and their derivatives") : cases.length === 0 ? (r ? tr("अभी कोई मुक़दमा नहीं", "अद्याप कोणतेही प्रकरण नाही") : "No case yet") : (r ? tr("केवल विलोपित (रिडैक्टेड) प्रतियाँ", "केवळ काळेकरण केलेल्या प्रती") : "Redacted derivatives only")}
          />
          <StatCard
            tile="tile-review"
            icon={<IconPen className="h-5 w-5" />}
            label={<Bi en={getDictionaryTerm("stat_awaiting", "en")} hi={getDictionaryTerm("stat_awaiting", "hi")} mr={getDictionaryTerm("stat_awaiting", "mr")} lang={lang} />}
            value={originalReader ? drafts : cases.length ? "—" : 0}
            caution={Boolean(drafts)}
            hint={
              originalReader
                ? (r ? tr("मशीन द्वारा निकाले गए क्षेत्र, मानव पुष्टि की प्रतीक्षा में", "यंत्राने वाचलेल्या नोंदी, व्यक्तीच्या खात्रीच्या प्रतीक्षेत") : "Machine-read fields awaiting a person")
                : cases.length === 0
                ? (r ? tr("अभी कोई मुक़दमा नहीं", "अद्याप कोणतेही प्रकरण नाही") : "No case yet")
                : (r ? tr("स्वीकृति-धारक को प्रकट नहीं", "परवानगीधारकाला दाखवले जात नाही") : "Not disclosed with a grant")
            }
          />
          <a href="/sentinel" className="surface group relative flex flex-col justify-between overflow-hidden px-5 py-5 transition hover:-translate-y-0.5 hover:border-ink-200 hover:shadow-lift">
            <div aria-hidden className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-slate-200/50 blur-2xl" />
            <div className="relative flex items-start justify-between gap-3">
              <p className="font-mono text-[0.68rem] font-medium uppercase tracking-eyebrow text-ink-400">{r ? tr("प्रहरी सुरक्षा सत्यापन", "प्रहरी सुरक्षा पडताळणी") : pairedWith ? "Sentinel · प्रहरी" : tx("Sentinel")}</p>
              <span className="tile-assurance h-10 w-10"><IconPulse className="h-5 w-5" /></span>
            </div>
            <p className="relative mt-2 font-display text-[1.2rem] font-semibold text-ink-900">
              {r ? tr("सुरक्षा दावे", "सुरक्षा दावे") : "Security claims"}
            </p>
            {/* Not "runs live against this system": on a system holding real records
                the scenarios run in the separate test database (ADR 0015). */}
            <p className="relative mt-2 flex items-center gap-1 text-xs text-ink-500 group-hover:text-ink-800">
              {r ? tr("प्रत्येक दावा और उसका परीक्षण", "प्रत्येक दावा आणि त्यामागील चाचणी") : "Each claim and the test behind it"}
              <IconArrowRight className="h-3 w-3 transition group-hover:translate-x-0.5" />
            </p>
          </a>
        </div>

        {/* The journey a case takes, coloured stage by stage, with how many of the
            cases listed below sit at each. Counts are of the list itself. */}
        {cases.length > 0 && (
          <section className="panel" aria-labelledby="journey-heading">
            <div className="panel-head">
              <div>
                <p className="eyebrow">{r ? tr("मुक़दमे की यात्रा", "प्रकरणाचा प्रवास") : "Case journey"}</p>
                <h2 id="journey-heading" className="panel-title mt-1">
                  {r ? tr("प्रत्येक चरण पर आपके मुक़दमे", "तुमची प्रकरणे कोणत्या टप्प्यावर आहेत") : <>{rich("Where your cases {0}", <span className="em">{tx("stand")}</span>)}</>}
                </h2>
              </div>
              <span className="text-[0.75rem] text-ink-500">{r ? tr("सामान्य चरण", "सर्वसाधारण प्रक्रियात्मक टप्पे") : "Generic procedural stages"}</span>
            </div>
            <ol className="grid grid-cols-2 gap-3 px-5 py-5 sm:grid-cols-3 lg:grid-cols-5">
              {STATES.map((s, i) => {
                const n = journey[s.key] ?? 0;
                const tone = JOURNEY_TONE[s.key] ?? JOURNEY_TONE.registered;
                return (
                  <li key={s.key} className={`relative rounded-2xl border px-4 py-4 ${tone.card}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className={`num grid h-7 w-7 place-items-center rounded-full text-[0.75rem] font-semibold ${tone.dot}`}>{i + 1}</span>
                      {i < STATES.length - 1 && (
                        <IconArrowRight aria-hidden className={`hidden h-3.5 w-3.5 lg:block ${tone.text}`} />
                      )}
                    </div>
                    <p className={`mt-3 text-[0.8125rem] font-semibold ${tone.text}`}>{stateLabel(s.key, lang)}</p>
                    <p className="num mt-1 font-display text-[1.6rem] font-semibold leading-none text-ink-900">{n}</p>
                    <p className="mt-1 text-[0.72rem] text-ink-500">{r ? tr("मुक़दमे", "प्रकरणे") : n === 1 ? "case" : "cases"}</p>
                  </li>
                );
              })}
            </ol>
          </section>
        )}

        {error && <Notice tone="danger" title={CASE_REGISTRATION_ERRORS[error] ?? CASE_REGISTRATION_ERRORS.refused} />}

        {incoming && incoming.length > 0 && (
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-l-4 border-signal-200 border-l-signal-500 bg-white px-5 py-4 shadow-card">
            <p className="flex items-center gap-3 text-sm text-signal-800">
              <span className="tile-cases h-9 w-9"><IconCases className="h-4 w-4" /></span>
              <span>
                <span className="font-semibold">
                  {incoming.length === 1
                    ? tx("{0} has asked your station to take {1}.", incoming[0].from_station, incoming[0].reference)
                    : tx("{0} cases are waiting for your station to accept or decline.", incoming.length)}
                </span>{" "}
                {r ? tr("स्वीकार करने तक मुक़दमा नहीं खुलेगा।", "तुम्ही स्वीकारेपर्यंत प्रकरण त्यांच्याकडेच राहते.") : "It stays with them until you accept."}
              </span>
            </p>
            <a href="/alerts" className="btn-quiet px-3 py-1.5 text-xs">{r ? tr("देखें", "पाहा") : "Review"} <IconArrowRight className="h-3 w-3" /></a>
          </section>
        )}

        {drafts > 0 && originalReader && draftCase && (
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-l-4 border-caution-200 border-l-caution-400 bg-white px-5 py-4 shadow-card">
            <p className="flex items-center gap-3 text-sm text-caution-800">
              <span className="tile-review h-9 w-9">
                <IconPen className="h-4 w-4" />
              </span>
              {/* Was "awaits IO digital signature verification under DSC". No field
                  is ever signed: committing one is an attributed status update. */}
              <span>
                <span className="font-semibold">
                  {r ? tr(`${drafts} क्षेत्र समीक्षा हेतु`, `${drafts} नोंदींची पडताळणी बाकी आहे.`) : `${drafts} ${drafts === 1 ? "field needs" : "fields need"} review.`}
                </span>{" "}
                {r
                  ? tr("पुष्टि होने तक वे प्रारूप हैं।", "नामनिर्दिष्ट व्यक्ती खात्री करेपर्यंत यंत्राने वाचलेली मूल्ये मसुदा राहतात.")
                  : "Machine-read values stay drafts until a named person confirms them."}
              </span>
            </p>
            {/* Straight to the first document with fields waiting, not to its case. */}
            <a
              href={(() => {
                const doc = documentsList.flat().find((d) => (d.drafts_awaiting ?? 0) > 0);
                return doc ? `/documents/${doc.id}` : `/cases/${draftCase.id}`;
              })()}
              className="btn-primary px-3.5 py-1.5 text-xs"
            >
              {r ? tr("समीक्षा करें", "नोंदी पडताळा") : "Review fields"} <IconArrowRight className="h-3 w-3" />
            </a>
          </section>
        )}
        {fetchedCases === null ? (
          <Empty title={tx("The case list could not be loaded")}>
            {tx("The API did not answer. This says nothing about what you may open.")}
          </Empty>
        ) : cases.length === 0 ? (
          may.has("case.create") ? (
            <section className="panel mx-auto max-w-lg px-6 py-8">
              <h2 className="section-title text-xl">{r ? tr("पहला मुक़दमा पंजीबद्ध करें", "तुमचे पहिले प्रकरण नोंदवा") : "Register your first case"}</h2>
              <p className="mb-5 mt-1 text-sm leading-relaxed text-ink-500">
                {r
                  ? tr("अभी कोई मुक़दमा आपके लिए खुला नहीं है। दस्तावेज़ मुक़दमे में ही दाखिल होते हैं, इसलिए पहले एक पंजीबद्ध करें, या अपने थाना प्रभारी से नामांकन लें।", "अद्याप कोणतेही प्रकरण तुमच्यासाठी खुले नाही. दस्तऐवज प्रकरणातच दाखल होतात, म्हणून आधी एक प्रकरण नोंदवा, किंवा ठाणे प्रभारी अधिकाऱ्यांना तुम्हाला विद्यमान प्रकरणावर नियुक्त करण्यास सांगा.")
                  : may.has("case.assign")
                  ? "No case is open to you yet. Documents are filed into a case, so start with one, or accept one another station offers yours."
                  : "No case is open to you yet. Documents are filed into a case, so start with one, or ask your station house officer to put you on an existing case."}
              </p>
              <NewCase lang={lang} />
            </section>
          ) : (
            <Empty title={r ? tr("कोई मुक़दमा आपकी पहुँच में नहीं", "कोणतेही प्रकरण तुमच्यासाठी खुले नाही") : "No case is open to you"}>
              {supervision
                ? tx("Your post sees the counts above. A single case opens only through a grant made to you for it.")
                : tx("Your post opens no case by itself. One opens here when a purpose-limited grant is made to you.")}
            </Empty>
          )
        ) : (
          <DashboardView
            cases={cases}
            summaries={summaries}
            completenessList={completenessList}
            documentsList={documentsList}
            activities={activities}
            subject={subject}
            lang={lang}
          />
        )}

        {supervision && (
          <details className="panel" open={cases.length === 0}>
            <summary className="panel-head cursor-pointer list-none">
              <h2 id="supervision-heading" className="panel-title">{r ? tr("अधीनस्थ थाने", "तुमच्या कार्यालयाखालील पोलीस ठाणी") : "Stations beneath your office"}</h2>
              <span className="chip-draft">{r ? tr("केवल गणना", "केवळ संख्या") : `Counts only · ${supervision.totals.cases} cases`}</span>
            </summary>
            <div className="overflow-x-auto">
              <table className="table-register">
                <thead>
                  <tr>
                    <th>{r ? tr("थाना", "पोलीस ठाणे") : "Station"}</th>
                    <th className="text-right">{r ? tr("मुक़दमे", "प्रकरणे") : "Cases"}</th>
                    <th className="text-right">{r ? tr("पंजीबद्ध", "नोंदवलेली") : "Registered"}</th>
                    <th className="text-right">{r ? tr("प्रगति में", "प्रगतीपथावर") : "In progress"}</th>
                    <th className="text-right">{r ? tr("बंद", "बंद") : "Closed"}</th>
                    <th className="text-right">{r ? tr("अधिकारी नहीं", "अधिकारी नाही") : "No officer"}</th>
                  </tr>
                </thead>
                <tbody>
                  {supervision.jurisdictions.map((j) => (
                    <tr key={j.name}>
                      <td className="font-semibold text-ink-900">{j.name}</td>
                      <td className="num text-right">{j.cases}</td>
                      <td className="num text-right">{j.registered}</td>
                      <td className="num text-right">{j.in_progress}</td>
                      <td className="num text-right">{j.closed}</td>
                      <td className="num text-right">{j.unassigned ? <span className="chip-caution">{j.unassigned}</span> : 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}

        <TechnicalDetails summary={tx("How this list is authorised, and how its records are kept")}>
          <ul className="space-y-2">
            {PROMISES.map((p) => (
              <li key={p.title}>
                <span className="font-semibold text-ink-700">{tx(p.title)}.</span> {tx(p.body)}
              </li>
            ))}
          </ul>
        </TechnicalDetails>
      </div>
      )}
    </Shell>
  );
}
