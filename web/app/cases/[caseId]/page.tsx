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
  IconCases,
  IconChain,
  IconCheck,
  IconChecklist,
  IconDoc,
  IconEye,
  IconLock,
  IconPen,
  IconRedact,
  IconSearch,
  IconPulse,
  IconUpload,
  IconUser,
} from "../../components/icons";
import { Empty, Notice, SealedTag, STATES, TechnicalDetails, TrustStrip, relative, stateLabel, when } from "../../components/ui";
import { isPaired, isRegionalOnly, parseLanguage, pick, regional, regionalText, type Language, type Text } from "../../lib/i18n";
import { docClassLabel } from "../../lib/docClass";
import { actionLabel } from "../../lib/actions";
import { LEVELS, levelLabel } from "../../lib/levels";
import { OFFENCE_TAGS } from "../../components/NewCase";
import { AccessPanel, TransferPanel } from "../../components/CrossStation";
import { SeizedProperty } from "../../components/Custody";
import { PeoplePanel } from "../../components/People";
import { CaseBrief } from "../../components/CaseBrief";
import type { CaseBriefData } from "../../lib/briefTypes";
import { CourtBundlePanel } from "../../components/CourtBundle";
import {
  apiAnswers,
  currentSubject,
  get,
  type Activity,
  type CaseRecord,
  type CaseSummary,
  DOC_CLASSES,
  type CaseMoves,
  type CaseOfficers,
  type CaseAccess,
  type CaseTransfer,
  type CustodyItem,
  type CasePeople,
  type CaseBundles,
  type Candidate,
  type Completeness,
  type DocumentRecord,
} from "../../lib/api";
import { uploadErrorText } from "../../lib/uploadErrors";
import { FULL_AADHAAR } from "../../lib/refusals";
import { loadLanguage, msg, rich, tx } from "../../lib/tr";
import { checklistLabel } from "../../lib/labels";

export const dynamic = "force-dynamic";

const UPLOAD_ERRORS: Record<string, string> = {
  notpdf: msg("That file type cannot be filed. Accepted: PDF, images (PNG, JPEG, HEIC, WebP, TIFF, BMP, GIF), text files (TXT, XML, CSV, JSON, HTML) and Word .docx. The content decides, not the extension."),
  unsupportedimage: msg("That photo could not be decoded. Export it from the phone as JPEG, then upload that."),
  unsupportedoffice: msg("Only Word .docx is read. Save .doc, spreadsheets and presentations as PDF, then upload the PDF."),
  toolarge: msg("That file is over a limit (200 pages, or 80 megapixels for an image) and was not filed."),
  encrypted: msg("That PDF is encrypted. It is refused rather than guessed at."),
  unreadable: msg("That PDF could not be parsed and was refused."),
  unsafe: msg("Active content survived sanitisation, so the file was refused rather than stored."),
  refused: msg("Not available to you."),
  session: msg("Your session has ended. Choose an identity."),
  unreachable: msg("The API did not respond."),
  input: msg("That request looked wrong. Nothing was stored."),
  rate: msg("Too many requests in a short time. Wait a moment and try again."),
  alreadyopen: msg("Nothing to declare — this identity can already open this case."),
  notsealed: msg("This case is not sealed, so there is no seal to declare an exception to."),
  alreadydisposed: msg("That version was already disposed. Nothing was changed."),
  notanchored: msg("That version has no anchor yet, so it cannot be disposed."),
  incomplete: msg("The checklist blocks that move: a required document is missing. Nothing changed."),
  badmove: msg("That move is not permitted from the case's current stage. Nothing changed."),
  viewingas: msg("You are viewing as someone else, which is read-only. Stop viewing (the banner at the top) to make changes."),
  postmaynot: msg("Your post does not do that in this case. Nothing changed."),
  fullaadhaar: FULL_AADHAAR,
  nobundle: msg("Tick at least one document to send."),
  rankbelowassist: msg("Only an Inspector or above may be brought in to work an IT Act case (IT Act 2000, s.78). Choose another officer. Nothing changed."),
  rankbelow: msg("An IT Act case is investigated by an Inspector or above (IT Act 2000, s.78). Take officers below that rank off the case first, or choose an Inspector. Nothing changed."),
  person: msg("Say who the person is in the case and their name. Of an Aadhaar number, only the last four digits."),
  seizure: msg("Say what the object is (at least 3 characters) and the date it was seized."),
  masked: msg("Open the protected identity first, with a reason. Nothing changed."),
  reason: msg("Write the reason, at least 20 characters. Nothing changed."),
  transferpending: msg("A request to move this case is already waiting. Withdraw it first. Nothing changed."),
  transferdone: msg("That request was already answered or withdrawn. This is how it stands now."),
  alreadyassisting: msg("That officer is already assisting on this case. Nothing changed."),
  notyourself: msg("You cannot give access to yourself. Nothing changed."),
  samestation: msg("That officer is at this case's own station: put them on the case under Officers instead. Nothing changed."),
  otherorganization: msg("That person is not in the police. Prosecutors, courts and laboratories need an administrator's grant. Nothing changed."),
  wouldnotopen: msg("That would not open the case for them: their post cannot hold this kind of access, or they reach it already. Nothing changed."),
  notastation: msg("A case moves to a police station, not to a division or zone. Nothing changed."),
  alreadythere: msg("The case is already at that station. Nothing changed."),
  confirmclose: msg("Closing is permanent. Tick the confirmation to close the case. Nothing changed."),
};

const DONE_CROSS: Record<string, string> = {
  transfer: msg("Asked. The other station's SHO has been told; the case stays here until they accept."),
  "transfer-cancel": msg("Request withdrawn. The case stays here."),
  "access-give": msg("Access given. They have been told, and it ends by itself."),
  "access-end": msg("Access ended. It stops on their next request."),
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

/** A measured figure with the colour of the area it belongs to. Presentation only. */
function TileStat({
  tile, icon, label, value, hint, tone = "ink",
}: {
  tile: string; icon: React.ReactNode; label: React.ReactNode; value: React.ReactNode; hint?: React.ReactNode;
  tone?: "ink" | "caution" | "verified";
}) {
  const color = { ink: "text-ink-900", caution: "text-caution-600", verified: "text-verified-600" }[tone];
  return (
    <div className="surface group relative overflow-hidden px-5 py-4 transition hover:-translate-y-0.5 hover:shadow-lift">
      <div aria-hidden className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-paper-200/70 blur-2xl" />
      <div className="relative flex items-start justify-between gap-3">
        <p className="font-mono text-[0.68rem] font-medium uppercase tracking-[0.12em] text-ink-400">{label}</p>
        <span className={`${tile} h-9 w-9`}>{icon}</span>
      </div>
      <p className={`num relative mt-1 font-display text-[2rem] font-semibold leading-none tracking-tight sm:text-[2.3rem] ${color}`}>{value}</p>
      {hint && <p className="relative mt-2 text-[0.75rem] leading-snug text-ink-500">{hint}</p>}
    </div>
  );
}

/** A panel's header with its area tile. Presentation only. */
function TileHead({
  tile, icon, kicker, children, right,
}: { tile: string; icon: React.ReactNode; kicker?: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="panel-head">
      <div className="flex min-w-0 items-center gap-3">
        <span className={`${tile} h-9 w-9 shadow-sm`}>{icon}</span>
        <div className="min-w-0">
          {kicker && <p className="font-mono text-[0.62rem] font-medium uppercase tracking-[0.14em] text-ink-400">{kicker}</p>}
          {children}
        </div>
      </div>
      {right}
    </div>
  );
}

/** The procedural stages as a numbered rail: done in indigo, the current one lit. */
function StageRail({ state, lang }: { state: string; lang: Language }) {
  const index = STATES.findIndex((s) => s.key === state);
  return (
    <ol className="flex flex-wrap items-center gap-1.5" aria-label={tx("Stage: {0}", stateLabel(state, lang))}>
      {STATES.map((s, i) => {
        const done = i < index;
        const here = i === index;
        return (
          <li key={s.key} className="flex items-center gap-1.5" aria-current={here ? "step" : undefined}>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.72rem] font-semibold ${
                here
                  ? "bg-gradient-to-r from-ink-800 to-ink-600 text-white shadow-card ring-2 ring-accent-300"
                  : done
                  ? "bg-ink-100 text-ink-800"
                  : "bg-white text-ink-400 ring-1 ring-inset ring-paper-300"
              }`}
            >
              <span
                aria-hidden
                className={`grid h-4 w-4 place-items-center rounded-full text-[0.6rem] ${
                  here ? "bg-accent-500 text-white" : done ? "bg-ink-700 text-white" : "bg-paper-200 text-ink-400"
                }`}
              >
                {done ? <IconCheck className="h-2.5 w-2.5" /> : i + 1}
              </span>
              {stateLabel(s.key, lang)}
            </span>
            {i < STATES.length - 1 && (
              <span aria-hidden className={`h-px w-3 ${done ? "bg-ink-400" : "bg-paper-400"}`} />
            )}
          </li>
        );
      })}
    </ol>
  );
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
  searchParams: Promise<{ error?: string; moved?: string; created?: string; filed?: string; done?: string; transferred?: string; give?: string; who?: string }>;
}) {
  await loadLanguage();
  const { caseId } = await params;
  const { error, moved, created, filed, done, transferred, give, who } = await searchParams;
  const subject = await currentSubject();
  const jar = await cookies();
  const lang = parseLanguage(jar.get("ordin_lang")?.value);
  const r = regional(lang);
  // Regional text only where the reader chose a regional language alone, English
  // otherwise - the behaviour of the old two-way `"hi" ? ... : ...` branches.
  const t = (en: string, hi: string, mr: string) => (r && isRegionalOnly(lang) ? regionalText({ en, hi, mr }, r) : en);
  const L = (x: Text) => (r && isRegionalOnly(lang) ? regionalText(x, r) : x.en);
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
  const [summary, documents, completeness, activity, stageMoves] = record
    ? await Promise.all([
        get<CaseSummary>(`/cases/${caseId}/summary`),
        get<DocumentRecord[]>(`/cases/${caseId}/documents`).then((d) => d ?? []),
        get<Completeness>(`/cases/${caseId}/completeness`),
        get<Activity[]>(`/cases/${caseId}/activity`).then((a) => a ?? []),
        // 404 (so null) for anyone but a designated reader of originals: a grant is
        // read access, not custody, and may not move the case.
        get<CaseMoves>(`/cases/${caseId}/transitions`),
      ])
    : [null, [], null, [], null];

  if (!record) {
    if (subject && !(await apiAnswers())) {
      return (
        <Shell subject={subject} returnTo={`/cases/${caseId}`} active="cases">
          <PageHeader title={tx("The server did not answer")} crumbs={[{ label: tx("Case files"), href: "/" }]} />
          <div className="mx-auto max-w-[88rem] px-6 py-6 lg:px-10">
            <Empty title={tx("Nothing could be loaded")}>{tx("Reload in a moment. This says nothing about whether the case exists.")}</Empty>
          </div>
        </Shell>
      );
    }
    return (
      <Shell subject={subject} returnTo={`/cases/${caseId}`} active="cases">
        <PageHeader title={tx("Not available")} crumbs={[{ label: tx("Case files"), href: "/" }, { label: tx("Unavailable") }]} />
        <div className="mx-auto max-w-[88rem] space-y-4 px-6 py-6 lg:px-10">
          {error && <Notice tone="danger" title={UPLOAD_ERRORS[error] ?? (error === "form_limit" ? pick(uploadErrorText(error), lang) : tx("The request was refused."))} />}
          <Empty title={tx("There is no case here for this identity")}>
            {tx("It does not exist, or you may not open it — and this screen deliberately cannot tell you which. Saying \"not permitted\" would confirm the case exists.")}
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
          <details className="surface overflow-hidden border-l-4 border-l-rose-300">
            <summary className="flex cursor-pointer items-center gap-3 px-5 py-3.5 text-sm font-semibold text-ink-800">
              <span aria-hidden className="tile-alerts h-8 w-8"><IconLock className="h-4 w-4" /></span>
              {tx("Declare break-glass on a sealed case")}
            </summary>
            <div className="space-y-3 border-t border-paper-200 px-5 py-4">
              <p className="text-xs leading-relaxed text-ink-600">
                {tx("If you are designated on this case, it is sealed, and your clearance does not reach a seal, you may declare a bounded exception. It costs a written justification, it expires on its own, it cannot be revoked or extended, and it is recorded against your name on the audit chain. If any of those conditions does not hold, this is refused with the same answer as above.")}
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
                  placeholder={tx("Written reason, at least 40 characters. Stored off the audit chain.")}
                  className="field text-xs"
                  aria-label={tx("Written justification for breaking a seal")}
                />
                <div className="flex items-center gap-3">
                  <label className="text-[0.75rem] font-semibold text-ink-600">
                    {tx("Minutes")}
                    <input type="number" name="minutes" defaultValue={60} min={5} max={480} className="field mt-1 w-24" />
                  </label>
                  <button type="submit" className="btn-quiet mt-5">{tx("Declare exception")}</button>
                </div>
              </form>
            </div>
          </details>
        </div>
      </Shell>
    );
  }

  const original = summary?.disclosure === "original";
  const may = new Set(summary?.may ?? []);
  const officers = may.has("case.assign") ? await get<CaseOfficers>(`/cases/${caseId}/officers`) : null;
  const custody = original ? (await get<CustodyItem[]>(`/cases/${caseId}/custody`)) ?? [] : null;
  const brief = original ? await get<CaseBriefData>(`/cases/${caseId}/brief`) : null;
  const people = original ? await get<CasePeople>(`/cases/${caseId}/people`) : null;
  const bundles = original && ["filed", "in_trial", "closed"].includes(record.state)
    ? await get<CaseBundles>(`/cases/${caseId}/bundles`) : null;
  const transfer = may.has("case.transfer") ? await get<CaseTransfer>(`/cases/${caseId}/transfer`) : null;
  const access = may.has("case.assist") || may.has("case.share") ? await get<CaseAccess>(`/cases/${caseId}/access`) : null;
  const giveMode: "assist" | "read" = access && access.may.includes(give === "read" ? "read" : "assist") ? (give === "read" ? "read" : "assist") : access?.may[0] ?? "read";
  const candidates = access
    ? (await get<Candidate[]>(`/cases/${caseId}/access/candidates?mode=${giveMode}&q=${encodeURIComponent((who ?? "").slice(0, 60))}`)) ?? []
    : [];
  const untagged = OFFENCE_TAGS.filter((tag) => !summary?.offence_tags?.includes(tag.value));

  const spokenRef = record.reference.replace(/[/-]/g, " ");
  const routeSpoken: Text =
    summary?.route === "designation"
      ? {
          en: "You are designated on this case and receive original documents. ",
          hi: "आप इस मुक़दमे पर पदनामित हैं और मूल दस्तावेज़ प्राप्त करते हैं। ",
          mr: "तुम्ही या प्रकरणावर पदनामित आहात आणि तुम्हाला मूळ दस्तऐवज मिळतात. ",
        }
      // The purpose is NOT spoken, in any language. api/admin.py says of this column:
      // "The purpose is a free-text string a person typed. It is not logged: invariant 12
      // restricts logs to ids and decisions, and a purpose can name a person." It is
      // rendered on the access panel, where the person entitled to read it can read it.
      : summary?.route === "assist"
      ? {
          en: "You are assisting on this case from another station and receive original documents. ",
          hi: "आप दूसरे थाने से इस मुक़दमे में सहायता कर रहे हैं और मूल दस्तावेज़ प्राप्त करते हैं। ",
          mr: "तुम्ही दुसऱ्या पोलीस ठाण्यातून या प्रकरणात मदत करत आहात आणि तुम्हाला मूळ दस्तऐवज मिळतात. ",
        }
      : summary?.route === "prosecution"
      ? {
          en: "The chargesheet is filed and this case is open to your office for prosecution, in the original. ",
          hi: "आरोप पत्र दाखिल है और यह मुक़दमा अभियोजन के लिए आपके कार्यालय को मूल रूप में उपलब्ध है। ",
          mr: "दोषारोपपत्र दाखल झाले आहे आणि हे प्रकरण अभियोजनासाठी तुमच्या कार्यालयाला मूळ स्वरूपात खुले आहे. ",
        }
      : original
      ? {
          en: "Your post opens this case and you receive original documents. ",
          hi: "आपकी तैनाती से यह मुक़दमा खुलता है और आप मूल दस्तावेज़ प्राप्त करते हैं। ",
          mr: "तुमच्या पदामुळे हे प्रकरण खुले होते आणि तुम्हाला मूळ दस्तऐवज मिळतात. ",
        }
      : {
          en: "You hold a purpose-limited grant on this case and receive redacted derivatives only. ",
          hi: "इस मुक़दमे पर आपके पास प्रयोजन-सीमित स्वीकृति है और आपको केवल विलोपित प्रतियाँ मिलती हैं। ",
          mr: "या प्रकरणावर तुमच्याकडे उद्देश-मर्यादित परवानगी आहे आणि तुम्हाला फक्त काळेकरण केलेल्या प्रती मिळतात. ",
        };
  const awaiting = summary?.drafts_awaiting;
  const sealedCase = record.access_class === "sealed";
  const briefing: Text = {
    en:
      `Case ${spokenRef}. Stage: ${stateLabel(record.state)}. ` + routeSpoken.en +
      `${documents.length} ${documents.length === 1 ? "document" : "documents"}` +
      (awaiting ? `, ${awaiting} fields awaiting a human.` : ".") +
      (sealedCase ? " This case is sealed." : ""),
    hi:
      `मुक़दमा ${spokenRef}। चरण: ${stateLabel(record.state, "hi")}। ` + routeSpoken.hi +
      `${documents.length} दस्तावेज़` +
      (awaiting ? `, ${awaiting} फ़ील्ड मानवीय पुष्टि की प्रतीक्षा में।` : "।") +
      (sealedCase ? " यह मुक़दमा मुहरबंद है।" : ""),
    mr:
      `प्रकरण ${spokenRef}. टप्पा: ${stateLabel(record.state, "mr")}. ` + routeSpoken.mr +
      `${documents.length} दस्तऐवज` +
      (awaiting ? `, ${awaiting} फील्ड मानवी पडताळणीच्या प्रतीक्षेत.` : ".") +
      (sealedCase ? " हे प्रकरण मोहोरबंद आहे." : ""),
  };

  // **The reference is whatever the record says it is.** This used to substitute a
  // hand-written "VRN/26/0142" whenever the real reference was MUM-COL/2026/0001, so the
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
          phrase: i === 0 ? tx("open the document") : tx("open document {0}", i + 1),
          href: `/documents/${d.id}`,
          label: `Open ${d.title}`,
        })),
      }}
    >
      <PageHeader
        crumbs={[{ label: t("Case files", "मुक़दमा पंजिका", "गुन्हे नोंदवही"), href: "/" }, { label: displayRef }]}
        eyebrow={stateLabel(record.state, lang)}
        title={
          <div className="flex flex-wrap items-center gap-3.5">
            <span aria-hidden className="tile-cases h-12 w-12 rounded-2xl shadow-card ring-1 ring-ink-200/70">
              <IconCases className="h-6 w-6" />
            </span>
            <span className="font-mono text-[1.7rem] font-semibold tracking-[-0.01em] text-ink-900 sm:text-[2.05rem]">{displayRef}</span>
            {secondaryRef && <span className="mono text-sm text-ink-400">({secondaryRef})</span>}
          </div>
        }
        hindi={r ? regionalText({ en: "Case record", hi: "मामला अभिलेख", mr: "प्रकरण अभिलेख" }, r) : undefined}
        meta={
          <div className="space-y-3">
            {summary?.station && (
              <p className="inline-flex items-center gap-2 rounded-full bg-white/80 px-3 py-1 text-xs font-medium text-ink-600 shadow-card ring-1 ring-paper-300/80">
                <span aria-hidden className="dot bg-ink-600" />
                {rich("{0} station{1}", summary.station, summary.division ? ` · ${summary.division}` : "")}
              </p>
            )}
            <StageRail state={record.state} lang={lang} />
            {""}
            <TrustStrip
              disclosure={summary?.disclosure}
              sealed={record.access_class === "sealed"} lang={lang}
            />
          </div>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {record.access_class === "sealed" ? <SealedTag lang={lang} /> : null}
            <a
              href={`/cases/${caseId}/integrity`}
              className="btn-primary flex items-center gap-1.5 py-1.5 px-3 text-[0.8125rem] font-semibold"
            >
              <IconChain className="h-3.5 w-3.5 text-white" />
              {pick({ en: "Integrity record", hi: "अखंडता अभिलेख", mr: "अखंडता नोंद" }, lang)}
            </a>
            {original && (
              <a href={`/cases/${caseId}/ask`} className="btn-quiet">
                <IconSearch className="h-3.5 w-3.5 text-ink-500" />
                {t("Ask about this case", "इस मामले के बारे में पूछें", "या प्रकरणाबद्दल विचारा")}
              </a>
            )}
            {original && (
              <a href={`/cases/${caseId}/diary`} className="btn-quiet">
                <IconPen className="h-3.5 w-3.5 text-ink-500" />
                {t("Case diary", "केस डायरी", "केस डायरी")}
              </a>
            )}
            {original && documents.length > 0 && (
              <a href={`/takeaway/case/${caseId}`} className="btn-quiet">
                <IconUpload className="h-3.5 w-3.5 text-ink-500" />
                {pick({ en: "Export case", hi: "संचिका निर्यात", mr: "प्रकरण निर्यात" }, lang)}
              </a>
            )}
          </div>
        }
      />

      <div className="mx-auto max-w-[88rem] space-y-4 px-6 pt-6 lg:px-10">
        {/* Four measured figures. The tiles that named the deciding policy and the
            caller's authority repeated "Why you can see this" beside it, so they live
            there alone now. **This strip once read "Cryptographic Integrity · 100% ·
            BSA § 63 Verified"** with nothing on the page having verified anything; no
            integrity call is made here, and none is implied. */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4 animate-rise">
          <TileStat
            tile="tile-documents"
            icon={<IconDoc className="h-4 w-4" />}
            label={t("Documents", "दस्तावेज़", "दस्तऐवज")}
            value={displayDocs.length}
            hint={original ? t("You receive originals", "मूल प्रतियाँ उपलब्ध", "मूळ प्रती उपलब्ध") : t("Redacted derivatives only", "केवल विलोपित प्रतियाँ", "केवळ काळेकरण केलेल्या प्रती")}
          />
          {/* Was `restrictedCount > 0 ? restrictedCount : 1` - a case with no redacted
              derivative reported one. A zero is a fact about the case. */}
          <TileStat
            tile="tile-assurance"
            icon={<IconRedact className="h-4 w-4" />}
            label={t("Redacted derivatives", "विलोपित प्रतियाँ", "काळेकरण केलेल्या प्रती")}
            value={restrictedCount}
            hint={t("What a purpose-limited grant receives", "स्वीकृति-धारकों हेतु", "उद्देश-मर्यादित परवानगीधारकाला मिळणाऱ्या प्रती")}
          />
          {/* **Null is not zero**: the count is withheld from a derivative reader. */}
          <TileStat
            tile="tile-review"
            icon={<IconEye className="h-4 w-4" />}
            label={t("Awaiting review", "समीक्षा शेष", "पुनरावलोकन बाकी")}
            value={draftsAwaiting ?? "—"}
            tone={draftsAwaiting ? "caution" : "ink"}
            hint={
              draftsAwaiting === null
                ? t("Shown to readers of the originals", "मूल प्रति पाठकों को ही दिखता है", "फक्त मूळ प्रती वाचणाऱ्यांना दिसते")
                : t("Machine-read fields awaiting a person", "मशीन-पठित क्षेत्र, मानव पुष्टि शेष", "यंत्राने वाचलेल्या नोंदी, व्यक्तीची खात्री बाकी")
            }
          />
          {/* An unknown is shown as unknown: `completeness` is null when the endpoint
              refused (a reader without the originals), never "still computing". */}
          <TileStat
            tile="tile-audit"
            icon={<IconChecklist className="h-4 w-4" />}
            label={t("Filing checklist", "दाखिल जाँच सूची", "दाखल तपासणी सूची")}
            value={compPercent === null || compPercent === undefined ? "—" : `${compPercent}%`}
            tone={completeness?.may_proceed === true ? "verified" : "ink"}
            hint={
              !completeness
                ? t("Not available on your access route", "आपके पहुँच मार्ग पर उपलब्ध नहीं", "तुमच्या प्रवेश मार्गावर उपलब्ध नाही")
                : t(
                    `Documents expected before ${stateLabel(completeness.target_state)}`,
                    `${stateLabel(completeness.target_state, "hi")} तक पहुँचने की सूची`,
                    `${stateLabel(completeness.target_state, "mr")} पर्यंत पोहोचण्याची सूची`,
                  )
            }
          />
        </div>

        {/* A five-step "pipeline" strip stood here. With the stage rail in the header
            and the Case stage panel beside the documents it only repeated them. */}
      </div>

      <div className="mx-auto grid max-w-[88rem] gap-8 px-6 py-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:px-10">
        <section className="min-w-0 space-y-4">
          {error && <Notice tone="danger" title={UPLOAD_ERRORS[error] ?? (error === "form_limit" ? pick(uploadErrorText(error), lang) : tx("The request was refused."))} />}
          {created && (
            <Notice tone="verified" title={tx("Case registered")}>
              {tx("Add its first document below. Its registration is on the case's audit chain.")}
            </Notice>
          )}
          {filed && (
            <Notice tone="verified" title={tx("Filed, at {0}", LEVELS[Number(filed)] ? levelLabel(Number(filed), lang) : tx("a higher level"))}>
              {rich("Stored and queued. Your post reads up to {0}, so this document is not listed for you; the investigating officer and the station house officer see it.", levelLabel(summary?.max_level ?? 1, lang))}
            </Notice>
          )}
          {transferred && (
            <Notice tone="verified" title={tx("Case accepted. It belongs to your station now")}>
              {tx("The sending station's designations have ended. Put an officer on it under Officers.")}
            </Notice>
          )}
          {done && DONE_CROSS[done] && <Notice tone="verified" title={tx(DONE_CROSS[done])} />}
          {moved && (
            <Notice tone="verified" title={tx("Moved to {0}", stateLabel(moved, lang))}>
              {tx("The change is on the case's audit chain, attributed to you.")}
            </Notice>
          )}

          {brief && <CaseBrief brief={brief} lang={lang} />}

          <nav className="jump-nav" aria-label={tx("On this page")}>
            <a href="#documents">{t("Documents", "दस्तावेज़ पंजिका", "दस्तऐवज नोंदवही")}</a>
            {people && <a href="#people">{t("People", "लोग", "व्यक्ती")}</a>}
            <a href="#custody">{t("Custody", "साक्ष्य अभिरक्षा", "पुरावा ताबा")}</a>
            <a href="#access">{t("Access", "पहुँच का आधार", "प्रवेशाचा आधार")}</a>
            {completeness && <a href="#completeness">{t("Completeness", "जाँच सूची", "तपासणी सूची")}</a>}
          </nav>

          <div id="documents" className="flex scroll-mt-6 flex-wrap items-center justify-between gap-3 pt-2">
            <div className="flex items-center gap-3">
            <span aria-hidden className="tile-documents h-10 w-10 shadow-card ring-1 ring-sky-200/70"><IconDoc className="h-5 w-5" /></span>
            <h2 className="section-title">
              {t("Case documents", "मामला साक्ष्य दस्तावेज़", "प्रकरणातील पुरावा दस्तऐवज")}
              {r && (
                <span lang={r} className="hi ml-2 text-xs font-normal text-ink-500">
                  {regionalText({ en: "Document register", hi: "दस्तावेज़ पंजिका", mr: "दस्तऐवज नोंदवही" }, r)}
                </span>
              )}
            </h2>
            </div>
            <p className={original ? "chip-verified" : "chip-signal"}>
              {original
                ? t("You receive originals", "आप मूल दस्तावेज़ देख रहे हैं", "तुम्ही मूळ दस्तऐवज पाहत आहात")
                : t("You receive redacted derivatives only", "केवल संपादित / विलोपित प्रति उपलब्ध", "केवळ काळेकरण केलेली प्रत उपलब्ध")}
            </p>
          </div>

          {documents.length === 0 ? (
            <Empty title={original ? t("No documents yet", "अभी कोई दस्तावेज़ नहीं", "अद्याप कोणताही दस्तऐवज नाही") : t("No documents you may receive", "कोई दस्तावेज़ उपलब्ध नहीं", "कोणताही दस्तऐवज उपलब्ध नाही")}>
              {original
                ? tx("Nothing has been filed in this case yet. Add the first document below.")
                : tx("No redacted derivative has been produced in this case, so there is nothing a grant can reach. The originals are not offered, and their existence is not confirmed.")}
            </Empty>
          ) : (
            <div className="panel border-t-4 border-t-sky-300/80">
              <div className="overflow-x-auto">
                <table className="table-register">
                  <thead>
                    <tr>
                      <th>{t("Document", "दस्तावेज़", "दस्तऐवज")}</th>
                      <th>{t("Version", "संस्करण", "आवृत्ती")}</th>
                      <th className="text-right">
                        <span className="sr-only">{t("Actions", "कार्यवाही", "कृती")}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayDocs.map((d) => {
                      const derivatives = d.versions.filter((v) => v.is_derivative).length;
                      const originals = d.versions.length - derivatives;
                      const latestVersion = d.versions.at(-1);
                      const isDerivativeOnly = d.disclosure === "redacted";
                      // **The stored class, never a guess from the filename** (lib/docClass.ts).
                      // And the document's real title, unaltered: a fabricated record
                      // identifier is never cosmetic.
                      const typeLabel = docClassLabel(d, lang, true);

                      return (
                        <tr key={d.id}>
                          <td>
                            <a href={`/documents/${d.id}`} className="group flex items-center gap-3">
                              <span className="tile-documents h-10 w-10 transition group-hover:shadow-card">
                                <IconDoc className="h-4 w-4" />
                              </span>
                              <span className="min-w-0">
                                <span className="block max-w-[14rem] truncate font-semibold text-ink-900 group-hover:text-accent-600 2xl:max-w-[24rem]" title={d.title}>{d.title}</span>
                                <span className="flex items-center gap-2 whitespace-nowrap text-[0.75rem] text-ink-500">
                                  {typeLabel}
                                  {d.level != null && (
                                    <span className={d.level >= 3 ? "chip-danger" : d.level === 2 ? "chip-caution" : "chip-draft"} title={levelLabel(d.level, lang)}>L{d.level}</span>
                                  )}
                                  <span className="text-ink-300">·</span>
                                  <code className="font-mono text-ink-400">
                                    {d.masked && !latestVersion ? t("masked until opened", "संरक्षित", "उघडेपर्यंत लपवलेले") : latestVersion?.sha256 ? `${latestVersion.sha256.slice(0, 12)}…` : d.id.slice(0, 8)}
                                  </code>
                                </span>
                              </span>
                            </a>
                                <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              {d.masked && (
                                <span className="chip-danger"><IconLock className="h-3 w-3" /> {t("Protected identity", "संरक्षित पहचान", "संरक्षित ओळख")}</span>
                              )}
                              {d.masked && !latestVersion ? null : latestVersion?.lifecycle_state === "disposed" ? (
                                <span className="chip-draft">{t("Disposed", "निस्तारित", "निकाली काढलेले")}</span>
                              ) : latestVersion?.lifecycle_state === "superseded" ? (
                                <span className="chip-draft">{t("Superseded", "प्रतिस्थापित", "नव्या आवृत्तीने बदललेले")}</span>
                              ) : (
                                <span className="chip-draft">{t("Active", "सक्रिय", "सक्रिय")}</span>
                              )}
                              {d.review_state && d.review_state !== "accepted" && (
                                <span className={d.review_state === "rejected" ? "chip-danger" : d.review_state === "doubtful" ? "chip-caution" : "chip-draft"}>
                                  {d.review_state === "pending" ? t("Not reviewed", "समीक्षा शेष", "पुनरावलोकन बाकी") : d.review_state === "doubtful" ? t("Doubtful", "संदिग्ध", "संशयास्पद") : t("Rejected", "अस्वीकृत", "नाकारलेले")}
                                </span>
                              )}
                              {d.review_state === "accepted" && <span className="chip-verified">{t("Reviewed", "समीक्षित", "पुनरावलोकन झाले")}</span>}
                              {(d.drafts_awaiting ?? 0) > 0 && (
                                <span className="chip-caution">{rich("{0} to review", d.drafts_awaiting)}</span>
                              )}
                              {(derivatives > 0 || isDerivativeOnly) && (
                                <span className="chip-signal">
                                  <IconLock className="h-3 w-3" /> {t("Redacted", "विलोपित", "काळेकरण केलेले")}
                                </span>
                              )}
                            </span>
                          </td>
                          <td>
                            <span className="num block font-mono font-semibold text-ink-800">{latestVersion ? `v${latestVersion.version_no}` : "—"}</span>
                            <span className="block text-[0.75rem] text-ink-400">
                              {d.masked
                                ? t("original masked", "मूल छिपा है", "मूळ लपवलेले")
                                : `${originals} ${t(originals === 1 ? "original" : "originals", "मूल", "मूळ")}`}
                              {derivatives > 0 ? ` · ${derivatives} ${t("redacted", "विलोपित", "काळेकरण")}` : ""}
                            </span>
                          </td>
                          <td className="whitespace-nowrap text-right">
                            {/* **No "Anchored" chip on any row** - it came back three times.
                                This table makes no integrity call, so it carries no verdict:
                                only a link to the page that computes one. */}
                            <span className="inline-flex items-center gap-1">
                              <a
                                href={`/cases/${caseId}/integrity?docId=${d.id}`}
                                className="grid h-8 w-8 place-items-center rounded-lg text-emerald-700 transition hover:bg-emerald-50 hover:text-emerald-800"
                                title={t("Check integrity", "अखंडता जाँचें", "अखंडता तपासा")}
                                aria-label={t(`Check the integrity of ${d.title}`, "अखंडता जाँचें", "अखंडता तपासा")}
                              >
                                <IconChain className="h-4 w-4" />
                              </a>
                              <a href={`/documents/${d.id}`} className="btn-quiet px-3 py-1 text-xs">
                                {t("Open", "खोलें", "उघडा")} <IconArrowRight className="h-3 w-3" />
                              </a>
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {may.has("document.upload") && (
            <EvidenceUploader caseId={caseId} lang={lang} />
          )}

          {original && (
            <div id="custody" className="panel scroll-mt-6">
              <div className="flex items-center gap-3 border-b border-paper-300/70 px-5 py-3.5">
                <span aria-hidden className="tile-audit h-9 w-9 shadow-sm"><IconPulse className="h-4 w-4" /></span>
                <h2 className="panel-title">
                  {t("Recent custody", "साक्ष्य अभिरक्षा शृंखला", "पुरावा ताबा साखळी")}
                  {r && isPaired(lang) && (
                    <span lang={r} className="hi ml-2 text-xs font-normal text-ink-500">
                      {regionalText({ en: "Custody", hi: "अभिरक्षा", mr: "ताबा" }, r)}
                    </span>
                  )}
                  {r && isRegionalOnly(lang) && (
                    <span lang={r} className="hi ml-2 text-xs font-normal text-ink-500">
                      {regionalText({ en: "Append-only audit trail", hi: "केवल-वर्धित ऑडिट ट्रेल", mr: "फक्त भर घालता येणारी ऑडिट नोंद" }, r)}
                    </span>
                  )}
                </h2>
              </div>
              {activity.length === 0 ? (
                <p className="px-5 py-4 text-xs text-ink-500">
                  {t("No recorded activity yet. Upload a document to begin the trail.", "कोई गतिविधि दर्ज नहीं है। पहला दस्तावेज़ अपलोड करें।", "अद्याप कोणतीही कृती नोंदलेली नाही. नोंद सुरू करण्यासाठी दस्तऐवज अपलोड करा.")}
                </p>
              ) : (
                <ol className="relative px-5 py-2">
                  <span aria-hidden className="absolute bottom-4 left-[1.6rem] top-4 w-px bg-emerald-100" />
                  {grouped(activity).slice(0, 12).map((a) => (
                    <li key={a.seq} className="relative flex items-start justify-between gap-4 py-2.5 pl-6">
                      <span aria-hidden className="absolute left-0 top-[0.95rem] h-2.5 w-2.5 rounded-full bg-emerald-500 ring-4 ring-emerald-50" />
                      <span className="min-w-0 text-sm">
                        <span className="font-semibold text-ink-800">{a.actor ?? tx("System")}</span>
                        <span className="text-ink-600"> {actionLabel(a.action, lang)}</span>
                        {a.count > 1 && <span className="text-ink-400"> · ×{a.count}</span>}
                      </span>
                      <span className="shrink-0 font-mono text-[0.72rem] text-ink-400">{when(a.at, lang)} · #{a.seq}</span>
                    </li>
                  ))}
                </ol>
              )}
              <p className="flex items-center gap-2 border-t border-paper-200 bg-paper-100 px-5 py-2.5 text-[0.75rem] text-ink-500">
                <IconChain className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                {t(
                  "Append-only hash chain. Actions and identifiers only — never document text.",
                  "केवल-वर्धित हैश शृंखला। केवल कार्यवाही व पहचानकर्ता दर्ज — दस्तावेज़ सामग्री कभी नहीं।",
                  "फक्त भर घालता येणारी हॅश साखळी. फक्त कृती व ओळखचिन्हे नोंदवली जातात — दस्तऐवजाचा मजकूर कधीही नाही.",
                )}
              </p>
            </div>
          )}
        </section>

        <aside className="space-y-4">
          {officers && (
            <section id="officers" className="panel scroll-mt-6" aria-labelledby="officers-heading">
              <TileHead tile="tile-cases" icon={<IconUser className="h-4 w-4" />}>
                <h2 id="officers-heading" className="panel-title">{t("Officers on this case", "विवेचक", "या प्रकरणावरील अधिकारी")}</h2>
              </TileHead>
              <div className="space-y-3 px-5 py-4">
                {officers.assigned.length === 0 ? (
                  <p className="text-xs text-caution-700">{t("Nobody is assigned yet.", "अभी कोई अधिकारी नामित नहीं।", "अद्याप कोणत्याही अधिकाऱ्याची नेमणूक नाही.")}</p>
                ) : (
                  <ul className="space-y-2">
                    {officers.assigned.map((o) => (
                      <li key={o.user_id} className="flex items-center justify-between gap-2 rounded-xl bg-paper-100 px-2.5 py-2 text-xs ring-1 ring-inset ring-paper-300/60">
                        <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-ink-700 to-ink-900 text-[0.7rem] font-semibold text-white">
                          {o.display_name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold text-ink-800">{o.display_name}</span>
                          <span className="text-[0.75rem] text-ink-500">{o.title}</span>
                        </span>
                        <form method="post" action="/actions/govern">
                          <input type="hidden" name="intent" value="unassign" />
                          <input type="hidden" name="case_id" value={caseId} />
                          <input type="hidden" name="user_id" value={o.user_id} />
                          <input type="hidden" name="next" value={`/cases/${caseId}`} />
                          <button type="submit" className="btn-quiet px-2 py-1 text-[0.75rem]" aria-label={tx("Take {0} off this case", o.display_name)}>
                            {t("Take off", "हटाएँ", "काढून टाका")}
                          </button>
                        </form>
                      </li>
                    ))}
                  </ul>
                )}
                {officers.requires && (
                  <p className="border-t border-paper-200 pt-3 text-[0.75rem] leading-snug text-ink-500">
                    {rich("This case is investigated by an officer of {0} rank or above ({1}); only they are offered here.", officers.requires.rank, officers.requires.source)}
                  </p>
                )}
                {officers.available.length > 0 ? (
                  <form method="post" action="/actions/govern" className="space-y-2 border-t border-paper-200 pt-3">
                    <input type="hidden" name="intent" value="assign" />
                    <input type="hidden" name="case_id" value={caseId} />
                    <input type="hidden" name="next" value={`/cases/${caseId}`} />
                    <label className="block text-xs font-semibold text-ink-700">
                      {t("Assign an officer", "अधिकारी नामित करें", "अधिकाऱ्याची नेमणूक करा")}
                      <select name="user_id" required defaultValue="" className="field mt-1 text-xs">
                        <option value="" disabled>{t("Choose", "चुनें", "निवडा")}</option>
                        {officers.available.map((o) => (
                          <option key={o.user_id} value={o.user_id}>{o.display_name} - {o.title}</option>
                        ))}
                      </select>
                    </label>
                    <button type="submit" className="btn-primary w-full text-xs">{t("Assign", "नामित करें", "नेमणूक करा")}</button>
                  </form>
                ) : (
                  <p className="border-t border-paper-200 pt-3 text-[0.75rem] text-ink-500">
                    {officers.requires
                      ? t(`No other officer of ${officers.requires.rank} rank or above is posted at this station.`, "इस थाने में आवश्यक पद का कोई अन्य अधिकारी नहीं।", "या पोलीस ठाण्यात आवश्यक दर्जाचा दुसरा अधिकारी नाही.")
                      : t("No other investigating officer is posted at this station.", "इस थाने में कोई अन्य विवेचक नहीं।", "या पोलीस ठाण्यात दुसरा तपास अधिकारी नाही.")}
                  </p>
                )}
              </div>
            </section>
          )}

          {stageMoves && (
            <section id="stage" className="panel scroll-mt-6" aria-labelledby="stage-heading">
              <TileHead
                tile="tile-cases"
                icon={<IconArrowRight className="h-4 w-4" />}
                right={<span className="chip-ink">{stateLabel(stageMoves.current, lang)}</span>}
              >
                <h2 id="stage-heading" className="panel-title">{t("Case stage", "मुक़दमे का चरण", "प्रकरणाचा टप्पा")}</h2>
              </TileHead>
              <div className="space-y-3 px-5 py-4">
                {stageMoves.moves.length === 0 ? (
                  <p className="text-xs text-ink-500">{t("This case is closed. No stage follows it, and it cannot be reopened.", "यह मुक़दमा बंद है; आगे कोई चरण नहीं, और इसे पुनः खोला नहीं जा सकता।", "हे प्रकरण बंद आहे. यानंतर कोणताही टप्पा नाही, आणि ते पुन्हा उघडता येत नाही.")}</p>
                ) : (
                  stageMoves.moves.map((m) =>
                    m.state === "closed" ? (
                      <details key={m.state} className="rounded-xl border border-paper-300 bg-paper-100 px-3 py-2.5">
                        <summary className="cursor-pointer text-xs font-semibold text-ink-700">{t("Close the case…", "मुक़दमा बंद करें…", "प्रकरण बंद करा…")}</summary>
                        <form method="post" action="/actions/govern" className="mt-2 space-y-2">
                          <input type="hidden" name="intent" value="move" />
                          <input type="hidden" name="case_id" value={caseId} />
                          <input type="hidden" name="state" value="closed" />
                          <input type="hidden" name="next" value={`/cases/${caseId}`} />
                          <label className="flex items-start gap-2 text-[0.75rem] leading-snug text-ink-600">
                            <input type="checkbox" name="confirm" value="closed" required className="mt-0.5" />
                            {t(
                              "Closing is permanent: a closed case cannot be reopened or moved again. Its records and audit chain stay readable.",
                              "बंद करना स्थायी है: बंद मुक़दमा पुनः खोला या आगे बढ़ाया नहीं जा सकता। उसके अभिलेख पढ़े जा सकते हैं।",
                              "बंद करणे कायमस्वरूपी आहे: बंद प्रकरण पुन्हा उघडता किंवा पुढे नेता येत नाही. त्याचे अभिलेख व ऑडिट साखळी वाचता येतात.",
                            )}
                          </label>
                          <button type="submit" className="btn-danger w-full text-xs">{t("Close case", "मुक़दमा बंद करें", "प्रकरण बंद करा")}</button>
                        </form>
                      </details>
                    ) : m.may_proceed === false ? (
                      <div key={m.state} className="rounded-xl border border-caution-200 border-l-4 border-l-caution-400 bg-caution-50 px-3 py-2.5">
                        <p className="flex items-center justify-between gap-2 text-xs font-semibold text-caution-800">
                          {t(`Move to ${stateLabel(m.state)}`, `${stateLabel(m.state, lang)} में ले जाएँ`, `${stateLabel(m.state, lang)} टप्प्यावर न्या`)}
                          <span className="chip-caution">{t("blocked", "अवरुद्ध", "अडवलेले")}</span>
                        </p>
                        <ul className="mt-1.5 space-y-0.5 text-[0.75rem] text-caution-700">
                          {m.missing.map((x) => (
                            <li key={x.class}>
                              {x.label}: {x.present} {t("of", "/", "/")} {x.required} {t("present", "उपस्थित", "उपलब्ध")}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : (
                      <form key={m.state} method="post" action="/actions/govern">
                        <input type="hidden" name="intent" value="move" />
                        <input type="hidden" name="case_id" value={caseId} />
                        <input type="hidden" name="state" value={m.state} />
                        <input type="hidden" name="next" value={`/cases/${caseId}`} />
                        <button type="submit" className="btn-primary w-full justify-between text-xs">
                          {t(`Move to ${stateLabel(m.state)}`, `${stateLabel(m.state, lang)} में ले जाएँ`, `${stateLabel(m.state, lang)} टप्प्यावर न्या`)} <IconArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </form>
                    ),
                  )
                )}
                {/* **Warns, never blocks** (the builder's choice, slice 12): a case may
                    move with documents nobody has reviewed, but not without being told. */}
                {(() => {
                  const open = displayDocs.filter((d) => d.review_state && d.review_state !== "accepted");
                  if (open.length === 0 || stageMoves.moves.length === 0) return null;
                  const rejected = open.filter((d) => d.review_state === "rejected").length;
                  return (
                    <p className={`rounded-lg px-3 py-2 text-[0.75rem] leading-snug ${rejected ? "bg-danger-50 text-danger-700" : "bg-caution-50 text-caution-800"}`}>
                      {t(
                        `${open.length} ${open.length === 1 ? "document has" : "documents have"} not been accepted in authenticity review${rejected ? ` (${rejected} rejected)` : ""}. You can still move the case.`,
                        `${open.length} दस्तावेज़ों की प्रामाणिकता समीक्षा पूरी नहीं।`,
                        `${open.length} दस्तऐवजांचे सत्यता पुनरावलोकन पूर्ण झालेले नाही.`,
                      )}{" "}
                      <a href="/review" className="font-semibold underline underline-offset-2">{t("Review", "समीक्षा", "पुनरावलोकन")}</a>
                    </p>
                  );
                })()}
                {/* The checklist is a versioned policy file in this repository, not a
                    statute; stage names are placeholders pending a source (ADR 0008). */}
                <p className="text-[0.75rem] leading-snug text-ink-400">
                  {rich("Each move is checked against {0} and recorded on the audit chain. Stage names are generic placeholders, not statutory ones.", <span className="mono">{stageMoves.policy}</span>)}
                </p>
              </div>
            </section>
          )}

          {completeness && (
            <div id="completeness" className="panel scroll-mt-6">
              <div className="flex items-center gap-3 border-b border-paper-300/70 px-5 py-3.5">
                <span aria-hidden className="tile-audit h-9 w-9 shadow-sm"><IconChecklist className="h-4 w-4" /></span>
                <h2 className="panel-title">
                  {/* "आरोप पत्र" is "charge sheet", a statutory document this checklist
                      is not; and the hi branch printed that same title twice. */}
                  {t("Case file checklist", "मामला फ़ाइल जाँच सूची", "प्रकरण फाइल तपासणी सूची")}
                  {r && isPaired(lang) && (
                    <span lang={r} className="hi ml-2 text-xs font-normal text-ink-500">
                      {regionalText({ en: "Case file checklist", hi: "मामला फ़ाइल जाँच सूची", mr: "प्रकरण फाइल तपासणी सूची" }, r)}
                    </span>
                  )}
                </h2>
              </div>
              <div className="px-5 py-4">
                {completeness.deadlines.length > 0 && (
                  <div className="mb-4 rounded-lg border border-accent-200 bg-accent-50 px-4 py-3 text-[0.8125rem]">
                    <p className="font-semibold text-accent-900">
                      {rich("{0} configured deadline{1}", completeness.deadlines.length, completeness.deadlines.length === 1 ? "" : "s")}
                    </p>
                    <p className="mt-1 text-[0.75rem] leading-relaxed text-accent-700">
                      {tx("Each carries a citation in the policy file; none is asserted here without one.")}
                    </p>
                  </div>
                )}

                <div className="flex items-baseline justify-between">
                  <span className="num font-display text-[2.4rem] font-semibold leading-none tracking-tight text-ink-900">
                    {completeness.percent === null ? "—" : `${completeness.percent}%`}
                  </span>
                  <span className="text-xs text-ink-500">
                    {t("expected before ", "अपेक्षित पूर्व ", "अपेक्षित, या टप्प्यापूर्वी: ")}
                    <strong>{stateLabel(completeness.target_state, lang)}</strong>
                  </span>
                </div>
                <div
                  className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-paper-200 ring-1 ring-inset ring-paper-300/70"
                  role="progressbar"
                  aria-valuenow={completeness.percent ?? 0}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={tx("Case file completeness")}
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
                  className={`mt-4 rounded-xl border border-l-4 p-3 text-xs ${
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
                        {t(
                          `${completeness.satisfied.length} of ${completeness.satisfied.length + completeness.shortfalls.length} expected items present`,
                          `${completeness.satisfied.length} / ${completeness.satisfied.length + completeness.shortfalls.length} अपेक्षित मद उपस्थित`,
                          `${completeness.satisfied.length} / ${completeness.satisfied.length + completeness.shortfalls.length} अपेक्षित बाबी उपलब्ध`,
                        )}
                      </>
                    ) : completeness.may_proceed === false ? (
                      <>
                        <IconAlert className="h-4 w-4 shrink-0 text-caution-600" />
                        {completeness.shortfalls.filter((s) => s.blocking).length} {t("expected items not present", "अपेक्षित मद अनुपस्थित", "अपेक्षित बाबी उपलब्ध नाहीत")}
                      </>
                    ) : (
                      <>{t("No checklist is configured for this state", "इस अवस्था के लिए कोई जाँच सूची नहीं", "या टप्प्यासाठी कोणतीही तपासणी सूची ठरवलेली नाही")}</>
                    )}
                  </p>
                  <p className="mt-1 text-[0.75rem] leading-snug text-ink-600">
                    {/* Was presented as a statutory benchmark under a named section.
                        The checklist is a versioned YAML policy file in this repo, which
                        is a design decision of ours and not a provision of law. */}
                    {t(
                      "This checklist comes from a versioned policy file in this repository, not from a statute.",
                      "यह जाँच सूची इस भंडार की नीति संचिका से आती है, किसी विधि से नहीं।",
                      "ही तपासणी सूची या रिपॉझिटरीतील आवृत्ती-नियंत्रित धोरण फाइलमधून येते, कोणत्याही कायद्यातून नाही.",
                    )}
                  </p>
                </div>

                <p className="mt-4 text-[0.8125rem] font-semibold text-ink-700">
                  {pick({ en: "Item status", hi: "मदवार स्थिति", mr: "बाबनिहाय स्थिती" }, lang)}
                </p>
                <ul className="mt-2 space-y-2">
                  {completeness.satisfied.map((label) => (
                    <li key={label} className="flex items-center gap-2 rounded-lg border border-verified-200/60 bg-verified-50/60 px-2.5 py-1.5 text-xs text-verified-700">
                      <IconCheck className="h-3.5 w-3.5 shrink-0 text-verified-600" />
                      <span className="font-medium">{checklistLabel(label, lang)}</span>
                    </li>
                  ))}
                  {completeness.shortfalls.map((s) => (
                    <li
                      key={s.doc_class}
                      className={`flex items-start gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                        s.blocking
                          ? "bg-danger-50/60 border-danger-200/60 text-danger-700"
                          : "bg-caution-50/60 border-caution-200/60 text-caution-700"
                      }`}
                    >
                      <IconAlert className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-medium">
                          {s.blocking ? t("Expected: ", "अपेक्षित: ", "अपेक्षित: ") : t("Optional: ", "वैकल्पिक: ", "पर्यायी: ")}
                          {checklistLabel(s.label, lang)} {t("missing", "अनुपस्थित", "उपलब्ध नाही")}
                        </span>
                        <span className="block text-[0.75rem] text-ink-500">
                          {/* "mandatory" read as a legal mandate; the flag is the policy
                              file's `blocking`, and that is all it means. */}
                          {rich("{0} of {1} {2} · {3}", s.present, s.required, t("present", "उपस्थित", "उपलब्ध"), s.blocking ? t("blocking", "अवरोधक", "अडथळा आणणारे") : t("advisory", "परामर्शक", "सल्लावजा"))}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>

                {/* A "6 Days to Filing" chip sat here: a constant, on every case,
                    under a `deadlines` array the API keeps empty because no deadline in
                    this build has a citation behind it. */}
                <div className="mt-4 border-t border-paper-200 pt-3 text-[0.75rem] text-ink-500">
                  <span>{t("Policy:", "नीति:", "धोरण:")} <span className="mono font-semibold text-ink-700">{completeness.policy}</span></span>
                </div>
              </div>
            </div>
          )}

          {people && (people.people.length > 0 || people.may_write) && <PeoplePanel caseId={caseId} people={people} lang={lang} />}
          {custody && (custody.length > 0 || may.has("custody.seize")) && (
            <SeizedProperty caseId={caseId} items={custody} maySeize={may.has("custody.seize")} />
          )}
          {bundles && (bundles.may_send || bundles.bundles.length > 0) && (
            <CourtBundlePanel caseId={caseId} bundles={bundles} documents={documents ?? []} />
          )}
          {transfer && <TransferPanel caseId={caseId} transfer={transfer} />}
          {access && <AccessPanel caseId={caseId} access={access} candidates={candidates} mode={giveMode} query={who ?? ""} />}

          <div id="access" className="panel scroll-mt-6">
            <div className="flex items-center gap-3 border-b border-paper-300/70 px-5 py-3.5">
              <span aria-hidden className="tile-search h-9 w-9 shadow-sm"><IconLock className="h-4 w-4" /></span>
              <h2 className="panel-title">
                {t("Why you can see this", "पहुँच का आधार", "प्रवेशाचा आधार")}
                {r && isPaired(lang) && (
                  <span lang={r} className="hi ml-2 text-xs font-normal text-ink-500">
                    {regionalText({ en: "Access basis", hi: "पहुँच का आधार", mr: "प्रवेशाचा आधार" }, r)}
                  </span>
                )}
                {r && isRegionalOnly(lang) && (
                  <span lang={r} className="hi ml-2 text-xs font-normal text-ink-500">
                    {regionalText({ en: "Authority", hi: "प्राधिकार", mr: "अधिकार" }, r)}
                  </span>
                )}
              </h2>
            </div>
            <dl className="divide-y divide-paper-200 px-5">
              <Row label={t("Route", "प्राधिकार मार्ग", "अधिकाराचा मार्ग")}>
                {summary?.route === "designation" ? (
                  <span className="chip-verified"><span className="dot bg-verified-500" /> {t("Designated", "नामित विवेचक", "नेमणूक केलेले तपास अधिकारी")}</span>
                ) : summary?.route === "station" ? (
                  <span className="chip-verified"><span className="dot bg-verified-500" /> {t("Your station post", "थाने का पद", "तुमचे पोलीस ठाण्यातील पद")}</span>
                ) : summary?.route === "supervision" ? (
                  <span className="chip-accent">{t("Supervision · read only", "पर्यवेक्षण · केवल पठन", "पर्यवेक्षण · फक्त वाचन")}</span>
                ) : summary?.route === "assist" ? (
                  <span className="chip-verified"><span className="dot bg-verified-500" /> {t("Assisting from another station", "अन्य थाने से सहायता", "दुसऱ्या पोलीस ठाण्यातून मदत")}</span>
                ) : summary?.route === "prosecution" ? (
                  <span className="chip-verified"><span className="dot bg-verified-500" /> {t("Prosecution, after the chargesheet", "आरोप पत्र के बाद अभियोजन", "दोषारोपपत्रानंतर अभियोजन")}</span>
                ) : summary?.route === "exploring" ? (
                  <span className="chip-caution">{tx("Administrator exploring")}</span>
                ) : (
                  <span className="chip-signal"><span className="dot bg-signal-500" /> {t("Purpose-limited grant", "प्रयोजन-सीमित स्वीकृति", "उद्देश-मर्यादित परवानगी")}</span>
                )}
              </Row>
              {summary?.purpose && <Row label={t("Purpose", "प्रयोजन", "उद्देश")}>{summary.purpose}</Row>}
              {summary?.grant_expires_at && (
                <Row label={t("Grant expires", "स्वीकृति समाप्ति", "परवानगीची मुदत संपते")}>{relative(summary.grant_expires_at, lang)}</Row>
              )}
              <Row label={t("You receive", "दस्तावेज़ प्रकटीकरण", "तुम्हाला मिळते")}>
                {original ? t("Originals", "मूल दस्तावेज़", "मूळ दस्तऐवज") : t("Redacted derivatives", "संपादित प्रति", "काळेकरण केलेल्या प्रती")}
              </Row>
              {original && (
                <Row label={t("Up to level", "अधिकतम स्तर", "कमाल स्तर")}>{L(LEVELS[summary?.max_level ?? 0])}</Row>
              )}
              {(summary?.offence_tags?.length ?? 0) > 0 && (
                <Row label={t("Involves", "मुक़दमे में", "प्रकरणात समाविष्ट")}>
                  {OFFENCE_TAGS.filter((tag) => summary?.offence_tags?.includes(tag.value)).map((tag) => L(tag)).join(", ")}
                </Row>
              )}
              <Row label={t("Clearance valid", "प्रमाणीकरण वैधता", "मंजुरीची वैधता")}>
                {summary?.clearance_valid_to ? relative(summary.clearance_valid_to, lang) : t("No expiry", "स्थायी", "मुदत नाही")}
              </Row>
              <Row label={t("Decided by", "निर्णय नीति", "निर्णय देणारे धोरण")}>
                <span className="mono text-[0.75rem] text-ink-600">{summary?.policy}</span>
                <span className="block mono text-[0.75rem] font-normal text-ink-400">{rich("rule {0}", summary?.rule)}</span>
              </Row>
            </dl>
            <p className="border-t border-paper-200 bg-paper-100 px-5 py-3 text-[0.75rem] leading-relaxed text-ink-500">
              {t(
                "Re-evaluated on every request. A transfer, or a lapsed grant, clearance or designation, takes effect immediately — not at the end of a session.",
                "प्रत्येक अनुरोध पर पुनर्मूल्यांकन। स्वीकृति, सुरक्षा स्तर अथवा नामांकन समाप्त होते ही पहुँच तुरंत बंद हो जाती है।",
                "प्रत्येक विनंतीवेळी पुन्हा तपासले जाते. बदली झाली, किंवा परवानगी, मंजुरी अथवा नेमणूक संपली की ते त्वरित लागू होते — सत्र संपल्यावर नव्हे.",
              )}
            </p>
          </div>

          {/* **The form itself is on the refusal screen, not here.** It used to render
              under `access_class === "sealed" && original` — that is, only for someone
              who can ALREADY open the sealed case, which is precisely who the API
              answers 409 to. The designated officer who lacks sealed clearance gets 404
              on this whole page and never saw it. The feature was unreachable from the
              product it was built into. */}
          {record.access_class === "sealed" && (
            <div className="panel border-l-4 border-l-rose-300">
              <div className="flex items-center gap-3 border-b border-paper-300/70 px-5 py-3.5">
                <span aria-hidden className="tile-alerts h-9 w-9 shadow-sm"><IconLock className="h-4 w-4" /></span>
                <h2 className="panel-title">{tx("Sealed record")}</h2>
              </div>
              <p className="px-5 py-4 text-xs leading-relaxed text-ink-600">
                {tx("You are reading this case, so no exception is needed. Break-glass exists for a designated officer whose clearance does not reach a seal: it is bounded, it costs a written justification, and it is recorded against their name. It is never a second key, and a grant can never declare it.")}
              </p>
            </div>
          )}

          {may.has("document.level.raise") && untagged.length > 0 && (
            <details className="surface px-5 py-3.5">
              <summary className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-ink-700">
                <span aria-hidden className="tile-alerts h-7 w-7"><IconAlert className="h-3.5 w-3.5" /></span>
                {t("Mark what this case involves", "मुक़दमे में क्या संलिप्त है", "हे प्रकरण कशाशी संबंधित आहे ते नोंदवा")}
              </summary>
              <form method="post" action="/actions/govern" className="mt-3 space-y-2 text-[0.75rem] text-ink-600">
                <input type="hidden" name="intent" value="tag" />
                <input type="hidden" name="case_id" value={caseId} />
                <input type="hidden" name="next" value={`/cases/${caseId}`} />
                {untagged.map((tag) => (
                  <label key={tag.value} className="flex items-center gap-2">
                    <input type="checkbox" name="offence_tags" value={tag.value} /> {L(tag)}
                  </label>
                ))}
                <p className="leading-snug text-ink-500">
                  {tx("Any but IT Act raises every document in the case to L3, protected identity. It cannot be taken back here.")}
                </p>
                <button type="submit" className="btn-quiet w-full text-xs">{t("Record", "दर्ज करें", "नोंदवा")}</button>
              </form>
            </details>
          )}

          <TechnicalDetails summary={tx("How access is decided")}>
            {rich("Opening a page watermarks it with your name and appends a view to the hash-chained audit trail. Policy {0}, rule {1}. Re-evaluated on every request.", summary?.policy, summary?.rule)}
          </TechnicalDetails>
        </aside>
      </div>
    </Shell>
  );
}
