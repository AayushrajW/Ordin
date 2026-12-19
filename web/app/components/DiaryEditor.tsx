"use client";

/**
 * Writing in the case diary: a new entry, a change to a draft, or a correction.
 *
 * Posts to the same form route the page would without scripting, but reads where it
 * landed before leaving: a refusal, or a session that ended while somebody was typing,
 * must not cost them the entry.
 */
import { useEffect, useRef, useState } from "react";
import { FULL_AADHAAR } from "../lib/refusals";
import { msg, useTr } from "../lib/trClient";

const PROBLEMS: Record<string, string> = {
  input: msg("Check the date and the text: an entry is not dated ahead, and a correction says why in at least 10 characters."),
  session: msg("Your session has ended. Your text is still here: sign in again in another tab, then save."),
  unreachable: msg("The server did not answer. Your text is still here: try again."),
  viewingas: msg("You are viewing as someone else, which is read-only. Stop viewing (the banner at the top) to make changes."),
  postmaynot: msg("Your post does not write in the diary."),
  fullaadhaar: FULL_AADHAAR,
  refused: msg("That was refused. It may have been submitted, locked or corrected meanwhile: copy your text, then reload."),
  masked: msg("The time you opened this diary for has ended. Your text is still here: open the diary again with a reason in another tab, then save."),
  author: msg("Only the person who wrote a draft changes it. Copy your text, then reload the page."),
  submitfailed: msg("Your text is saved as a draft, but it was not submitted. Reload the page and submit it."),
  diarystate: msg("This entry is no longer a draft. Copy your text, then reload the page."),
};

export default function DiaryEditor({ intent, caseId, versionId, today, date, body = "", label, submitLabel }: {
  intent: "write" | "edit" | "correct";
  caseId: string;
  versionId?: string;
  /** The station's date, from the server: a browser's clock may disagree. */
  today: string;
  date?: string;
  body?: string;
  label: string;
  submitLabel: string;
}) {
  const { tx, rich, lang } = useTr();
  const form = useRef<HTMLFormElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const dirty = useRef(false);
  const here = `/cases/${caseId}/diary`;

  // Leaving with unsaved text asks first: another button on the page, a link, a reload.
  useEffect(() => {
    const ask = (event: BeforeUnloadEvent) => { if (dirty.current) event.preventDefault(); };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, []);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form.current || busy) return;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    setBusy(true);
    setProblem(null);
    try {
      const response = await fetch("/actions/diary", { method: "POST", body: new FormData(form.current, submitter), credentials: "same-origin" });
      const landed = new URL(response.url, window.location.href);
      const code = landed.searchParams.get("error") ?? (landed.pathname === here && response.ok ? null : "session");
      if (code) {
        setProblem(PROBLEMS[code] ?? PROBLEMS.refused);
        setBusy(false);
        return;
      }
      dirty.current = false;
      window.location.assign(landed.pathname + landed.search);
    } catch {
      setProblem(PROBLEMS.unreachable);
      setBusy(false);
    }
  }

  return (
    <form ref={form} method="post" action="/actions/diary" onSubmit={save} onChange={() => { dirty.current = true; }} className="space-y-3">
      <input type="hidden" name="intent" value={intent} />
      <input type="hidden" name="case_id" value={caseId} />
      {versionId && <input type="hidden" name="version_id" value={versionId} />}
      <label className="block text-[0.8125rem] font-semibold text-ink-700">
        {tx("Date of the entry")}
        <input type="date" name="entry_date" required max={today} defaultValue={date ?? today} className="field mt-1 w-44 text-sm" />
      </label>
      {intent === "correct" && (
        <label className="block text-[0.8125rem] font-semibold text-ink-700">
          {tx("Why it is corrected")}
          <input name="reason" required minLength={10} maxLength={500} className="field mt-1 text-sm" placeholder={tx("Kept with the correction, for good")} />
        </label>
      )}
      <label className="block text-[0.8125rem] font-semibold text-ink-700">
        {tx("Entry")}
        <textarea name="body" required maxLength={20000} rows={8} defaultValue={body} className="field mt-1 bg-paper-100/60 text-sm leading-relaxed focus:bg-white" />
      </label>
      {problem && <p role="alert" className="rounded-xl border-l-4 border-danger-400 bg-danger-50 px-3 py-2 text-xs text-danger-700">{tx(problem)}</p>}
      <div className="flex flex-wrap gap-2 border-t border-paper-200 pt-3">
        <button type="submit" disabled={busy} className="btn-quiet">{busy ? tx("Saving...") : label}</button>
        {/* Saves what is on the screen, then submits that - never an older draft. */}
        <button type="submit" name="then" value="submit" disabled={busy} className="btn-primary">{submitLabel}</button>
      </div>
    </form>
  );
}
