/**
 * The application frame: an ink sidebar carrying the seal, navigation and the current
 * identity, and a warm paper working surface.
 *
 * Everything here renders on the server and works with scripting disabled. The identity
 * switcher is a native `<details>` disclosure holding plain form posts — no hydration
 * bundle has to load before someone can change who they are in the middle of a demo.
 *
 * **Authentication is real** (ADR 0024): `/login` checks a password, and AR-1 is closed.
 * The specimen switcher in the footer is a development convenience that survives only
 * under `ORDIN_ENV=dev` — the API 404s its endpoints outside it, so this frame fetches
 * them only in dev and renders no switcher at all in a deployment.
 *
 * What both routes share, and what the access decisions on these screens rest on, is
 * that the identity is minted and signed by the *server*: the client cannot name itself
 * (threat EXT-02).
 */
import { cookies } from "next/headers";
import { get, type Subject } from "../lib/api";
import { getDictionaryTerm, type Language } from "../lib/i18n";
import VoiceAssistant, { type VoiceCommand } from "./VoiceAssistant";
import ViewAsBanner from "./ViewAsBanner";
import {
  IconCases,
  IconChevron,
  IconLogout,
  IconPulse,
  IconSearch,
  IconSettings,
  IconUpload,
  Seal,
  IconChecklist,
  IconLock,
  IconEye,
  IconClock,
} from "./icons";

type Nav = "cases" | "upload" | "search" | "review" | "sentinel" | "health" | "admin" | "settings" | "alerts" | "malkhana" | "lab" | "court" | "audit";

export function initials(name: string): string {
  const parts = name.replace(/^(SI|SHO|PP|DSP|ASI|Dr|Ms|Mr)\s+/i, "").split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase();
}

export function ClearancePips({ level, dark = false }: { level: number; dark?: boolean }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`clearance ${level} of 3`}>
      {[1, 2, 3].map((n) => (
        <span
          key={n}
          className={`h-1.5 w-3 rounded-sm ${
            n <= level ? "bg-brass-400" : dark ? "bg-ink-700" : "bg-paper-300"
          }`}
        />
      ))}
    </span>
  );
}

function NavLink({
  href, label, hindi, icon, active, lang = "en",
}: { href: string; label: string; hindi?: string; icon: React.ReactNode; active: boolean; lang?: Language }) {
  const showSub = lang === "bilingual" && Boolean(hindi);
  return (
    <a
      href={href}
      aria-current={active ? "page" : undefined}
      className={`group flex items-center gap-3 rounded-lg px-3 py-2 text-[0.8125rem] font-medium transition ${
        active
          ? "bg-ink-800 text-white shadow-[inset_2px_0_0_0_#C89C4B]"
          : "text-ink-300 hover:bg-ink-850 hover:text-white"
      }`}
    >
      <span className={active ? "text-brass-300" : "text-ink-300 group-hover:text-ink-200"}>
        {icon}
      </span>
      <span className="min-w-0 leading-tight">
        <span className="block truncate">{label}</span>
        {showSub && (
          <span lang="hi" className="hi block truncate text-[0.65rem] font-normal text-ink-300 group-hover:text-ink-100">
            {hindi}
          </span>
        )}
      </span>
    </a>
  );
}

function WorkspaceNav({ active, isAdmin: administrative, isReviewer = false, canUpload = true, keeper = false, examiner = false, court = false, auditor = false, exploring = false, unseen = 0, lang = "en" }: { active: Nav; isAdmin: boolean; isReviewer?: boolean; canUpload?: boolean; keeper?: boolean; examiner?: boolean; court?: boolean; auditor?: boolean; exploring?: boolean; unseen?: number; lang?: Language }) {
  // Posts that keep, examine, judge or audit read no case of their own: their home is elsewhere.
  const outside = (keeper || examiner || court || auditor) && !exploring;
  // While exploring, an administrator works cases like anybody else (ADR 0037).
  const isAdmin = administrative && !exploring;
  const isHi = lang === "hi";
  const isBi = lang === "bilingual";

  return (
    <>
      <p className="px-3 pb-2 text-[0.625rem] font-semibold uppercase tracking-eyebrow text-ink-500">
        {isHi ? "कार्यक्षेत्र" : isBi ? "Workspace · कार्यक्षेत्र" : "Workspace"}
      </p>
      {keeper && (
        <NavLink
          href="/malkhana"
          label={isHi ? "मालखाना" : "Malkhana"}
          hindi={isHi ? "Malkhana" : "मालखाना"}
          icon={<IconLock />}
          active={active === "malkhana"}
          lang={lang}
        />
      )}
      {examiner && (
        <NavLink href="/lab" label={isHi ? "प्रयोगशाला" : "Laboratory"} hindi={isHi ? "Laboratory" : "प्रयोगशाला"}
          icon={<IconEye />} active={active === "lab"} lang={lang} />
      )}
      {auditor && (
        <NavLink href="/audit" label={isHi ? "अभिलेख लेखा परीक्षा" : "Access logs"} hindi={isHi ? "Access logs" : "अभिलेख लेखा परीक्षा"}
          icon={<IconLock />} active={active === "audit"} lang={lang} />
      )}
      {court && (
        <NavLink href="/court" label={isHi ? "न्यायालय बंडल" : "Court bundles"} hindi={isHi ? "Court bundles" : "न्यायालय बंडल"}
          icon={<IconCases />} active={active === "court"} lang={lang} />
      )}
      {/* A reviewer post reads no case; its home is Review. A Malkhana in-charge, a
          laboratory and a court read none either; their homes are their own pages. */}
      {!isReviewer && !outside && (
        <NavLink
          href="/"
          label={isHi ? "मुक़दमा पंजिका" : "Case files"}
          hindi={isHi ? "Case files" : "मामला पंजिका"}
          icon={<IconCases />}
          active={active === "cases"}
          lang={lang}
        />
      )}
      {/* Hidden from an administrator, who reads no case: both would only ever
          return nothing. */}
      {!isAdmin && !isReviewer && !outside && (
        <>
      {canUpload && <NavLink
        href="/upload"
        label={isHi ? "साक्ष्य अपलोड" : "Upload evidence"}
        hindi={isHi ? "Upload Evidence" : "साक्ष्य अंतर्ग्रहण"}
        icon={<IconUpload />}
        active={active === "upload"}
        lang={lang}
      />}
      <NavLink
        href="/search"
        label={isHi ? "साक्ष्य अन्वेषण व खोज" : "Search"}
        hindi={isHi ? "Evidence Search" : "साक्ष्य अन्वेषण व खोज"}
        icon={<IconSearch />}
        active={active === "search"}
        lang={lang}
      />
        </>
      )}
      {/* Authenticity review (slice 12): officers on a case and reviewer posts. An
          administrator reviews nothing, so it is not offered. */}
      {!isAdmin && !outside && (
        <NavLink
          href="/review"
          label={isHi ? "प्रामाणिकता समीक्षा" : "Review"}
          hindi={isHi ? "Authenticity review" : "प्रामाणिकता समीक्षा"}
          icon={<IconEye />}
          active={active === "review"}
          lang={lang}
        />
      )}
      <NavLink
        href="/alerts"
        label={`${isHi ? "सूचनाएँ" : "Alerts"}${unseen ? ` (${unseen})` : ""}`}
        hindi={isHi ? "Alerts" : "सूचनाएँ"}
        icon={<IconClock />}
        active={active === "alerts"}
        lang={lang}
      />
      <p className="px-3 pb-2 pt-4 text-[0.625rem] font-semibold uppercase tracking-eyebrow text-ink-500">
        {isHi ? "सुरक्षा व आश्वासन" : isBi ? "Assurance · आश्वासन" : "Assurance"}
      </p>
      <NavLink
        href="/sentinel"
        label={isHi ? "प्रहरी सुरक्षा" : "Sentinel"}
        hindi={isHi ? "Sentinel Assurance" : "प्रहरी सुरक्षा"}
        icon={<IconChecklist />}
        active={active === "sentinel"}
        lang={lang}
      />
      <NavLink
        href="/health"
        label={isHi ? "प्रणाली स्वास्थ्य" : "System health"}
        hindi={isHi ? "System Health" : "प्रणाली स्वास्थ्य"}
        icon={<IconPulse />}
        active={active === "health"}
        lang={lang}
      />
      {administrative && (
        <NavLink
          href="/admin"
          label={isHi ? "प्रशासन व नियंत्रण" : "Administration"}
          hindi={isHi ? "Administration" : "प्रशासन व नियंत्रण"}
          icon={<IconLock />}
          active={active === "admin"}
          lang={lang}
        />
      )}
      <p className="px-3 pb-2 pt-4 text-[0.625rem] font-semibold uppercase tracking-eyebrow text-ink-500">
        {isHi ? "विन्यास एवं वरीयताएँ" : isBi ? "Preferences · वरीयताएँ" : "Preferences"}
      </p>
      <NavLink
        href="/settings"
        label={isHi ? "सेटिंग्स व विन्यास" : "Settings"}
        hindi={isHi ? "User Settings" : "विन्यास"}
        icon={<IconSettings />}
        active={active === "settings"}
        lang={lang}
      />
    </>
  );
}

export default async function Shell({
  subject,
  returnTo,
  active,
  voice,
  children,
}: {
  subject: Subject | null;
  returnTo: string;
  active: Nav;
  /** What the assistant reads for this screen, and what it accepts beyond navigation. */
  voice?: { briefing: string; commands?: VoiceCommand[] };
  children: React.ReactNode;
}) {
  const jar = await cookies();
  const lang = (jar.get("ordin_lang")?.value as Language) || "en";
  const unseen = subject ? (await get<{ unseen: number }>("/notices/count"))?.unseen ?? 0 : 0;

  return (
    <div className="min-h-screen md:grid md:grid-cols-[16.25rem_minmax(0,1fr)]">
      <aside className="relative flex flex-col overflow-y-auto bg-ink-900 text-ink-100 md:sticky md:top-0 md:h-screen">
        <div className="tricolor relative z-10" aria-hidden />
        <div className="pointer-events-none absolute inset-0 top-[9px] bg-[radial-gradient(120%_60%_at_0%_0%,rgba(200,156,75,0.10),transparent_60%)]" />

        <div className="relative flex items-center justify-between gap-3 px-5 pb-5 pt-5">
          <a href="/" className="flex items-center gap-3">
            <Seal className="h-10 w-10" />
            <span>
              <span className="block font-serif text-[1.4rem] leading-none tracking-tight text-white">Ordin</span>
              <span className="mt-1 block text-[0.625rem] font-semibold uppercase tracking-eyebrow text-brass-300/90">
                {lang === "hi" ? "डिजिटल साक्ष्य अभिलेख" : "Evidence registry"}
              </span>
              {lang !== "en" && (
                <span lang="hi" className="hi mt-0.5 block text-[0.7rem] text-ink-300">
                  {lang === "hi" ? "साक्ष्य अभिरक्षा शृंखला" : "साक्ष्य अभिलेख"}
                </span>
              )}
            </span>
          </a>
          <details className="md:hidden">
            <summary className="btn-ghost-ink px-2 py-1 text-xs">Menu</summary>
            <nav className="absolute left-3 right-3 z-20 mt-2 space-y-0.5 rounded-xl border border-ink-700 bg-ink-850 p-2" aria-label="Primary">
              <WorkspaceNav active={active} isAdmin={Boolean(subject?.is_administrative)} isReviewer={Boolean(subject?.is_reviewer)} canUpload={Boolean(subject?.capabilities?.includes("document.upload"))} keeper={Boolean(subject?.capabilities?.includes("custody.keep"))} examiner={Boolean(subject?.capabilities?.includes("custody.examine"))} court={Boolean(subject?.capabilities?.includes("case.bundle.read"))} auditor={Boolean(subject?.capabilities?.includes("audit.read"))} exploring={Boolean(subject?.exploring)} unseen={unseen} lang={lang} />
              {/* On a phone the account card would sit above every page; it lives here. */}
              {subject ? (
                <div className="mt-2 border-t border-ink-700 px-3 pt-2 text-[0.75rem]">
                  <p className="font-semibold text-white">{subject.display_name}</p>
                  <p className="text-ink-400">{subject.title}</p>
                  <form method="post" action="/actions/session" className="mt-1">
                    <input type="hidden" name="end" value="1" />
                    <input type="hidden" name="next" value="/login" />
                    <button type="submit" className="flex items-center gap-1.5 py-1 text-danger-300">
                      <IconLogout className="h-3.5 w-3.5" /> {lang === "hi" ? "साइन आउट" : "Sign out"}
                    </button>
                  </form>
                </div>
              ) : (
                <a href="/login" className="mt-2 block px-3 py-1 text-[0.75rem] text-white">Sign in</a>
              )}
            </nav>
          </details>
        </div>

        <nav className="relative hidden space-y-0.5 px-3 md:block" aria-label="Primary">
          <WorkspaceNav active={active} isAdmin={Boolean(subject?.is_administrative)} isReviewer={Boolean(subject?.is_reviewer)} canUpload={Boolean(subject?.capabilities?.includes("document.upload"))} keeper={Boolean(subject?.capabilities?.includes("custody.keep"))} examiner={Boolean(subject?.capabilities?.includes("custody.examine"))} court={Boolean(subject?.capabilities?.includes("case.bundle.read"))} auditor={Boolean(subject?.capabilities?.includes("audit.read"))} exploring={Boolean(subject?.exploring)} unseen={unseen} lang={lang} />
        </nav>

        <div className="relative mt-2 hidden border-t border-ink-800 p-2 md:mt-auto md:block md:p-3">
          {subject ? (
            <details className="group">
              <summary className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 transition hover:bg-ink-850">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink-700 text-xs font-semibold text-white ring-1 ring-brass-500/40">
                  {initials(subject.display_name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[0.8125rem] font-semibold text-white">
                    {subject.display_name}
                  </span>
                  <span className="flex items-center gap-2 text-[0.6875rem] text-ink-300">
                    <span className="truncate">{subject.title}</span>
                    <ClearancePips level={subject.clearance_level} dark />
                  </span>
                </span>
                <IconChevron className="h-4 w-4 -rotate-90 text-ink-500 transition group-open:rotate-90" />
              </summary>

              <div className="mt-2 space-y-2 rounded-xl border border-ink-700 bg-ink-850 p-2.5 shadow-lift">
                <div className="border-b border-ink-800 pb-2 px-1">
                  <p className="text-[0.7rem] font-medium text-white">{subject.display_name}</p>
                  <p className="text-[0.65rem] text-ink-400">{subject.title}</p>
                  <div className="mt-1 flex items-center justify-between text-[0.625rem] text-ink-400">
                    <span>{lang === "hi" ? `सुरक्षा स्तर ${subject.clearance_level}` : `Clearance level ${subject.clearance_level}`}</span>
                    <span className="chip-verified py-0 text-[0.6rem]">{lang === "hi" ? "सत्र सक्रिय" : "Signed in"}</span>
                  </div>
                </div>

                <div className="space-y-0.5">
                  <a
                    href="/settings"
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[0.75rem] text-ink-200 transition hover:bg-ink-800 hover:text-white"
                  >
                    <IconSettings className="h-3.5 w-3.5 text-ink-400" />
                    <span>{lang === "hi" ? "सेटिंग्स और भाषा" : "Settings and language"}</span>
                  </a>
                  {subject.is_administrative && (
                    <a
                      href="/admin"
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[0.75rem] text-brass-300 transition hover:bg-ink-800"
                    >
                      <IconLock className="h-3.5 w-3.5 text-brass-400" />
                      <span>{lang === "hi" ? "प्रशासन" : "Administration"}</span>
                    </a>
                  )}
                </div>

                <form method="post" action="/actions/session" className="border-t border-ink-800 pt-1">
                  <input type="hidden" name="end" value="1" />
                  <input type="hidden" name="next" value="/login" />
                  <button type="submit" className="btn-ghost-ink w-full justify-start px-2 py-1.5 text-[0.75rem] text-danger-300 hover:text-danger-200">
                    <IconLogout className="h-3.5 w-3.5" /> {lang === "hi" ? "साइन आउट" : "Sign out"}
                  </button>
                </form>
              </div>
            </details>
          ) : (
            <a
              href="/login"
              className="flex items-center justify-center gap-2 rounded-lg bg-ink-800 px-3 py-2 text-xs font-semibold text-white transition hover:bg-ink-700"
            >
              Sign in to continue
            </a>
          )}
        </div>
      </aside>

      <main className="min-w-0">
        <ViewAsBanner subject={subject} />
        <div className="flex items-center justify-between border-b border-ink-800 bg-ink-950 px-6 py-1.5 text-[0.6875rem] text-ink-300" role="banner">
          <div className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-verified-400" />
            {/* **The banner on every page made three false claims in one line.**
                "CCTNS INTEGRATED EVIDENCE VAULT" asserted a live integration with a
                real MHA system - no code in this build calls CCTNS, and invariant
                11 forbids external calls on the demo path - and "BSA § 63 COMPLIANT"
                asserted a compliance finding no system can make about itself, where
                CLAUDE.md allows only "aligned to". The third was naming a statute as
                a masthead, which reads as endorsement by it.

                What belongs in a banner that a judge will look at is what this build
                actually is. */}
            <span className="font-semibold text-white tracking-wider uppercase">
              {lang === "hi"
                ? "ऑर्डिन · साक्ष्य अभिलेख"
                : lang === "bilingual"
                ? "ORDIN EVIDENCE REGISTER · साक्ष्य अभिलेख"
                : "ORDIN EVIDENCE REGISTER"}
            </span>
            <span className="text-ink-500">·</span>
            <span className="text-brass-300">
              {lang === "hi"
                ? "नमूना अभिलेख — वास्तविक रिकॉर्ड नहीं"
                : "SPECIMEN DATA — NOT A REAL RECORD"}
            </span>
          </div>
          <div className="hidden sm:flex items-center gap-3 text-ink-400">
            <span>
              {lang === "hi" ? "प्रोटोटाइप" : "PROTOTYPE"}
            </span>
            <a href="/settings" className="flex items-center gap-1.5 rounded border border-ink-800 bg-ink-900 px-2 py-0.5 text-[0.65rem] transition hover:text-brass-300">
              <IconSettings className="h-3 w-3" />
              {lang === "hi" ? "भाषा: हिन्दी" : lang === "bilingual" ? "भाषा: द्विभाषी" : "Language: English"}
            </a>
          </div>
        </div>
        <div className="grain min-h-[calc(100vh-2.25rem)]">{children}</div>
      </main>

      <VoiceAssistant
        briefing={
          voice?.briefing ??
          `Ordin, signed in as ${subject?.display_name ?? "nobody"}. Nothing selected.`
        }
        commands={[
          ...(voice?.commands ?? []),
          { phrase: "case files", aliases: ["go to cases", "open cases"], href: "/", label: "Case files" },
          { phrase: "sentinel", aliases: ["security", "run sentinel"], href: "/sentinel", label: "Sentinel" },
          { phrase: "system health", aliases: ["health"], href: "/health", label: "System health" },
          { phrase: "stop", aliases: ["quiet", "be quiet"], cancel: true, label: "Stop speaking" },
        ]}
      />
    </div>
  );
}

/** Page header: eyebrow, serif title, optional meta line and right-hand actions. */
export async function PageHeader({
  eyebrow, title, hindi, meta, actions, crumbs, lang: explicitLang,
}: {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  hindi?: string;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  crumbs?: { label: string; href?: string }[];
  lang?: Language;
}) {
  const jar = await cookies();
  const lang = explicitLang || (jar.get("ordin_lang")?.value as Language) || "en";
  const showHindi = lang === "hi" || (lang === "bilingual" && Boolean(hindi));

  return (
    <header className="border-b border-paper-300/80 bg-paper-50/90">
      <div className="mx-auto max-w-[88rem] px-6 py-6 lg:px-10">
        {crumbs && (
          <nav aria-label="Breadcrumb" className="mb-3 flex items-center gap-1.5 text-xs text-ink-500">
            {crumbs.map((c, i) => (
              <span key={i} className="flex items-center gap-1.5">
                {c.href ? (
                  <a href={c.href} className="hover:text-ink-800">{c.label}</a>
                ) : (
                  <span className="text-ink-700">{c.label}</span>
                )}
                {i < crumbs.length - 1 && <IconChevron className="h-3 w-3 text-ink-300" />}
              </span>
            ))}
          </nav>
        )}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0 animate-rise">
            {eyebrow && <p className="eyebrow mb-2">{eyebrow}</p>}
            <h1 className="page-title">{title}</h1>
            {showHindi && hindi && (
              <p lang="hi" className="hi mt-1 text-base text-ink-500">
                {hindi}
              </p>
            )}
            {meta && <div className="mt-2 text-sm text-ink-500">{meta}</div>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      </div>
      <div className="register-rule" />
    </header>
  );
}
