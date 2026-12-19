/**
 * Account recovery forms (slice 13). Plain form posts to /actions/account; the API
 * checks everything. Shared by Settings, the forced-change page and the reset page.
 *
 * Also the frame every sign-in screen shares: a deep indigo brand panel (authority,
 * trust) beside an ivory working side holding one white form card. Saffron appears
 * only on the submit button and the one emphasised phrase. Purely presentational - no
 * script, so it renders complete with scripting disabled.
 */
import type { ReactNode } from "react";

import { IconChain, IconEye, IconLock, IconRedact, Seal } from "./icons";
import PasswordField from "./PasswordField";
import { msg, rich, tx } from "../lib/tr";

export const RECOVERY_ERRORS: Record<string, string> = {
  current_password_wrong: msg("Your current password was not right. Nothing changed."),
  password_unchanged: msg("The new password must differ from the current one."),
  weak: msg("That password is too short - at least 12 characters. Length is the only rule."),
  mismatch: msg("The two new passwords do not match."),
  unreachable: msg("The server did not respond. Nothing changed."),
  invalid: msg("That reset link has expired or was already used. Ask for a new one."),
  refused: msg("That was refused. Nothing changed."),
};

export function ChangePasswordForm({ next, temporary = false }: { next: string; temporary?: boolean }) {
  return (
    <form method="post" action="/actions/account" className="space-y-4">
      <input type="hidden" name="intent" value="password" />
      <input type="hidden" name="next" value={next} />
      <PasswordField name="current_password" label={temporary ? tx("Temporary password") : tx("Current password")}
                     autoComplete="current-password" />
      <PasswordField name="new_password" label={tx("New password")} autoComplete="new-password" minLength={12}
                     hint={tx("At least 12 characters. A long phrase is easier to remember and harder to guess.")} />
      <PasswordField name="confirm_password" label={tx("New password again")} autoComplete="new-password" minLength={12} />
      <button type="submit" className="btn-primary w-full justify-center py-3">
        {temporary ? tx("Set my password") : tx("Change password")}
      </button>
      <p className="flex items-start gap-2 text-[0.75rem] leading-snug text-ink-500">
        <IconLock className="mt-px h-3.5 w-3.5 shrink-0 text-ink-400" />
        {tx("Changing it signs out every other device using this account.")}
      </p>
    </form>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  return (
    <form method="post" action="/actions/account" className="space-y-4">
      <input type="hidden" name="intent" value="reset" />
      <input type="hidden" name="token" value={token} />
      <PasswordField name="new_password" label={tx("New password")} autoComplete="new-password" minLength={12}
                     hint={tx("At least 12 characters.")} />
      <PasswordField name="confirm_password" label={tx("New password again")} autoComplete="new-password" minLength={12} />
      <button type="submit" className="btn-primary w-full justify-center py-3">{tx("Set new password")}</button>
    </form>
  );
}

/* --- the shared sign-in frame --------------------------------------------------- */

export type BrandPoint = {
  /** One of the area tile classes from globals.css, e.g. "tile-cases". */
  tile: string;
  icon: ReactNode;
  title: string;
  body: string;
};

// Each line describes something that exists in the code (ADR 0032). Short on purpose:
// the sign-in page carries the long, carefully qualified versions.
export const BRAND_POINTS: BrandPoint[] = [
  {
    tile: "tile-cases",
    icon: <IconLock className="h-[18px] w-[18px]" />,
    title: msg("Access follows the posting"),
    body: msg("Who may open a case is re-decided on every request, from the post you hold."),
  },
  {
    tile: "tile-audit",
    icon: <IconChain className="h-[18px] w-[18px]" />,
    title: msg("A hash-chained audit trail"),
    body: msg("Uploads, page views and field commits append rows that commit to the one before."),
  },
  {
    tile: "tile-documents",
    icon: <IconRedact className="h-[18px] w-[18px]" />,
    title: msg("Redaction that removes"),
    body: msg("Regions are burned into the page and the text layer stripped - never a blur."),
  },
  {
    tile: "tile-lab",
    icon: <IconEye className="h-[18px] w-[18px]" />,
    title: msg("Runs on one machine"),
    body: msg("No external network calls by default, no cloud account and no paid API."),
  },
];

// True facts of the build, not usage figures: five integrity states (CLAUDE.md
// invariant 5), four document levels L0-L3, four containers.
const BUILD_FACTS: { value: string; label: string }[] = [
  { value: "5", label: msg("integrity states") },
  { value: "L0–L3", label: msg("document levels") },
  { value: "4", label: msg("containers, offline") },
];

function Wordmark({ compact = false, href }: { compact?: boolean; href?: string }) {
  const Tag = href ? "a" : "span";
  return (
    <Tag {...(href ? { href } : {})} className="flex items-center gap-3 rounded-2xl">
      <span className="grid place-items-center rounded-2xl bg-white/5 p-1 ring-1 ring-inset ring-white/10">
        <Seal className={compact ? "h-8 w-8" : "h-10 w-10"} />
      </span>
      <span>
        <span className={`block font-display font-semibold leading-none tracking-tight text-white ${compact ? "text-xl" : "text-[1.6rem]"}`}>
          Ordin
        </span>
        <span className="mt-1 block font-mono text-[0.64rem] font-medium uppercase tracking-eyebrow text-accent-200">
          {tx("Evidence registry")}
        </span>
      </span>
    </Tag>
  );
}

function AboutLink() {
  return (
    <a
      href="/welcome"
      className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 text-[0.78rem] font-medium text-white transition hover:border-white/30 hover:bg-white/10"
    >
      {rich("About Ordin {0}", <span aria-hidden>&rarr;</span>)}
    </a>
  );
}

/**
 * The indigo brand panel. On a phone it collapses to a compact header: the mark and
 * the About link. Everything below it is for a wide screen.
 */
export function BrandPanel({
  headline,
  lead,
  points = BRAND_POINTS,
  badge,
  children,
  footnote,
  pointsCompact = true,
  headlineAs: Headline = "p",
  homeHref,
}: {
  headline?: ReactNode;
  lead?: ReactNode;
  points?: BrandPoint[];
  badge?: ReactNode;
  children?: ReactNode;
  footnote?: ReactNode;
  pointsCompact?: boolean;
  /** "h1" when the panel carries the page's main heading; otherwise the card does. */
  headlineAs?: "h1" | "p";
  /** Makes the mark a link, where the page it replaces had one. */
  homeHref?: string;
}) {
  return (
    <aside className="hero-ink">
      <div className="hero-grid pointer-events-none absolute inset-0" aria-hidden />
      <div className="pointer-events-none absolute -right-24 top-1/3 h-72 w-72 rounded-full bg-accent-500/10 blur-3xl" aria-hidden />

      {/* Compact header for narrow screens. */}
      <div className="relative flex items-center justify-between gap-4 px-5 py-4 lg:hidden">
        <Wordmark compact href={homeHref} />
        <AboutLink />
      </div>

      <div className="relative hidden h-full min-h-screen flex-col px-12 py-12 lg:flex xl:px-16">
        <div className="flex items-center justify-between gap-4">
          <Wordmark href={homeHref} />
          <AboutLink />
        </div>

        <div className="my-auto max-w-xl py-12">
          {badge}
          <Headline className="mt-6 font-display text-[2.75rem] font-medium leading-[1.06] tracking-[-0.02em] text-white xl:text-[3.1rem]">
            {headline ?? (
              <>
                {rich("The case record, {0}", <span className="em text-accent-300">{tx("and whether it still verifies.")}</span>)}
              </>
            )}
          </Headline>
          {children}
          <p className="mt-5 max-w-md text-[0.98rem] leading-relaxed text-ink-200">
            {lead ??
              tx("A case record that keeps each document's digest, re-decides who may see it on every request, and reports what still matches — or plainly what does not.")}
          </p>

          <ul className={`mt-10 grid gap-3 ${pointsCompact ? "sm:grid-cols-2" : ""}`}>
            {points.map((p) => (
              <li
                key={p.title}
                className="animate-rise flex gap-3.5 rounded-2xl border border-white/10 bg-white/[0.04] p-4 backdrop-blur-sm"
              >
                <span className={`${p.tile} h-10 w-10`}>{p.icon}</span>
                <span className="min-w-0">
                  <span className="block text-[0.9rem] font-semibold text-white">{tx(p.title)}</span>
                  <span className="mt-1 block text-[0.8rem] leading-relaxed text-ink-200">{tx(p.body)}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <dl className="grid grid-cols-3 divide-x divide-white/10 rounded-2xl border border-white/10 bg-white/[0.03]">
            {BUILD_FACTS.map((f) => (
              <div key={f.label} className="px-5 py-4">
                <dt className="sr-only">{tx(f.label)}</dt>
                <dd className="font-display text-[1.6rem] font-medium leading-none text-white">{f.value}</dd>
                <dd className="mt-1.5 font-mono text-[0.64rem] uppercase tracking-[0.12em] text-ink-200">{tx(f.label)}</dd>
              </div>
            ))}
          </dl>
          {footnote && <p className="mt-5 text-[0.75rem] leading-relaxed text-ink-200">{footnote}</p>}
        </div>
      </div>
    </aside>
  );
}

/**
 * The split page: brand panel on the left, the ivory working side on the right with
 * its content centred. `brand` overrides the panel's copy where a page needs its own.
 */
export function AuthShell({
  children,
  brand,
}: {
  children: ReactNode;
  brand?: ReactNode;
}) {
  return (
    <main className="grid min-h-screen bg-paper lg:grid-cols-[1.1fr_1fr]">
      {brand ?? <BrandPanel />}
      <section className="relative flex items-center overflow-hidden px-5 py-10 sm:px-8 lg:px-14 lg:py-14">
        <div className="pointer-events-none absolute -right-32 -top-32 h-80 w-80 rounded-full bg-accent-100/50 blur-3xl" aria-hidden />
        <div className="pointer-events-none absolute -bottom-40 -left-24 h-96 w-96 rounded-full bg-ink-100/70 blur-3xl" aria-hidden />
        <div className="relative mx-auto w-full max-w-[28rem]">{children}</div>
      </section>
    </main>
  );
}

/** The white rounded card on the ivory side. */
export function AuthCard({
  eyebrow,
  title,
  tile,
  icon,
  intro,
  titleAs: Title = "h1",
  children,
}: {
  titleAs?: "h1" | "h2";
  eyebrow: ReactNode;
  title: ReactNode;
  tile?: string;
  icon?: ReactNode;
  intro?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="animate-rise rounded-3xl border border-paper-300/80 bg-white px-7 py-8 shadow-lift sm:px-9 sm:py-10">
      <div className="flex items-center gap-3">
        {icon && <span className={`${tile ?? "tile-cases"} h-10 w-10`}>{icon}</span>}
        <p className="eyebrow">{eyebrow}</p>
      </div>
      <Title className="page-title mt-4 text-[2rem]">{title}</Title>
      {intro}
      <div className="mt-6 space-y-5">{children}</div>
    </div>
  );
}

/** The frame the recovery screens share. */
export function AuthFrame({ eyebrow, title, children }: { eyebrow: string; title: string; children: React.ReactNode }) {
  return (
    <AuthShell brand={<BrandPanel homeHref="/login" />}>
      <AuthCard eyebrow={eyebrow} title={title} tile="tile-cases" icon={<IconLock className="h-5 w-5" />}>
        {children}
      </AuthCard>
    </AuthShell>
  );
}
