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
import { loadLanguage, msg, rich, tx, txIn } from "../lib/tr";

export async function generateMetadata() {
  return { title: txIn("Ordin · The case record for police, prosecution, laboratories and courts", parseLanguage((await cookies()).get("ordin_lang")?.value)) };
}

type IconT = (p: { className?: string }) => React.ReactNode;

const CHALLENGES = [
  msg("Documents travel between station, Malkhana, laboratory, prosecutor and court with no shared record of who touched what."),
  msg("A search box or a result count can reveal that a case exists to someone who should never know it."),
  msg("A disposed record and a tampered one look the same when all a system can say is yes or no."),
];

const CAPABILITIES: { tile: string; Icon: IconT; title: string; text: string }[] = [
  {
    tile: "tile-cases",
    Icon: IconLock,
    title: msg("Access decided inside the query"),
    text: msg("Every request is checked against declarative policy before anything is counted, ranked or suggested. Denied by default."),
  },
  {
    tile: "tile-documents",
    Icon: IconEye,
    title: msg("L0 to L3 document levels"),
    text: msg("Each document carries a level. Protected identities at L3 stay masked until a written reason opens them, for one person, for a while."),
  },
  {
    tile: "tile-audit",
    Icon: IconChain,
    title: msg("Append-only, hash-chained audit"),
    text: msg("Each audit row carries the hash of the one before it, with signed checkpoints. Alteration is detectable."),
  },
  {
    tile: "tile-alerts",
    Icon: IconRedact,
    title: msg("Redaction that removes"),
    text: msg("Redacted regions are burned into the raster and the text layer is stripped. Never a blur, never a mask in the browser."),
  },
  {
    tile: "tile-review",
    Icon: IconChecklist,
    title: msg("OCR in English and Hindi"),
    text: msg("Fields are read from the page as drafts with the span they came from. Only an officer's confirmation makes them verified."),
  },
  {
    tile: "tile-court",
    Icon: IconCheck,
    title: msg("Five integrity states"),
    text: msg("Verified, mismatch, disposed with anchor only, pending, unavailable. A recorded disposal is never reported as tampering."),
  },
  {
    tile: "tile-assurance",
    Icon: IconPulse,
    title: msg("Works offline"),
    text: msg("The whole system runs on one machine and makes no external calls by default. Nothing is sent outside unless someone sets it up to be."),
  },
];

const ROLES: { tile: string; Icon: IconT; title: string; hi: string; mr: string; text: string; bg: string }[] = [
  { tile: "tile-cases", Icon: IconCases, title: "Station officers", hi: "थाना अधिकारी", mr: "पोलीस ठाण्याचे अधिकारी", text: msg("Register cases, upload documents, confirm what OCR read."), bg: "bg-ink-100/60" },
  { tile: "tile-search", Icon: IconUser, title: "SHO", hi: "थाना प्रभारी", mr: "ठाणे प्रभारी अधिकारी", text: msg("Designates officers, accepts transfers, files the chargesheet."), bg: "bg-indigo-50" },
  { tile: "tile-malkhana", Icon: IconLock, title: "Malkhana", hi: "मालखाना", mr: "मालखाना", text: msg("Keeps seized property against the custody register."), bg: "bg-amber-50" },
  { tile: "tile-lab", Icon: IconSpark, title: "Laboratory", hi: "प्रयोगशाला", mr: "प्रयोगशाळा", text: msg("Sees only the items sent to its post, files its report."), bg: "bg-teal-50" },
  { tile: "tile-review", Icon: IconChecklist, title: "Prosecution", hi: "अभियोजन", mr: "अभियोग पक्ष", text: msg("Receives the case on chargesheet, for a purpose and until a date."), bg: "bg-violet-50" },
  { tile: "tile-court", Icon: IconPen, title: "Court", hi: "न्यायालय", mr: "न्यायालय", text: msg("Reads the frozen bundles sent to it, and nothing else."), bg: "bg-purple-50" },
  { tile: "tile-documents", Icon: IconSearch, title: "Supervisors", hi: "पर्यवेक्षक", mr: "पर्यवेक्षक अधिकारी", text: msg("SDPO and SP read the stations beneath them; seniority alone opens nothing."), bg: "bg-sky-50" },
  { tile: "tile-audit", Icon: IconClock, title: "Auditor", hi: "लेखा परीक्षक", mr: "लेखापरीक्षक", text: msg("Reads the access logs of its area, and no case."), bg: "bg-emerald-50" },
];

const HONEST = [
  { Icon: IconDoc, text: msg("Every record shown is specimen data, with fictional names and station codes.") },
  { Icon: IconAlert, text: msg("This is a prototype. The signer is a simulated provider, and every stand-in says so.") },
  { Icon: IconCheck, text: msg("Standards are “aligned to”, never certified. Ordin does not decide guilt or outcomes.") },
];

export default async function WelcomePage() {
  await loadLanguage();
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
              {tx("For police, prosecution, laboratories and courts")}
            </span>
            <h1 className="mt-6 font-display text-[2.6rem] font-medium leading-[1.04] tracking-[-0.025em] text-white sm:text-[3.6rem] lg:text-[4.1rem]">
              {rich("The case record, {0}", <span className="font-display italic text-accent-300">{tx("and whether it still verifies.")}</span>)}
            </h1>
            <p className="mt-6 max-w-xl text-[1.05rem] leading-relaxed text-ink-100">
              {tx("Ordin keeps each document as evidence of a step in a case: who uploaded it, who confirmed what it says, who may see it, and whether its bytes still match the hash recorded when it arrived.")}
            </p>
            <p lang={r} className="hi mt-3 max-w-xl text-[0.95rem] text-ink-200">
              {regionalText({ en: "The case record, and whether it still verifies.", hi: "प्रकरण का अभिलेख, और यह कि वह अब भी सत्यापित होता है या नहीं।", mr: "प्रकरणाचा अभिलेख, आणि तो अजूनही पडताळला जातो की नाही." }, r)}
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <Link href="/login" className="btn-primary rounded-full px-6 py-3 text-[0.95rem]">
                {tx("Sign in")}{" "}<IconArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/signup"
                className="btn rounded-full border border-white/20 bg-white/5 px-6 py-3 text-[0.95rem] text-white hover:bg-white/10"
              >
                {tx("Request access")}
              </Link>
            </div>
            <dl className="mt-12 grid max-w-lg grid-cols-3 gap-4 border-t border-white/10 pt-6">
              {[
                ["5", msg("integrity states")],
                ["L0–L3", msg("document levels")],
                ["0", msg("external calls by default")],
              ].map(([n, l]) => (
                <div key={l}>
                  <dt className="sr-only">{tx(l)}</dt>
                  <dd className="font-display text-[1.7rem] font-semibold leading-none text-white">{n}</dd>
                  <dd className="mt-1.5 text-[0.78rem] leading-snug text-ink-200">{tx(l)}</dd>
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
              <p className="eyebrow">{tx("How a case moves")}</p>
              <h2 className="mt-3 font-display text-[2rem] font-medium leading-[1.1] tracking-[-0.02em] sm:text-[2.6rem]">
                {rich("One record, {0}, and nobody sees more than their part.", <span className="em">{tx("five rooms")}</span>)}
              </h2>
              <p className="mt-4 text-[1rem] leading-relaxed text-ink-500">
                {tx("Access follows the post a person holds. A case crosses from one office to the next only on a recorded step, and each office opens only what was sent to it.")}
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
                {tx("The challenge")}
              </p>
              <h2 className="mt-3 font-display text-[1.9rem] font-medium leading-[1.12] tracking-[-0.02em] sm:text-[2.3rem]">
                {rich("Evidence that is filed is not the same as evidence that {0}.", <span className="em">{tx("holds up")}</span>)}
              </h2>
              <ul className="mt-8 space-y-3">
                {CHALLENGES.map((c) => (
                  <li
                    key={c}
                    className="rounded-2xl border border-paper-300/80 border-l-4 border-l-danger-400 bg-paper-100 px-4 py-3.5 text-[0.9rem] leading-relaxed text-ink-600"
                  >
                    {tx(c)}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="eyebrow">{tx("The solution")}</p>
              <h2 className="mt-3 font-display text-[1.9rem] font-medium leading-[1.12] tracking-[-0.02em] sm:text-[2.3rem]">
                {tx("Built so the record can be checked, not just trusted.")}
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
                    <h3 className="mt-4 font-display text-[1.08rem] font-semibold tracking-tight">{tx(title)}</h3>
                    <p className="mt-1.5 text-[0.88rem] leading-relaxed text-ink-500">{tx(text)}</p>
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
                <p className="eyebrow">{tx("Built for every post")}</p>
                <h2 className="mt-3 font-display text-[2rem] font-medium leading-[1.1] tracking-[-0.02em] sm:text-[2.6rem]">
                  {rich("Each post sees {0} of the case.", <span className="em">{tx("its own part")}</span>)}
                </h2>
              </div>
              <p className="max-w-sm text-[0.92rem] leading-relaxed text-ink-500">
                {tx("Roles grant capabilities; the posting decides which cases. A transfer ends access.")}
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
                  <p className="mt-2 text-[0.86rem] leading-relaxed text-ink-600">{tx(text)}</p>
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
                <p className="eyebrow">{tx("What this is")}</p>
                <h2 className="mt-3 font-display text-[1.7rem] font-medium leading-[1.15] tracking-[-0.02em] sm:text-[2rem]">
                  {rich("Honest about {0}, and what it is not.", <span className="em">{tx("what it is")}</span>)}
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
                    <span className="pt-1 text-[0.9rem] leading-relaxed text-ink-600">{tx(text)}</span>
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
                {rich("Open the case record, {0}", <span className="italic text-accent-300">{tx("see what still verifies.")}</span>)}
              </h2>
              <p className="mx-auto mt-4 max-w-lg text-[0.98rem] leading-relaxed text-ink-100">
                {tx("Sign in with the account your post was given, or ask for one.")}
              </p>
              <div className="mt-8 flex flex-wrap justify-center gap-3">
                <Link href="/login" className="btn-primary rounded-full px-6 py-3 text-[0.95rem]">
                  {tx("Sign in")}{" "}<IconArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/signup"
                  className="btn rounded-full border border-white/20 bg-white/5 px-6 py-3 text-[0.95rem] text-white hover:bg-white/10"
                >
                  {tx("Request access")}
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
              <p className="text-[0.8rem] text-ink-500">{tx("Case-centric evidence registry · prototype · specimen data")}</p>
            </div>
          </div>
          <nav aria-label={tx("Footer")} className="flex flex-wrap gap-x-5 gap-y-2 text-[0.85rem] font-medium text-ink-600">
            <a href="#how" className="hover:text-ink-900">{tx("How a case moves")}</a>
            <a href="#capabilities" className="hover:text-ink-900">{tx("Capabilities")}</a>
            <a href="#roles" className="hover:text-ink-900">{tx("Every post")}</a>
            <Link href="/login" className="hover:text-ink-900">{tx("Sign in")}</Link>
            <Link href="/signup" className="hover:text-ink-900">{tx("Request access")}</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
