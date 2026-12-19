/**
 * The review workbench for one document (slice 12, B4).
 *
 * Left: the page, integrity-checked, watermarked with the reviewer and audited by the
 * API. Right: what a reviewer weighs - who filed it and when, both digests and their
 * current verdict, the signature, earlier decisions - and the decision itself.
 *
 * Plain form posts, so it works with scripting off like the rest of the app.
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import Shell, { PageHeader } from "../../components/Shell";
import { IconAlert, IconCheck, IconChain, IconChecklist, IconClock, IconDoc, IconEye, IconLock, IconX } from "../../components/icons";
import { Empty, Notice, relative, when } from "../../components/ui";
import { NoPagesHere } from "../../components/Originals";
import { docClassLabel } from "../../lib/docClass";
import { parseLanguage } from "../../lib/i18n";
import { authStatus, currentSubject, get, type ReviewDetail } from "../../lib/api";
import { FULL_AADHAAR } from "../../lib/refusals";
import { loadLanguage, msg, rich, tx } from "../../lib/tr";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  four_eyes: msg("You filed this document, so someone else must review it."),
  reason_required: msg("Say why - a doubtful or rejected review needs a reason of at least ten characters."),
  accepted_with_open_checks: msg("Accepting means every check holds. Tick them all, or mark it doubtful and say what is missing."),
  unknown_decision: msg("Choose accepted, doubtful or rejected."),
  session: msg("Your session has ended. Sign in again."),
  unreachable: msg("The API did not respond. Nothing was recorded."),
  refused: msg("That was refused. Nothing was recorded."),
  fullaadhaar: FULL_AADHAAR,
};

const STATE: Record<string, { label: string; tone: string }> = {
  pending: { label: msg("Not yet reviewed"), tone: "chip-draft" },
  accepted: { label: msg("Accepted"), tone: "chip-verified" },
  doubtful: { label: msg("Doubtful"), tone: "chip-caution" },
  rejected: { label: msg("Rejected"), tone: "chip-danger" },
};

const INTEGRITY_TONE: Record<string, string> = {
  VERIFIED: "chip-verified",
  PENDING: "chip-signal",
  MISMATCH: "chip-danger",
  UNAVAILABLE: "chip-danger",
  DISPOSED_ANCHOR_ONLY: "chip-draft",
};

export default async function ReviewDocumentPage({
  params,
  searchParams,
}: {
  params: Promise<{ versionId: string }>;
  searchParams: Promise<{ page?: string; error?: string }>;
}) {
  await loadLanguage();
  const { versionId } = await params;
  const { page: rawPage, error } = await searchParams;
  const lang = parseLanguage((await cookies()).get("ordin_lang")?.value);
  const subject = await currentSubject();
  if (!subject) {
    const status = await authStatus();
    redirect(status?.must_change_password ? "/account/password" : status?.authenticated ? "/awaiting-placement" : "/login");
  }
  const detail = await get<ReviewDetail>(`/reviews/${versionId}`);

  if (!detail) {
    return (
      <Shell subject={subject} returnTo="/review" active="review">
        <PageHeader crumbs={[{ label: tx("Review"), href: "/review" }, { label: tx("Unavailable") }]} title={tx("Not available")} />
        <div className="mx-auto max-w-[88rem] px-6 py-6 lg:px-10">
          <Empty title={tx("There is no document here for you to review")}>
            {tx("It does not exist, or it is not open to you for review - deliberately indistinguishable.")}
          </Empty>
        </div>
      </Shell>
    );
  }

  const pageNo = Math.min(Math.max(Number(rawPage ?? 0) || 0, 0), Math.max(detail.page_count - 1, 0));
  const state = STATE[detail.state] ?? STATE.pending;
  const blocked = detail.integrity.state === "MISMATCH" || detail.integrity.state === "UNAVAILABLE";

  return (
    <Shell subject={subject} returnTo={`/review/${versionId}`} active="review">
      <PageHeader
        crumbs={[{ label: tx("Review"), href: "/review" }, { label: detail.case_reference }, { label: detail.title }]}
        eyebrow={tx("{0} · version {1}", docClassLabel(detail, "en"), detail.version_no)}
        title={
          <span className="flex items-center gap-3.5">
            <span aria-hidden className="tile-review h-12 w-12 shrink-0 rounded-2xl shadow-card ring-1 ring-violet-200/70"><IconEye className="h-6 w-6" /></span>
            <span className="min-w-0 break-words">{detail.title}</span>
          </span>
        }
        meta={
          <span className="flex flex-wrap items-center gap-2">
            <span className={state.tone}>{state.label}</span>
            <span className={INTEGRITY_TONE[detail.integrity.state] ?? "chip-draft"}>
              <IconChain className="h-3 w-3" /> {detail.integrity.state}
            </span>
            <span className="text-[0.8125rem] text-ink-500">
              {rich("via {0}", detail.route === "designation" ? tx("your designation on the case") : tx("your reviewer post"))}
            </span>
          </span>
        }
      />

      <div className="mx-auto grid max-w-[96rem] gap-6 px-6 py-6 lg:px-8 xl:grid-cols-[minmax(0,1fr)_26rem]">
        {/* ---- the page ---- */}
        <section className="relative min-w-0 overflow-hidden rounded-3xl border border-paper-300/80 bg-gradient-to-b from-paper-200 to-paper-300/60 p-4 shadow-card lg:p-6">
          <div aria-hidden className="pointer-events-none absolute -left-20 -top-20 h-60 w-60 rounded-full bg-violet-200/30 blur-3xl" />
          <div className="relative mx-auto max-w-[52rem]">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 rounded-full bg-white/90 px-3 py-1 font-mono text-[0.68rem] uppercase tracking-[0.12em] text-ink-500 shadow-card ring-1 ring-paper-300/70">
                <IconDoc className="h-3.5 w-3.5 text-sky-700" /> {detail.case_reference}
              </span>
              <span className="rounded-full bg-white/90 px-3 py-1 text-[0.75rem] font-semibold text-ink-700 shadow-card ring-1 ring-paper-300/70">
                {rich("Page {0} / {1}", pageNo + 1, Math.max(detail.page_count, 1))}
              </span>
            </div>
            <div className="relative overflow-hidden rounded-lg border border-paper-300 bg-white shadow-page ring-1 ring-black/5">
              {blocked ? (
                <div className="grid aspect-[595/842] place-items-center bg-danger-50 text-danger-700">
                  <p className="flex max-w-sm flex-col items-center gap-3 px-6 text-center text-sm font-semibold">
                    <span aria-hidden className="tile-alerts h-14 w-14 rounded-2xl"><IconX className="h-7 w-7" /></span>{" "}{rich("Page withheld - {0}", detail.integrity.detail)}
                  </p>
                </div>
              ) : detail.page_count === 0 ? (
                <NoPagesHere lang={lang} />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`/review-scan/${versionId}?page=${pageNo}`} alt={tx("Page {0} of {1}", pageNo + 1, detail.title)} className="block w-full" />
              )}
            </div>
            {detail.page_count > 1 && (
              <nav className="mt-4 flex items-center justify-between rounded-full bg-white/80 px-2 py-1.5 text-[0.8125rem] text-ink-600 shadow-card ring-1 ring-paper-300/70" aria-label={tx("Pages")}>
                {pageNo > 0 ? <a href={`?page=${pageNo - 1}`} className="btn-quiet px-3 py-1 text-[0.8125rem]">{tx("Previous")}</a> : <span />}
                <span>{rich("Page {0} of {1}", pageNo + 1, detail.page_count)}</span>
                {pageNo < detail.page_count - 1 ? <a href={`?page=${pageNo + 1}`} className="btn-quiet px-3 py-1 text-[0.8125rem]">{tx("Next")}</a> : <span />}
              </nav>
            )}
          </div>
        </section>

        {/* ---- what the reviewer weighs, and the decision ---- */}
        <aside className="space-y-4">
          {error && <Notice tone="danger" title={tx(ERRORS[error] ?? ERRORS.refused)} />}

          <section className="panel">
            <div className="panel-head justify-start">
              <span aria-hidden className="tile-documents h-9 w-9 shadow-sm"><IconDoc className="h-4 w-4" /></span>
              <h2 className="panel-title">{tx("Provenance")}</h2>
            </div>
            <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-2 px-5 py-4 text-[0.8125rem]">
              <dt className="text-ink-500">{tx("Case")}</dt><dd className="font-mono text-ink-900">{detail.case_reference}</dd>
              <dt className="text-ink-500">{tx("Filed by")}</dt><dd className="text-ink-900">{detail.uploaded_by.join(", ") || "-"}</dd>
              <dt className="text-ink-500">{tx("Filed")}</dt><dd className="text-ink-900">{when(detail.uploaded_at, lang)} ({relative(detail.uploaded_at, lang)})</dd>
              <dt className="text-ink-500">SHA-256</dt><dd className="break-all font-mono text-[0.75rem] text-ink-700">{detail.sha256}</dd>
              <dt className="text-ink-500">{tx("SHA3-512")}</dt>
              <dd className="break-all font-mono text-[0.75rem] text-ink-700">{detail.sha3_512 ?? tx("not recorded (filed before it was)")}</dd>
              <dt className="text-ink-500">{tx("Integrity")}</dt><dd className="text-ink-900">{detail.integrity.detail}</dd>
              <dt className="text-ink-500">{tx("Signature")}</dt>
              <dd className="text-ink-900">{detail.signature ? tx("{0} (this deployment's key)", detail.signature) : tx("not yet signed")}</dd>
            </dl>
          </section>

          {detail.may_decide ? (
            <form method="post" action="/actions/review" className="panel border-t-4 border-t-violet-300/80">
              <div className="panel-head justify-start">
                <span aria-hidden className="tile-review h-9 w-9 shadow-sm"><IconChecklist className="h-4 w-4" /></span>
                <h2 className="panel-title">{tx("Your decision")}</h2>
              </div>
              <input type="hidden" name="version_id" value={versionId} />
              <fieldset className="space-y-2 px-5 pt-4">
                <legend className="mb-1 text-[0.8125rem] font-semibold text-ink-700">{tx("Checklist")}</legend>
                {Object.entries(detail.checklist).map(([key, label]) => (
                  <label key={key} className="flex items-start gap-2.5 rounded-xl bg-paper-100 px-3 py-2 text-[0.8125rem] text-ink-700 ring-1 ring-inset ring-paper-300/60 has-[:checked]:bg-violet-50 has-[:checked]:ring-violet-200">
                    <input type="checkbox" name={`check_${key}`} className="mt-0.5" />
                    {label}
                  </label>
                ))}
              </fieldset>
              <fieldset className="grid grid-cols-3 gap-2 px-5 pt-4">
                <legend className="mb-1 text-[0.8125rem] font-semibold text-ink-700">{tx("Decision")}</legend>
                {[
                  { v: "accepted", l: tx("Accept"), icon: <IconCheck className="h-3.5 w-3.5" />,
                    on: "hover:border-verified-300 has-[:checked]:border-verified-600 has-[:checked]:bg-verified-50 has-[:checked]:text-verified-700 has-[:checked]:ring-verified-600" },
                  { v: "doubtful", l: tx("Doubtful"), icon: <IconAlert className="h-3.5 w-3.5" />,
                    on: "hover:border-caution-300 has-[:checked]:border-caution-600 has-[:checked]:bg-caution-50 has-[:checked]:text-caution-700 has-[:checked]:ring-caution-600" },
                  { v: "rejected", l: tx("Reject"), icon: <IconX className="h-3.5 w-3.5" />,
                    on: "hover:border-danger-300 has-[:checked]:border-danger-600 has-[:checked]:bg-danger-50 has-[:checked]:text-danger-700 has-[:checked]:ring-danger-600" },
                ].map((d) => (
                  <label key={d.v} className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-paper-300 bg-white px-2 py-2.5 text-[0.8125rem] font-semibold text-ink-700 shadow-card transition has-[:checked]:ring-1 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent-400 ${d.on}`}>
                    <input type="radio" name="decision" value={d.v} required className="sr-only" />
                    {d.icon} {d.l}
                  </label>
                ))}
              </fieldset>
              <label className="block px-5 pt-4 text-[0.8125rem] font-semibold text-ink-700">
                {rich("Reason {0}", <span className="font-normal text-ink-500">{tx("(required for doubtful or rejected)")}</span>)}
                <textarea name="reason" rows={3} maxLength={2000} className="field mt-1 text-sm"
                          placeholder={tx("What you saw, and what would settle it")} />
              </label>
              <div className="px-5 pb-4 pt-3">
                <button type="submit" className="btn-primary w-full">{tx("Record decision")}</button>
                <p className="mt-2 text-[0.75rem] leading-relaxed text-ink-500">
                  {tx("Recorded under your name on the review history and the case’s audit chain. It cannot be edited; a later review can supersede it.")}
                </p>
              </div>
            </form>
          ) : (
            <Notice tone="signal" title={tx("You filed this document")}>
              {tx("Someone else must review it - nobody reviews what they uploaded.")}
            </Notice>
          )}

          <section className="panel">
            <div className="panel-head">
              <h2 className="panel-title flex items-center gap-3">
                <span aria-hidden className="tile-assurance h-9 w-9 shadow-sm"><IconClock className="h-4 w-4" /></span>
                {tx("History")}
              </h2>
              <span className="text-[0.8125rem] text-ink-500">{detail.history.length} {detail.history.length === 1 ? tx("decision") : tx("decisions")}</span>
            </div>
            {detail.history.length === 0 ? (
              <p className="px-5 py-4 text-[0.8125rem] text-ink-500">{tx("No one has reviewed this document yet.")}</p>
            ) : (
              <ol className="divide-y divide-paper-200">
                {detail.history.map((h, i) => (
                  <li key={i} className={`border-l-4 px-5 py-3 text-[0.8125rem] ${h.decision === "accepted" ? "border-l-verified-400" : h.decision === "rejected" ? "border-l-danger-400" : h.decision === "doubtful" ? "border-l-caution-400" : "border-l-paper-300"}`}>
                    <p className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-ink-900">{h.reviewer}</span>
                      <span className={STATE[h.decision]?.tone ?? "chip-draft"}>{tx(STATE[h.decision]?.label ?? h.decision)}</span>
                    </p>
                    <p className="mt-0.5 text-ink-500">{when(h.reviewed_at, lang)} · {h.route === "designation" ? tx("designated officer") : tx("reviewer post")}</p>
                    {h.reason && <p className="mt-1.5 rounded-lg bg-paper-100 px-3 py-2 leading-relaxed text-ink-700">{h.reason}</p>}
                  </li>
                ))}
              </ol>
            )}
          </section>

          <p className="flex items-start gap-2 px-1 text-[0.75rem] leading-relaxed text-ink-500">
            <IconLock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {tx("You see this page through review only. Each view is watermarked with your name and recorded.")}
          </p>
        </aside>
      </div>
    </Shell>
  );
}
