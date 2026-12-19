"use client";

import { useTr } from "./lib/trClient";

/**
 * The boundary every route was missing.
 *
 * Without an `error.tsx`, an exception thrown while rendering a server component falls
 * through to Next's own handler: a stack trace in development, and in production a
 * generic page this project never wrote, reviewed, or checked for what it says.
 *
 * **The message is deliberately not rendered.** `error.message` on a server-side failure
 * is whatever threw — a SQLAlchemy exception carrying a statement and its bound
 * parameters, an httpx error naming the internal API origin, a driver message quoting a
 * row. Invariant 12 forbids putting document content or identifiers in front of a
 * reader, and a case reference is exactly the sort of thing that reaches a browser this
 * way. Next already logs the real error server-side; the `digest` is the handle that
 * ties this screen to that log line without carrying anything with it.
 *
 * A boundary that hides the cause from the operator would be its own failure, so the
 * digest is shown. It is a hash, not a message.
 */
export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { tx } = useTr();
  return (
    <div className="relative grid min-h-screen place-items-center overflow-hidden bg-paper px-6 py-12">
      <div className="pointer-events-none absolute -left-32 -top-32 h-96 w-96 rounded-full bg-ink-100/80 blur-3xl" aria-hidden />
      <div className="pointer-events-none absolute -bottom-40 -right-24 h-96 w-96 rounded-full bg-danger-100/40 blur-3xl" aria-hidden />
      <div className="relative w-full max-w-lg rounded-3xl border border-paper-300/80 bg-white px-8 py-10 text-center shadow-lift">
        <div aria-hidden className="tile-alerts mx-auto mb-5 h-12 w-12">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-6 w-6">
            <path d="M12 9v4M12 17h.01" strokeLinecap="round" />
            <circle cx="12" cy="12" r="9" />
          </svg>
        </div>
        <p className="eyebrow">{tx("Page error")}</p>
        <h1 className="page-title mt-2 text-[1.9rem]">{tx("This screen could not be built")}</h1>
        <p className="mt-4 text-[0.875rem] leading-relaxed text-ink-600">
          {tx("Something failed while assembling the page. Nothing was written, and no record was changed. The cause is in the server log; the reference below identifies it.")}
        </p>
        {error.digest && (
          <p className="mono mt-5 rounded-xl border-l-4 border-ink-700 bg-paper-200/70 px-3 py-2 text-left text-[0.75rem] text-ink-500">
            {tx("reference {0}", error.digest)}
          </p>
        )}
        <div className="mt-7 flex items-center justify-center gap-3">
          <button type="button" onClick={reset} className="btn-primary">
            {tx("Try again")}
          </button>
          <a href="/" className="btn-quiet">
            {tx("Back to case files")}
          </a>
        </div>
      </div>
    </div>
  );
}
