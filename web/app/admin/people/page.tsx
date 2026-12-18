/**
 * Officers and ranks, and - in explore mode - "view as" (ADR 0043).
 *
 * Each officer's rank is chosen from the ranks their post may carry
 * (policies/capabilities). "View as" shows the system exactly as one person sees it,
 * read-only, with everything recorded against the administrator; it exists only on a
 * development machine with ORDIN_ADMIN_EXPLORE on.
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import Shell, { PageHeader, initials } from "../../components/Shell";
import { IconEye, IconUsers } from "../../components/icons";
import { AreaTitle, Empty, Notice, Stat } from "../../components/ui";
import { currentSubject, get, type AdminAccount, type Officer } from "../../lib/api";
import { parseLanguage } from "../../lib/i18n";
import OrderReference from "../OrderReference";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  rank_not_for_post: "That rank is not one this post can carry. Nothing changed.",
  rank_below_required: "That officer works an IT Act case, which needs an Inspector or above (IT Act 2000, s.78). Take them off it first. Nothing changed.",
  order_reference_required: "Give the office order reference the rank is changed under (3 to 80 characters). Nothing changed.",
  out_of_scope: "That officer is outside your area. Nothing changed.",
  self_administration: "An administrator cannot change their own rank. Another administrator has to. Nothing changed.",
  refused: "Not changed.",
};

export default async function People({ searchParams }: { searchParams: Promise<{ error?: string; done?: string }> }) {
  const subject = await currentSubject();
  if (!subject) redirect("/login?next=/admin/people");
  const { error, done } = await searchParams;
  const lang = parseLanguage((await cookies()).get("ordin_lang")?.value);
  const officers = await get<Officer[]>("/admin/officers");
  if (officers === null) redirect("/");
  const accounts = subject.exploring ? ((await get<AdminAccount[]>("/admin/users")) ?? []) : [];
  const viewable = accounts.filter((a) => a.placed && a.is_active && !a.is_administrative);

  return (
    <Shell subject={subject} returnTo="/admin/people" active="admin">
      <PageHeader eyebrow="Administration" title={<AreaTitle tile="tile-cases" icon={<IconUsers className="h-6 w-6" />}>Officers and <span className="em">ranks</span></AreaTitle>}
        crumbs={[{ label: "Administration", href: "/admin" }, { label: "Officers and ranks" }]}
        meta="Each officer's rank is chosen from the ranks their post may carry. The rank rules - an IT Act case needs an Inspector - use it." />
      <div className="mx-auto max-w-[88rem] space-y-6 px-6 py-6 lg:px-10">
        {error && <Notice tone="danger" title={ERRORS[error] ?? ERRORS.refused} />}
        {done === "rank" && <Notice tone="verified" title="Rank changed." />}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Stat label="Officers" value={officers.length} tile="tile-cases" icon={<IconUsers className="h-4 w-4" />} />
          <Stat label="Rank recorded" value={officers.filter((o) => o.rank).length} tile="tile-audit" />
          <Stat label="Suspended" value={officers.filter((o) => !o.active).length} tile="tile-assurance" />
        </div>

        {subject.exploring && (
          <section className="hero-ink space-y-3 rounded-3xl px-6 py-6 shadow-glow">
            <div aria-hidden className="hero-grid pointer-events-none absolute inset-0" />
            <h2 className="relative flex items-center gap-3 font-display text-[1.3rem] font-semibold tracking-tight text-white">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-white/10 text-white ring-1 ring-white/15"><IconEye className="h-5 w-5" /></span>
              View as someone
            </h2>
            <p className="relative max-w-3xl text-[0.875rem] leading-relaxed text-ink-100">
              See Ordin exactly as this person does - their cases, menus and limits - to show what each role can do.
              Read-only: nothing can be changed while viewing, and every page opened is recorded against you, not them.
              Development only.
            </p>
            {viewable.length === 0 ? <Empty title="Nobody placed yet">Give someone a role first.</Empty> : (
              <form method="post" action="/actions/view-as" className="relative flex flex-wrap items-end gap-2">
                <input type="hidden" name="intent" value="start" />
                <select name="user_id" required defaultValue="" className="field w-auto min-w-[20rem]">
                  <option value="" disabled>Choose a person</option>
                  {viewable.map((a) => (
                    <option key={a.user_id} value={a.user_id}>
                      {a.display_name} - {a.post_title}{a.jurisdiction ? `, ${a.jurisdiction}` : ""} ({a.organization})
                    </option>
                  ))}
                </select>
                <button type="submit" className="btn-primary">View as</button>
              </form>
            )}
          </section>
        )}

        {officers.length === 0 ? <Empty title="No ranked officer" icon={<IconUsers className="h-5 w-5" />}>Officers appear here once they hold a police post.</Empty> : (
          <div className="panel overflow-x-auto">
            <table className="table-register">
              <thead>
                <tr><th>Officer</th><th>Post</th><th>Place</th>
                    <th>Rank</th></tr>
              </thead>
              <tbody>
                {officers.map((o) => (
                  <tr key={o.user_id} className={o.active ? "" : "text-ink-400"}>
                    <td className="font-semibold">
                      <span className="flex items-center gap-3">
                        <span className="tile-cases h-8 w-8 text-[0.7rem]">{initials(o.display_name)}</span>
                        <span>{o.display_name}{o.active ? "" : " (suspended)"}</span>
                      </span>
                    </td>
                    <td>{o.post}</td>
                    <td>{o.place}{o.parent ? ` - ${o.parent}` : ""}</td>
                    <td>
                      <form method="post" action="/actions/admin" className="flex items-center gap-2">
                        <input type="hidden" name="action" value="rank" />
                        <input type="hidden" name="user_id" value={o.user_id} />
                        <input type="hidden" name="back" value="/admin/people" />
                        <select name="rank" defaultValue={o.rank ?? ""} required className="field w-auto py-1.5">
                          {!o.rank && <option value="" disabled>Not recorded</option>}
                          {o.rank && !o.ranks.includes(o.rank) && (
                            <option value={o.rank} disabled>{o.rank_label ?? o.rank} (not one this post carries)</option>
                          )}
                          {o.ranks.map((r) => <option key={r} value={r}>{o.rank_labels[r]}</option>)}
                        </select>
                        <OrderReference lang={lang} compact />
                        <button type="submit" className="btn-quiet py-1.5">Save</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Shell>
  );
}
