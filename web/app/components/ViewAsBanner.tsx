/**
 * Shown on every page while an administrator views Ordin as someone else (explore mode,
 * ADR 0043): who, that it is read-only, and how to stop.
 */
import type { Subject } from "../lib/api";
import { IconEye } from "./icons";
import { rich, tx } from "../lib/tr";

export default function ViewAsBanner({ subject }: { subject: Subject | null }) {
  const viewing = subject?.viewing_as;
  if (!viewing) return null;
  return (
    <div className="relative flex flex-wrap items-center justify-between gap-3 overflow-hidden border-b border-caution-200 bg-gradient-to-r from-caution-50 via-caution-50 to-accent-50 px-6 py-2.5 text-[0.8125rem] text-caution-900"
         role="status">
      <span className="flex min-w-0 items-center gap-3">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-caution-100 text-caution-700 ring-1 ring-caution-200">
          <IconEye className="h-4 w-4" />
        </span>
        <span>
          {rich("{0} ({1}). Read-only: nothing can be changed, and every page you open is recorded against you. Development only.", <strong>{rich("Viewing as {0}", viewing.display_name)}</strong>, viewing.title)}
        </span>
      </span>
      <form method="post" action="/actions/view-as">
        <input type="hidden" name="intent" value="stop" />
        <button type="submit" className="btn-quiet rounded-full py-1.5 text-[0.8125rem]">{tx("Stop viewing")}</button>
      </form>
    </div>
  );
}
