/**
 * An unknown URL.
 *
 * **Worded so it cannot be read as an authorization answer.** Everywhere else in this
 * product, "not available to you" and "no such thing" are deliberately the same
 * response: a 403 on a case you may not open confirms the case exists, which is an
 * existence oracle over guessable ids (threat INS-04). A 404 page that said "this case
 * does not exist" would undo that from the other side — a reader could compare this
 * screen against the in-app refusal and learn which of the two had happened.
 *
 * So this page talks about the address, never about a record.
 */
import { IconArrowRight, IconSearch, Seal } from "./components/icons";
import { loadLanguage, rich, tx } from "./lib/tr";

export default async function NotFound() {
  await loadLanguage();
  return (
    <div className="relative grid min-h-screen place-items-center overflow-hidden bg-paper px-6 py-12">
      <div className="pointer-events-none absolute -left-32 -top-32 h-96 w-96 rounded-full bg-ink-100/80 blur-3xl" aria-hidden />
      <div className="pointer-events-none absolute -bottom-40 -right-24 h-96 w-96 rounded-full bg-accent-100/50 blur-3xl" aria-hidden />
      <div className="relative w-full max-w-lg">
        <div className="hero-ink rounded-t-3xl px-8 py-6">
          <div className="hero-grid pointer-events-none absolute inset-0" aria-hidden />
          <div className="relative flex items-center gap-3">
            <Seal className="h-9 w-9" />
            <span className="font-display text-xl font-semibold text-white">Ordin</span>
          </div>
        </div>
        <div className="rounded-b-3xl border border-t-0 border-paper-300/80 bg-white px-8 py-10 text-center shadow-lift">
          <span className="tile-search mx-auto h-12 w-12">
            <IconSearch className="h-6 w-6" />
          </span>
          <p className="eyebrow mt-5">{tx("Unknown address")}</p>
          <h1 className="page-title mt-2 text-[1.9rem]">
            {rich("There is {0} at this address", <span className="em">{tx("nothing")}</span>)}
          </h1>
          <p className="mt-4 text-[0.875rem] leading-relaxed text-ink-600">
            {tx("The link may be mistyped or out of date. This says nothing about whether any particular record exists — screens inside Ordin answer that, and they answer it the same way whether a record is missing or simply not yours.")}
          </p>
          <div className="mt-7">
            <a href="/" className="btn-primary">
              {tx("Back to case files")}
              <IconArrowRight className="h-4 w-4" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
