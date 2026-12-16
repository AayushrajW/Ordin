/**
 * Officers and ranks, and - in explore mode - "view as" (ADR 0043).
 *
 * Each officer's rank is chosen from the ranks their post may carry
 * (policies/capabilities). "View as" shows the system exactly as one person sees it,
 * read-only, with everything recorded against the administrator; it exists only on a
 * development machine with ORDIN_ADMIN_EXPLORE on.
 */
import { redirect } from "next/navigation";

import Shell, { PageHeader } from "../../components/Shell";
import { Empty, Notice } from "../../components/ui";
import { currentSubject, get, type AdminAccount, type Officer } from "../../lib/api";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  rank_not_for_post: "That rank is not one this post can carry. Nothing changed.",
  rank_below_required: "That officer works an IT Act case, which needs an Inspector or above (IT Act 2000, s.78). Take them off it first. Nothing changed.",
  refused: "Not changed.",
};

export default async function People({ searchParams }: { searchParams: Promise<{ error?: string; done?: string }> }) {
  const subject = await currentSubject();
  if (!subject) redirect("/login?next=/admin/people");
  const { error, done } = await searchParams;
  const officers = await get<Officer[]>("/admin/officers");
  if (officers === null) redirect("/");
  const accounts = subject.exploring ? ((await get<AdminAccount[]>("/admin/users")) ?? []) : [];
  const viewable = accounts.filter((a) => a.placed && a.is_active && !a.is_administrative);

  return (
    <Shell subject={subject} returnTo="/admin/people" active="admin">
      <PageHeader eyebrow="Administration" title="Officers and ranks"
        crumbs={[{ label: "Administration", href: "/admin" }, { label: "Officers and ranks" }]}
        meta="Each officer's rank is chosen from the ranks their post may carry. The rank rules - an IT Act case needs an Inspector - use it." />
      <div className="mx-auto max-w-[88rem] space-y-6 px-6 py-6 lg:px-10">
        {error && <Notice tone="danger" title={ERRORS[error] ?? ERRORS.refused} />}
        {done === "rank" && <Notice tone="verified" title="Rank changed." />}

        {subject.exploring && (
          <section className="surface space-y-3 px-5 py-4">
            <h2 className="text-sm font-semibold text-ink-900">View as someone</h2>
            <p className="text-xs text-ink-600">
              See Ordin exactly as this person does - their cases, menus and limits - to show what each role can do.
              Read-only: nothing can be changed while viewing, and every page opened is recorded against you, not them.
              Development only.
            </p>
            {viewable.length === 0 ? <Empty title="Nobody placed yet">Give someone a role first.</Empty> : (
              <form method="post" action="/actions/view-as" className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="intent" value="start" />
                <select name="user_id" required defaultValue="" className="field min-w-[20rem] text-xs">
                  <option value="" disabled>Choose a person</option>
                  {viewable.map((a) => (
                    <option key={a.user_id} value={a.user_id}>
                      {a.display_name} - {a.post_title}{a.jurisdiction ? `, ${a.jurisdiction}` : ""} ({a.organization})
                    </option>
                  ))}
                </select>
                <button type="submit" className="btn-primary text-xs">View as</button>
              </form>
            )}
          </section>
        )}

        {officers.length === 0 ? <Empty title="No ranked officer">Officers appear here once they hold a police post.</Empty> : (
          <div className="surface overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-paper-200 text-ink-500">
                <tr><th className="px-4 py-2">Officer</th><th className="px-4 py-2">Post</th><th className="px-4 py-2">Place</th>
                    <th className="px-4 py-2">Rank</th></tr>
              </thead>
              <tbody className="divide-y divide-paper-200">
                {officers.map((o) => (
                  <tr key={o.user_id} className={o.active ? "" : "text-ink-400"}>
                    <td className="px-4 py-2 font-semibold">{o.display_name}{o.active ? "" : " (suspended)"}</td>
                    <td className="px-4 py-2">{o.post}</td>
                    <td className="px-4 py-2">{o.place}{o.parent ? ` - ${o.parent}` : ""}</td>
                    <td className="px-4 py-2">
                      <form method="post" action="/actions/admin" className="flex items-center gap-2">
                        <input type="hidden" name="action" value="rank" />
                        <input type="hidden" name="user_id" value={o.user_id} />
                        <input type="hidden" name="back" value="/admin/people" />
                        <select name="rank" defaultValue={o.rank ?? ""} required className="field text-xs">
                          {!o.rank && <option value="" disabled>Not recorded</option>}
                          {o.rank && !o.ranks.includes(o.rank) && (
                            <option value={o.rank} disabled>{o.rank_label ?? o.rank} (not one this post carries)</option>
                          )}
                          {o.ranks.map((r) => <option key={r} value={r}>{o.rank_labels[r]}</option>)}
                        </select>
                        <button type="submit" className="btn-quiet text-xs">Save</button>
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
