/**
 * The application frame: a navy top bar for what is needed everywhere - the brand,
 * search, alerts, language and the account - and a light sidebar for the sections a post
 * works in. On a phone the sidebar folds into the top bar's menu.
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
import { getDictionaryTerm, isPaired, isRegionalOnly, parseLanguage, regional, regionalText, type Language, type Text } from "../lib/i18n";
import VoiceAssistant, { type Spoken, type VoiceCommand } from "./VoiceAssistant";
import RoleSwitch from "./RoleSwitch";
import type { DemoRoles } from "../lib/api";
import ViewAsBanner from "./ViewAsBanner";
import {
  IconCases,
  IconChevron,
  IconLogout,
  IconPulse, IconScale,
  IconSearch,
  IconSettings,
  IconUpload,
  Seal,
  IconChecklist,
  IconLock,
  IconEye,
  IconClock,
} from "./icons";
import { tx } from "../lib/tr";

type Nav = "cases" | "upload" | "search" | "review" | "sentinel" | "health" | "admin" | "settings" | "alerts" | "malkhana" | "lab" | "court" | "audit" | "law";

export function initials(name: string): string {
  const parts = name.replace(/^(SI|SHO|PP|DSP|ASI|Dr|Ms|Mr)\s+/i, "").split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase();
}

export function ClearancePips({ level, dark = false }: { level: number; dark?: boolean }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={tx("clearance {0} of 3", level)}>
      {[1, 2, 3].map((n) => (
        <span
          key={n}
          className={`h-1.5 w-3 rounded-sm ${
            n <= level ? (dark ? "bg-accent-300" : "bg-accent-500") : dark ? "bg-ink-700" : "bg-paper-300"
          }`}
        />
      ))}
    </span>
  );
}

/** Each part of Ordin has its own colour (tailwind.config.ts), shown as a small tile. */
type Tone = "cases" | "documents" | "review" | "malkhana" | "lab" | "court" | "audit" | "alerts" | "upload" | "search" | "assurance";

function NavLink({
  href, label, sub, icon, active, lang = "en", tone = "assurance",
}: { href: string; label: string; sub?: string; icon: React.ReactNode; active: boolean; lang?: Language; tone?: Tone }) {
  // The regional line beneath, only for English + हिंदी / English + मराठी.
  const showSub = isPaired(lang) && Boolean(sub);
  return (
    <a href={href} aria-current={active ? "page" : undefined} className="nav-item group">
      <span className={`tile-${tone} h-8 w-8 [&>svg]:h-[1.05rem] [&>svg]:w-[1.05rem]`}>{icon}</span>
      <span className="min-w-0 leading-tight">
        <span className="block truncate">{label}</span>
        {showSub && (
          <span lang={regional(lang) ?? undefined} className="hi block truncate text-[0.7rem] font-normal text-ink-400">
            {sub}
          </span>
        )}
      </span>
    </a>
  );
}

/** The sections, in English, Hindi and Marathi. `_SUB` is the line beneath where it differs. */
const MALKHANA: Text = { en: "Malkhana", hi: "मालखाना", mr: "मालखाना" };
const LAB: Text = { en: "Laboratory", hi: "प्रयोगशाला", mr: "प्रयोगशाळा" };
const AUDIT: Text = { en: "Access logs", hi: "अभिलेख लेखा परीक्षा", mr: "प्रवेश नोंदी" };
const COURT: Text = { en: "Court bundles", hi: "न्यायालय बंडल", mr: "न्यायालय संच" };
const CASES: Text = { en: "Case files", hi: "मुक़दमा पंजिका", mr: "प्रकरण फाइल्स" };
const CASES_SUB: Text = { en: "Case files", hi: "मामला पंजिका", mr: "प्रकरण नोंदवही" };
const UPLOAD: Text = { en: "Upload evidence", hi: "साक्ष्य अपलोड", mr: "पुरावा अपलोड करा" };
const UPLOAD_SUB: Text = { en: "Upload evidence", hi: "साक्ष्य अंतर्ग्रहण", mr: "पुरावा स्वीकृती" };
const SEARCH: Text = { en: "Search", hi: "साक्ष्य अन्वेषण व खोज", mr: "पुरावा शोध" };
const REVIEW: Text = { en: "Review", hi: "प्रामाणिकता समीक्षा", mr: "अस्सलतेचे पुनरावलोकन" };
const ALERTS: Text = { en: "Alerts", hi: "सूचनाएँ", mr: "सूचना" };
const LAW: Text = { en: "Law library", hi: "विधि पुस्तकालय", mr: "कायदा ग्रंथालय" };
const SENTINEL: Text = { en: "Sentinel", hi: "प्रहरी सुरक्षा", mr: "प्रहरी सुरक्षा" };
const HEALTH: Text = { en: "System health", hi: "प्रणाली स्वास्थ्य", mr: "प्रणाली स्थिती" };
const ADMIN: Text = { en: "Administration", hi: "प्रशासन व नियंत्रण", mr: "प्रशासन" };
const SETTINGS: Text = { en: "Settings", hi: "सेटिंग्स व विन्यास", mr: "सेटिंग्ज" };
const SETTINGS_SUB: Text = { en: "Settings", hi: "विन्यास", mr: "सेटिंग्ज" };

/** What the top bar calls each language choice. */
const LANGUAGE_LABEL: Record<Language, string> = {
  en: "English",
  hi: "हिन्दी",
  mr: "मराठी",
  "en-hi": "द्विभाषी",
  "en-mr": "द्विभाषिक",
};

function WorkspaceNav({ active, isAdmin: administrative, isReviewer = false, canUpload = true, keeper = false, examiner = false, court = false, auditor = false, exploring = false, unseen = 0, lang = "en" }: { active: Nav; isAdmin: boolean; isReviewer?: boolean; canUpload?: boolean; keeper?: boolean; examiner?: boolean; court?: boolean; auditor?: boolean; exploring?: boolean; unseen?: number; lang?: Language }) {
  // Posts that keep, examine, judge or audit read no case of their own: their home is elsewhere.
  const outside = (keeper || examiner || court || auditor) && !exploring;
  // While exploring, an administrator works cases like anybody else (ADR 0037).
  const isAdmin = administrative && !exploring;
  const r = regional(lang);
  const only = isRegionalOnly(lang);
  // The label: the regional text for a reader who chose that language alone, else English.
  const label = (t: Text) => (r && only ? regionalText(t, r) : t.en);
  // The line beneath for a paired reader; `beneath` is used where it differs from the label.
  const sub = (t: Text, beneath?: Text) => (r ? regionalText(beneath ?? t, r) : undefined);
  // A group heading: regional alone, English · regional, or English.
  const group = (t: Text, paired: Text) => (r ? (only ? regionalText(t, r) : `${paired.en} · ${regionalText(paired, r)}`) : t.en);

  return (
    <>
      <p className="nav-group pt-1">
        {group({ en: "Workspace", hi: "कार्यक्षेत्र", mr: "कार्यक्षेत्र" }, { en: "Workspace", hi: "कार्यक्षेत्र", mr: "कार्यक्षेत्र" })}
      </p>
      {keeper && (
        <NavLink
          href="/malkhana" tone="malkhana"
          label={label(MALKHANA)}
          sub={sub(MALKHANA)}
          icon={<IconLock />}
          active={active === "malkhana"}
          lang={lang}
        />
      )}
      {examiner && (
        <NavLink href="/lab" tone="lab" label={label(LAB)} sub={sub(LAB)}
          icon={<IconEye />} active={active === "lab"} lang={lang} />
      )}
      {auditor && (
        <NavLink href="/audit" tone="audit" label={label(AUDIT)} sub={sub(AUDIT)}
          icon={<IconLock />} active={active === "audit"} lang={lang} />
      )}
      {court && (
        <NavLink href="/court" tone="court" label={label(COURT)} sub={sub(COURT)}
          icon={<IconCases />} active={active === "court"} lang={lang} />
      )}
      {/* A reviewer post reads no case; its home is Review. A Malkhana in-charge, a
          laboratory and a court read none either; their homes are their own pages. */}
      {!isReviewer && !outside && (
        <NavLink
          href="/" tone="cases"
          label={label(CASES)}
          sub={sub(CASES, CASES_SUB)}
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
        href="/upload" tone="upload"
        label={label(UPLOAD)}
        sub={sub(UPLOAD, UPLOAD_SUB)}
        icon={<IconUpload />}
        active={active === "upload"}
        lang={lang}
      />}
      <NavLink
        href="/search" tone="search"
        label={label(SEARCH)}
        sub={sub(SEARCH)}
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
          href="/review" tone="review"
          label={label(REVIEW)}
          sub={sub(REVIEW)}
          icon={<IconEye />}
          active={active === "review"}
          lang={lang}
        />
      )}
      <NavLink
        href="/alerts" tone="alerts"
        label={`${label(ALERTS)}${unseen ? ` (${unseen})` : ""}`}
        sub={sub(ALERTS)}
        icon={<IconClock />}
        active={active === "alerts"}
        lang={lang}
      />
      {/* Public law, the same for every post (phase E3). */}
      <NavLink
        href="/law" tone="court"
        label={label(LAW)}
        sub={sub(LAW)}
        icon={<IconScale />}
        active={active === "law"}
        lang={lang}
      />
      <p className="nav-group">
        {group({ en: "Assurance", hi: "सुरक्षा व आश्वासन", mr: "सुरक्षा व हमी" }, { en: "Assurance", hi: "आश्वासन", mr: "हमी" })}
      </p>
      <NavLink
        href="/sentinel" tone="assurance"
        label={label(SENTINEL)}
        sub={sub(SENTINEL)}
        icon={<IconChecklist />}
        active={active === "sentinel"}
        lang={lang}
      />
      <NavLink
        href="/health" tone="assurance"
        label={label(HEALTH)}
        sub={sub(HEALTH)}
        icon={<IconPulse />}
        active={active === "health"}
        lang={lang}
      />
      {administrative && (
        <NavLink
          href="/admin" tone="audit"
          label={label(ADMIN)}
          sub={sub(ADMIN)}
          icon={<IconLock />}
          active={active === "admin"}
          lang={lang}
        />
      )}
      <p className="nav-group">
        {group({ en: "Preferences", hi: "विन्यास एवं वरीयताएँ", mr: "सेटिंग्ज व पसंती" }, { en: "Preferences", hi: "वरीयताएँ", mr: "पसंती" })}
      </p>
      <NavLink
        href="/settings" tone="assurance"
        label={label(SETTINGS)}
        sub={sub(SETTINGS, SETTINGS_SUB)}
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
  voice?: { briefing: Spoken; commands?: VoiceCommand[] };
  children: React.ReactNode;
}) {
  const jar = await cookies();
  const lang = parseLanguage(jar.get("ordin_lang")?.value);
  // Set only for a reader who chose Hindi or Marathi alone; `tr` picks which.
  const r = isRegionalOnly(lang) ? regional(lang) : null;
  const tr = (hi: string, mr: string) => (r === "mr" ? mr : hi);
  // Explore mode only (ADR 0055): asked for only where the answer can be anything but 404.
  const demo = subject && (subject.viewing_as || (subject.exploring && subject.is_administrative)) ? await get<DemoRoles>("/demo/roles") : null;
  const unseen = subject ? (await get<{ unseen: number }>("/notices/count"))?.unseen ?? 0 : 0;

  // Search is offered to posts that read cases; the others would only ever find nothing.
  const reads = Boolean(subject) && !subject?.is_reviewer && !(
    (subject?.capabilities?.includes("custody.keep") || subject?.capabilities?.includes("custody.examine")
     || subject?.capabilities?.includes("case.bundle.read") || subject?.capabilities?.includes("audit.read"))
    && !subject?.exploring) && !(subject?.is_administrative && !subject?.exploring);
  const languageLabel = LANGUAGE_LABEL[lang];

  return (
    <div className="min-h-screen bg-paper">
      <header className="topbar" role="banner">
        <div className="tricolor" aria-hidden />
        <div className="flex h-16 items-center gap-3 px-4 lg:px-6">
          {/* On a phone the sections live behind this menu. */}
          <details className="relative md:hidden">
            <summary className="topbar-link cursor-pointer" aria-label={tx("Menu")}>
              <span aria-hidden className="text-lg leading-none">☰</span>
            </summary>
            <nav className="absolute left-0 z-40 mt-2 w-72 space-y-0.5 rounded-xl border border-paper-300 bg-white p-2 text-ink-900 shadow-lift" aria-label={tx("Primary")}>
              <WorkspaceNav active={active} isAdmin={Boolean(subject?.is_administrative)} isReviewer={Boolean(subject?.is_reviewer)} canUpload={Boolean(subject?.capabilities?.includes("document.upload"))} keeper={Boolean(subject?.capabilities?.includes("custody.keep"))} examiner={Boolean(subject?.capabilities?.includes("custody.examine"))} court={Boolean(subject?.capabilities?.includes("case.bundle.read"))} auditor={Boolean(subject?.capabilities?.includes("audit.read"))} exploring={Boolean(subject?.exploring)} unseen={unseen} lang={lang} />
              {subject ? (
                <form method="post" action="/actions/session" className="mt-2 border-t border-paper-300 px-3 pt-2">
                  <input type="hidden" name="end" value="1" />
                  <input type="hidden" name="next" value="/login" />
                  <button type="submit" className="flex items-center gap-1.5 py-1 text-[0.85rem] text-danger-700">
                    <IconLogout className="h-4 w-4" /> {r ? tr("साइन आउट", "साइन आउट") : "Sign out"}
                  </button>
                </form>
              ) : (
                <a href="/login" className="nav-item">{tx("Sign in")}</a>
              )}
            </nav>
          </details>

          <a href="/" className="flex shrink-0 items-center gap-2.5">
            <Seal className="h-8 w-8" />
            <span className="leading-none">
              <span className="block font-display text-[1.35rem] font-semibold tracking-tight text-white">Ordin</span>
              <span className="mt-0.5 hidden text-[0.68rem] font-medium text-ink-300 sm:block">
                {r ? tr("डिजिटल साक्ष्य अभिलेख", "डिजिटल पुरावा अभिलेख") : "Evidence registry"}
              </span>
            </span>
          </a>

          {reads ? (
            <form method="get" action="/search" role="search" className="ml-2 hidden max-w-xl flex-1 md:block">
              <label className="relative block">
                <span className="sr-only">{r ? tr("खोजें", "शोधा") : "Search"}</span>
                <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" />
                <input
                  name="q" type="search" maxLength={120}
                  placeholder={r ? tr("मुक़दमे और दस्तावेज़ खोजें", "प्रकरणे व दस्तऐवज शोधा") : "Search cases and documents"}
                  className="w-full rounded-xl border border-white/15 bg-white/[0.07] py-2 pl-9 pr-3 text-[0.875rem] text-white placeholder:text-ink-300 backdrop-blur transition focus:border-accent-300/70 focus:bg-white/[0.12] focus:outline-none focus:ring-4 focus:ring-accent-400/20"
                />
              </label>
            </form>
          ) : (
            <div className="flex-1" />
          )}

          <div className="ml-auto flex items-center gap-1">
            {demo && <RoleSwitch demo={demo} />}
            {subject && (
              <a href="/alerts" className="topbar-link relative" aria-label={`${r ? tr("सूचनाएँ", "सूचना") : "Alerts"}${unseen ? tx(", {0} new", unseen) : ""}`}>
                <IconClock className="h-[1.1rem] w-[1.1rem]" />
                <span className="hidden lg:inline">{r ? tr("सूचनाएँ", "सूचना") : "Alerts"}</span>
                {unseen > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 grid h-[1.15rem] min-w-[1.15rem] place-items-center rounded-full bg-danger-500 px-1 text-[0.65rem] font-bold text-white">
                    {unseen > 99 ? "99+" : unseen}
                  </span>
                )}
              </a>
            )}
            <a href="/settings" className="topbar-link hidden sm:inline-flex" title={r ? tr("भाषा", "भाषा") : "Language"}>
              <IconSettings className="h-[1.05rem] w-[1.05rem]" />
              <span className="hidden lg:inline">{languageLabel}</span>
            </a>
            {subject ? (
              <details className="group relative">
                <summary className="flex cursor-pointer items-center gap-2.5 rounded-lg py-1 pl-1 pr-2 transition hover:bg-ink-800">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-accent-400 to-accent-600 text-[0.78rem] font-semibold text-white ring-2 ring-white/15">
                    {initials(subject.display_name)}
                  </span>
                  <span className="hidden min-w-0 text-left leading-tight lg:block">
                    <span className="block max-w-[11rem] truncate text-[0.82rem] font-semibold text-white">{subject.display_name}</span>
                    <span className="block max-w-[11rem] truncate text-[0.7rem] text-ink-300">{subject.title}</span>
                  </span>
                  <IconChevron className="hidden h-4 w-4 rotate-90 text-ink-300 transition group-open:-rotate-90 lg:block" />
                </summary>
                <div className="absolute right-0 z-40 mt-2 w-72 overflow-hidden rounded-2xl border border-paper-300 bg-white text-ink-900 shadow-lift">
                  <div className="hero-ink px-4 py-4 text-white">
                    <p className="font-display text-[1.05rem] font-semibold">{subject.display_name}</p>
                    <p className="text-[0.8rem] text-ink-200">{subject.title}</p>
                    <div className="mt-2.5 flex items-center justify-between text-[0.72rem] text-ink-200">
                      <span className="flex items-center gap-2">
                        {r ? tr(`सुरक्षा स्तर ${subject.clearance_level}`, `सुरक्षा स्तर ${subject.clearance_level}`) : `Clearance level ${subject.clearance_level}`}
                        <ClearancePips level={subject.clearance_level} dark />
                      </span>
                      <span className="chip-verified">{r ? tr("सत्र सक्रिय", "साइन इन केलेले") : "Signed in"}</span>
                    </div>
                  </div>
                  <div className="p-1.5">
                    <a href="/settings" className="nav-item">
                      <IconSettings className="h-4 w-4 text-ink-400" />
                      <span>{r ? tr("सेटिंग्स और भाषा", "सेटिंग्ज व भाषा") : "Settings and language"}</span>
                    </a>
                    {subject.is_administrative && (
                      <a href="/admin" className="nav-item">
                        <IconLock className="h-4 w-4 text-ink-400" />
                        <span>{r ? tr("प्रशासन", "प्रशासन") : "Administration"}</span>
                      </a>
                    )}
                  </div>
                  <form method="post" action="/actions/session" className="border-t border-paper-300 p-1.5">
                    <input type="hidden" name="end" value="1" />
                    <input type="hidden" name="next" value="/login" />
                    <button type="submit" className="nav-item w-full text-danger-700 hover:bg-danger-50 hover:text-danger-700">
                      <IconLogout className="h-4 w-4" /> {r ? tr("साइन आउट", "साइन आउट") : "Sign out"}
                    </button>
                  </form>
                </div>
              </details>
            ) : (
              <a href="/login" className="btn-accent ml-1 px-3 py-1.5 text-[0.8rem]">{r ? tr("साइन इन", "साइन इन") : "Sign in"}</a>
            )}
          </div>
        </div>
        {/* What this build actually is, said once on every page: no claimed integration,
            compliance or endorsement (ADR 0032). */}
        <div className="specimen-tape">
          {r ? tr("नमूना अभिलेख — वास्तविक रिकॉर्ड नहीं", "नमुना अभिलेख — खरा अभिलेख नाही") : "Specimen data — not a real record"}
          <span className="hidden sm:inline">· {r ? tr("प्रोटोटाइप", "प्रोटोटाइप") : "Prototype"}</span>
        </div>
      </header>

      <div className="md:grid md:grid-cols-[16.5rem_minmax(0,1fr)]">
        <aside className="sidebar hidden md:block">
          <nav className="sticky top-[6.1rem] max-h-[calc(100vh-6.1rem)] space-y-0.5 overflow-y-auto px-3 py-4" aria-label={tx("Primary")}>
            <WorkspaceNav active={active} isAdmin={Boolean(subject?.is_administrative)} isReviewer={Boolean(subject?.is_reviewer)} canUpload={Boolean(subject?.capabilities?.includes("document.upload"))} keeper={Boolean(subject?.capabilities?.includes("custody.keep"))} examiner={Boolean(subject?.capabilities?.includes("custody.examine"))} court={Boolean(subject?.capabilities?.includes("case.bundle.read"))} auditor={Boolean(subject?.capabilities?.includes("audit.read"))} exploring={Boolean(subject?.exploring)} unseen={unseen} lang={lang} />
          </nav>
        </aside>
        <main className="min-w-0">
          <ViewAsBanner subject={subject} />
          <div className="min-h-[calc(100vh-6.1rem)] pb-16">{children}</div>
        </main>
      </div>

      <VoiceAssistant
        lang={lang}
        briefing={
          voice?.briefing ?? {
            en: `Ordin, signed in as ${subject?.display_name ?? "nobody"}. Nothing selected.`,
            hi: `Ordin, ${subject?.display_name ?? "कोई नहीं"} के रूप में साइन इन। कुछ भी चुना नहीं गया है।`,
            mr: `Ordin, ${subject?.display_name ?? "कोणीही नाही"} म्हणून साइन इन. काहीही निवडलेले नाही.`,
          }
        }
        commands={[
          ...(voice?.commands ?? []),
          { phrase: "case files", aliases: ["go to cases", "open cases"], href: "/", label: tx("Case files") },
          { phrase: "sentinel", aliases: ["security", "run sentinel"], href: "/sentinel", label: tx("Sentinel") },
          { phrase: "system health", aliases: ["health"], href: "/health", label: tx("System health") },
          { phrase: "stop", aliases: ["quiet", "be quiet"], cancel: true, label: tx("Stop speaking") },
        ]}
      />
    </div>
  );
}

/** Page header: breadcrumb, eyebrow, title, optional meta line and right-hand actions. */
export async function PageHeader({
  eyebrow, title, hindi, marathi, meta, actions, crumbs, lang: explicitLang,
}: {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  /** The regional line beneath the title; `marathi` is used for a Marathi reader when given. */
  hindi?: string;
  marathi?: string;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  crumbs?: { label: string; href?: string }[];
  lang?: Language;
}) {
  const jar = await cookies();
  const lang = explicitLang || parseLanguage(jar.get("ordin_lang")?.value);
  const r = regional(lang);
  const line = r === "mr" ? marathi ?? hindi : hindi;
  const showHindi = Boolean(r) && Boolean(line);

  return (
    <header className="relative overflow-hidden border-b border-paper-300/80 bg-gradient-to-b from-white to-paper-100">
      <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-accent-200/30 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -left-16 top-8 h-56 w-56 rounded-full bg-sky-200/20 blur-3xl" />
      <div className="relative mx-auto max-w-[88rem] px-6 py-7 lg:px-10">
        {crumbs && (
          <nav aria-label={tx("Breadcrumb")} className="mb-2 flex items-center gap-1.5 text-[0.8rem] text-ink-500">
            {crumbs.map((c, i) => (
              <span key={i} className="flex items-center gap-1.5">
                {c.href ? (
                  <a href={c.href} className="font-medium text-ink-600 underline-offset-4 hover:text-accent-700 hover:underline">{c.label}</a>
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
            {showHindi && line && (
              <p lang={r ?? undefined} className="hi mt-1 text-base text-ink-500">
                {line}
              </p>
            )}
            {meta && <div className="mt-1.5 max-w-3xl text-[0.9rem] leading-relaxed text-ink-500">{meta}</div>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      </div>
    </header>
  );
}
