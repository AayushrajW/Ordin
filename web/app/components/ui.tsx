/**
 * Small presentational pieces shared by the screens. Server components, no state.
 */
import { IconAlert, IconCheck, IconClock, IconDoc, IconLock, IconX } from "./icons";
import { isRegionalOnly, regional, type Language } from "../lib/i18n";

/** Generic procedural stages — placeholders pending a statutory citation (ADR 0008). */
export const STATES = [
  { key: "registered", label: "Registered" },
  { key: "under_investigation", label: "Investigation" },
  { key: "filed", label: "Filed" },
  { key: "in_trial", label: "Trial" },
  { key: "closed", label: "Closed" },
] as const;

// Plain Hindi for the same generic placeholder stages - ordinary words, not statutory
// terms, because the stages themselves are placeholders (ADR 0008).
// Marathi likewise, ordinary words (ADR 0045; docs/I18N-REVIEW.md).
const STATE_REGIONAL: Record<"hi" | "mr", Record<string, string>> = {
  hi: { registered: "पंजीकृत", under_investigation: "विवेचना", filed: "दाखिल", in_trial: "विचारण", closed: "बंद" },
  mr: { registered: "नोंदवलेले", under_investigation: "तपास", filed: "दाखल", in_trial: "खटला", closed: "बंद" },
};

/** The stage in the reader's language: regional only where they chose a regional language alone. */
export function stateLabel(key: string, lang: Language = "en"): string {
  const r = regional(lang);
  if (r && isRegionalOnly(lang) && STATE_REGIONAL[r][key]) return STATE_REGIONAL[r][key];
  return STATES.find((s) => s.key === key)?.label ?? key.replace(/_/g, " ");
}

export function StateRail({ state, compact = false }: { state: string; compact?: boolean }) {
  const index = STATES.findIndex((s) => s.key === state);
  return (
    <ol
      className={`flex flex-wrap items-center ${compact ? "gap-1" : "gap-3"}`}
      aria-label={`Stage: ${stateLabel(state)}`}
    >
      {STATES.map((s, i) => {
        const done = i < index;
        const here = i === index;
        return (
          <li key={s.key} className="flex items-center gap-1.5" aria-current={here ? "step" : undefined}>
            <span
              className={`block rounded-full transition ${compact ? "h-1.5 w-5" : "h-1.5 w-8"} ${
                here ? "bg-accent-600" : done ? "bg-ink-600" : "bg-paper-300"
              }`}
            />
            {!compact && (
              <span
                className={`hidden text-[0.72rem] font-semibold sm:inline ${
                  here ? "text-ink-900" : done ? "text-ink-600" : "text-ink-400"
                }`}
              >
                {s.label}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function SealedTag() {
  return (
    <span className="chip-danger">
      <IconLock className="h-3 w-3" /> Sealed
    </span>
  );
}

export function relative(iso: string | null, now = Date.now()): string {
  if (!iso) return "";
  const ms = new Date(iso).getTime() - now;
  const future = ms > 0;
  const mins = Math.round(Math.abs(ms) / 60000);
  const text =
    mins < 1 ? "moments" : mins < 60 ? `${mins} min` : mins < 60 * 48 ? `${Math.round(mins / 60)} h` : `${Math.round(mins / 1440)} days`;
  return future ? `in ${text}` : `${text} ago`;
}

/** India Standard Time: what the clock on a station wall says. The API stores UTC. */
export function when(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false,
    timeZone: "Asia/Kolkata",
  }) + " IST";
}

export function Stat({
  label, value, hint, tone = "ink", tile, icon,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: "ink" | "accent" | "caution" | "verified";
  /** An area tile class (e.g. "tile-lab"), so a number carries the colour of where it lives. */
  tile?: string;
  /** The icon drawn in the tile; a tile without one shows a small dot. */
  icon?: React.ReactNode;
}) {
  const accent = {
    ink: "text-ink-900",
    accent: "text-accent-600",
    caution: "text-caution-600",
    verified: "text-verified-600",
  }[tone];
  return (
    <div className="surface group relative overflow-hidden px-5 py-4 transition duration-200 hover:-translate-y-0.5 hover:shadow-lift">
      <div aria-hidden className="pointer-events-none absolute -right-10 -top-10 h-24 w-24 rounded-full bg-paper-200/70 blur-2xl transition group-hover:bg-accent-100/60" />
      <div className="relative flex items-start justify-between gap-3">
        <p className="eyebrow">{label}</p>
        {(tile || icon) && (
          <span className={`${tile ?? "tile-cases"} h-9 w-9 shadow-card`}>
            {icon ?? <span className="dot bg-current" />}
          </span>
        )}
      </div>
      <p className={`num relative mt-2 font-display text-[1.75rem] font-semibold leading-none tracking-tight sm:text-[2.1rem] ${accent}`}>{value}</p>
      {hint && <p className="relative mt-2 text-[0.75rem] leading-snug text-ink-500">{hint}</p>}
    </div>
  );
}

/** A page title led by its area tile, so each part of Ordin opens in its own colour. */
export function AreaTitle({ tile, icon, children }: { tile: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <span className="flex items-center gap-4">
      <span className={`${tile} h-12 w-12 rounded-2xl shadow-card ring-1 ring-white/60`}>{icon}</span>
      <span className="min-w-0">{children}</span>
    </span>
  );
}

export function Notice({
  tone, title, children,
}: { tone: "danger" | "caution" | "verified" | "signal"; title: string; children?: React.ReactNode }) {
  const styles = {
    danger: "border-danger-100 bg-danger-50/80 text-danger-700 before:bg-danger-500",
    caution: "border-caution-100 bg-caution-50/80 text-caution-700 before:bg-caution-400",
    verified: "border-verified-100 bg-verified-50/80 text-verified-700 before:bg-verified-500",
    signal: "border-signal-100 bg-signal-50/80 text-signal-700 before:bg-signal-500",
  }[tone];
  const iconTone = {
    danger: "bg-danger-100 text-danger-700",
    caution: "bg-caution-100 text-caution-700",
    verified: "bg-verified-100 text-verified-700",
    signal: "bg-signal-100 text-signal-700",
  }[tone];
  const icon = { danger: <IconX />, caution: <IconAlert />, verified: <IconCheck />, signal: <IconClock /> }[tone];
  return (
    <div role={tone === "danger" ? "alert" : "status"}
         className={`relative flex gap-3 overflow-hidden rounded-2xl border py-3.5 pl-5 pr-4 text-sm shadow-card before:absolute before:inset-y-0 before:left-0 before:w-1 before:content-[''] ${styles}`}>
      <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${iconTone}`}>{icon}</span>
      <div className="min-w-0 pt-0.5">
        <p className="font-semibold">{title}</p>
        {children && <div className="mt-0.5 text-[0.8125rem] opacity-90">{children}</div>}
      </div>
    </div>
  );
}

/**
 * One label in the reader's language (ADR 0045): English, Hindi, Marathi, or English with
 * either beneath it. Every use passes all three; tests/test_i18n_marathi.py checks.
 */
export function Bi({ en, hi, mr, lang = "en", className = "" }: { en: string; hi: string; mr: string; lang?: Language; className?: string }) {
  const r = regional(lang);
  if (!r) return <span className={className}>{en}</span>;
  const text = r === "mr" ? mr : hi;
  if (isRegionalOnly(lang)) return <span lang={r} className={`hi ${className}`}>{text}</span>;
  return (
    <span className={`inline-flex flex-col ${className}`}>
      <span>{en}</span>
      <span lang={r} className="hi mt-0.5 text-[0.72em] font-normal normal-case tracking-normal opacity-80">
        {text}
      </span>
    </span>
  );
}

/** Collapse architecture copy so the workflow is what the screenshot shows. */
export function TechnicalDetails({
  summary = "Technical details",
  children,
}: { summary?: string; children: React.ReactNode }) {
  return (
    <details className="surface-quiet px-4 py-3">
      <summary className="cursor-pointer text-[0.8125rem] font-semibold text-ink-700">
        {summary}
      </summary>
      <div className="mt-2 text-[0.8125rem] leading-relaxed text-ink-600">{children}</div>
    </details>
  );
}

/** Derived chips — never a numeric “trust score”. */
export function TrustStrip({
  integrity,
  disclosure,
  sealed,
  disposed,
}: {
  integrity?: "VERIFIED" | "MISMATCH" | "DISPOSED_ANCHOR_ONLY" | "PENDING" | "UNAVAILABLE" | null;
  disclosure?: "original" | "redacted" | "masked" | "none" | null;
  sealed?: boolean;
  disposed?: boolean;
}) {
  const ok = integrity === "VERIFIED";
  return (
    <div className="trust-strip" role="group" aria-label="Record state">
      {ok && <span className="chip-verified"><IconCheck className="h-3 w-3" /> Verified</span>}
      {integrity === "PENDING" && <span className="chip-signal"><IconClock className="h-3 w-3" /> Pending anchor</span>}
      {integrity === "MISMATCH" && <span className="chip-danger"><IconX className="h-3 w-3" /> Integrity exception</span>}
      {integrity === "DISPOSED_ANCHOR_ONLY" || disposed ? (
        <span className="chip-draft"><IconLock className="h-3 w-3" /> Disposed · anchor only</span>
      ) : null}

      {disclosure === "original" && <span className="chip-draft">Originals</span>}
      {disclosure === "masked" && <span className="chip-danger"><IconLock className="h-3 w-3" /> Protected identity</span>}
      {disclosure === "redacted" && <span className="chip-signal"><IconLock className="h-3 w-3" /> Derivatives only</span>}
      {sealed && <span className="chip-danger"><IconLock className="h-3 w-3" /> Restricted</span>}
    </div>
  );
}

export function Empty({ title, icon, children }: { title: string; icon?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="panel relative grid place-items-center overflow-hidden px-6 py-14 text-center">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_70%_at_50%_0%,rgba(239,106,30,0.06),transparent_70%)]" />
      <div className="relative mx-auto max-w-md">
        <span className="relative mx-auto mb-4 grid h-16 w-16 place-items-center">
          <span aria-hidden className="absolute inset-0 rounded-full bg-gradient-to-br from-paper-200 to-ink-100" />
          <span aria-hidden className="absolute inset-2 rounded-full border border-dashed border-ink-200" />
          <span className="relative grid h-9 w-9 place-items-center rounded-full bg-white text-ink-500 shadow-card">
            {icon ?? <IconDoc className="h-5 w-5" />}
          </span>
        </span>
        <p className="section-title">{title}</p>
        {children && <div className="mt-2 text-sm leading-relaxed text-ink-500">{children}</div>}
      </div>
    </div>
  );
}

/** A thin confidence bar. Tone follows the threshold the consistency engine uses. */
export function Confidence({ value, label = "OCR" }: { value: number | null; label?: string }) {
  if (value === null) {
    return <span className="text-[0.75rem] text-ink-500">{label} n/a</span>;
  }
  const pct = Math.round(value * 100);
  const tone = value >= 0.9 ? "bg-verified-500" : value >= 0.8 ? "bg-caution-400" : "bg-danger-500";
  return (
    <span className="inline-flex items-center gap-2" title={`${label} confidence ${pct}%`}>
      <span className="h-1 w-14 overflow-hidden rounded-full bg-paper-200">
        <span className={`block h-full ${tone}`} style={{ width: `${pct}%` }} />
      </span>
      <span className="num text-[0.75rem] text-ink-500">{label} {pct}%</span>
    </span>
  );
}
