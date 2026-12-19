/**
 * Stepping into a demonstration role (ADR 0055): in the header for an administrator in
 * explore mode, and while they are in one. The API decides who may; for anybody else it
 * answers 404 and nothing is drawn.
 */
import type { DemoRoles } from "../lib/api";
import { roleTitle } from "../lib/labels";
import { language, rich, tx } from "../lib/tr";
import { IconCheck, IconChevron, IconUsers } from "./icons";

/** Where each kind of post does its work. Everyone else starts at their cases. */
const HOME: Record<string, string> = { malkhana: "/malkhana", fsl: "/lab", court: "/court", auditor: "/audit", reviewer: "/review" };
export const roleHome = (kind: string) => HOME[kind] ?? "/";

export function StepInto({ userId, kind, className, children }: { userId: string; kind: string; className: string; children: React.ReactNode }) {
  return (
    <form method="post" action="/actions/view-as">
      <input type="hidden" name="intent" value="start" />
      <input type="hidden" name="user_id" value={userId} />
      <input type="hidden" name="next" value={roleHome(kind)} />
      <button type="submit" className={className}>{children}</button>
    </form>
  );
}

export default function RoleSwitch({ demo }: { demo: DemoRoles }) {
  const now = demo.roles.find((r) => r.user_id === demo.acting_as);
  return (
    <details className="group relative">
      <summary className="flex cursor-pointer items-center gap-2 rounded-xl border border-accent-300/50 bg-accent-500/15 px-3 py-1.5 text-[0.82rem] font-semibold text-white transition hover:bg-accent-500/30">
        <IconUsers className="h-4 w-4" />
        <span className="hidden max-w-[12rem] truncate sm:inline">{now ? roleTitle(now.kind, language(), now.title) : tx("Show a role")}</span>
        <IconChevron className="h-3.5 w-3.5 rotate-90 transition group-open:-rotate-90" />
      </summary>
      <div className="fixed inset-x-4 top-16 z-50 max-h-[75vh] sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-[19rem] overflow-y-auto rounded-2xl border border-paper-300 bg-white p-2 text-ink-900 shadow-lift">
        <p className="px-3 pb-1 pt-2 text-[0.75rem] text-ink-500">{tx("See and use Ordin as each demonstration role. What you do is recorded against you.")}</p>
        {demo.acting_as && (
          <form method="post" action="/actions/view-as">
            <input type="hidden" name="intent" value="stop" />
            <input type="hidden" name="next" value="/demo" />
            <button type="submit" className="mb-1 w-full rounded-xl bg-ink-900 px-3 py-2 text-left text-[0.85rem] font-semibold text-white hover:bg-ink-800">{tx("Back to administrator")}</button>
          </form>
        )}
        {demo.roles.map((r) => (
          <StepInto key={r.user_id} userId={r.user_id} kind={r.kind}
                    className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left transition hover:bg-paper-200 ${r.user_id === demo.acting_as ? "bg-accent-50" : ""}`}>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[0.85rem] font-semibold">{roleTitle(r.kind, language(), r.title)}</span>
              <span className="block truncate text-[0.75rem] text-ink-500">{r.display_name} · {r.place}</span>
            </span>
            {r.user_id === demo.acting_as && <IconCheck className="h-4 w-4 shrink-0 text-accent-600" />}
          </StepInto>
        ))}
        {demo.roles.length === 0 && <p className="px-3 py-2 text-[0.8125rem] text-ink-600">{rich("No demonstration roles yet. Run {0} once.", <code className="kbd">{tx("python tasks.py showcase")}</code>)}</p>}
        <a href="/demo" className="nav-item mt-1 border-t border-paper-200 text-[0.85rem]">{tx("Demonstration guide")}</a>
      </div>
    </details>
  );
}
