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
import { isRegionalOnly, parseLanguage, pick } from "../../../lib/i18n";
import { FULL_AADHAAR } from "../../../lib/refusals";
import { loadLanguage, msg, tx } from "../../../lib/tr";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  input: msg("Check the entry: it needs a date that is not ahead, and some text. Nothing was saved."),
  session: msg("Your session has ended. Sign in again."),
  unreachable: msg("The server did not answer. Nothing was saved."),
  viewingas: msg("You are viewing as someone else, which is read-only. Stop viewing (the banner at the top) to make changes."),
  postmaynot: msg("Your post does not do that in the diary. Nothing changed."),
  fullaadhaar: FULL_AADHAAR,
  author: msg("Only the person who wrote a draft changes it. Nothing changed."),
  masked: msg("Open the diary first, with a reason. Nothing changed."),
  diarystate: msg("The entry moved on before that reached the server. This is how it stands now."),
  reason: msg("Write the reason, at least 20 characters. Nothing was opened."),
  submitfailed: msg("The text is saved as a draft, but it was not submitted. Try again below."),
  refused: msg("That was refused. Nothing changed."),
};
const DONE: Record<string, string> = {
  write: msg("Draft saved. Submit it when it is ready to be locked."),
  edit: msg("Draft changed."),
  submit: msg("Submitted. The station house officer has been told it is waiting."),
  waiting: msg("Submitted. Nobody holds the station house officer's post yet, so it waits until somebody does."),
  return: msg("Returned to its author with your remark."),
  lock: msg("Locked and filed as a document of the case. It is being signed and anchored."),
  correct: msg("Correction begun as a draft. The locked text is unchanged."),
};
const STATE: Record<DiaryVersion["state"], { chip: string; en: string; hi: string; mr: string }> = {
  draft: { chip: "chip-draft", en: "Draft", hi: "प्रारूप", mr: "मसुदा" },
  submitted: { chip: "chip-caution", en: "Waiting for lock", hi: "लॉक की प्रतीक्षा", mr: "लॉकची प्रतीक्षा" },
  locked: { chip: "chip-verified", en: "Locked", hi: "लॉक", mr: "लॉक केलेले" },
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
  await loadLanguage();
  const { caseId } = await params;
  const { error, done } = await searchParams;
  const subject = await currentSubject();
  if (!subject) redirect("/login");
  const lang = parseLanguage((await cookies()).get("ordin_lang")?.value);
  // Regional text replaces English only for a reader who chose the regional language alone.
  const only = isRegionalOnly(lang) ? lang : "en";
  const t = (en: string, hi: string, mr: string) => pick({ en, hi, mr }, only);
  const [record, diary] = await Promise.all([
    get<CaseRecord>(`/cases/${caseId}`), get<Diary>(`/cases/${caseId}/diary`),
  ]);
  const here = `/cases/${caseId}/diary`;
  const submit = t("Save and submit for lock", "सहेजें और लॉक हेतु प्रस्तुत करें", "जतन करा व लॉकसाठी सादर करा");
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

  if (!record || !diary) {
    return (
      <Shell subject={subject} returnTo={here} active="cases">
        <PageHeader title={tx("Not available")} crumbs={[{ label: tx("Case files"), href: "/" }, { label: tx("Unavailable") }]} />
        <div className="mx-auto max-w-4xl px-6 py-6 lg:px-10">
          <Empty title={tx("There is no diary here for this identity")}>
            {tx("The case does not exist, or its diary is not open to you. This screen cannot tell you which.")}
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
      voice={{ briefing: {
        en: `Case diary. ${diary.entries.length} ${diary.entries.length === 1 ? "entry" : "entries"} shown to you. The text is not read aloud.`,
        hi: `केस डायरी। आपको ${diary.entries.length} ${diary.entries.length === 1 ? "प्रविष्टि" : "प्रविष्टियाँ"} दिखाई गई हैं। पाठ पढ़कर नहीं सुनाया जाता।`,
        mr: `केस डायरी. तुम्हाला ${diary.entries.length} ${diary.entries.length === 1 ? "नोंद" : "नोंदी"} दाखवल्या आहेत. मजकूर वाचून दाखवला जात नाही.`,
      } }}
    >
      <PageHeader
        crumbs={[{ label: t("Case files", "मुक़दमा पंजिका", "गुन्हे नोंदवही"), href: "/" }, { label: record.reference, href: `/cases/${caseId}` }, { label: t("Case diary", "केस डायरी", "केस डायरी") }]}
        title={
          <span className="flex items-center gap-3.5">
            <span aria-hidden className="tile-cases h-12 w-12 rounded-2xl shadow-card ring-1 ring-ink-200/70"><IconPen className="h-6 w-6" /></span>
            {t("Case diary", "केस डायरी", "केस डायरी")}
          </span>
        }
        meta={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-white px-3 py-1 font-mono text-[0.8rem] font-semibold text-ink-800 shadow-card ring-1 ring-paper-300/80">{record.reference}</span>
            <span className={diary.level >= 3 ? "chip-danger" : diary.level === 2 ? "chip-caution" : "chip-draft"}>
              <IconLock className="h-3 w-3" /> {pick(LEVELS[diary.level], only)}
            </span>
            <span className="chip-ink">{diary.entries.length} {t(diary.entries.length === 1 ? "entry" : "entries", "प्रविष्टियाँ", diary.entries.length === 1 ? "नोंद" : "नोंदी")}</span>
          </span>
        }
      />
      <div className="mx-auto max-w-4xl space-y-6 px-6 py-6 lg:px-10">
        {error && <Notice tone="danger" title={tx(ERRORS[error] ?? ERRORS.refused)} />}
        {done && DONE[done] && <Notice tone="verified" title={tx(DONE[done])} />}

        {diary.masked && (
          <section className="panel border-l-4 border-l-rose-300 px-6 py-6" aria-labelledby="masked-heading">
            <h2 id="masked-heading" className="flex items-center gap-3 section-title text-xl">
              <span aria-hidden className="tile-alerts h-10 w-10"><IconLock className="h-5 w-5" /></span> {t("This diary protects an identity", "इस डायरी में संरक्षित पहचान है", "या डायरीत संरक्षित ओळख आहे")}
            </h2>
            <p className="mb-5 mt-1 text-xs leading-relaxed text-ink-500">
              {t("You can see who wrote and when. The text opens with a written reason.", "लेखक और समय दिखते हैं। पाठ लिखित कारण देने पर खुलता है।", "लेखक व वेळ दिसतात. मजकूर लेखी कारण दिल्यावर उघडतो.")}
            </p>
            {diary.may_unmask && <UnmaskForm caseId={caseId} next={here} what="the diary" lang={lang} />}
          </section>
        )}
        {diary.unmasked_until && (
          <Notice tone="caution" title={tx("Open to you until {0}", when(diary.unmasked_until, lang))}>
            {tx("The reason you gave is kept, and your supervising officer was told (the administrator, where nobody holds that post).")}
          </Notice>
        )}
        {!diary.reads && (
          <Notice tone="signal" title={t("You see your own unfinished entries", "आपको केवल अपने अधूरे प्रारूप दिखते हैं", "तुम्हाला फक्त तुमच्या अपूर्ण नोंदी दिसतात")}>
            {t("A case diary is L2 and your post reads to L1. Once an entry of yours is submitted, the station house officer takes it from there.", "केस डायरी L2 है और आपका पद L1 तक पढ़ता है।", "केस डायरी L2 आहे आणि तुमचे पद L1 पर्यंत वाचते. तुमची नोंद सादर झाल्यावर पुढे ठाणे प्रभारी अधिकारी ती हाताळतात.")}
          </Notice>
        )}

        {diary.may_write && (
          <details className="panel border-dashed px-6 py-4" open={diary.entries.length === 0 && !error}>
            <summary className="flex cursor-pointer items-center gap-3 text-sm font-semibold text-ink-900">
              <span aria-hidden className="tile-upload h-9 w-9"><IconPen className="h-4 w-4" /></span>
              + {t("New entry", "नई प्रविष्टि", "नवीन नोंद")}
            </summary>
            <div className="mt-4"><DiaryEditor intent="write" caseId={caseId} today={today} label={t("Save draft", "प्रारूप सहेजें", "मसुदा जतन करा")} submitLabel={submit} /></div>
          </details>
        )}

        {diary.entries.length === 0 && !diary.may_write && (
          <Empty title={t("No entries yet", "अभी कोई प्रविष्टि नहीं", "अद्याप कोणतीही नोंद नाही")}>{t("Finished entries appear here.", "पूर्ण प्रविष्टियाँ यहाँ दिखेंगी।", "पूर्ण झालेल्या नोंदी येथे दिसतील.")}</Empty>
        )}

        {diary.entries.map((entry) => (
          <article key={entry.entry_id} className={`panel overflow-hidden border-l-4 ${entry.versions[0]?.state === "locked" ? "border-l-verified-400" : entry.versions[0]?.state === "submitted" ? "border-l-caution-400" : "border-l-ink-300"}`}>
            {entry.versions.map((v, i) => (
              <section key={v.version_id} className={`px-6 py-5 ${i ? "border-t border-dashed border-paper-300 bg-paper-100" : ""}`}>
                <header className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className={i ? "text-xs font-semibold text-ink-500" : "flex flex-wrap items-center gap-2.5 section-title text-lg"}>
                    {!i && <span aria-hidden className="tile-cases h-8 w-8"><IconPen className="h-4 w-4" /></span>}
                    {entry.entry_no ? `${t("Entry", "प्रविष्टि", "नोंद")} ${entry.entry_no}` : t("Your entry", "आपकी प्रविष्टि", "तुमची नोंद")} · {v.entry_date}
                    {v.version_no > 1 || i ? <span className="ml-2 font-mono text-xs text-ink-400">v{v.version_no}</span> : null}
                  </h2>
                  <span className="flex items-center gap-1.5">
                    {i > 0 && v.state === "locked" && <span className="chip-draft">{t("Corrected above", "ऊपर संशोधित", "वर दुरुस्त केली")}</span>}
                    <span className={STATE[v.state].chip}>{pick(STATE[v.state], only)}</span>
                    {v.integrity === "MISMATCH" && <span className="chip-danger">{tx("MISMATCH")}</span>}
                  </span>
                </header>
                <p className="mt-1.5 text-[0.75rem] text-ink-500">
                  {v.author}, {v.author_post}
                  {v.locked_at ? ` · ${t("locked by", "लॉक", "लॉक करणारे")} ${v.locked_by}, ${when(v.locked_at, lang)}` : v.submitted_at ? ` · ${t("submitted", "प्रस्तुत", "सादर")} ${when(v.submitted_at, lang)}` : ""}
                </p>
                {v.reason && <p className="mt-2 text-xs text-ink-600"><strong>{t("Why corrected:", "संशोधन का कारण:", "दुरुस्तीचे कारण:")}</strong> {v.reason}</p>}
                {v.return_remark && (
                  <p className="mt-2 rounded-xl border-l-4 border-caution-400 bg-caution-50 px-3 py-2 text-xs text-caution-800">
                    <strong>{t("Returned:", "लौटाया गया:", "परत पाठवली:")}</strong> {v.return_remark}
                  </p>
                )}
                {v.editable ? (
                  <div className="mt-4">
                    <DiaryEditor intent="edit" caseId={caseId} versionId={v.version_id} today={today} date={v.entry_date} body={v.body ?? ""} label={t("Save draft", "प्रारूप सहेजें", "मसुदा जतन करा")} submitLabel={submit} />
                  </div>
                ) : v.body === null ? (
                  <p className="mt-3 flex items-center gap-2 rounded-xl bg-paper-100 px-4 py-3 text-xs text-ink-500 ring-1 ring-inset ring-paper-300/60"><IconLock className="h-3.5 w-3.5" /> {t("Text protected", "पाठ संरक्षित", "मजकूर संरक्षित")}</p>
                ) : (
                  <p className="mt-3 whitespace-pre-wrap rounded-xl bg-paper-100 px-4 py-3 text-sm leading-relaxed text-ink-800 ring-1 ring-inset ring-paper-300/60">{v.body}</p>
                )}

                <div className="mt-4 flex flex-wrap items-start gap-2">
                  {v.state === "submitted" && diary.may_lock && (
                    <Act intent="lock" caseId={caseId} versionId={v.version_id} className="btn-primary text-xs">
                      <IconLock className="h-3.5 w-3.5" /> {t("Lock entry", "लॉक करें", "नोंद लॉक करा")}
                    </Act>
                  )}
                  {v.document_id && (
                    <a href={`/documents/${v.document_id}`} className="btn-quiet text-xs">{t("Open as document", "दस्तावेज़ देखें", "दस्तऐवज म्हणून उघडा")} <IconArrowRight className="h-3 w-3" /></a>
                  )}
                </div>
                {v.state === "submitted" && diary.may_lock && (
                  <form method="post" action="/actions/diary" className="mt-3 flex flex-wrap items-end gap-2">
                    <input type="hidden" name="intent" value="return" />
                    <input type="hidden" name="case_id" value={caseId} />
                    <input type="hidden" name="version_id" value={v.version_id} />
                    <label className="min-w-[14rem] flex-1 text-xs font-semibold text-ink-600">
                      {t("Or return it, saying what needs changing", "या सुधार हेतु लौटाएँ", "किंवा काय बदलायला हवे ते लिहून परत पाठवा")}
                      <input name="remark" required minLength={5} maxLength={500} className="field mt-1 text-xs" />
                    </label>
                    <button type="submit" className="btn-quiet text-xs">{t("Return", "लौटाएँ", "परत पाठवा")}</button>
                  </form>
                )}
                {((i === 0 && v.state === "locked") || (i === 1 && diary.may_lock && entry.versions[0].state === "draft" && !entry.versions[0].editable)) && diary.may_correct && (
                  <details className="mt-3">
                    <summary className="cursor-pointer text-xs font-semibold text-ink-700">
                      {i ? t("Take over the unfinished correction above", "ऊपर का अधूरा संशोधन स्वयं लें", "वरील अपूर्ण दुरुस्ती स्वतः हाती घ्या") : t("Correct this entry", "इस प्रविष्टि को संशोधित करें", "ही नोंद दुरुस्त करा")}
                    </summary>
                    <p className="my-3 text-[0.75rem] text-ink-500">
                      {t("This text is locked and stays. Your correction is a further version that the station house officer locks in turn.", "यह पाठ लॉक है और यथावत रहेगा। आपका संशोधन एक नया संस्करण होगा।", "हा मजकूर लॉक आहे आणि तसाच राहील. तुमची दुरुस्ती ही पुढील आवृत्ती असेल, जी ठाणे प्रभारी अधिकारी नंतर लॉक करतात.")}
                    </p>
                    <DiaryEditor intent="correct" caseId={caseId} versionId={v.version_id} today={today} date={v.entry_date} body={v.body ?? ""} label={t("Save correction as draft", "संशोधन प्रारूप सहेजें", "दुरुस्ती मसुदा म्हणून जतन करा")} submitLabel={submit} />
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
