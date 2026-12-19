/**
 * The public landing page's floating pill navigation. Plain anchors and links: no
 * script, so it works with scripting off like the rest of the app.
 */
import Link from "next/link";

import { Seal } from "../icons";
import { msg, tx } from "../../lib/tr";

const SECTIONS = [
  { href: "#how", label: msg("How a case moves") },
  { href: "#capabilities", label: msg("Capabilities") },
  { href: "#roles", label: msg("Every post") },
  { href: "#honesty", label: msg("What it is") },
];

export default function LandingNav() {
  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-40 px-3 sm:top-4 sm:px-6">
      <nav
        aria-label={tx("Landing page")}
        className="pointer-events-auto mx-auto flex max-w-6xl items-center justify-between gap-3 rounded-full border border-white/10 bg-ink-950/85 py-2 pl-2.5 pr-2 text-white shadow-glow backdrop-blur-md"
      >
        <Link href="/welcome" className="flex items-center gap-2 rounded-full pr-2">
          <Seal className="h-8 w-8" />
          <span className="font-display text-[1.15rem] font-semibold tracking-tight">Ordin</span>
        </Link>
        <ul className="hidden items-center gap-1 lg:flex">
          {SECTIONS.map((s) => (
            <li key={s.href}>
              <a
                href={s.href}
                className="rounded-full px-3 py-1.5 text-[0.84rem] font-medium text-ink-100 transition hover:bg-white/10 hover:text-white"
              >
                {tx(s.label)}
              </a>
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-1.5">
          <Link
            href="/signup"
            className="hidden rounded-full px-3 py-1.5 text-[0.84rem] font-medium text-ink-100 transition hover:bg-white/10 hover:text-white sm:inline-flex"
          >
            {tx("Request access")}
          </Link>
          <Link href="/login" className="btn-primary rounded-full px-4 py-2">
            {tx("Sign in")}
          </Link>
        </div>
      </nav>
    </div>
  );
}
