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
import NewCase from "./components/NewCase";
import { IconArrowRight, IconChain, IconEye, IconLock, IconPen, IconRedact, IconUpload, IconSearch, IconPulse } from "./components/icons";
import { Empty, Notice, Stat, TechnicalDetails, Bi } from "./components/ui";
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
  type Supervision,
  type IncomingTransfer,
} from "./lib/api";

export const dynamic = "force-dynamic";

const PROMISES = [
  {
    icon: <IconLock className="h-4 w-4" />,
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

const HOME_ERRORS: Record<string, string> = {
  badreference: "A case reference needs 3 to 64 characters. Nothing was registered.",
  referenceused: "That reference is already in use. Nothing was registered.",
  unreadablecase: "You could not open a case registered like that - a sealed case needs sealed-records clearance. Nothing was registered.",
  refused: "That was refused. Nothing was registered.",
  postmaynot: "Your post does not register cases. A writer, investigating officer or station house officer does.",
  input: "That request looked wrong. Nothing was registered.",
  session: "Your session has ended. Sign in again.",
  unreachable: "The API did not respond.",
};

export default async function Home({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const subject = await currentSubject();
  if (!subject) {
    const status = await authStatus();
    redirect(status?.must_change_password ? "/account/password" : status?.authenticated ? "/awaiting-placement" : "/login");
  }
  // A reviewer post reaches no case; its work is the Review screen (slice 12).
  if (subject.is_reviewer) redirect("/review");
  // A Malkhana in-charge reads no case; the register is its home.
  if (subject.capabilities?.includes("custody.keep") && !subject.exploring) redirect("/malkhana");
  if (subject.capabilities?.includes("custody.examine") && !subject.exploring) redirect("/lab");
  if (subject.capabilities?.includes("case.bundle.read") && !subject.exploring) redirect("/court");

  const jar = await cookies();
  const lang = (jar.get("ordin_lang")?.value as Language) || "en";
  const isHi = lang === "hi";
  const isBi = lang === "bilingual";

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
        eyebrow={isHi ? `पद: ${subject.title}` : subject.title}
        title={getDictionaryTerm("nav_cases", lang)}
        hindi={isHi ? "मुक़दमा पंजिका एवं अन्वेषण संचिका" : isBi ? "मामला पंजिका" : undefined}
        meta={
          <span className="flex flex-wrap items-center gap-2.5">
            <span className="font-medium text-ink-800">{subject.display_name}</span>
            <span className="text-ink-300">/</span>
            <span className="flex items-center gap-2">
              {isHi ? "सुरक्षा स्तर" : "Clearance"} <ClearancePips level={subject.clearance_level} />
            </span>
          </span>
        }
        actions={
          <>
            {subject.is_administrative && (
              <a href="/admin" className="btn-quiet px-3 py-1.5 text-xs">
                <IconLock className="h-3.5 w-3.5 text-ink-400" />
                {isHi ? "प्रशासन" : "Administration"}
              </a>
            )}
            {/* An administrator reads no case, so search and upload can do nothing
                for them; the buttons were offered anyway. */}
            {!adminOnly && (
              <>
                <a href="/search" className="btn-quiet px-3 py-1.5 text-xs">
                  <IconSearch className="h-3.5 w-3.5 text-ink-400" />
                  {isHi ? "खोज" : "Search"}
                </a>
                {/* For every post that files documents, with or without a case yet: the
                    upload screen offers to register one. Hiding it left an officer with
                    no case no way to find out how to start. */}
                {may.has("document.upload") && (
                  <a href="/upload" className="btn-primary px-3 py-1.5 text-xs">
                    <IconUpload className="h-3.5 w-3.5 text-brass-300" />
                    {isHi ? "साक्ष्य अपलोड" : "Upload evidence"}
                  </a>
                )}
              </>
            )}
          </>
        }
      />

      {subject.exploring && (
        <div className="mx-auto max-w-[88rem] px-6 pt-8 lg:px-10">
          <Notice tone="caution" title="Exploring: this administrator has every post's access">
            Set by ORDIN_ADMIN_EXPLORE on this development machine so the whole product can be seen
            from one account. What you open and change is recorded against your name. A deployment
            refuses to start with it on, and there an administrator opens no case.
          </Notice>
        </div>
      )}
      {adminOnly ? (
        // **An administrator decides who may look, and does not look** (ADR 0025).
        // This screen showed them an officer's dashboard of zeros, called them a
        // "grantee", and said "redacted derivatives only" - all wrong for the role.
        <div className="mx-auto max-w-[88rem] px-6 py-8 lg:px-10">
          <section className="panel">
            <div className="grid gap-8 px-6 py-8 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
              <div>
                <p className="eyebrow">{isHi ? "प्रशासक" : "Administrator"}</p>
                <h2 className="mt-2 font-serif text-2xl tracking-tight text-ink-900">
                  {isHi ? "आप तय करते हैं कि कौन देखे — स्वयं नहीं देखते।" : "You decide who may look. You do not look."}
                </h2>
                <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-500">
                  {isHi
                    ? "प्रशासनिक पद किसी मुक़दमे तक नहीं पहुँचता। खाते स्थापित करें, मुक़दमे पंजीबद्ध करें और अधिकारी नामित करें।"
                    : "An administrative post opens no case record, here or anywhere: the case list, search and every document are decided by the same policy that refuses you. Place accounts, register cases and designate officers from Administration."}
                </p>
              </div>
              <a href="/admin" className="btn-primary self-start px-4 py-2 text-sm md:self-center">
                <IconLock className="h-4 w-4 text-brass-300" />
                {isHi ? "प्रशासन खोलें" : "Open Administration"}
                <IconArrowRight className="h-3.5 w-3.5" />
              </a>
            </div>
          </section>
        </div>
      ) : (
      <div className="mx-auto max-w-[88rem] space-y-8 px-6 py-8 lg:px-10">
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <Stat
            label={<Bi en={getDictionaryTerm("stat_cases", "en")} hi={getDictionaryTerm("stat_cases", "hi")} lang={lang} />}
            value={counted?.count ?? cases.length}
            hint={isHi ? "नीति द्वारा क्वेरी के भीतर निर्धारित" : "Decided by policy inside the query"}
          />
          <Stat
            label={<Bi en={getDictionaryTerm("stat_documents", "en")} hi={getDictionaryTerm("stat_documents", "hi")} lang={lang} />}
            value={documents}
            hint={originalReader ? (isHi ? "मूल साक्ष्य एवं विलोपित प्रतियाँ" : "Originals and their derivatives") : cases.length === 0 ? (isHi ? "अभी कोई मुक़दमा नहीं" : "No case yet") : (isHi ? "केवल विलोपित (रिडैक्टेड) प्रतियाँ" : "Redacted derivatives only")}
          />
          <Stat
            label={<Bi en={getDictionaryTerm("stat_awaiting", "en")} hi={getDictionaryTerm("stat_awaiting", "hi")} lang={lang} />}
            value={originalReader ? drafts : cases.length ? "—" : 0}
            tone={drafts ? "caution" : "ink"}
            hint={
              originalReader
                ? (isHi ? "मशीन द्वारा निकाले गए क्षेत्र, मानव पुष्टि की प्रतीक्षा में" : "Machine-read fields awaiting a person")
                : cases.length === 0
                ? (isHi ? "अभी कोई मुक़दमा नहीं" : "No case yet")
                : (isHi ? "स्वीकृति-धारक को प्रकट नहीं" : "Not disclosed with a grant")
            }
          />
          <a href="/sentinel" className="surface group flex flex-col justify-between px-5 py-4 transition hover:border-brass-300 hover:shadow-lift">
            <p className="eyebrow">{isHi ? "प्रहरी सुरक्षा सत्यापन" : isBi ? "Sentinel · प्रहरी" : "Sentinel"}</p>
            <p className="mt-2 flex items-center gap-2 font-display text-[1.05rem] font-semibold text-ink-900">
              <IconPulse className="h-5 w-5 text-brass-400" /> {isHi ? "सुरक्षा दावे" : "Security claims"}
            </p>
            {/* Not "runs live against this system": on a system holding real records
                the scenarios run in the separate test database (ADR 0015). */}
            <p className="mt-2 flex items-center gap-1 text-xs text-ink-500 group-hover:text-ink-800">
              {isHi ? "प्रत्येक दावा और उसका परीक्षण" : "Each claim and the test behind it"}
              <IconArrowRight className="h-3 w-3 transition group-hover:translate-x-0.5" />
            </p>
          </a>
        </div>

        {error && <Notice tone="danger" title={HOME_ERRORS[error] ?? HOME_ERRORS.refused} />}

        {incoming && incoming.length > 0 && (
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-signal-200 bg-signal-50 px-5 py-3.5">
            <p className="text-sm text-signal-800">
              <span className="font-semibold">
                {incoming.length === 1
                  ? `${incoming[0].from_station} has asked your station to take ${incoming[0].reference}.`
                  : `${incoming.length} cases are waiting for your station to accept or decline.`}
              </span>{" "}
              {isHi ? "स्वीकार करने तक मुक़दमा नहीं खुलेगा।" : "It stays with them until you accept."}
            </p>
            <a href="/alerts" className="btn-quiet px-3 py-1.5 text-xs">{isHi ? "देखें" : "Review"} <IconArrowRight className="h-3 w-3" /></a>
          </section>
        )}

        {drafts > 0 && originalReader && draftCase && (
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-caution-200 bg-caution-50 px-5 py-3.5">
            <p className="flex items-center gap-3 text-sm text-caution-800">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-caution-100 text-caution-700">
                <IconPen className="h-3.5 w-3.5" />
              </span>
              {/* Was "awaits IO digital signature verification under DSC". No field
                  is ever signed: committing one is an attributed status update. */}
              <span>
                <span className="font-semibold">
                  {isHi ? `${drafts} क्षेत्र समीक्षा हेतु` : `${drafts} ${drafts === 1 ? "field needs" : "fields need"} review.`}
                </span>{" "}
                {isHi
                  ? "पुष्टि होने तक वे प्रारूप हैं।"
                  : "Machine-read values stay drafts until a named person confirms them."}
              </span>
            </p>
            {/* Straight to the first document with fields waiting, not to its case. */}
            <a
              href={(() => {
                const doc = documentsList.flat().find((d) => (d.drafts_awaiting ?? 0) > 0);
                return doc ? `/documents/${doc.id}` : `/cases/${draftCase.id}`;
              })()}
              className="btn-quiet px-3 py-1.5 text-xs"
            >
              {isHi ? "समीक्षा करें" : "Review fields"} <IconArrowRight className="h-3 w-3" />
            </a>
          </section>
        )}


        {fetchedCases === null ? (
          <Empty title="The case list could not be loaded">
            The API did not answer. This says nothing about what you may open.
          </Empty>
        ) : cases.length === 0 ? (
          may.has("case.create") ? (
            <section className="panel mx-auto max-w-lg px-6 py-8">
              <h2 className="font-serif text-xl tracking-tight text-ink-900">{isHi ? "पहला मुक़दमा पंजीबद्ध करें" : "Register your first case"}</h2>
              <p className="mb-5 mt-1 text-xs leading-relaxed text-ink-500">
                {isHi
                  ? "अभी कोई मुक़दमा आपके लिए खुला नहीं है। दस्तावेज़ मुक़दमे में ही दाखिल होते हैं, इसलिए पहले एक पंजीबद्ध करें, या अपने थाना प्रभारी से नामांकन लें।"
                  : may.has("case.assign")
                  ? "No case is open to you yet. Documents are filed into a case, so start with one, or accept one another station offers yours."
                  : "No case is open to you yet. Documents are filed into a case, so start with one, or ask your station house officer to put you on an existing case."}
              </p>
              <NewCase lang={lang} />
            </section>
          ) : (
            <Empty title={isHi ? "कोई मुक़दमा आपकी पहुँच में नहीं" : "No case is open to you"}>
              {supervision
                ? "Your post sees the counts above. A single case opens only through a grant made to you for it."
                : "Your post opens no case by itself. One opens here when a purpose-limited grant is made to you."}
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
              <h2 id="supervision-heading" className="panel-title">{isHi ? "अधीनस्थ थाने" : "Stations beneath your office"}</h2>
              <span className="chip-draft">{isHi ? "केवल गणना" : `Counts only · ${supervision.totals.cases} cases`}</span>
            </summary>
            <div className="overflow-x-auto">
              <table className="table-register">
                <thead>
                  <tr>
                    <th>{isHi ? "थाना" : "Station"}</th>
                    <th className="text-right">{isHi ? "मुक़दमे" : "Cases"}</th>
                    <th className="text-right">{isHi ? "पंजीबद्ध" : "Registered"}</th>
                    <th className="text-right">{isHi ? "प्रगति में" : "In progress"}</th>
                    <th className="text-right">{isHi ? "बंद" : "Closed"}</th>
                    <th className="text-right">{isHi ? "अधिकारी नहीं" : "No officer"}</th>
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
      )}
    </Shell>
  );
}
