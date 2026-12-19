import { tx } from "./lib/tr";
/**
 * Shown while a server component is still fetching.
 *
 * Every page here is a server component that awaits the API before it can render
 * anything, so without this the browser holds the *previous* screen — or a blank one on
 * first load — for the whole round trip, with nothing to say work is happening. On a
 * case page that is several sequential calls.
 *
 * A skeleton rather than a spinner, and deliberately so: it occupies the shape the real
 * content will take, so the page does not jump when it arrives. It carries no numbers
 * and no labels — a placeholder that showed "0 documents" would be a claim, and this
 * product has just spent a whole pass removing UI that asserted things it did not know.
 *
 * `aria-busy` with a live region, so a screen reader is told the page is loading rather
 * than being read an empty document.
 *
 * **Scripting off.** The finished page arrives after this, in a hidden block that a script
 * puts in place; without one this skeleton stayed for good and no form could be reached.
 * The `noscript` rule shows that block (React names them `S:`) and drops the skeleton.
 */
function Bar({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-full bg-paper-200 ${className}`} />;
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="space-y-3 rounded-2xl border border-paper-300/80 bg-white px-6 py-6 shadow-card">{children}</div>;
}

export default function Loading() {
  return (
    <div className="loading-skeleton min-h-screen bg-paper" aria-busy="true">
      <noscript>
        <style>{'.loading-skeleton{display:none!important}div[hidden][id^="S:"]{display:block!important}'}</style>
      </noscript>
      <span role="status" className="sr-only">
        {tx("Loading")}
      </span>

      <div className="hero-ink h-14">
        <div className="hero-grid pointer-events-none absolute inset-0" aria-hidden />
      </div>

      <div className="border-b border-paper-300/70 px-6 py-8 lg:px-10">
        <div className="mx-auto flex max-w-[88rem] items-center gap-4">
          <div className="h-12 w-12 shrink-0 animate-pulse rounded-xl bg-ink-100" />
          <div className="flex-1 space-y-3">
            <Bar className="h-2.5 w-24 bg-accent-100" />
            <Bar className="h-7 w-72" />
            <Bar className="h-3 w-48" />
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-[88rem] px-6 py-8 lg:px-10">
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="space-y-5">
            <Card>
              <Bar className="h-4 w-40" />
              <Bar className="h-3 w-full" />
              <Bar className="h-3 w-5/6" />
              <Bar className="h-3 w-4/6" />
            </Card>
            <Card>
              <Bar className="h-4 w-32" />
              <Bar className="h-3 w-full" />
              <Bar className="h-3 w-3/4" />
            </Card>
          </div>
          <div className="space-y-5">
            <Card>
              <Bar className="h-3 w-28" />
              <Bar className="h-3 w-full" />
              <Bar className="h-3 w-2/3" />
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
