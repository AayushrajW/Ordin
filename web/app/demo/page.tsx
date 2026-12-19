/**
 * The demonstration guide (ADR 0055): the story to show somebody, step by step, each with the
 * role that does it, and every role to step into. For an administrator in explore mode; the
 * roles come from the API, which answers 404 to anybody else.
 */
import { notFound, redirect } from "next/navigation";

import { StepInto } from "../components/RoleSwitch";
import Shell, { PageHeader } from "../components/Shell";
import { IconArrowRight, IconUsers } from "../components/icons";
import { Notice } from "../components/ui";
import { currentSubject, get, type DemoRoles } from "../lib/api";
import { roleAbout, roleTitle } from "../lib/labels";
import { language, loadLanguage, msg, rich, tx } from "../lib/tr";

export const dynamic = "force-dynamic";

const STORY: { kind: string; place?: string; title: string; text: string }[] = [
  { kind: "io", title: msg("The officer works the case"), text: msg("Open DEMO/2026/0001. The top shows what needs doing, what the papers say and why it is 50 or 75 percent ready. Confirm a value, or use Ask about this case.") },
  { kind: "malkhana", title: msg("The evidence is kept"), text: msg("Receive the blue shirt: give it a number, a room and a shelf, then print its label. The keeper sees no case papers.") },
  { kind: "fsl", title: msg("The laboratory sees only its item"), text: msg("The crowbar of DEMO/2026/0002 came here and went back with a report. Nothing else of the case is visible.") },
  { kind: "reviewer", title: msg("A second person checks the papers"), text: msg("Accept or question a document. Nobody can review what they filed themselves.") },
  { kind: "sho", place: "Demo Station A", title: msg("The station head decides"), text: msg("Assign officers, lock the case diary, move a case to the next stage. DEMO/2026/0007 is sealed and opens only for this role.") },
  { kind: "prosecutor", title: msg("The prosecutor is given the case"), text: msg("DEMO/2026/0004 appeared here by itself when the chargesheet was filed, with an end date.") },
  { kind: "court", title: msg("The court reads its bundle"), text: msg("Only the papers sent to it, exactly as they were on that day.") },
  { kind: "sho", place: "Demo Station B", title: msg("Another station is asked to take a case"), text: msg("Accept or decline DEMO/2026/0006 in Alerts. Until then this station sees none of it.") },
  { kind: "auditor", title: msg("Everything left a trace"), text: msg("Who opened what, when, and which rule allowed it. No case papers.") },
];

export default async function DemoPage() {
  await loadLanguage();
  const subject = await currentSubject();
  if (!subject) redirect("/login?next=/demo");
  const demo = await get<DemoRoles>("/demo/roles");
  if (!demo) notFound();
  const role = (kind: string, place?: string) => demo.roles.find((r) => r.kind === kind && (!place || r.place === place));

  return (
    <Shell subject={subject} returnTo="/demo" active="admin">
      <PageHeader
        crumbs={[{ label: tx("Demonstration") }]}
        eyebrow={tx("Demonstration")}
        title={<>{rich("Show how {0} works", <span className="em">Ordin</span>)}</>}
        meta={tx("Seven invented cases and an invented person on every post. Step into a role, do its work, and step back. Real cases and officers are never part of it.")}
      />
      <div className="mx-auto max-w-[88rem] space-y-10 px-6 py-6 lg:px-10">
        {demo.roles.length === 0 ? (
          <Notice tone="signal" title={tx("The demonstration is not set up yet")}>{rich("Run {0} once while Ordin is running.", <code className="kbd">{tx("python tasks.py showcase")}</code>)}</Notice>
        ) : (
          <>
            <section>
              <h2 className="section-title">{tx("A story to tell, in order")}</h2>
              <ol className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {STORY.map((s, i) => {
                  const r = role(s.kind, s.place);
                  return r && (
                    <li key={s.title} className="surface flex flex-col gap-3 p-5">
                      <p className="flex items-center gap-3">
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-ink-900 font-display text-[0.95rem] font-semibold text-white">{i + 1}</span>
                        <span className="font-semibold text-ink-900">{tx(s.title)}</span>
                      </p>
                      <p className="flex-1 text-[0.875rem] leading-relaxed text-ink-600">{tx(s.text)}</p>
                      <StepInto userId={r.user_id} kind={r.kind} className="btn-primary flex w-full items-center justify-between gap-2 text-left text-[0.85rem]">
                        <span>{roleTitle(r.kind, language(), r.title)}</span><IconArrowRight className="h-4 w-4 shrink-0" />
                      </StepInto>
                    </li>
                  );
                })}
              </ol>
            </section>
            <section>
              <h2 className="section-title">{tx("Every role")}</h2>
              <ul className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {demo.roles.map((r) => (
                  <li key={r.user_id}>
                    <StepInto userId={r.user_id} kind={r.kind} className="surface flex h-full w-full items-start gap-4 p-4 text-left transition hover:-translate-y-px hover:shadow-lift">
                      <span className="tile-cases h-10 w-10 shrink-0"><IconUsers className="h-5 w-5" /></span>
                      <span className="min-w-0">
                        <span className="block font-semibold text-ink-900">{roleTitle(r.kind, language(), r.title)}</span>
                        <span className="block text-[0.75rem] text-ink-500">{r.display_name} · {r.place}</span>
                        <span className="mt-1.5 block text-[0.8125rem] leading-relaxed text-ink-600">{roleAbout(r.kind, language(), "")}</span>
                      </span>
                    </StepInto>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>
    </Shell>
  );
}
