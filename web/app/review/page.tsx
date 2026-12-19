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
import { IconAlert, IconArrowRight, IconCheck, IconClock, IconDoc, IconEye, IconX } from "../components/icons";
import { Notice, relative } from "../components/ui";
import { docClassLabel } from "../lib/docClass";
import { authStatus, currentSubject, get, type ReviewItem, type ReviewQueue } from "../lib/api";
import { language, loadLanguage, msg, rich, tx } from "../lib/tr";

export const dynamic = "force-dynamic";

const DECISION_TONE: Record<string, string> = {
  accepted: "chip-verified",
  doubtful: "chip-caution",
  rejected: "chip-danger",
  pending: "chip-draft",
};

const ERRORS: Record<string, string> = {
  refused: msg("That document is not open to you for review."),
  input: msg("That request looked wrong. Nothing was recorded."),
};

/** A count with the colour of what it counts. Presentation only. */
function TileStat({ tile, icon, label, value, hint, tone = "text-ink-900" }: {
  tile: string; icon: React.ReactNode; label: string; value: number; hint: string; tone?: string;
}) {
  return (
    <div className="surface relative overflow-hidden px-5 py-4 transition hover:-translate-y-0.5 hover:shadow-lift">
      <div aria-hidden className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-violet-100/50 blur-2xl" />
      <div className="relative flex items-start justify-between gap-3">
        <p className="font-mono text-[0.68rem] font-medium uppercase tracking-[0.12em] text-ink-400">{label}</p>
        <span className={`${tile} h-9 w-9`}>{icon}</span>
      </div>
      <p className={`num relative mt-1 font-display text-[2.1rem] font-semibold leading-none tracking-tight sm:text-[2.4rem] ${tone}`}>{value}</p>
      <p className="relative mt-2 text-[0.75rem] leading-snug text-ink-500">{hint}</p>
    </div>
  );
}

function Row({ item }: { item: ReviewItem }) {
  return (
    <li>
      <a href={`/review/${item.version_id}`} className="group flex flex-wrap items-center gap-4 px-5 py-3.5 transition hover:bg-violet-50/40">
        <span className="tile-documents h-10 w-10 transition group-hover:shadow-card">
          <IconDoc className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.9rem] font-semibold text-ink-900 group-hover:text-violet-800">{item.title}</span>
          <span className="block text-[0.8125rem] text-ink-500">
            <span className="font-mono">{item.case_reference}</span> · {docClassLabel(item, "en")}
            {item.uploader ? ` ${tx("· filed by {0}", item.uploader)}` : ""}
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-paper-100 px-2.5 py-1 text-[0.78rem] text-ink-500 ring-1 ring-inset ring-paper-300/70">
          <IconClock className="h-3.5 w-3.5" />{" "}{rich("waiting {0}", relative(item.uploaded_at, language()).replace(" ago", ""))}
        </span>
        <span className="btn-quiet px-3 py-1 text-xs">
          {tx("Review")}{" "}<IconArrowRight className="h-3 w-3" />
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
  await loadLanguage();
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
    { key: "waiting", label: tx("Waiting"), count: queue?.counts.pending ?? 0 },
    { key: "doubtful", label: tx("Doubtful"), count: queue?.counts.doubtful ?? 0 },
    { key: "mine", label: tx("My decisions"), count: queue?.mine.length ?? 0 },
  ];

  return (
    <Shell subject={subject} returnTo="/review" active="review"
           voice={{ briefing: {
             en: `Review. ${waitingCount} documents waiting, ${doubtfulCount} doubtful.`,
             hi: `समीक्षा। ${waitingCount} दस्तावेज़ प्रतीक्षा में, ${doubtfulCount} संदिग्ध।`,
             mr: `पडताळणी. ${waitingCount} दस्तऐवज प्रतीक्षेत, ${doubtfulCount} संशयास्पद.`,
           } }}>
      <PageHeader
        eyebrow={subject.is_reviewer ? tx("Evidence examiner") : subject.title}
        title={
          <span className="flex items-center gap-3.5">
            <span aria-hidden className="tile-review h-12 w-12 rounded-2xl shadow-card ring-1 ring-violet-200/70"><IconEye className="h-6 w-6" /></span>
            <span>{rich("Authenticity {0}", <span className="em">{tx("review")}</span>)}</span>
          </span>
        }
        meta={tx("A named person examines each document and records whether it is what it claims to be. Nobody reviews a document they filed.")}
      />

      <div className="mx-auto max-w-[88rem] space-y-6 px-6 py-6 lg:px-10">
        {error && <Notice tone="danger" title={ERRORS[error] ?? tx("That was refused.")} />}
        {reviewed && (
          <Notice tone="verified" title={tx("Recorded: {0}", reviewed)}>
            {tx("Your decision is on the document’s review history and the case’s audit chain.")}
          </Notice>
        )}

        {queue === null ? (
          <Notice tone="danger" title={tx("The review queue could not be loaded")}>{tx("The API did not answer.")}</Notice>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
              <TileStat tile="tile-review" icon={<IconClock className="h-4 w-4" />} label={tx("Waiting for review")} value={queue.counts.pending}
                        tone={queue.counts.pending ? "text-caution-600" : "text-ink-900"} hint={tx("Not yet examined by anyone")} />
              <TileStat tile="tile-malkhana" icon={<IconAlert className="h-4 w-4" />} label={tx("Doubtful")} value={queue.counts.doubtful}
                        tone={queue.counts.doubtful ? "text-caution-600" : "text-ink-900"} hint={tx("Examined; needs more before a decision")} />
              <TileStat tile="tile-audit" icon={<IconCheck className="h-4 w-4" />} label={tx("Accepted")} value={queue.counts.accepted}
                        tone="text-verified-600" hint={tx("Within your reach")} />
              <TileStat tile="tile-alerts" icon={<IconX className="h-4 w-4" />} label={tx("Rejected")} value={queue.counts.rejected} hint={tx("Within your reach")} />
            </div>

            <section className="panel border-t-4 border-t-violet-300/80">
              <div className="panel-head">
                <div className="segmented" role="tablist" aria-label={tx("Review lists")}>
                  {tabs.map((t) => (
                    <a key={t.key} href={`/review?tab=${t.key}`} role="tab" aria-selected={tab === t.key}
                       className={`rounded-md px-3 py-1 text-[0.8125rem] font-semibold transition ${tab === t.key ? "bg-white text-ink-900 shadow-card" : "text-ink-500 hover:text-ink-900"}`}>
                      {t.label} <span className="num ml-1 text-ink-400">{t.count}</span>
                    </a>
                  ))}
                </div>
                <span className="text-[0.8125rem] text-ink-500">{tx("Oldest first")}</span>
              </div>

              {tab === "mine" ? (
                queue.mine.length === 0 ? (
                  <p className="px-5 py-8 text-center text-sm text-ink-500">{tx("You have not reviewed anything yet.")}</p>
                ) : (
                  <ul className="divide-y divide-paper-200">
                    {queue.mine.map((m) => (
                      <li key={m.review_id}>
                        <a href={`/review/${m.version_id}`} className="flex items-center gap-4 px-5 py-3 transition hover:bg-violet-50/40">
                          <span aria-hidden className="tile-review h-9 w-9"><IconEye className="h-4 w-4" /></span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[0.9rem] font-semibold text-ink-900">{m.title}</span>
                            <span className="block font-mono text-[0.8125rem] text-ink-500">{m.case_reference}</span>
                          </span>
                          <span className={DECISION_TONE[m.decision] ?? "chip-draft"}>{m.decision}</span>
                          <span className="text-[0.8125rem] text-ink-500">{relative(m.reviewed_at, language())}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )
              ) : (() => {
                const list = tab === "doubtful" ? queue.doubtful : queue.items;
                return list.length === 0 ? (
                  <p className="flex flex-col items-center justify-center gap-3 px-5 py-10 text-sm text-verified-700">
                    <span aria-hidden className="tile-audit h-12 w-12 rounded-2xl"><IconCheck className="h-6 w-6" /></span>
                    {tab === "doubtful" ? tx("Nothing is marked doubtful.") : tx("Nothing is waiting for you to review.")}
                  </p>
                ) : (
                  <ul className="divide-y divide-paper-200">{list.map((item) => <Row key={item.version_id} item={item} />)}</ul>
                );
              })()}
            </section>

            <details className="rounded-2xl border border-paper-300/80 border-l-4 border-l-violet-300 bg-paper-100 px-5 py-4 text-[0.8125rem] text-ink-500">
              <summary className="flex cursor-pointer items-center gap-2.5 font-semibold text-ink-700">
                <span aria-hidden className="tile-review h-7 w-7"><IconEye className="h-3.5 w-3.5" /></span>{" "}{tx("What a review is, and is not")}
              </summary>
              <p className="mt-2 leading-relaxed">
                {tx("A review records that a named person examined a document against a fixed checklist and what they concluded. It is attributed and on the audit chain; it is not a forensic finding and not a certification. Who may review is decided by a versioned policy file: an officer designated on the case, or a reviewer post in the case’s own station. A reviewer post sees documents only here.")}
              </p>
            </details>
          </>
        )}
      </div>
    </Shell>
  );
}
