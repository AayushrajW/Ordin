/**
 * The public landing page. It renders without the Shell and calls no API: everything
 * on it is a true statement about this build (ADR 0032), and the product preview is a
 * picture made of HTML, labelled as illustrative and filled with specimen values.
 */
import Link from "next/link";
import type { Metadata } from "next";
import { cookies } from "next/headers";

import CaseFlow from "../components/landing/CaseFlow";
import HeroPreview from "../components/landing/HeroPreview";
import LandingNav from "../components/landing/LandingNav";
import {
  IconAlert,
  IconArrowRight,
  IconCases,
  IconChain,
  IconCheck,
  IconChecklist,
  IconClock,
  IconDoc,
  IconEye,
  IconLock,
  IconPen,
  IconPulse,
  IconRedact,
  IconSearch,
  IconSpark,
  IconUser,
  Seal,
} from "../components/icons";
import { parseLanguage, regional, regionalText } from "../lib/i18n";

export const metadata: Metadata = {
  title: "Ordin · The case record for police, prosecution, laboratories and courts",
};

type IconT = (p: { className?: string }) => React.ReactNode;

const CHALLENGES = [
  "Documents travel between station, Malkhana, laboratory, prosecutor and court with no shared record of who touched what.",
  "A search box or a result count can reveal that a case exists to someone who should never know it.",
  "A disposed record and a tampered one look the same when all a system can say is yes or no.",
];

const CAPABILITIES: { tile: string; Icon: IconT; title: string; text: string }[] = [
  {
    tile: "tile-cases",
    Icon: IconLock,
    title: "Access decided inside the query",
    text: "Every request is checked against declarative policy before anything is counted, ranked or suggested. Denied by default.",
  },
  {
    tile: "tile-documents",
    Icon: IconEye,
    title: "L0 to L3 document levels",
    text: "Each document carries a level. Protected identities at L3 stay masked until a written reason opens them, for one person, for a while.",
  },
  {
    tile: "tile-audit",
    Icon: IconChain,
    title: "Append-only, hash-chained audit",
    text: "Each audit row carries the hash of the one before it, with signed checkpoints. Alteration is detectable.",
  },
  {
    tile: "tile-alerts",
    Icon: IconRedact,
    title: "Redaction that removes",
    text: "Redacted regions are burned into the raster and the text layer is stripped. Never a blur, never a mask in the browser.",
  },
  {
    tile: "tile-review",
    Icon: IconChecklist,
    title: "OCR in English and Hindi",
    text: "Fields are read from the page as drafts with the span they came from. Only an officer's confirmation makes them verified.",
  },
  {
    tile: "tile-court",
    Icon: IconCheck,
    title: "Five integrity states",
    text: "Verified, mismatch, disposed with anchor only, pending, unavailable. A recorded disposal is never reported as tampering.",
  },
  {
    tile: "tile-assurance",
    Icon: IconPulse,
    title: "Works offline",
    text: "The whole system runs on one machine and makes no external calls by default. Nothing is sent outside unless someone sets it up to be.",
  },
];

const ROLES: { tile: string; Icon: IconT; title: string; hi: string; mr: string; text: string; bg: string }[] = [
  { tile: "tile-cases", Icon: IconCases, title: "Station officers", hi: "थाना अधिकारी", mr: "पोलीस ठाण्याचे अधिकारी", text: "Register cases, upload documents, confirm what OCR read.", bg: "bg-ink-100/60" },
  { tile: "tile-search", Icon: IconUser, title: "SHO", hi: "थाना प्रभारी", mr: "ठाणे प्रभारी अधिकारी", text: "Designates officers, accepts transfers, files the chargesheet.", bg: "bg-indigo-50" },
  { tile: "tile-malkhana", Icon: IconLock, title: "Malkhana", hi: "मालखाना", mr: "मालखाना", text: "Keeps seized property against the custody register.", bg: "bg-amber-50" },
  { tile: "tile-lab", Icon: IconSpark, title: "Laboratory", hi: "प्रयोगशाला", mr: "प्रयोगशाळा", text: "Sees only the items sent to its post, files its report.", bg: "bg-teal-50" },
  { tile: "tile-review", Icon: IconChecklist, title: "Prosecution", hi: "अभियोजन", mr: "अभियोग पक्ष", text: "Receives the case on chargesheet, for a purpose and until a date.", bg: "bg-violet-50" },
  { tile: "tile-court", Icon: IconPen, title: "Court", hi: "न्यायालय", mr: "न्यायालय", text: "Reads the frozen bundles sent to it, and nothing else.", bg: "bg-purple-50" },
  { tile: "tile-documents", Icon: IconSearch, title: "Supervisors", hi: "पर्यवेक्षक", mr: "पर्यवेक्षक अधिकारी", text: "SDPO and SP read the stations beneath them; seniority alone opens nothing.", bg: "bg-sky-50" },
  { tile: "tile-audit", Icon: IconClock, title: "Auditor", hi: "लेखा परीक्षक", mr: "लेखापरीक्षक", text: "Reads the access logs of its area, and no case.", bg: "bg-emerald-50" },
];

const HONEST = [
  { Icon: IconDoc, text: "Every record shown is specimen data, with fictional names and station codes." },
  { Icon: IconAlert, text: "This is a prototype. The signer is a simulated provider, and every stand-in says so." },
  { Icon: IconCheck, text: "Standards are “aligned to”, never certified. Ordin does not decide guilt or outcomes." },
];

export default async function WelcomePage() {
  // The regional line follows the reader's choice; an English reader keeps the Hindi
  // line this page always showed (ADR 0045).
  const jar = await cookies();
  const r = regional(parseLanguage(jar.get("ordin_lang")?.value)) ?? "hi";
  return (
    <div className="min-h-screen bg-paper text-ink-900">
      {/* ---------------- hero ---------------- */}
      <LandingNav />
      <header className="hero-ink pb-20 pt-16 sm:pb-28 sm:pt-20">
        <div aria-hidden className="hero-grid pointer-events-none absolute inset-0" />

        <div className="relative mx-auto grid max-w-6xl grid-cols-1 items-center gap-14 px-5 pt-14 sm:px-8 sm:pt-20 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] [&>*]:min-w-0 lg:gap-10">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 text-[0.78rem] font-medium text-ink-100 backdrop-blur">
              <span className="dot bg-accent-400" />
              For police, prosecution, laboratories and courts
            </span>
            <h1 className="mt-6 font-display text-[2.6rem] font-medium leading-[1.04] tracking-[-0.025em] text-white sm:text-[3.6rem] lg:text-[4.1rem]">
              The case record,{" "}
              <span className="font-display italic text-accent-300">and whether it still verifies.</span>
            </h1>
            <p className="mt-6 max-w-xl text-[1.05rem] leading-relaxed text-ink-100">
              Ordin keeps each document as evidence of a step in a case: who uploaded it, who
              confirmed what it says, who may see it, and whether its bytes still match the hash
              recorded when it arrived.
            </p>
            <p lang={r} className="hi mt-3 max-w-xl text-[0.95rem] text-ink-200">
              {regionalText({ en: "The case record, and whether it still verifies.", hi: "प्रकरण का अभिलेख, और यह कि वह अब भी सत्यापित होता है या नहीं।", mr: "प्रकरणाचा अभिलेख, आणि तो अजूनही पडताळला जातो की नाही." }, r)}
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <Link href="/login" className="btn-primary rounded-full px-6 py-3 text-[0.95rem]">
                Sign in <IconArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/signup"
                className="btn rounded-full border border-white/20 bg-white/5 px-6 py-3 text-[0.95rem] text-white hover:bg-white/10"
              >
                Request access
              </Link>
            </div>
            <dl className="mt-12 grid max-w-lg grid-cols-3 gap-4 border-t border-white/10 pt-6">
              {[
                ["5", "integrity states"],
                ["L0–L3", "document levels"],
                ["0", "external calls by default"],
              ].map(([n, l]) => (
                <div key={l}>
                  <dt className="sr-only">{l}</dt>
                  <dd className="font-display text-[1.7rem] font-semibold leading-none text-white">{n}</dd>
                  <dd className="mt-1.5 text-[0.78rem] leading-snug text-ink-200">{l}</dd>
                </div>
              ))}
            </dl>
          </div>
          <HeroPreview />
        </div>
      </header>

      <main>
        {/* ---------------- how a case moves ---------------- */}
        <section id="how" className="scroll-mt-24 px-5 py-20 sm:px-8 sm:py-28">
          <div className="mx-auto max-w-6xl">
            <div className="max-w-2xl">
              <p className="eyebrow">How a case moves</p>
              <h2 className="mt-3 font-display text-[2rem] font-medium leading-[1.1] tracking-[-0.02em] sm:text-[2.6rem]">
                One record, <span className="em">five rooms</span>, and nobody sees more than their part.
              </h2>
              <p className="mt-4 text-[1rem] leading-relaxed text-ink-500">
                Access follows the post a person holds. A case crosses from one office to the next
                only on a recorded step, and each office opens only what was sent to it.
              </p>
            </div>
            <div className="mt-14">
              <CaseFlow />
            </div>
          </div>
        </section>

        {/* ---------------- challenge / solution ---------------- */}
        <section id="capabilities" className="scroll-mt-24 bg-white px-5 py-20 sm:px-8 sm:py-28">
          <div className="mx-auto grid max-w-6xl gap-12 lg:grid-cols-[0.9fr_1.6fr]">
            <div>
              <p className="font-mono text-[0.7rem] font-medium uppercase tracking-eyebrow text-danger-600">
                The challenge
              </p>
              <h2 className="mt-3 font-display text-[1.9rem] font-medium leading-[1.12] tracking-[-0.02em] sm:text-[2.3rem]">
                Evidence that is filed is not the same as evidence that <span className="em">holds up</span>.
              </h2>
              <ul className="mt-8 space-y-3">
                {CHALLENGES.map((c) => (
                  <li
                    key={c}
                    className="rounded-2xl border border-paper-300/80 border-l-4 border-l-danger-400 bg-paper-100 px-4 py-3.5 text-[0.9rem] leading-relaxed text-ink-600"
                  >
                    {c}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="eyebrow">The solution</p>
              <h2 className="mt-3 font-display text-[1.9rem] font-medium leading-[1.12] tracking-[-0.02em] sm:text-[2.3rem]">
                Built so the record can be checked, not just trusted.
              </h2>
              <ul className="mt-8 grid gap-4 sm:grid-cols-2">
                {CAPABILITIES.map(({ tile, Icon, title, text }, i) => (
                  <li
                    key={title}
                    className={`docket p-5 ${i === CAPABILITIES.length - 1 ? "sm:col-span-2" : ""}`}
                  >
                    <span className={`${tile} h-11 w-11`}>
                      <Icon className="h-5 w-5" />
                    </span>
                    <h3 className="mt-4 font-display text-[1.08rem] font-semibold tracking-tight">{title}</h3>
                    <p className="mt-1.5 text-[0.88rem] leading-relaxed text-ink-500">{text}</p>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* ---------------- roles ---------------- */}
        <section id="roles" className="scroll-mt-24 px-5 py-20 sm:px-8 sm:py-28">
          <div className="mx-auto max-w-6xl">
            <div className="flex flex-wrap items-end justify-between gap-6">
              <div className="max-w-2xl">
                <p className="eyebrow">Built for every post</p>
                <h2 className="mt-3 font-display text-[2rem] font-medium leading-[1.1] tracking-[-0.02em] sm:text-[2.6rem]">
                  Each post sees <span className="em">its own part</span> of the case.
                </h2>
              </div>
              <p className="max-w-sm text-[0.92rem] leading-relaxed text-ink-500">
                Roles grant capabilities; the posting decides which cases. A transfer ends access.
              </p>
            </div>
            <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {ROLES.map(({ tile, Icon, title, hi, mr, text, bg }) => (
                <li
                  key={title}
                  className={`rounded-3xl border border-paper-300/60 ${bg} p-5 transition duration-200 hover:-translate-y-0.5 hover:shadow-lift`}
                >
                  <span className={`${tile} h-11 w-11 bg-white shadow-card`}>
                    <Icon className="h-5 w-5" />
                  </span>
                  <h3 className="mt-5 font-display text-[1.15rem] font-semibold tracking-tight">{title}</h3>
                  <p lang={r} className="hi text-[0.8rem] text-ink-500">{regionalText({ en: title, hi, mr }, r)}</p>
                  <p className="mt-2 text-[0.86rem] leading-relaxed text-ink-600">{text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ---------------- honesty band ---------------- */}
        <section id="honesty" className="scroll-mt-24 px-5 pb-20 sm:px-8 sm:pb-28">
          <div className="mx-auto max-w-6xl overflow-hidden rounded-3xl border border-paper-300/80 bg-paper-100 shadow-card">
            <div className="grid gap-8 p-7 sm:p-10 lg:grid-cols-[1fr_1.5fr] lg:items-center">
              <div>
                <p className="eyebrow">What this is</p>
                <h2 className="mt-3 font-display text-[1.7rem] font-medium leading-[1.15] tracking-[-0.02em] sm:text-[2rem]">
                  Honest about <span className="em">what it is</span>, and what it is not.
                </h2>
              </div>
              <ul className="grid gap-3">
                {HONEST.map(({ Icon, text }) => (
                  <li
                    key={text}
                    className="flex items-start gap-3 rounded-2xl border border-paper-300/80 border-l-4 border-l-ink-600 bg-white px-4 py-3.5"
                  >
                    <span className="tile-assurance h-8 w-8">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="pt-1 text-[0.9rem] leading-relaxed text-ink-600">{text}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* ---------------- final CTA ---------------- */}
        <section className="px-3 pb-6 sm:px-6">
          <div className="hero-ink mx-auto max-w-6xl rounded-3xl px-6 py-16 text-center sm:px-12 sm:py-20">
            <div aria-hidden className="hero-grid pointer-events-none absolute inset-0" />
            <div className="relative">
              <Seal className="mx-auto h-12 w-12" />
              <h2 className="mx-auto mt-6 max-w-2xl font-display text-[2rem] font-medium leading-[1.1] tracking-[-0.02em] text-white sm:text-[2.7rem]">
                Open the case record, <span className="italic text-accent-300">see what still verifies.</span>
              </h2>
              <p className="mx-auto mt-4 max-w-lg text-[0.98rem] leading-relaxed text-ink-100">
                Sign in with the account your post was given, or ask for one.
              </p>
              <div className="mt-8 flex flex-wrap justify-center gap-3">
                <Link href="/login" className="btn-primary rounded-full px-6 py-3 text-[0.95rem]">
                  Sign in <IconArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/signup"
                  className="btn rounded-full border border-white/20 bg-white/5 px-6 py-3 text-[0.95rem] text-white hover:bg-white/10"
                >
                  Request access
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* ---------------- footer ---------------- */}
      <footer className="px-5 py-10 sm:px-8">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 border-t border-paper-300 pt-8 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 place-items-center rounded-full bg-ink-900">
              <Seal className="h-8 w-8" />
            </span>
            <div>
              <p className="font-display text-[1.05rem] font-semibold tracking-tight">Ordin</p>
              <p className="text-[0.8rem] text-ink-500">Case-centric evidence registry · prototype · specimen data</p>
            </div>
          </div>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-2 text-[0.85rem] font-medium text-ink-600">
            <a href="#how" className="hover:text-ink-900">How a case moves</a>
            <a href="#capabilities" className="hover:text-ink-900">Capabilities</a>
            <a href="#roles" className="hover:text-ink-900">Every post</a>
            <Link href="/login" className="hover:text-ink-900">Sign in</Link>
            <Link href="/signup" className="hover:text-ink-900">Request access</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
