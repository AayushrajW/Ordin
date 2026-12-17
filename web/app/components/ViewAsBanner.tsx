/**
 * Shown on every page while an administrator views Ordin as someone else (explore mode,
 * ADR 0043): who, that it is read-only, and how to stop.
 */
import type { Subject } from "../lib/api";

export default function ViewAsBanner({ subject }: { subject: Subject | null }) {
  const viewing = subject?.viewing_as;
  if (!viewing) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-caution-300 bg-caution-50 px-6 py-2.5 text-[0.8125rem] text-caution-900"
         role="status">
      <span>
        <strong>Viewing as {viewing.display_name}</strong> ({viewing.title}). Read-only: nothing can be changed,
        and every page you open is recorded against you. Development only.
      </span>
      <form method="post" action="/actions/view-as">
        <input type="hidden" name="intent" value="stop" />
        <button type="submit" className="btn-quiet py-1.5 text-[0.8125rem]">Stop viewing</button>
      </form>
    </div>
  );
}
