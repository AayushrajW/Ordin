/**
 * The court's bundles (slice 14 P7). Exactly the versions sent to this court post,
 * frozen, read-only. A protected or over-level document is listed by its class and never
 * shown. `?open=<bundle>:<version>` shows that version's pages.
 */
import { redirect } from "next/navigation";

import Shell, { PageHeader } from "../components/Shell";
import { Empty, Notice } from "../components/ui";
import { when } from "../components/ui";
import { currentSubject, get, type CourtBundle } from "../lib/api";
import { docClassLabel } from "../lib/docClass";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function CourtPage({ searchParams }: { searchParams: Promise<{ open?: string }> }) {
  const subject = await currentSubject();
  if (!subject) redirect("/login?next=/court");
  const { open } = await searchParams;
  const bundles = await get<CourtBundle[]>("/court");

  if (!bundles) {
    return (
      <Shell subject={subject} returnTo="/court" active="court">
        <PageHeader title="Court" crumbs={[{ label: "Court" }]} />
        <div className="mx-auto max-w-[88rem] px-6 py-6 lg:px-10">
          <Empty title="Not for this post">This page is for a court&apos;s officer.</Empty>
        </div>
      </Shell>
    );
  }

  const [openBundle, openVersion] = (open ?? "").split(":");
  const viewing = UUID.test(openBundle ?? "") && UUID.test(openVersion ?? "")
    ? bundles.find((b) => b.bundle_id === openBundle)?.documents.find((d) => d.version_id === openVersion && !d.masked)
    : undefined;
  const pages = viewing
    ? (await get<{ page_count: number }>(`/court/bundles/${openBundle}/versions/${openVersion}/pages`))?.page_count ?? 0
    : 0;

  return (
    <Shell subject={subject} returnTo="/court" active="court">
      <PageHeader eyebrow="Received from the police and prosecution" title="Case bundles" crumbs={[{ label: "Court" }]}
        meta="Each bundle is fixed when it is sent: what you see is what was sent, and nothing else of the case." />
      <div className="mx-auto max-w-[88rem] space-y-5 px-6 py-6 lg:px-10">
        {subject.exploring && (
          <Notice tone="caution" title="Exploring: you see every court's bundles">
            This page normally shows one post's slice. Development only; a deployment refuses explore mode.
          </Notice>
        )}
        {bundles.length === 0 && <Empty title="No bundle yet">A bundle sent to this court appears here.</Empty>}
        {bundles.map((b) => (
          <section key={b.bundle_id} className="panel">
            <div className="panel-head block">
              <p className="mono font-semibold text-ink-900">{b.case_reference}</p>
              <p className="mt-0.5 text-[0.8125rem] text-ink-500">
                Sent by {b.sent_by}{b.sender_post ? `, ${b.sender_post}` : ""} · {when(b.sent_at)}
              </p>
              {b.note && <p className="mt-1 text-[0.8125rem] text-ink-700">{b.note}</p>}
            </div>
            <ul className="divide-y divide-paper-200">
              {b.documents.map((d) => (
                <li key={d.version_id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-[0.875rem]">
                  <span className="min-w-0">
                    <span className="font-semibold text-ink-900">{d.title}</span>
                    <span className="text-ink-500"> · {docClassLabel({ doc_class: d.doc_class })}{d.redacted ? " · redacted copy" : ""}</span>
                  </span>
                  {d.masked ? (
                    <span className="chip-draft">Withheld: protected identity or above this post&apos;s level</span>
                  ) : (
                    <a href={`/court?open=${b.bundle_id}:${d.version_id}#viewer`} className="btn-quiet py-1.5">Read</a>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
        {viewing && (
          <section id="viewer" className="scroll-mt-6 space-y-3 rounded-xl border border-paper-300 bg-paper-200 px-5 py-4">
            <p className="section-title">{viewing.title}</p>
            {Array.from({ length: Math.min(pages, 50) }, (_, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={i} src={`/court-scan/${openBundle}/${openVersion}?page=${i}`} alt={`Page ${i + 1}`}
                   className="w-full max-w-3xl rounded-md border border-paper-300 bg-white shadow-card" loading="lazy" />
            ))}
            {pages > 50 && <p className="text-[0.8125rem] text-ink-500">The first 50 of {pages} pages are shown.</p>}
          </section>
        )}
      </div>
    </Shell>
  );
}
