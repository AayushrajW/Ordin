/**
 * The case dashboard, and the front door for anyone already signed in.
 *
 * Without a session this redirects to `/login`, which is a real login (ADR 0024) — or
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

import Shell, { ClearancePips, PageHeader } from "./components/Shell";
import DashboardView from "./components/DashboardView";
import { IconArrowRight, IconChain, IconEye, IconLock, IconRedact, IconShield, IconUpload, IconSearch, IconPulse } from "./components/icons";
import { Empty, SealedTag, StateRail, Stat, TechnicalDetails, relative, Bi } from "./components/ui";
import { getDictionaryTerm, type Language } from "./lib/i18n";
import {
  authStatus,
  currentSubject,
  get,
  type CaseRecord,
  type CaseSummary,
  type Completeness,
  type DocumentRecord,
  type Activity,
} from "./lib/api";

export const dynamic = "force-dynamic";

const PROMISES = [
  {
    icon: <IconShield className="h-4 w-4" />,
    title: "Authorization inside every query",
    // "Seven dimensions, evaluated in the database" - purpose is the seventh, and no
    // predicate reads it: a grant admits on being unexpired, unrevoked and not
    // self-issued. Its purpose is stored and shown, not tested.
    body: "Designation, organization, jurisdiction, clearance, seal and grant expiry are evaluated in the database; a grant's purpose is recorded and shown, not tested. A case you may not open is not in the list, the count, the search or the autocomplete.",
  },
  {
    icon: <IconRedact className="h-4 w-4" />,
    title: "Redaction that destroys, not covers",
    // An absolute detection claim the detector disclaims (domain/pii.py, AR-6):
    // there is no entity recognition, so a name nobody recorded is not found.
    body: "Every recorded party and labelled value, and any phone, ID or e-mail pattern, is found wherever it appears — including the narrative — and burned out of the page. A name nobody recorded is not found.",
  },
  {
    icon: <IconChain className="h-4 w-4" />,
    title: "A hash-chained record of custody",
    // "Every view" was false: the OCR-text and field reads write no row.
    body: "Uploads, rendered page views, field commits, exports, redactions and case changes each append an audit row that commits to the one before it.",
  },
  {
    // Was "Statutory Admissibility (BSA § 63)" over "anchored to a cryptographic
    // Merkle root for legal admissibility in judicial trials". Three errors in one
    // tile: admissibility is a court's finding and not a feature, there is no Merkle
    // tree (the chain is linear), and "root" implied an external commitment that
    // does not exist. The five states below are the thing that is actually built.
    icon: <IconEye className="h-4 w-4" />,
    title: "Verification returns a state, not a tick",
    body: "VERIFIED, MISMATCH, PENDING, DISPOSED_ANCHOR_ONLY or UNAVAILABLE — because a disposed document is not a tampered one, and one awaiting its anchor is not missing.",
  },
];

export default async function Home() {
  const subject = await currentSubject();
  if (!subject) {
    const status = await authStatus();
    redirect(status?.authenticated ? "/awaiting-placement" : "/login");
  }

  const jar = await cookies();
  const lang = (jar.get("ordin_lang")?.value as Language) || "en";
  const isHi = lang === "hi";
  const isBi = lang === "bilingual";

  // **null is a failure, [] is an answer.** `get` returns null on any error, and
  // this used to coalesce it to [] - so an unreachable API told the user they held
  // no designation and no grant.
  const fetchedCases = await get<CaseRecord[]>("/cases?limit=50");
  const cases = fetchedCases ?? [];
  const counted = await get<{ count: number }>("/cases/count");
  const summaries = await Promise.all(cases.map((c) => get<CaseSummary>(`/cases/${c.id}/summary`)));
  const completenessList = await Promise.all(cases.map((c) => get<Completeness>(`/cases/${c.id}/completeness`)));
  const documentsList = await Promise.all(
    cases.map((c) => get<DocumentRecord[]>(`/cases/${c.id}/documents`).then((d) => d ?? []))
  );

  // Fetch recent chain of custody activities for primary case
  const primaryCase = cases.find((c) => c.reference === "VRN-N/2026/0001") ?? cases[0];
  const activities = primaryCase ? ((await get<Activity[]>(`/cases/${primaryCase.id}/activity`)) ?? []) : [];

  const documents = summaries.reduce((n, s) => n + (s?.documents ?? 0), 0);
  // The banner sums drafts across every case; its button opens a case that has some,
  // not the hard-picked primary case, which may have none.
  const draftCase = cases[summaries.findIndex((s) => (s?.drafts_awaiting ?? 0) > 0)] ?? primaryCase;
  const drafts = summaries.reduce((n, s) => n + (s?.drafts_awaiting ?? 0), 0);
  const originalReader = summaries.some((s) => s?.disclosure === "original");

  const briefing =
    `Case files. ${counted?.count ?? cases.length} ` +
    `${(counted?.count ?? cases.length) === 1 ? "case is" : "cases are"} within reach of ` +
    `${subject.display_name}, ${subject.title}. ${documents} documents. ` +
    (originalReader
      ? `${drafts} fields awaiting a human.`
      : "You receive redacted derivatives only.");

  return (
    <Shell
      subject={subject}
      returnTo="/"
      active="cases"
      voice={{
        briefing,
        commands: cases.slice(0, 3).map((c, i) => ({
          phrase: i === 0 ? "open the case" : `open case ${i + 1}`,
          aliases: i === 0 ? ["open first case"] : [],
          href: `/cases/${c.id}`,
          label: `Open ${c.reference}`,
        })),
      }}
    >
      <PageHeader
        eyebrow={isHi ? `पद: ${subject.title}` : `Signed in as ${subject.title}`}
        title={getDictionaryTerm("nav_cases", lang)}
        hindi={isHi ? "मुक़दमा पंजिका एवं अन्वेषण संचिका" : isBi ? "मामला पंजिका" : undefined}
        meta={
          <span className="flex flex-wrap items-center gap-3">
            <span className="font-semibold text-ink-800">{subject.display_name}</span>
            <span className="text-ink-300">·</span>
            <span className="flex items-center gap-2">
              {isHi ? "सुरक्षा स्तर" : "clearance"} <ClearancePips level={subject.clearance_level} />
            </span>
            <span className="text-ink-300">·</span>
            <span className="chip-verified py-0 px-2 text-[0.6875rem]">
              {isHi ? "नमूना अभिलेख" : "Specimen data"}
            </span>
          </span>
        }
        actions={
          <div className="flex items-center gap-2">
            <a
              href="/upload"
              className="btn-primary flex items-center gap-1.5 py-1.5 px-3 text-xs font-semibold shadow-sm"
            >
              <IconUpload className="h-3.5 w-3.5 text-brass-300" />
              {isHi ? "साक्ष्य अपलोड" : "Upload Evidence"}
            </a>
            <a
              href="/search"
              className="btn-quiet flex items-center gap-1.5 py-1.5 px-3 text-xs font-medium text-ink-700 hover:border-ink-400"
            >
              <IconSearch className="h-3.5 w-3.5 text-ink-500" />
              {isHi ? "खोज" : "Search"}
            </a>
          </div>
        }
      />

      <div className="mx-auto max-w-[88rem] space-y-8 px-6 py-8 lg:px-10">
        {/* Active Command Station Overview Strip */}
        <div className="surface flex flex-wrap items-center justify-between gap-4 border-l-4 border-brass-500 bg-paper-50 p-4 shadow-sm animate-rise">
          <div className="flex items-center gap-3.5">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brass-100 text-brass-700">
              <IconShield className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-ink-900">
                {isHi ? "सक्रिय क्षेत्राधिकार एवं अन्वेषण पंजिका" : "Operational Jurisdiction & Case Files"}
              </p>
              <p className="text-xs text-ink-600">
                {isHi
                  ? `अधिकारी ${subject.display_name} (${subject.title}) · सुरक्षा स्तर ${subject.clearance_level}। अपलोड, पृष्ठ-दृश्य, क्षेत्र-पुष्टि, निर्यात, विलोपन एवं मामले के परिवर्तन हैश-शृंखलित ऑडिट पंक्ति जोड़ते हैं।`
                  : `Authenticated as ${subject.display_name} (${subject.title}) · Clearance Level ${subject.clearance_level}. Uploads, page views, field commits, exports, redactions and case changes each append a hash-chained audit row.`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <a href="/upload" className="btn-primary flex items-center gap-1.5 px-3 py-1.5 text-xs">
              <IconUpload className="h-3.5 w-3.5" />
              {isHi ? "साक्ष्य अपलोड करें" : "Ingest Evidence"}
            </a>
            {subject.is_administrative && (
              <a href="/admin" className="btn-quiet flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-brass-700 hover:border-brass-400">
                <IconShield className="h-3.5 w-3.5 text-brass-600" />
                {isHi ? "प्रशासन केंद्र" : "Admin Panel"}
              </a>
            )}
          </div>
        </div>

        {/* Top KPI Metrics Strip */}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat
            label={<Bi en={getDictionaryTerm("stat_cases", "en")} hi={getDictionaryTerm("stat_cases", "hi")} lang={lang} />}
            value={counted?.count ?? cases.length}
            hint={isHi ? "SQL क्वेरी के भीतर मूल्यांकित मुक़दमे" : "Dockets evaluated inside SQL query"}
          />
          <Stat
            label={<Bi en={getDictionaryTerm("stat_documents", "en")} hi={getDictionaryTerm("stat_documents", "hi")} lang={lang} />}
            value={documents}
            hint={originalReader ? (isHi ? "मूल साक्ष्य एवं विलोपित प्रतियाँ" : "Original exhibits & derivatives") : (isHi ? "केवल विलोपित (रिडैक्टेड) प्रतियाँ" : "Redacted derivatives only")}
          />
          <Stat
            label={<Bi en={getDictionaryTerm("stat_awaiting", "en")} hi={getDictionaryTerm("stat_awaiting", "hi")} lang={lang} />}
            value={originalReader ? drafts : "—"}
            tone={drafts ? "caution" : "ink"}
            hint={
              originalReader
                ? (isHi ? "मशीन द्वारा निकाले गए क्षेत्र, विवेचक की पुष्टि की प्रतीक्षा में" : "Machine-extracted fields awaiting IO attestation")
                : (isHi ? "स्वीकृति-धारक को प्रकट नहीं" : "Not disclosed to grantee")
            }
          />
          <a href="/sentinel" className="surface group block px-5 py-4 transition hover:border-brass-300 hover:shadow-lift">
            <p className="eyebrow">{isHi ? "प्रहरी सुरक्षा सत्यापन" : isBi ? "Security posture · सुरक्षा स्थिति" : "Security posture"}</p>
            <p className="mt-2 flex items-center gap-2 font-display text-[1.05rem] font-semibold text-ink-900">
              <IconShield className="h-5 w-5 text-brass-500" /> {isHi ? "प्रहरी परीक्षण चलाएँ" : "Run Sentinel"}
            </p>
            {isBi && <p lang="hi" className="hi mt-0.5 text-xs text-ink-500">प्रहरी सुरक्षा तंत्र</p>}
            <p className="mt-2 text-xs text-ink-500">
              {isHi ? "प्रत्येक सुरक्षा दावे का चालू प्रणाली पर सीधा परीक्षण" : "Every security claim, tested live against system"}
              <IconArrowRight className="ml-1 inline h-3 w-3 transition group-hover:translate-x-0.5" />
            </p>
          </a>
        </div>

        {/* Attention Required Banner */}
        {drafts > 0 && originalReader && (
          <section className="surface border-l-4 border-caution-500 bg-caution-50/40 px-5 py-4">
            <p className="eyebrow text-caution-700">
              {isHi ? "ध्यानाकर्षण / आवश्यक कार्यवाही" : isBi ? "Attention required · ध्यान दें" : "Attention required"}
            </p>
            <div className="mt-2 flex items-center justify-between gap-4">
              <p className="text-xs font-medium text-ink-800 flex items-center gap-2">
                <span className="dot bg-caution-500" />
                {/* Was "awaits IO digital signature verification under DSC". No field
                    is ever signed: committing one is an attributed status update. */}
                {isHi
                  ? `${drafts} निकाले गए क्षेत्र विवेचक की पुष्टि की प्रतीक्षा में हैं।`
                  : `${drafts} ${drafts === 1 ? "extracted field awaits" : "extracted fields await"} a named person's review before it is marked verified.`}
              </p>
              {draftCase && (
                <a
                  href={`/cases/${draftCase.id}`}
                  className="btn-quiet py-1 px-3 text-xs font-semibold text-ink-900 hover:border-ink-400"
                >
                  {isHi ? "सत्यापन करें" : "Review Fields"} <IconArrowRight className="h-3 w-3 ml-1" />
                </a>
              )}
            </div>
          </section>
        )}

        {/* Full-featured Dashboard View Component */}
        {fetchedCases === null ? (
          <Empty title="The case list could not be loaded">
            The API did not answer. This says nothing about what you may open.
          </Empty>
        ) : cases.length === 0 ? (
          <Empty title="No case is within your reach">
            This identity holds no designation or unexpired grant that the current policy
            admits.
          </Empty>
        ) : (
          <DashboardView
            cases={cases}
            summaries={summaries}
            completenessList={completenessList}
            documentsList={documentsList}
            activities={activities}
            activityCaseRef={primaryCase?.reference ?? null}
            subject={subject}
            lang={lang}
          />
        )}

        <TechnicalDetails summary="How this list is authorised, and how its records are kept">
          <ul className="space-y-2">
            {PROMISES.map((p) => (
              <li key={p.title}>
                <span className="font-semibold text-ink-700">{p.title}.</span> {p.body}
              </li>
            ))}
          </ul>
        </TechnicalDetails>
      </div>
    </Shell>
  );
}
