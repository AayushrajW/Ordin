/**
 * The review workbench for one document (slice 12, B4).
 *
 * Left: the page, integrity-checked, watermarked with the reviewer and audited by the
 * API. Right: what a reviewer weighs - who filed it and when, both digests and their
 * current verdict, the signature, earlier decisions - and the decision itself.
 *
 * Plain form posts, so it works with scripting off like the rest of the app.
 */
import { redirect } from "next/navigation";

import Shell, { PageHeader } from "../../components/Shell";
import { IconAlert, IconCheck, IconChain, IconLock, IconX } from "../../components/icons";
import { Empty, Notice, relative, when } from "../../components/ui";
import { docClassLabel } from "../../lib/docClass";
import { authStatus, currentSubject, get, type ReviewDetail } from "../../lib/api";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  four_eyes: "You filed this document, so someone else must review it.",
  reason_required: "Say why - a doubtful or rejected review needs a reason of at least ten characters.",
  accepted_with_open_checks: "Accepting means every check holds. Tick them all, or mark it doubtful and say what is missing.",
  unknown_decision: "Choose accepted, doubtful or rejected.",
  session: "Your session has ended. Sign in again.",
  unreachable: "The API did not respond. Nothing was recorded.",
  refused: "That was refused. Nothing was recorded.",
};

const STATE: Record<string, { label: string; tone: string }> = {
  pending: { label: "Not yet reviewed", tone: "chip-draft" },
  accepted: { label: "Accepted", tone: "chip-verified" },
  doubtful: { label: "Doubtful", tone: "chip-caution" },
  rejected: { label: "Rejected", tone: "chip-danger" },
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
  const { versionId } = await params;
  const { page: rawPage, error } = await searchParams;
  const subject = await currentSubject();
  if (!subject) {
    const status = await authStatus();
    redirect(status?.must_change_password ? "/account/password" : status?.authenticated ? "/awaiting-placement" : "/login");
  }
  const detail = await get<ReviewDetail>(`/reviews/${versionId}`);

  if (!detail) {
    return (
      <Shell subject={subject} returnTo="/review" active="review">
        <PageHeader crumbs={[{ label: "Review", href: "/review" }, { label: "Unavailable" }]} title="Not available" />
        <div className="mx-auto max-w-[88rem] px-6 py-6 lg:px-10">
          <Empty title="There is no document here for you to review">
            It does not exist, or it is not open to you for review - deliberately indistinguishable.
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
        crumbs={[{ label: "Review", href: "/review" }, { label: detail.case_reference }, { label: detail.title }]}
        eyebrow={`${docClassLabel(detail, "en")} · version ${detail.version_no}`}
        title={detail.title}
        meta={
          <span className="flex flex-wrap items-center gap-2">
            <span className={state.tone}>{state.label}</span>
            <span className={INTEGRITY_TONE[detail.integrity.state] ?? "chip-draft"}>
              <IconChain className="h-3 w-3" /> {detail.integrity.state}
            </span>
            <span className="text-[0.8125rem] text-ink-500">
              via {detail.route === "designation" ? "your designation on the case" : "your reviewer post"}
            </span>
          </span>
        }
      />

      <div className="mx-auto grid max-w-[96rem] gap-6 px-6 py-6 lg:px-8 xl:grid-cols-[minmax(0,1fr)_26rem]">
        {/* ---- the page ---- */}
        <section className="min-w-0 overflow-hidden rounded-xl border border-paper-300 bg-paper-200 p-4 lg:p-6">
          <div className="mx-auto max-w-[52rem]">
            <div className="relative overflow-hidden rounded-sm border border-paper-300 bg-white shadow-card">
              {blocked ? (
                <div className="grid aspect-[595/842] place-items-center bg-danger-50 text-danger-700">
                  <p className="flex items-center gap-2 text-sm font-semibold">
                    <IconX className="h-5 w-5" /> Page withheld - {detail.integrity.detail}
                  </p>
                </div>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`/review-scan/${versionId}?page=${pageNo}`} alt={`Page ${pageNo + 1} of ${detail.title}`} className="block w-full" />
              )}
            </div>
            {detail.page_count > 1 && (
              <nav className="mt-3 flex items-center justify-between text-[0.8125rem] text-ink-600" aria-label="Pages">
                {pageNo > 0 ? <a href={`?page=${pageNo - 1}`} className="btn-quiet px-3 py-1 text-[0.8125rem]">Previous</a> : <span />}
                <span>Page {pageNo + 1} of {detail.page_count}</span>
                {pageNo < detail.page_count - 1 ? <a href={`?page=${pageNo + 1}`} className="btn-quiet px-3 py-1 text-[0.8125rem]">Next</a> : <span />}
              </nav>
            )}
          </div>
        </section>

        {/* ---- what the reviewer weighs, and the decision ---- */}
        <aside className="space-y-4">
          {error && <Notice tone="danger" title={ERRORS[error] ?? ERRORS.refused} />}

          <section className="panel">
            <div className="panel-head"><h2 className="panel-title">Provenance</h2></div>
            <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-2 px-5 py-4 text-[0.8125rem]">
              <dt className="text-ink-500">Case</dt><dd className="font-mono text-ink-900">{detail.case_reference}</dd>
              <dt className="text-ink-500">Filed by</dt><dd className="text-ink-900">{detail.uploaded_by.join(", ") || "-"}</dd>
              <dt className="text-ink-500">Filed</dt><dd className="text-ink-900">{when(detail.uploaded_at)} ({relative(detail.uploaded_at)})</dd>
              <dt className="text-ink-500">SHA-256</dt><dd className="break-all font-mono text-[0.75rem] text-ink-700">{detail.sha256}</dd>
              <dt className="text-ink-500">SHA3-512</dt>
              <dd className="break-all font-mono text-[0.75rem] text-ink-700">{detail.sha3_512 ?? "not recorded (filed before it was)"}</dd>
              <dt className="text-ink-500">Integrity</dt><dd className="text-ink-900">{detail.integrity.detail}</dd>
              <dt className="text-ink-500">Signature</dt>
              <dd className="text-ink-900">{detail.signature ? `${detail.signature} (this deployment's key)` : "not yet signed"}</dd>
            </dl>
          </section>

          {detail.may_decide ? (
            <form method="post" action="/actions/review" className="panel">
              <div className="panel-head"><h2 className="panel-title">Your decision</h2></div>
              <input type="hidden" name="version_id" value={versionId} />
              <fieldset className="space-y-2 px-5 pt-4">
                <legend className="mb-1 text-[0.8125rem] font-semibold text-ink-700">Checklist</legend>
                {Object.entries(detail.checklist).map(([key, label]) => (
                  <label key={key} className="flex items-start gap-2 text-[0.8125rem] text-ink-700">
                    <input type="checkbox" name={`check_${key}`} className="mt-0.5" />
                    {label}
                  </label>
                ))}
              </fieldset>
              <fieldset className="grid grid-cols-3 gap-2 px-5 pt-4">
                <legend className="mb-1 text-[0.8125rem] font-semibold text-ink-700">Decision</legend>
                {[
                  { v: "accepted", l: "Accept", icon: <IconCheck className="h-3.5 w-3.5" /> },
                  { v: "doubtful", l: "Doubtful", icon: <IconAlert className="h-3.5 w-3.5" /> },
                  { v: "rejected", l: "Reject", icon: <IconX className="h-3.5 w-3.5" /> },
                ].map((d) => (
                  <label key={d.v} className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-paper-300 px-2 py-2 text-[0.8125rem] font-semibold text-ink-700 hover:border-accent-300 has-[:checked]:border-accent-600 has-[:checked]:bg-accent-50 has-[:checked]:text-accent-800 has-[:checked]:ring-1 has-[:checked]:ring-accent-600">
                    <input type="radio" name="decision" value={d.v} required className="sr-only" />
                    {d.icon} {d.l}
                  </label>
                ))}
              </fieldset>
              <label className="block px-5 pt-4 text-[0.8125rem] font-semibold text-ink-700">
                Reason <span className="font-normal text-ink-500">(required for doubtful or rejected)</span>
                <textarea name="reason" rows={3} maxLength={2000} className="field mt-1 text-sm"
                          placeholder="What you saw, and what would settle it" />
              </label>
              <div className="px-5 pb-4 pt-3">
                <button type="submit" className="btn-primary w-full">Record decision</button>
                <p className="mt-2 text-[0.75rem] leading-relaxed text-ink-500">
                  Recorded under your name on the review history and the case&rsquo;s audit chain. It cannot be
                  edited; a later review can supersede it.
                </p>
              </div>
            </form>
          ) : (
            <Notice tone="signal" title="You filed this document">
              Someone else must review it - nobody reviews what they uploaded.
            </Notice>
          )}

          <section className="panel">
            <div className="panel-head">
              <h2 className="panel-title">History</h2>
              <span className="text-[0.8125rem] text-ink-500">{detail.history.length} {detail.history.length === 1 ? "decision" : "decisions"}</span>
            </div>
            {detail.history.length === 0 ? (
              <p className="px-5 py-4 text-[0.8125rem] text-ink-500">No one has reviewed this document yet.</p>
            ) : (
              <ol className="divide-y divide-paper-200">
                {detail.history.map((h, i) => (
                  <li key={i} className="px-5 py-3 text-[0.8125rem]">
                    <p className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-ink-900">{h.reviewer}</span>
                      <span className={STATE[h.decision]?.tone ?? "chip-draft"}>{STATE[h.decision]?.label ?? h.decision}</span>
                    </p>
                    <p className="mt-0.5 text-ink-500">{when(h.reviewed_at)} · {h.route === "designation" ? "designated officer" : "reviewer post"}</p>
                    {h.reason && <p className="mt-1.5 leading-relaxed text-ink-700">{h.reason}</p>}
                  </li>
                ))}
              </ol>
            )}
          </section>

          <p className="flex items-start gap-2 px-1 text-[0.75rem] leading-relaxed text-ink-500">
            <IconLock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            You see this page through review only. Each view is watermarked with your name and recorded.
          </p>
        </aside>
      </div>
    </Shell>
  );
}
