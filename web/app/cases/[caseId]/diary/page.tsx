/**
 * The case diary. Draft, submitted, locked; a locked entry is only ever corrected by a
 * further version, and the version it corrects stays on this page beneath it.
 *
 * Every button drawn here is one the API said this person may press. Nothing on the page
 * decides it.
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import DiaryEditor from "../../../components/DiaryEditor";
import Shell, { PageHeader } from "../../../components/Shell";
import UnmaskForm from "../../../components/UnmaskForm";
import { IconArrowRight, IconLock, IconPen } from "../../../components/icons";
import { Empty, Notice, when } from "../../../components/ui";
import { currentSubject, get, type CaseRecord, type Diary, type DiaryVersion } from "../../../lib/api";
import { LEVELS } from "../../../lib/levels";
import type { Language } from "../../../lib/i18n";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  input: "Check the entry: it needs a date that is not ahead, and some text. Nothing was saved.",
  session: "Your session has ended. Sign in again.",
  unreachable: "The server did not answer. Nothing was saved.",
  viewingas: "You are viewing as someone else, which is read-only. Stop viewing (the banner at the top) to make changes.",
  postmaynot: "Your post does not do that in the diary. Nothing changed.",
  author: "Only the person who wrote a draft changes it. Nothing changed.",
  masked: "Open the diary first, with a reason. Nothing changed.",
  diarystate: "The entry moved on before that reached the server. This is how it stands now.",
  reason: "Write the reason, at least 20 characters. Nothing was opened.",
  submitfailed: "The text is saved as a draft, but it was not submitted. Try again below.",
  refused: "That was refused. Nothing changed.",
};
const DONE: Record<string, string> = {
  write: "Draft saved. Submit it when it is ready to be locked.",
  edit: "Draft changed.",
  submit: "Submitted. The station house officer has been told it is waiting.",
  waiting: "Submitted. Nobody holds the station house officer's post yet, so it waits until somebody does.",
  return: "Returned to its author with your remark.",
  lock: "Locked and filed as a document of the case. It is being signed and anchored.",
  correct: "Correction begun as a draft. The locked text is unchanged.",
};
const STATE: Record<DiaryVersion["state"], { chip: string; en: string; hi: string }> = {
  draft: { chip: "chip-draft", en: "Draft", hi: "प्रारूप" },
  submitted: { chip: "chip-caution", en: "Waiting for lock", hi: "लॉक की प्रतीक्षा" },
  locked: { chip: "chip-verified", en: "Locked", hi: "लॉक" },
};

function Act({ intent, caseId, versionId, children, className = "btn-quiet text-xs" }: {
  intent: string; caseId: string; versionId: string; children: React.ReactNode; className?: string;
}) {
  return (
    <form method="post" action="/actions/diary">
      <input type="hidden" name="intent" value={intent} />
      <input type="hidden" name="case_id" value={caseId} />
      <input type="hidden" name="version_id" value={versionId} />
      <button type="submit" className={className}>{children}</button>
    </form>
  );
}

export default async function DiaryPage({ params, searchParams }: {
  params: Promise<{ caseId: string }>;
  searchParams: Promise<{ error?: string; done?: string }>;
}) {
  const { caseId } = await params;
  const { error, done } = await searchParams;
  const subject = await currentSubject();
  if (!subject) redirect("/login");
  const lang = ((await cookies()).get("ordin_lang")?.value as Language) || "en";
  const t = (en: string, hi: string) => (lang === "hi" ? hi : en);
  const [record, diary] = await Promise.all([
    get<CaseRecord>(`/cases/${caseId}`), get<Diary>(`/cases/${caseId}/diary`),
  ]);
  const here = `/cases/${caseId}/diary`;
  const submit = t("Save and submit for lock", "सहेजें और लॉक हेतु प्रस्तुत करें");
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

  if (!record || !diary) {
    return (
      <Shell subject={subject} returnTo={here} active="cases">
        <PageHeader title="Not available" crumbs={[{ label: "Case files", href: "/" }, { label: "Unavailable" }]} />
        <div className="mx-auto max-w-4xl px-6 py-6 lg:px-10">
          <Empty title="There is no diary here for this identity">
            The case does not exist, or its diary is not open to you. This screen cannot tell you which.
          </Empty>
        </div>
      </Shell>
    );
  }

  return (
    <Shell
      subject={subject}
      returnTo={here}
      active="cases"
      voice={{ briefing: `Case diary. ${diary.entries.length} ${diary.entries.length === 1 ? "entry" : "entries"} shown to you. The text is not read aloud.` }}
    >
      <PageHeader
        crumbs={[{ label: t("Case files", "मुक़दमा पंजिका"), href: "/" }, { label: record.reference, href: `/cases/${caseId}` }, { label: t("Case diary", "केस डायरी") }]}
        title={
          <span className="flex items-center gap-3.5">
            <span aria-hidden className="tile-cases h-12 w-12 rounded-2xl shadow-card ring-1 ring-ink-200/70"><IconPen className="h-6 w-6" /></span>
            {t("Case diary", "केस डायरी")}
          </span>
        }
        meta={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-white px-3 py-1 font-mono text-[0.8rem] font-semibold text-ink-800 shadow-card ring-1 ring-paper-300/80">{record.reference}</span>
            <span className={diary.level >= 3 ? "chip-danger" : diary.level === 2 ? "chip-caution" : "chip-draft"}>
              <IconLock className="h-3 w-3" /> {LEVELS[diary.level][lang === "hi" ? "hi" : "en"]}
            </span>
            <span className="chip-ink">{diary.entries.length} {t(diary.entries.length === 1 ? "entry" : "entries", "प्रविष्टियाँ")}</span>
          </span>
        }
      />
      <div className="mx-auto max-w-4xl space-y-6 px-6 py-6 lg:px-10">
        {error && <Notice tone="danger" title={ERRORS[error] ?? ERRORS.refused} />}
        {done && DONE[done] && <Notice tone="verified" title={DONE[done]} />}

        {diary.masked && (
          <section className="panel border-l-4 border-l-rose-300 px-6 py-6" aria-labelledby="masked-heading">
            <h2 id="masked-heading" className="flex items-center gap-3 section-title text-xl">
              <span aria-hidden className="tile-alerts h-10 w-10"><IconLock className="h-5 w-5" /></span> {t("This diary protects an identity", "इस डायरी में संरक्षित पहचान है")}
            </h2>
            <p className="mb-5 mt-1 text-xs leading-relaxed text-ink-500">
              {t("You can see who wrote and when. The text opens with a written reason.", "लेखक और समय दिखते हैं। पाठ लिखित कारण देने पर खुलता है।")}
            </p>
            {diary.may_unmask && <UnmaskForm caseId={caseId} next={here} what="the diary" lang={lang} />}
          </section>
        )}
        {diary.unmasked_until && (
          <Notice tone="caution" title={`Open to you until ${when(diary.unmasked_until)}`}>
            The reason you gave is kept, and your supervising officer was told (the administrator, where nobody holds that post).
          </Notice>
        )}
        {!diary.reads && (
          <Notice tone="signal" title={t("You see your own unfinished entries", "आपको केवल अपने अधूरे प्रारूप दिखते हैं")}>
            {t("A case diary is L2 and your post reads to L1. Once an entry of yours is submitted, the station house officer takes it from there.", "केस डायरी L2 है और आपका पद L1 तक पढ़ता है।")}
          </Notice>
        )}

        {diary.may_write && (
          <details className="panel border-dashed px-6 py-4" open={diary.entries.length === 0 && !error}>
            <summary className="flex cursor-pointer items-center gap-3 text-sm font-semibold text-ink-900">
              <span aria-hidden className="tile-upload h-9 w-9"><IconPen className="h-4 w-4" /></span>
              + {t("New entry", "नई प्रविष्टि")}
            </summary>
            <div className="mt-4"><DiaryEditor intent="write" caseId={caseId} today={today} label={t("Save draft", "प्रारूप सहेजें")} submitLabel={submit} /></div>
          </details>
        )}

        {diary.entries.length === 0 && !diary.may_write && (
          <Empty title={t("No entries yet", "अभी कोई प्रविष्टि नहीं")}>{t("Finished entries appear here.", "पूर्ण प्रविष्टियाँ यहाँ दिखेंगी।")}</Empty>
        )}

        {diary.entries.map((entry) => (
          <article key={entry.entry_id} className={`panel overflow-hidden border-l-4 ${entry.versions[0]?.state === "locked" ? "border-l-verified-400" : entry.versions[0]?.state === "submitted" ? "border-l-caution-400" : "border-l-ink-300"}`}>
            {entry.versions.map((v, i) => (
              <section key={v.version_id} className={`px-6 py-5 ${i ? "border-t border-dashed border-paper-300 bg-paper-100" : ""}`}>
                <header className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className={i ? "text-xs font-semibold text-ink-500" : "flex flex-wrap items-center gap-2.5 section-title text-lg"}>
                    {!i && <span aria-hidden className="tile-cases h-8 w-8"><IconPen className="h-4 w-4" /></span>}
                    {entry.entry_no ? `${t("Entry", "प्रविष्टि")} ${entry.entry_no}` : t("Your entry", "आपकी प्रविष्टि")} · {v.entry_date}
                    {v.version_no > 1 || i ? <span className="ml-2 font-mono text-xs text-ink-400">v{v.version_no}</span> : null}
                  </h2>
                  <span className="flex items-center gap-1.5">
                    {i > 0 && v.state === "locked" && <span className="chip-draft">{t("Corrected above", "ऊपर संशोधित")}</span>}
                    <span className={STATE[v.state].chip}>{STATE[v.state][lang === "hi" ? "hi" : "en"]}</span>
                    {v.integrity === "MISMATCH" && <span className="chip-danger">MISMATCH</span>}
                  </span>
                </header>
                <p className="mt-1.5 text-[0.75rem] text-ink-500">
                  {v.author}, {v.author_post}
                  {v.locked_at ? ` · ${t("locked by", "लॉक")} ${v.locked_by}, ${when(v.locked_at)}` : v.submitted_at ? ` · ${t("submitted", "प्रस्तुत")} ${when(v.submitted_at)}` : ""}
                </p>
                {v.reason && <p className="mt-2 text-xs text-ink-600"><strong>{t("Why corrected:", "संशोधन का कारण:")}</strong> {v.reason}</p>}
                {v.return_remark && (
                  <p className="mt-2 rounded-xl border-l-4 border-caution-400 bg-caution-50 px-3 py-2 text-xs text-caution-800">
                    <strong>{t("Returned:", "लौटाया गया:")}</strong> {v.return_remark}
                  </p>
                )}
                {v.editable ? (
                  <div className="mt-4">
                    <DiaryEditor intent="edit" caseId={caseId} versionId={v.version_id} today={today} date={v.entry_date} body={v.body ?? ""} label={t("Save draft", "प्रारूप सहेजें")} submitLabel={submit} />
                  </div>
                ) : v.body === null ? (
                  <p className="mt-3 flex items-center gap-2 rounded-xl bg-paper-100 px-4 py-3 text-xs text-ink-500 ring-1 ring-inset ring-paper-300/60"><IconLock className="h-3.5 w-3.5" /> {t("Text protected", "पाठ संरक्षित")}</p>
                ) : (
                  <p className="mt-3 whitespace-pre-wrap rounded-xl bg-paper-100 px-4 py-3 text-sm leading-relaxed text-ink-800 ring-1 ring-inset ring-paper-300/60">{v.body}</p>
                )}

                <div className="mt-4 flex flex-wrap items-start gap-2">
                  {v.state === "submitted" && diary.may_lock && (
                    <Act intent="lock" caseId={caseId} versionId={v.version_id} className="btn-primary text-xs">
                      <IconLock className="h-3.5 w-3.5" /> {t("Lock entry", "लॉक करें")}
                    </Act>
                  )}
                  {v.document_id && (
                    <a href={`/documents/${v.document_id}`} className="btn-quiet text-xs">{t("Open as document", "दस्तावेज़ देखें")} <IconArrowRight className="h-3 w-3" /></a>
                  )}
                </div>
                {v.state === "submitted" && diary.may_lock && (
                  <form method="post" action="/actions/diary" className="mt-3 flex flex-wrap items-end gap-2">
                    <input type="hidden" name="intent" value="return" />
                    <input type="hidden" name="case_id" value={caseId} />
                    <input type="hidden" name="version_id" value={v.version_id} />
                    <label className="min-w-[14rem] flex-1 text-xs font-semibold text-ink-600">
                      {t("Or return it, saying what needs changing", "या सुधार हेतु लौटाएँ")}
                      <input name="remark" required minLength={5} maxLength={500} className="field mt-1 text-xs" />
                    </label>
                    <button type="submit" className="btn-quiet text-xs">{t("Return", "लौटाएँ")}</button>
                  </form>
                )}
                {((i === 0 && v.state === "locked") || (i === 1 && diary.may_lock && entry.versions[0].state === "draft" && !entry.versions[0].editable)) && diary.may_correct && (
                  <details className="mt-3">
                    <summary className="cursor-pointer text-xs font-semibold text-ink-700">
                      {i ? t("Take over the unfinished correction above", "ऊपर का अधूरा संशोधन स्वयं लें") : t("Correct this entry", "इस प्रविष्टि को संशोधित करें")}
                    </summary>
                    <p className="my-3 text-[0.75rem] text-ink-500">
                      {t("This text is locked and stays. Your correction is a further version that the station house officer locks in turn.", "यह पाठ लॉक है और यथावत रहेगा। आपका संशोधन एक नया संस्करण होगा।")}
                    </p>
                    <DiaryEditor intent="correct" caseId={caseId} versionId={v.version_id} today={today} date={v.entry_date} body={v.body ?? ""} label={t("Save correction as draft", "संशोधन प्रारूप सहेजें")} submitLabel={submit} />
                  </details>
                )}
              </section>
            ))}
          </article>
        ))}
      </div>
    </Shell>
  );
}
