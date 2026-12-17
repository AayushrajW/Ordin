/**
 * The authenticity review dashboard (slice 12, B4).
 *
 * A separate screen from the case files on purpose: reviewing is a different job from
 * investigating, done by a colleague on the case or by a reviewer post that reaches no
 * case at all. Everything listed here came through policies/review.v1.yaml, applied
 * inside the API's query - nothing is filtered after the fact.
 */
import { redirect } from "next/navigation";

import Shell, { PageHeader } from "../components/Shell";
import { IconArrowRight, IconCheck, IconDoc, IconEye } from "../components/icons";
import { Notice, Stat, relative } from "../components/ui";
import { docClassLabel } from "../lib/docClass";
import { authStatus, currentSubject, get, type ReviewItem, type ReviewQueue } from "../lib/api";

export const dynamic = "force-dynamic";

const DECISION_TONE: Record<string, string> = {
  accepted: "chip-verified",
  doubtful: "chip-caution",
  rejected: "chip-danger",
  pending: "chip-draft",
};

const ERRORS: Record<string, string> = {
  refused: "That document is not open to you for review.",
  input: "That request looked wrong. Nothing was recorded.",
};

function Row({ item }: { item: ReviewItem }) {
  return (
    <li>
      <a href={`/review/${item.version_id}`} className="flex flex-wrap items-center gap-4 px-5 py-3.5 transition hover:bg-paper-100/60">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-paper-200 text-ink-500">
          <IconDoc className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.9rem] font-semibold text-ink-900">{item.title}</span>
          <span className="block text-[0.8125rem] text-ink-500">
            <span className="font-mono">{item.case_reference}</span> · {docClassLabel(item, "en")}
            {item.uploader ? ` · filed by ${item.uploader}` : ""}
          </span>
        </span>
        <span className="text-[0.8125rem] text-ink-500">waiting {relative(item.uploaded_at).replace(" ago", "")}</span>
        <span className="btn-quiet px-3 py-1 text-xs">
          Review <IconArrowRight className="h-3 w-3" />
        </span>
      </a>
    </li>
  );
}

export default async function ReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; reviewed?: string; error?: string }>;
}) {
  const { tab = "waiting", reviewed, error } = await searchParams;
  const subject = await currentSubject();
  if (!subject) {
    const status = await authStatus();
    redirect(status?.must_change_password ? "/account/password" : status?.authenticated ? "/awaiting-placement" : "/login");
  }
  const queue = await get<ReviewQueue>("/reviews/queue");
  const waitingCount = queue?.counts.pending ?? 0;
  const doubtfulCount = queue?.counts.doubtful ?? 0;

  const tabs = [
    { key: "waiting", label: "Waiting", count: queue?.counts.pending ?? 0 },
    { key: "doubtful", label: "Doubtful", count: queue?.counts.doubtful ?? 0 },
    { key: "mine", label: "My decisions", count: queue?.mine.length ?? 0 },
  ];

  return (
    <Shell subject={subject} returnTo="/review" active="review"
           voice={{ briefing: `Review. ${waitingCount} documents waiting, ${doubtfulCount} doubtful.` }}>
      <PageHeader
        eyebrow={subject.is_reviewer ? "Evidence examiner" : subject.title}
        title="Authenticity review"
        meta="A named person examines each document and records whether it is what it claims to be. Nobody reviews a document they filed."
      />

      <div className="mx-auto max-w-[88rem] space-y-6 px-6 py-6 lg:px-10">
        {error && <Notice tone="danger" title={ERRORS[error] ?? "That was refused."} />}
        {reviewed && (
          <Notice tone="verified" title={`Recorded: ${reviewed}`}>
            Your decision is on the document&rsquo;s review history and the case&rsquo;s audit chain.
          </Notice>
        )}

        {queue === null ? (
          <Notice tone="danger" title="The review queue could not be loaded">The API did not answer.</Notice>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
              <Stat label="Waiting for review" value={queue.counts.pending} tone={queue.counts.pending ? "caution" : "ink"}
                    hint="Not yet examined by anyone" />
              <Stat label="Doubtful" value={queue.counts.doubtful} tone={queue.counts.doubtful ? "caution" : "ink"}
                    hint="Examined; needs more before a decision" />
              <Stat label="Accepted" value={queue.counts.accepted} tone="verified" hint="Within your reach" />
              <Stat label="Rejected" value={queue.counts.rejected} hint="Within your reach" />
            </div>

            <section className="panel">
              <div className="panel-head">
                <div className="segmented" role="tablist" aria-label="Review lists">
                  {tabs.map((t) => (
                    <a key={t.key} href={`/review?tab=${t.key}`} role="tab" aria-selected={tab === t.key}
                       className={`rounded-md px-3 py-1 text-[0.8125rem] font-semibold transition ${tab === t.key ? "bg-white text-ink-900 shadow-card" : "text-ink-500 hover:text-ink-900"}`}>
                      {t.label} <span className="num ml-1 text-ink-400">{t.count}</span>
                    </a>
                  ))}
                </div>
                <span className="text-[0.8125rem] text-ink-500">Oldest first</span>
              </div>

              {tab === "mine" ? (
                queue.mine.length === 0 ? (
                  <p className="px-5 py-8 text-center text-sm text-ink-500">You have not reviewed anything yet.</p>
                ) : (
                  <ul className="divide-y divide-paper-200">
                    {queue.mine.map((m) => (
                      <li key={m.review_id}>
                        <a href={`/review/${m.version_id}`} className="flex items-center gap-4 px-5 py-3 hover:bg-paper-100/60">
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[0.9rem] font-semibold text-ink-900">{m.title}</span>
                            <span className="block font-mono text-[0.8125rem] text-ink-500">{m.case_reference}</span>
                          </span>
                          <span className={DECISION_TONE[m.decision] ?? "chip-draft"}>{m.decision}</span>
                          <span className="text-[0.8125rem] text-ink-500">{relative(m.reviewed_at)}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )
              ) : (() => {
                const list = tab === "doubtful" ? queue.doubtful : queue.items;
                return list.length === 0 ? (
                  <p className="flex items-center justify-center gap-2 px-5 py-8 text-sm text-verified-700">
                    <IconCheck className="h-4 w-4" />
                    {tab === "doubtful" ? "Nothing is marked doubtful." : "Nothing is waiting for you to review."}
                  </p>
                ) : (
                  <ul className="divide-y divide-paper-200">{list.map((item) => <Row key={item.version_id} item={item} />)}</ul>
                );
              })()}
            </section>

            <details className="surface-quiet px-5 py-4 text-[0.8125rem] text-ink-500">
              <summary className="cursor-pointer font-semibold text-ink-700">
                <IconEye className="mr-1 inline h-3.5 w-3.5" /> What a review is, and is not
              </summary>
              <p className="mt-2 leading-relaxed">
                A review records that a named person examined a document against a fixed checklist and what they
                concluded. It is attributed and on the audit chain; it is not a forensic finding and not a
                certification. Who may review is decided by a versioned policy file: an officer designated on the
                case, or a reviewer post in the case&rsquo;s own station. A reviewer post sees documents only here.
              </p>
            </details>
          </>
        )}
      </div>
    </Shell>
  );
}
