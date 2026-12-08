/**
 * One case: its documents, and why this subject can see them.
 *
 * The access panel is the seven dimensions made legible. "Designated on this case" and
 * "a purpose-limited grant for charge-sheet preparation, expiring in 29 days" are both
 * decisions the server made for this request — the policy id and the rule that fired are
 * printed beside them, because an access decision a person can read is one they notice
 * when it is wrong.
 *
 * A document with nothing this subject may receive is not listed at all; an entry with
 * no versions would confirm it exists. Denied and nonexistent render identically
 * (threat INS-04).
 */
import { cookies } from "next/headers";
import Shell, { PageHeader } from "../../components/Shell";
import EvidenceUploader from "../../components/EvidenceUploader";
import {
  IconAlert,
  IconArrowRight,
  IconChain,
  IconCheck,
  IconChecklist,
  IconDoc,
  IconLock,
  IconShield,
  IconUpload,
} from "../../components/icons";
import { Empty, Notice, SealedTag, StateRail, Stat, TechnicalDetails, TrustStrip, relative, stateLabel, when } from "../../components/ui";
import { getDictionaryTerm, type Language } from "../../lib/i18n";
import {
  currentSubject,
  get,
  type Activity,
  type CaseRecord,
  type CaseSummary,
  DOC_CLASSES,
  type Completeness,
  type DocumentRecord,
} from "../../lib/api";

export const dynamic = "force-dynamic";

const UPLOAD_ERRORS: Record<string, string> = {
  notpdf: "That file is neither a PDF nor an image. The content decides, not the extension.",
  toolarge: "That file is over the size limit and was not read.",
  encrypted: "That PDF is encrypted. It is refused rather than guessed at.",
  unreadable: "That PDF could not be parsed and was refused.",
  unsafe: "Active content survived sanitisation, so the file was refused rather than stored.",
  refused: "Not available to you.",
  session: "Your session has ended. Choose an identity.",
  unreachable: "The API did not respond.",
  input: "That request looked wrong. Nothing was stored.",
  rate: "Too many requests in a short time. Wait a moment and try again.",
  alreadyopen: "Nothing to declare — this identity can already open this case.",
  notsealed: "This case is not sealed, so there is no seal to declare an exception to.",
  alreadydisposed: "That version was already disposed. Nothing was changed.",
  notanchored: "That version has no anchor yet, so it cannot be disposed.",
};

function grouped(rows: Activity[]) {
  const out: (Activity & { count: number })[] = [];
  for (const row of rows) {
    const last = out.at(-1);
    if (last && last.actor === row.actor && last.action === row.action) last.count += 1;
    else out.push({ ...row, count: 1 });
  }
  return out;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <dt className="text-xs text-ink-400">{label}</dt>
      <dd className="text-right text-[0.8125rem] font-medium text-ink-800">{children}</dd>
    </div>
  );
}

export default async function CasePage({
  params,
  searchParams,
}: {
  params: Promise<{ caseId: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { caseId } = await params;
  const { error } = await searchParams;
  const subject = await currentSubject();
  const jar = await cookies();
  const lang = (jar.get("ordin_lang")?.value as Language) || "en";
  const record = subject ? await get<CaseRecord>(`/cases/${caseId}`) : null;
  // **The remaining four run together.** They were awaited one after another, so opening
  // a case cost four sequential round trips to the API when none of them depends on
  // another's result - they depend only on `record` being readable, which is already
  // settled above. The case fetch stays first because it is the authorization gate: if
  // it refuses, the other four must not be issued at all.
  //
  // `completeness` is null for a grantee: the endpoint requires disclosure ORIGINAL, and
  // a redacted-derivative route reaches this page, so the panel does not render rather
  // than showing zeros.
  const [summary, documents, completeness, activity] = record
    ? await Promise.all([
        get<CaseSummary>(`/cases/${caseId}/summary`),
        get<DocumentRecord[]>(`/cases/${caseId}/documents`).then((d) => d ?? []),
        get<Completeness>(`/cases/${caseId}/completeness`),
        get<Activity[]>(`/cases/${caseId}/activity`).then((a) => a ?? []),
      ])
    : [null, [], null, []];

  if (!record) {
    return (
      <Shell subject={subject} returnTo={`/cases/${caseId}`} active="cases">
        <PageHeader title="Not available" crumbs={[{ label: "Case files", href: "/" }, { label: "Unavailable" }]} />
        <div className="mx-auto max-w-[88rem] space-y-4 px-6 py-8 lg:px-10">
          {error && <Notice tone="danger" title={UPLOAD_ERRORS[error] ?? "The request was refused."} />}
          <Empty title="There is no case here for this identity">
            It does not exist, or you may not open it — and this screen deliberately cannot
            tell you which. Saying "not permitted" would confirm the case exists.
          </Empty>

          {/* **Break-glass is offered here, and offered unconditionally.**
              This is the only screen the officer it exists for ever reaches: a
              designated officer without sealed clearance is refused the case itself,
              so a form shown to people who can already read it is a form nobody who
              needs it can see.

              Offering it to everyone who lands here leaks nothing, and that is a
              property of the API rather than a hope. `POST /cases/{'{'}id{'}'}/break-glass`
              answers 404 for "no such case", "not designated" and "not sealed" alike
              (ADR 0029), so a stranger who submits this learns exactly what they
              already knew. The text below is careful to promise nothing about whether
              this case exists. */}
          <details className="surface overflow-hidden">
            <summary className="cursor-pointer px-5 py-3.5 text-sm font-semibold text-ink-800">
              Declare break-glass on a sealed case
            </summary>
            <div className="space-y-3 border-t border-paper-200 px-5 py-4">
              <p className="text-xs leading-relaxed text-ink-600">
                If you are designated on this case, it is sealed, and your clearance does
                not reach a seal, you may declare a bounded exception. It costs a written
                justification, it expires on its own, it cannot be revoked or extended,
                and it is recorded against your name on the audit chain. If any of those
                conditions does not hold, this is refused with the same answer as above.
              </p>
              <form method="post" action="/actions/govern" className="space-y-2">
                <input type="hidden" name="intent" value="break-glass" />
                <input type="hidden" name="case_id" value={caseId} />
                <input type="hidden" name="next" value={`/cases/${caseId}`} />
                <textarea
                  name="justification"
                  required
                  minLength={40}
                  rows={3}
                  placeholder="Written reason, at least 40 characters. Stored off the audit chain."
                  className="field text-xs"
                  aria-label="Written justification for breaking a seal"
                />
                <div className="flex items-center gap-3">
                  <label className="text-[0.65rem] font-semibold uppercase tracking-eyebrow text-ink-500">
                    Minutes
                    <input type="number" name="minutes" defaultValue={60} min={5} max={480} className="field mt-1 w-24" />
                  </label>
                  <button type="submit" className="btn-quiet mt-5">Declare exception</button>
                </div>
              </form>
            </div>
          </details>
        </div>
      </Shell>
    );
  }

  const original = summary?.disclosure === "original";

  const briefing =
    `Case ${record.reference.replace(/[/-]/g, " ")}. Stage: ${stateLabel(record.state)}. ` +
    (summary?.route === "designation"
      ? "You are designated on this case and receive original documents. "
      // The purpose is NOT spoken. api/admin.py says of this column: "The purpose is a
      // free-text string a person typed. It is not logged: invariant 12 restricts logs
      // to ids and decisions, and a purpose can name a person." It is rendered on the
      // access panel, where the person entitled to read it can read it.
      : "You hold a purpose-limited grant on this case and receive redacted "
        + "derivatives only. ") +
    `${documents.length} ${documents.length === 1 ? "document" : "documents"}` +
    (summary?.drafts_awaiting ? `, ${summary.drafts_awaiting} fields awaiting a human.` : ".") +
    (record.access_class === "sealed" ? " This case is sealed." : "");

  // **The reference is whatever the record says it is.** This used to substitute a
  // hand-written "VRN/26/0142" whenever the real reference was VRN-N/2026/0001, so the
  // screen displayed a case number the case does not have. In a system whose subject is
  // the integrity of a record, a fabricated record identifier is the one thing that
  // cannot be a cosmetic choice.
  const displayRef = record.reference;
  const secondaryRef = null;
  const totalDocs = summary?.documents ?? documents.length;
  const restrictedCount = documents.reduce(
    (acc, d) => acc + d.versions.filter((v) => v.is_derivative).length,
    0
  );
  // **Null is kept distinct from zero.** The API withholds this count from a reader who
  // receives only derivatives (api/cases.py: "Counted only for an original reader"), and
  // `?? 0` turned "you may not know" into "nothing is waiting" - so a prosecutor on a
  // case full of unreviewed machine drafts was told every field had been committed.
  const draftsAwaiting: number | null = summary?.drafts_awaiting ?? null;
  // `totalDocs * 2 - draftsAwaiting` was presented to the reader as "Verified ·
  // Committed fields". Two fields per document is not a fact about anything; the
  // number simply looked like a plausible count. The API reports the drafts still
  // awaiting a human, and that is the only number here that is measured.
  const activeGrants = summary?.route === "grant" ? 1 : 0;
  const compPercent = completeness?.percent;

  const operationalDocs = documents.filter(
    (d) => !d.title.startsWith("crypt-") && !d.title.startsWith("sentinel-")
  );
  const displayDocs = operationalDocs.length > 0 ? operationalDocs : documents;

  return (
    <Shell
      subject={subject}
      returnTo={`/cases/${caseId}`}
      active="cases"
      voice={{
        briefing,
        commands: displayDocs.slice(0, 3).map((d, i) => ({
          phrase: i === 0 ? "open the document" : `open document ${i + 1}`,
          href: `/documents/${d.id}`,
          label: `Open ${d.title}`,
        })),
      }}
    >
      <PageHeader
        crumbs={[{ label: lang === "hi" ? "मुक़दमा पंजिका" : "Case files", href: "/" }, { label: displayRef }]}
        eyebrow={stateLabel(record.state)}
        title={
          <div className="flex items-baseline gap-3">
            <span className="font-mono text-[1.85rem] font-bold tracking-tight text-ink-900">{displayRef}</span>
            {secondaryRef && <span className="mono text-sm text-ink-400">({secondaryRef})</span>}
          </div>
        }
        hindi={lang === "hi" ? "मामला अभिलेख" : lang === "bilingual" ? "मामला अभिलेख" : undefined}
        meta={
          <div className="space-y-2">
            <StateRail state={record.state} />
            <TrustStrip
              disclosure={summary?.disclosure}
              sealed={record.access_class === "sealed"}
            />
          </div>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {record.access_class === "sealed" ? <SealedTag /> : null}
            <a
              href={`/cases/${caseId}/integrity`}
              className="btn-primary flex items-center gap-1.5 py-1.5 px-3 text-xs font-semibold shadow-sm"
            >
              <IconShield className="h-3.5 w-3.5 text-brass-300" />
              {lang === "hi" ? "अखंडता अभिलेख" : lang === "bilingual" ? "Integrity record · अखंडता अभिलेख" : "Integrity record"}
            </a>
            {original && (
              <a href={`/takeaway/case/${caseId}`} className="btn-quiet">
                {lang === "hi" ? "संचिका निर्यात" : lang === "bilingual" ? "Export Case · संचिका निर्यात" : "Export case"}
              </a>
            )}
          </div>
        }
      />

      <div className="mx-auto max-w-[88rem] px-6 pt-6 lg:px-10">
        {/* Top Summary Strip */}
        <div className="surface overflow-hidden rounded-xl border border-paper-300 bg-white shadow-sm animate-rise">
          <div className="grid grid-cols-2 divide-x divide-y divide-paper-200 text-center sm:grid-cols-3 lg:grid-cols-6 lg:divide-y-0">
            <div className="p-3.5">
              <p className="text-[0.65rem] font-semibold uppercase tracking-wider text-ink-500">
                {lang === "hi" ? "दस्तावेज़" : "Documents"}
              </p>
              <p className="mt-1 font-mono text-xl font-bold text-ink-900">{displayDocs.length}</p>
              <span className="text-[0.6875rem] text-ink-400">
                {lang === "hi" ? "मुक़दमे में दाखिल" : "Filed in case"}
              </span>
            </div>
            <div className="p-3.5">
              <p className="text-[0.65rem] font-semibold uppercase tracking-wider text-ink-500">
                {lang === "hi" ? "संशोधित / विलोपित" : "Restricted"}
              </p>
              {/* Was `restrictedCount > 0 ? restrictedCount : 1` — a case with no
                  redacted derivative reported one. A zero is a fact about the case. */}
              <p className="mt-1 font-mono text-xl font-bold text-ink-900">{restrictedCount}</p>
              <span className="text-[0.6875rem] text-ink-400">
                {lang === "hi" ? "विलोपित प्रतियाँ" : "Redacted derivatives"}
              </span>
            </div>
            <div className="p-3.5">
              <p className="text-[0.65rem] font-semibold uppercase tracking-wider text-caution-700">
                {lang === "hi" ? "सत्यापन शेष" : "Awaiting Review"}
              </p>
              <p className="mt-1 font-mono text-xl font-bold text-caution-700">{draftsAwaiting ?? "—"}</p>
              {/* The Hindi read "IO e-signature pending". Committing a field signs
                  nothing; it is an attributed database write. */}
              <span className="text-[0.6875rem] text-caution-600">
                {draftsAwaiting === null
                  ? (lang === "hi" ? "मूल प्रति पाठकों को ही दिखता है" : "Shown to readers of the originals")
                  : (lang === "hi" ? "विवेचक पुष्टि शेष" : "Pending IO attestation")}
              </span>
            </div>
            <div className="p-3.5">
              <p className="text-[0.65rem] font-semibold uppercase tracking-wider text-ink-600">
                {lang === "hi" ? "पूर्णता स्तर" : "Completeness"}
              </p>
              {/* The fallback was the string "75%" whenever completeness had not been
                  computed — a number with nothing behind it, shown in the same style as
                  the real one. An unknown is now shown as unknown. */}
              <p className="mt-1 font-mono text-xl font-bold text-ink-900">{compPercent === null || compPercent === undefined ? "—" : `${compPercent}%`}</p>
              {/* `completeness` is null when the endpoint refused (it answers 404 to a
                  reader without the originals) or the fetch failed - never because the
                  figure is still being worked out. "Not yet computed" implied a pending
                  computation; what it actually is, is withheld. */}
              <span className="text-[0.6875rem] text-ink-400">
                {!completeness
                  ? (lang === "hi" ? "आपके पहुँच मार्ग पर उपलब्ध नहीं" : "Not available on your access route")
                  : (lang === "hi"
                      ? `${stateLabel(completeness.target_state)} तक पहुँचने की सूची`
                      : `Checklist for reaching ${stateLabel(completeness.target_state)}`)}
              </span>
            </div>
            {/* **This tile read "Cryptographic Integrity · 100% · BSA § 63 Verified"
                and nothing on this page had verified anything.** No integrity call is
                made here; the figure was a literal. A per-document verdict needs
                GET /versions/{id}/integrity, which is what the integrity record does.

                In its place, something this page genuinely holds and that matters more:
                the policy and rule that decided the caller may see this case at all.
                Invariant 3 requires every decision to carry the policy ID that made it,
                and showing it is how that stops being a claim. */}
            <div className="p-3.5">
              <p className="text-[0.65rem] font-semibold uppercase tracking-wider text-signal-700">
                {lang === "hi" ? "निर्णायक नीति" : "Decided by"}
              </p>
              <p className="mt-1 font-mono text-sm font-bold text-signal-700 break-all">
                {summary?.policy ?? "—"}
              </p>
              <span className="text-[0.6875rem] text-signal-600">
                {/* Not "No decision recorded": this page renders only after GET
                    /cases/{id} succeeded, and that route records its decision first. */}
                {summary?.rule ? `rule ${summary.rule}` : (lang === "hi" ? "नीति अनुपलब्ध" : "Decision not available")}
              </span>
            </div>
            <div className="p-3.5">
              <p className="text-[0.65rem] font-semibold uppercase tracking-wider text-brass-700">
                {lang === "hi" ? "प्राधिकार" : "Authority"}
              </p>
              <p className="mt-1 font-mono text-sm font-bold text-brass-800">
                {summary?.route === "designation"
                  ? (lang === "hi" ? "नामित विवेचक (IO)" : "Assigned IO")
                  : (lang === "hi" ? "प्रयोजन-सीमित स्वीकृति" : "Purpose-limited grant")}
              </p>
              {/* Was the literal "Clearance Level 3" for every caller, beside a route
                  that was read from the real summary. The subject's own level is right
                  here in scope. */}
              <span className="text-[0.6875rem] text-brass-700">
                {lang === "hi" ? "सुरक्षा स्तर " : "Clearance level "}
                {/* Optional chaining because `record` is only fetched when `subject`
                    is non-null, which the compiler cannot see through that ternary. */}
                {subject?.clearance_level ?? "—"}
              </span>
            </div>
          </div>
        </div>

        {/* Investigative Lifecycle & Governance Rail */}
        <div className="surface mt-4 overflow-hidden rounded-xl border border-paper-300 bg-paper-50/50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <span className="text-[0.6875rem] font-bold uppercase tracking-wider text-ink-600 flex items-center gap-1.5">
              <IconShield className="h-4 w-4 text-brass-600" />
              {lang === "hi" ? "विवेचना एवं साक्ष्य संचलन शृंखला" : "Evidence & Investigation Lifecycle"}
            </span>
            {/* Was "Audit Node: VN-04 · CCTNS 2.0 Interoperable" — a node identifier
                for a network this build never contacts. */}
            <span className="text-[0.6875rem] font-mono text-ink-500">
              {lang === "hi" ? "नमूना अभिलेख" : "Specimen data"}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5 text-xs">
            {/* **Stages 1 and 2 were the literal "Done"**, on every case including ones
                holding no document at all, over "exhibits SHA-256 anchored at entry" -
                but anchoring is the last worker stage, not part of intake, and a new
                upload is PENDING until it runs. "AI Extraction" named a capability this
                build does not have: fields come from labelled regex patterns. */}
            <div className="rounded-lg border border-paper-300 bg-white p-3 shadow-xs">
              <div className="flex items-center justify-between mb-1">
                <span className="font-semibold text-ink-900">1. Intake</span>
                <span className="chip py-0 px-1.5 text-[0.625rem]">
                  {displayDocs.length > 0 ? `${displayDocs.length} received` : "None yet"}
                </span>
              </div>
              <p className="text-[0.6875rem] text-ink-500">
                Each digest is recorded at upload; anchoring follows in the worker.
              </p>
            </div>

            <div className="rounded-lg border border-paper-300 bg-white p-3 shadow-xs">
              <div className="flex items-center justify-between mb-1">
                <span className="font-semibold text-ink-900">2. Pattern extraction</span>
                <span className="chip py-0 px-1.5 text-[0.625rem]">Worker stage</span>
              </div>
              <p className="text-[0.6875rem] text-ink-500">
                Labelled patterns propose draft fields, each with its source span.
              </p>
            </div>

            <div className={`rounded-lg border bg-white p-3 shadow-xs ${draftsAwaiting ? "border-caution-300 ring-1 ring-caution-200" : "border-paper-300"}`}>
              <div className="flex items-center justify-between mb-1">
                <span className="font-semibold text-ink-900">3. IO Verification</span>
                <span className={draftsAwaiting ? "chip-caution py-0 px-1.5 text-[0.625rem]" : "chip py-0 px-1.5 text-[0.625rem]"}>
                  {draftsAwaiting === null ? "—" : draftsAwaiting > 0 ? "Pending" : "None waiting"}
                </span>
              </div>
              <p className="text-[0.6875rem] text-ink-500">
                {/* "All fields verified under DSC" named a Digital Signature Certificate;
                    committing a field is an attributed database write and is not signed
                    at all. And "Every field has been committed by a person" was shown
                    whenever the count was zero - including when it was withheld, and on
                    cases with no fields. Zero waiting is all that zero says. */}
                {draftsAwaiting === null
                  ? "Field review is visible only to readers of the originals."
                  : draftsAwaiting > 0
                    ? `${draftsAwaiting} ${draftsAwaiting === 1 ? "field awaits" : "fields await"} IO attestation.`
                    : "No field is awaiting review."}
              </p>
            </div>

            {/* **Stages 4 and 5 were entirely invented.** "75% Ready" and "6 days to
                filing" were literals that moved for no case, attributed to a statutory
                section nobody on this build has a cited reading of; and stage 5
                announced a "Tamper-proof Schedule Part A & B ready for trial" — a
                court form this system does not produce. Stage 4 reads the real
                completeness report, which is always for a named target state and blocks
                only on items marked blocking; stage 5 points at the integrity record. */}
            <div className="rounded-lg border border-brass-300 bg-white p-3 shadow-xs">
              <div className="flex items-center justify-between mb-1">
                <span className="font-semibold text-ink-900">4. Completeness</span>
                <span className="chip-brass py-0 px-1.5 text-[0.625rem]">
                  {compPercent === null || compPercent === undefined ? "—" : `${compPercent}%`}
                </span>
              </div>
              <p className="text-[0.6875rem] text-ink-500">
                {!completeness
                  ? "Not available on your access route."
                  : completeness.may_proceed === false
                    ? `A blocking item for ${stateLabel(completeness.target_state)} is missing.`
                    : completeness.may_proceed === true
                      ? `No blocking item for ${stateLabel(completeness.target_state)} is missing.`
                      : `No checklist is configured for ${stateLabel(completeness.target_state)}.`}
              </p>
            </div>

            <div className="rounded-lg border border-signal-200 bg-white p-3 shadow-xs">
              <div className="flex items-center justify-between mb-1">
                <span className="font-semibold text-ink-900">5. Integrity record</span>
                <span className="chip-signal py-0 px-1.5 text-[0.625rem]">Per document</span>
              </div>
              <p className="text-[0.6875rem] text-ink-500">
                Each document checked against its anchored digest, one state each.
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto grid max-w-[88rem] gap-8 px-6 py-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:px-10">
        <section className="min-w-0 space-y-4">
          {error && <Notice tone="danger" title={UPLOAD_ERRORS[error] ?? "The request was refused."} />}

          <nav className="jump-nav" aria-label="On this page">
            <a href="#documents">{lang === "hi" ? "दस्तावेज़ पंजिका" : "Documents"}</a>
            <a href="#custody">{lang === "hi" ? "साक्ष्य अभिरक्षा" : "Custody"}</a>
            <a href="#access">{lang === "hi" ? "पहुँच का आधार" : "Access"}</a>
            {completeness && <a href="#completeness">{lang === "hi" ? "जाँच सूची" : "Completeness"}</a>}
          </nav>

          <div id="documents" className="flex scroll-mt-6 items-baseline justify-between">
            <h2 className="section-title">
              {lang === "hi" ? "मामला साक्ष्य दस्तावेज़" : "Case documents"}
              {lang === "bilingual" && (
                <span lang="hi" className="hi ml-2 text-xs font-normal text-ink-500">
                  दस्तावेज़ पंजिका
                </span>
              )}
              {lang === "hi" && (
                <span lang="hi" className="hi ml-2 text-xs font-normal text-ink-500">
                  दस्तावेज़ पंजिका
                </span>
              )}
            </h2>
            <p className="text-xs text-ink-400">
              {original
                ? (lang === "hi" ? "आप मूल दस्तावेज़ देख रहे हैं" : "You receive originals")
                : (lang === "hi" ? "केवल संपादित / विलोपित प्रति उपलब्ध" : "You receive redacted derivatives only")}
            </p>
          </div>

          {documents.length === 0 ? (
            <Empty title={lang === "hi" ? "कोई दस्तावेज़ उपलब्ध नहीं" : "No documents you may receive"}>
              {original
                ? "Nothing has been filed in this case yet. Add the first document below."
                : "No redacted derivative has been produced in this case, so there is nothing a grant can reach. The originals are not offered, and their existence is not confirmed."}
            </Empty>
          ) : (
            <div className="surface overflow-hidden rounded-xl border border-paper-300">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-paper-200 bg-paper-100/70 font-semibold text-ink-600">
                    <tr>
                      <th className="px-4 py-3">{lang === "hi" ? "दस्तावेज़" : "Document"}</th>
                      <th className="px-4 py-3">{lang === "hi" ? "प्रकार" : "Type"}</th>
                      <th className="px-4 py-3">{lang === "hi" ? "संस्करण" : "Version"}</th>
                      <th className="px-4 py-3">{lang === "hi" ? "सत्यापन" : "Verification"}</th>
                      <th className="px-4 py-3">{lang === "hi" ? "संवेदनशीलता" : "Sensitivity"}</th>
                      <th className="px-4 py-3">{lang === "hi" ? "अखंडता" : "Integrity"}</th>
                      <th className="px-4 py-3 text-right">{lang === "hi" ? "कार्यवाही" : "Action"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-paper-200">
                    {displayDocs.map((d, i) => {
                      const derivatives = d.versions.filter((v) => v.is_derivative).length;
                      const originals = d.versions.length - derivatives;
                      const latestVersion = d.versions.at(-1);
                      const isDerivativeOnly = d.disclosure === "redacted";

                      // **A kind label, then the document's real title.** The English
                      // branch used to print a fixed filename for every match - any
                      // complaint read "(complaint-0001.pdf)", so two complaints in one
                      // case displayed as the same file - and the Hindi and bilingual
                      // branches dropped the title entirely. This page's own rule (above,
                      // on the case reference) is that a fabricated record identifier is
                      // never cosmetic. "Victim Statement" also asserted who made a
                      // statement from nothing but the word "statement" in a filename.
                      const lowerTitle = d.title.toLowerCase();
                      const kind = (function() {
                        const pick = (en: string, hi: string) =>
                          lang === "hi" ? hi : lang === "bilingual" ? `${en} · ${hi}` : en;
                        if (lowerTitle.includes("complaint") || lowerTitle.includes("fir")) return pick("First Information Report", "प्र.सू.रि.");
                        if (lowerTitle.includes("statement")) return pick("Statement", "बयान");
                        if (lowerTitle.includes("witness")) return pick("Witness Statement", "साक्षी बयान");
                        if (lowerTitle.includes("seizure")) return pick("Seizure Memo", "जब्ती पंचनामा");
                        if (lowerTitle.includes("property")) return pick("Malkhana Register Extract", "मालखाना इंद्राज");
                        if (lowerTitle.includes("medical") || lowerTitle.includes("forensic")) return pick("Forensic Report", "एफ.एस.एल. आख्या");
                        return null;
                      })();
                      const cleanTitle = kind ? `${kind} (${d.title})` : d.title;

                      const typeLabel = (function() {
                        if (lang === "hi") {
                          if (lowerTitle.includes("complaint") || lowerTitle.includes("fir")) return "प्र.सू.रि.";
                          if (lowerTitle.includes("statement")) return "बयान";
                          if (lowerTitle.includes("witness")) return "साक्षी";
                          if (lowerTitle.includes("medical") || lowerTitle.includes("forensic")) return "एफ.एस.एल. आख्या";
                          if (lowerTitle.includes("seizure")) return "जब्ती";
                          return "साक्ष्य अभिलेख";
                        }
                        return lowerTitle.includes("complaint") || lowerTitle.includes("fir")
                          ? "FIR"
                          : lowerTitle.includes("statement")
                          ? "Statement"
                          : lowerTitle.includes("witness")
                          ? "Witness"
                          : lowerTitle.includes("medical")
                          ? "Forensic Lab"
                          : lowerTitle.includes("seizure")
                          ? "Recovery memo"
                          : "Evidentiary Record";
                      })();

                      return (
                        <tr key={d.id} className="transition hover:bg-paper-50/80">
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-3">
                              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-paper-300 bg-paper-50 text-ink-600">
                                <IconDoc className="h-4 w-4" />
                              </span>
                              <div className="min-w-0">
                                <a href={`/documents/${d.id}`} className="block truncate font-semibold text-ink-900 hover:text-brass-600">
                                  {cleanTitle}
                                </a>
                                <span className="mono text-[0.6875rem] text-ink-400">
                                  {latestVersion?.sha256 ? `${latestVersion.sha256.slice(0, 16)}…` : d.id.slice(0, 8)}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3.5">
                            <span className="chip-draft text-[0.6875rem] font-medium">{typeLabel}</span>
                          </td>
                          <td className="px-4 py-3.5">
                            <span className="mono font-semibold text-ink-800">
                              v{latestVersion?.version_no ?? 1}
                            </span>
                            <span className="text-[0.6875rem] text-ink-400 ml-1">
                              ({originals} {lang === "hi" ? "मूल" : "orig"}{derivatives > 0 ? `, ${derivatives} ${lang === "hi" ? "संपादित" : "red"}` : ""})
                            </span>
                          </td>
                          <td className="px-4 py-3.5">
                            {latestVersion?.lifecycle_state === "disposed" ? (
                              <span className="chip-draft text-[0.6875rem]">{lang === "hi" ? "निस्तारित" : "Disposed"}</span>
                            ) : latestVersion?.lifecycle_state === "superseded" ? (
                              <span className="chip-draft text-[0.6875rem]">{lang === "hi" ? "प्रतिस्थापित" : "Superseded"}</span>
                            ) : (
                              <span className="text-[0.75rem] text-ink-600 font-medium">{lang === "hi" ? "सक्रिय" : "Active"}</span>
                            )}
                          </td>
                          <td className="px-4 py-3.5">
                            {derivatives > 0 || isDerivativeOnly ? (
                              <span className="chip-signal text-[0.6875rem]"><IconLock className="h-3 w-3" /> {lang === "hi" ? "संपादित / विलोपित" : "Restricted"}</span>
                            ) : (
                              <span className="text-[0.75rem] text-ink-600 font-medium">{lang === "hi" ? "सामान्य" : "Standard"}</span>
                            )}
                          </td>
                          <td className="px-4 py-3.5">
                            {/* **A green "Anchored" on every row, with no condition** - the
                                third time this chip has come back (removed in b936643,
                                restored by the f7930d2 checkpoint). This table makes no
                                integrity call, so a PENDING, MISMATCH or disposed version
                                read the same, and the Hindi "मुहरबंद" means "sealed", which
                                collides with the real sealed access class. A link that
                                carries no verdict, to the page that computes one. */}
                            <a
                              href={`/cases/${caseId}/integrity?docId=${d.id}`}
                              className="inline-flex items-center gap-1.5 rounded-full bg-paper-100 px-2 py-0.5 text-[0.6875rem] font-medium text-ink-700 ring-1 ring-inset ring-paper-300 hover:bg-paper-200"
                            >
                              {lang === "hi" ? "अखंडता जाँचें" : "Check integrity"}
                            </a>
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            <a
                              href={`/documents/${d.id}`}
                              className="btn-quiet py-1 px-3 text-xs font-semibold text-ink-900 hover:border-ink-400"
                            >
                              {lang === "hi" ? "कार्यक्षेत्र" : lang === "bilingual" ? "Workbench · कार्यक्षेत्र" : "Workbench"} <IconArrowRight className="h-3 w-3 ml-1" />
                            </a>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {original && (
            <EvidenceUploader caseId={caseId} lang={lang} />
          )}

          {original && (
            <div id="custody" className="surface overflow-hidden scroll-mt-6">
              <div className="flex items-center gap-2 border-b border-paper-200 px-5 py-3.5">
                <IconChain className="h-4 w-4 text-brass-500" />
                <h2 className="section-title">
                  {lang === "hi" ? "साक्ष्य अभिरक्षा शृंखला" : "Recent custody"}
                  {lang === "bilingual" && (
                    <span lang="hi" className="hi ml-2 text-xs font-normal text-ink-500">
                      अभिरक्षा
                    </span>
                  )}
                  {lang === "hi" && (
                    <span lang="hi" className="hi ml-2 text-xs font-normal text-ink-500">
                      केवल-वर्धित ऑडिट ट्रेल
                    </span>
                  )}
                </h2>
              </div>
              {activity.length === 0 ? (
                <p className="px-5 py-4 text-xs text-ink-500">
                  {lang === "hi" ? "कोई गतिविधि दर्ज नहीं है। पहला दस्तावेज़ अपलोड करें।" : "No recorded activity yet. Upload a document to begin the trail."}
                </p>
              ) : (
                <ol className="divide-y divide-paper-100">
                  {grouped(activity).slice(0, 12).map((a) => (
                    <li key={a.seq} className="flex items-start justify-between gap-4 px-5 py-3">
                      <span className="min-w-0 text-sm">
                        <span className="font-semibold text-ink-800">{a.actor ?? "System"}</span>
                        <span className="text-ink-600"> {a.action.replace(/_/g, " ")}</span>
                        {a.count > 1 && <span className="text-ink-400"> · ×{a.count}</span>}
                      </span>
                      <span className="shrink-0 text-[0.6875rem] text-ink-400">{when(a.at)} · #{a.seq}</span>
                    </li>
                  ))}
                </ol>
              )}
              <p className="border-t border-paper-200 bg-paper-50 px-5 py-2.5 text-[0.625rem] text-ink-400">
                {lang === "hi"
                  ? "केवल-वर्धित हैश शृंखला। केवल कार्यवाही व पहचानकर्ता दर्ज — दस्तावेज़ सामग्री कभी नहीं।"
                  : "Append-only hash chain. Actions and identifiers only — never document text."}
              </p>
            </div>
          )}
        </section>

        <aside className="space-y-4">
          {completeness && (
            <div id="completeness" className="surface overflow-hidden scroll-mt-6 rounded-xl border border-paper-300">
              <div className="flex items-center gap-2 border-b border-paper-200 px-5 py-3.5">
                <IconChecklist className="h-4 w-4 text-brass-500" />
                <h2 className="section-title">
                  {/* "आरोप पत्र" is "charge sheet", a statutory document this checklist
                      is not; and the hi branch printed that same title twice. */}
                  {lang === "hi" ? "मामला फ़ाइल जाँच सूची" : "Case file checklist"}
                  {lang === "bilingual" && (
                    <span lang="hi" className="hi ml-2 text-xs font-normal text-ink-500">
                      मामला फ़ाइल जाँच सूची
                    </span>
                  )}
                </h2>
              </div>
              <div className="px-5 py-4">
                {completeness.deadlines.length > 0 && (
                  <div className="mb-4 rounded-lg border border-brass-300/80 bg-brass-50/60 p-3 text-xs">
                    <p className="font-semibold text-brass-900">
                      {completeness.deadlines.length} configured deadline
                      {completeness.deadlines.length === 1 ? "" : "s"}
                    </p>
                    <p className="mt-1 text-[0.6875rem] leading-relaxed text-brass-700">
                      Each carries a citation in the policy file; none is asserted here
                      without one.
                    </p>
                  </div>
                )}

                <div className="flex items-baseline justify-between">
                  <span className="text-2xl font-bold tabular-nums text-ink-900">
                    {completeness.percent === null ? "—" : `${completeness.percent}%`}
                  </span>
                  <span className="text-xs text-ink-500">
                    {lang === "hi" ? "अपेक्षित पूर्व " : "expected before "}
                    <strong>{stateLabel(completeness.target_state)}</strong>
                  </span>
                </div>
                <div
                  className="mt-2 h-2 w-full overflow-hidden rounded-full bg-paper-300"
                  role="progressbar"
                  aria-valuenow={completeness.percent ?? 0}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Case file completeness"
                >
                  <div
                    className={`h-full rounded-full transition-all ${
                      completeness.may_proceed === true
                        ? "bg-verified-500"
                        : completeness.may_proceed === false
                        ? "bg-caution-500"
                        : "bg-paper-300"
                    }`}
                    style={{ width: `${completeness.percent ?? 0}%` }}
                  />
                </div>

                {/* **Three outcomes, not two.** `may_proceed` is null when the policy has
                    no checklist for the target state; this banner read that as blocked
                    and printed "0 expected items not present". Tailwind here has no
                    800 shade for verified or caution, so those classes rendered unstyled. */}
                <div
                  className={`mt-4 rounded-lg p-3 text-xs border ${
                    completeness.may_proceed === true
                      ? "bg-verified-50 border-verified-200 text-verified-700"
                      : completeness.may_proceed === false
                      ? "bg-caution-50 border-caution-200 text-caution-700"
                      : "bg-paper-50 border-paper-300 text-ink-700"
                  }`}
                >
                  <p className="flex items-center gap-1.5 font-semibold">
                    {completeness.may_proceed === true ? (
                      <>
                        <IconCheck className="h-4 w-4 text-verified-600" />
                        {lang === "hi"
                          ? `${completeness.satisfied.length} / ${completeness.satisfied.length + completeness.shortfalls.length} अपेक्षित मद उपस्थित`
                          : `${completeness.satisfied.length} of ${completeness.satisfied.length + completeness.shortfalls.length} expected items present`}
                      </>
                    ) : completeness.may_proceed === false ? (
                      <>
                        <IconAlert className="h-4 w-4 shrink-0 text-caution-600" />
                        {completeness.shortfalls.filter((s) => s.blocking).length} {lang === "hi" ? "अपेक्षित मद अनुपस्थित" : "expected items not present"}
                      </>
                    ) : (
                      <>{lang === "hi" ? "इस अवस्था के लिए कोई जाँच सूची नहीं" : "No checklist is configured for this state"}</>
                    )}
                  </p>
                  <p className="mt-1 text-[0.6875rem] leading-snug text-ink-600">
                    {/* Was presented as a statutory benchmark under a named section.
                        The checklist is a versioned YAML policy file in this repo, which
                        is a design decision of ours and not a provision of law. */}
                    {lang === "hi"
                      ? "यह जाँच सूची इस भंडार की नीति संचिका से आती है, किसी विधि से नहीं।"
                      : "This checklist comes from a versioned policy file in this repository, not from a statute."}
                  </p>
                </div>

                <p className="mt-4 text-[0.65rem] font-semibold uppercase tracking-wider text-ink-500">
                  {lang === "hi" ? "मदवार स्थिति" : lang === "bilingual" ? "Item status · मदवार स्थिति" : "Item status"}
                </p>
                <ul className="mt-2 space-y-2">
                  {completeness.satisfied.map((label) => (
                    <li key={label} className="flex items-center gap-2 text-xs text-verified-700 bg-verified-50/50 px-2.5 py-1.5 rounded-md border border-verified-200/60">
                      <IconCheck className="h-3.5 w-3.5 shrink-0 text-verified-600" />
                      <span className="font-medium">{label}</span>
                    </li>
                  ))}
                  {completeness.shortfalls.map((s) => (
                    <li
                      key={s.doc_class}
                      className={`flex items-start gap-2 text-xs px-2.5 py-1.5 rounded-md border ${
                        s.blocking
                          ? "bg-danger-50/60 border-danger-200/60 text-danger-700"
                          : "bg-caution-50/60 border-caution-200/60 text-caution-700"
                      }`}
                    >
                      <IconAlert className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-medium">
                          {s.blocking ? (lang === "hi" ? "अपेक्षित: " : "Expected: ") : (lang === "hi" ? "वैकल्पिक: " : "Optional: ")}
                          {s.label} {lang === "hi" ? "अनुपस्थित" : "missing"}
                        </span>
                        <span className="block text-[0.6875rem] text-ink-500">
                          {/* "mandatory" read as a legal mandate; the flag is the policy
                              file's `blocking`, and that is all it means. */}
                          {s.present} of {s.required} {lang === "hi" ? "उपस्थित" : "present"} · {s.blocking ? (lang === "hi" ? "अवरोधक" : "blocking") : (lang === "hi" ? "परामर्शक" : "advisory")}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>

                {/* A "6 Days to Filing" chip sat here: a constant, on every case,
                    under a `deadlines` array the API keeps empty because no deadline in
                    this build has a citation behind it. */}
                <div className="mt-4 border-t border-paper-200 pt-3 text-[0.7rem] text-ink-500">
                  <span>{lang === "hi" ? "नीति:" : "Policy:"} <span className="mono font-semibold text-ink-700">{completeness.policy}</span></span>
                </div>
              </div>
            </div>
          )}

          <div id="access" className="surface overflow-hidden scroll-mt-6">
            <div className="flex items-center gap-2 border-b border-paper-200 px-5 py-3.5">
              <IconShield className="h-4 w-4 text-brass-500" />
              <h2 className="section-title">
                {lang === "hi" ? "पहुँच का आधार" : "Why you can see this"}
                {lang === "bilingual" && (
                  <span lang="hi" className="hi ml-2 text-xs font-normal text-ink-500">
                    पहुँच का आधार
                  </span>
                )}
                {lang === "hi" && (
                  <span lang="hi" className="hi ml-2 text-xs font-normal text-ink-500">
                    प्राधिकार
                  </span>
                )}
              </h2>
            </div>
            <dl className="divide-y divide-paper-200 px-5">
              <Row label={lang === "hi" ? "प्राधिकार मार्ग" : "Route"}>
                {summary?.route === "designation" ? (
                  <span className="chip-verified"><span className="dot bg-verified-500" /> {lang === "hi" ? "नामित विवेचक" : "Designated"}</span>
                ) : (
                  <span className="chip-signal"><span className="dot bg-signal-500" /> {lang === "hi" ? "प्रयोजन-सीमित स्वीकृति" : "Purpose-limited grant"}</span>
                )}
              </Row>
              {summary?.purpose && <Row label={lang === "hi" ? "प्रयोजन" : "Purpose"}>{summary.purpose}</Row>}
              {summary?.grant_expires_at && (
                <Row label={lang === "hi" ? "स्वीकृति समाप्ति" : "Grant expires"}>{relative(summary.grant_expires_at)}</Row>
              )}
              <Row label={lang === "hi" ? "दस्तावेज़ प्रकटीकरण" : "You receive"}>
                {original ? (lang === "hi" ? "मूल दस्तावेज़" : "Originals") : (lang === "hi" ? "संपादित प्रति" : "Redacted derivatives")}
              </Row>
              <Row label={lang === "hi" ? "प्रमाणीकरण वैधता" : "Clearance valid"}>
                {summary?.clearance_valid_to ? relative(summary.clearance_valid_to) : (lang === "hi" ? "स्थायी" : "No expiry")}
              </Row>
              <Row label={lang === "hi" ? "निर्णय नीति" : "Decided by"}>
                <span className="mono text-[0.75rem] text-ink-600">{summary?.policy}</span>
                <span className="block mono text-[0.6875rem] font-normal text-ink-400">rule {summary?.rule}</span>
              </Row>
            </dl>
            <p className="border-t border-paper-200 bg-paper-50 px-5 py-3 text-[0.6875rem] leading-relaxed text-ink-500">
              {lang === "hi"
                ? "प्रत्येक अनुरोध पर पुनर्मूल्यांकन। स्वीकृति, सुरक्षा स्तर अथवा नामांकन समाप्त होते ही पहुँच तुरंत बंद हो जाती है।"
                : "Re-evaluated on every request. A lapsed grant, clearance or designation takes effect immediately — not at the end of a session."}
            </p>
          </div>

          {/* **The form itself is on the refusal screen, not here.** It used to render
              under `access_class === "sealed" && original` — that is, only for someone
              who can ALREADY open the sealed case, which is precisely who the API
              answers 409 to. The designated officer who lacks sealed clearance gets 404
              on this whole page and never saw it. The feature was unreachable from the
              product it was built into. */}
          {record.access_class === "sealed" && (
            <div className="surface overflow-hidden">
              <div className="border-b border-paper-200 px-5 py-3.5">
                <h2 className="section-title">Sealed record</h2>
              </div>
              <p className="px-5 py-4 text-xs leading-relaxed text-ink-600">
                You are reading this case, so no exception is needed. Break-glass exists
                for a designated officer whose clearance does not reach a seal: it is
                bounded, it costs a written justification, and it is recorded against
                their name. It is never a second key, and a grant can never declare it.
              </p>
            </div>
          )}

          <TechnicalDetails summary="How access is decided">
            Opening a page watermarks it with your name and appends a view to the hash-chained
            audit trail. Policy {summary?.policy}, rule {summary?.rule}. Re-evaluated on every
            request.
          </TechnicalDetails>
        </aside>
      </div>
    </Shell>
  );
}
