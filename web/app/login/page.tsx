/**
 * Sign in.
 *
 * The form is a plain post to `/actions/auth` and works with scripting disabled
 * (ADR 0018). The only client-side JavaScript on the page is the password reveal
 * toggle, which appears after hydration and is absent rather than inert without it.
 *
 * The failure text is one sentence whatever went wrong, because the API returns one
 * response whatever went wrong: distinguishing "no such account" from "wrong password"
 * answers *does this person work here* to somebody who has proved nothing.
 */
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { PasskeySignIn } from "../components/PasskeyButtons";
import PasswordField from "../components/PasswordField";
import { AuthCard, AuthShell, BrandPanel, type BrandPoint } from "../components/RecoveryForms";
import { IconArrowRight, IconChain, IconEye, IconLock } from "../components/icons";
import { authStatus, currentSubject } from "../lib/api";
import { parseLanguage, pick, regional, regionalText } from "../lib/i18n";
import { loadLanguage, msg, rich, tx } from "../lib/tr";

export const dynamic = "force-dynamic";

const MESSAGES: Record<string, string> = {
  expired: msg("The fingerprint step timed out. Sign in again."),
  code: msg("That backup code was not accepted. Sign in again and use another one."),
  refused: msg("Those credentials do not match an account."),
  // Not "from this address": logins reach the API through the web server, so the
  // limiter sees one address for every browser.
  throttled: msg("Too many sign-in attempts. Wait a minute and try again."),
  unreachable: msg("The server is not reachable. Nothing was sent."),
};

// **The sign-in page was the least honest screen in the build**, which is the worst
// place for it: it is the first thing anyone reads and nothing on it had been
// through a code path. "Direct interoperability with CCTNS & ICJS" and "Full
// statutory compliance under the BNSS" were both untrue - nothing in this build
// calls an external system (invariant 11), so there is no interoperability with anything -
// "admissible in high courts" claimed a judicial finding, "immutable" and
// "tamper-proof" overstate a hash chain that detects alteration rather than
// preventing it, "Military-grade" is marketing, "zero plaintext exposure" is false
// of any system that serves the bytes back, and there are no warrants in this
// model at all. Each line below now describes something that exists in the code.
const ASSURANCES: BrandPoint[] = [
  {
    tile: "tile-cases",
    icon: <IconLock className="h-[18px] w-[18px]" />,
    title: msg("Access decided per request"),
    // Purpose is recorded on a grant and shown, but no predicate reads it. And a
    // single-document route decides per request in Python after finding the row's
    // case, rather than inside the query; its 404 is uniform, so nothing leaks.
    body: msg("Post, organization, jurisdiction, case designation, clearance and grant expiry are re-checked on every request — inside the query for every list, count, search and export, and as a fresh decision for a single document. A grant's purpose is recorded, not tested."),
  },
  {
    tile: "tile-assurance",
    icon: <IconLock className="h-[18px] w-[18px]" />,
    title: msg("Argon2id passwords, AES-256-GCM blobs"),
    // Blobs are encrypted only when ORDIN_MASTER_KEY is set; without it they are
    // written in plaintext (api/config.py), which is the development default.
    body: msg("Passwords are hashed with Argon2id, and evidence blobs are encrypted at rest with envelope encryption when a master key is configured — using established libraries only."),
  },
  {
    tile: "tile-audit",
    icon: <IconChain className="h-[18px] w-[18px]" />,
    title: msg("Append-only hash-chained audit"),
    // Not "every view": the OCR-text and field reads write no audit row.
    body: msg("Every rendered page view, field commit and upload appends a row that commits to the one before it. The application's database role holds no UPDATE or DELETE grant on it."),
  },
  {
    tile: "tile-lab",
    icon: <IconEye className="h-[18px] w-[18px]" />,
    title: msg("Works offline"),
    body: msg("No external network calls by default, no cloud account and no paid API. Four containers on one machine."),
  },
];

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; created?: string; reset?: string }>;
}) {
  await loadLanguage();
  const { error, created, reset } = await searchParams;

  const subject = await currentSubject();
  if (subject) redirect("/");
  const status = await authStatus();
  if (status?.authenticated && status.must_change_password) redirect("/account/password");
  if (status?.authenticated && status.awaiting_placement) redirect("/awaiting-placement");

  const jar = await cookies();
  const lang = parseLanguage(jar.get("ordin_lang")?.value);
  const r = regional(lang);

  return (
    <AuthShell
      brand={
        <BrandPanel
          headlineAs="h1"
          points={ASSURANCES}
          pointsCompact={false}
          badge={
            /* This chip read "Government of India · Ministry of Home Affairs · CCTNS
               Integrated" — a government masthead over a student prototype, which is
               impersonation whatever the intent, and an integration claim besides. */
            <p className="inline-flex w-fit items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-1.5 text-[0.75rem] font-medium text-ink-100">
              <span className="h-1.5 w-1.5 rounded-full bg-accent-400" aria-hidden />
              {tx("Prototype · Specimen data · Not a government system")}
            </p>
          }
          footnote={tx("Every stand-in in this build declares its own maturity. The signer is a soft HMAC, and the anchor store is a hash chain in this system's own database.")}
        >
          {r && (
            <>
              <p lang={r} className="hi mt-3 text-lg text-ink-200">
                {regionalText({ en: "The record of the case, and whether it still verifies.", hi: "मुक़दमे का अभिलेख, और क्या वह अब भी सत्यापित होता है।", mr: "प्रकरणाचा अभिलेख, आणि तो अजूनही पडताळला जातो का." }, r)}
              </p>
              <p lang={r} className="hi mt-1 text-[0.8rem] text-ink-200">
                {regionalText({ en: "Digital evidence archive", hi: "डिजिटल साक्ष्य अभिलेखागार", mr: "डिजिटल पुरावा अभिलेखागार" }, r)}
              </p>
            </>
          )}
        </BrandPanel>
      }
    >
      <AuthCard
        eyebrow={tx("Officer access")}
        title={tx("Officer sign-in")}
        titleAs="h2"
        tile="tile-cases"
        icon={<IconLock className="h-5 w-5" />}
        intro={
          <>
            {r && (
              <p lang={r} className="hi mt-1 text-base text-ink-500">
                {regionalText({ en: "Officer secure sign-in", hi: "अधिकारी सुरक्षित प्रवेश", mr: "अधिकाऱ्यांसाठी सुरक्षित प्रवेश" }, r)}
              </p>
            )}
            <p className="mt-2 text-sm leading-relaxed text-ink-500">
              {tx("Sign in with the email address and password an administrator placed on your account.")}
            </p>
          </>
        }
      >
        {created && (
          <p className="rounded-xl border-l-4 border-verified-500 bg-verified-50 px-4 py-3 text-[0.8125rem] leading-relaxed text-verified-700">
            {tx("Account created. An administrator has to place it before it can open anything — sign in now to check its status.")}
          </p>
        )}
        {reset && (
          <p className="rounded-xl border-l-4 border-verified-500 bg-verified-50 px-4 py-3 text-[0.8125rem] leading-relaxed text-verified-700">
            {tx("Password changed. Sign in with the new one.")}
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="rounded-xl border-l-4 border-danger-500 bg-danger-50 px-4 py-3 text-[0.8125rem] leading-relaxed text-danger-700"
          >
            {tx(MESSAGES[error] ?? MESSAGES.refused)}
          </p>
        )}

        <form method="post" action="/actions/auth" className="space-y-4">
          <input type="hidden" name="mode" value="login" />
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-ink-700">
              {tx("Departmental email")}
            </span>
            <input
              type="email"
              name="email"
              required
              autoComplete="username"
              placeholder="officer@mumbaipolice.invalid"
              className="field w-full"
            />
          </label>

          <PasswordField autoComplete="current-password" />
          <p className="-mt-2 text-right text-[0.8125rem]">
            <a href="/forgot" className="font-medium text-ink-500 underline-offset-2 hover:text-ink-900 hover:underline">{tx("Forgot password?")}</a>
          </p>

          <button type="submit" className="btn-primary w-full justify-center py-3 text-[0.95rem]">
            {pick({ en: "Sign in", hi: "प्रवेश करें", mr: "प्रवेश करा" }, lang)}
            <IconArrowRight className="h-4 w-4" />
          </button>
        </form>

        {/* ADR 0036: the device checks the fingerprint; Ordin never sees it. */}
        <div>
          <div className="flex items-center gap-3 font-mono text-[0.68rem] uppercase tracking-[0.12em] text-ink-400">
            <span className="h-px flex-1 bg-paper-300" />{" "}{tx("or")}{" "}<span className="h-px flex-1 bg-paper-300" />
          </div>
          <PasskeySignIn />
        </div>

        <p className="rounded-2xl bg-paper-200/70 px-4 py-3.5 text-[0.8125rem] text-ink-500">
          {rich("No account? {0}", <Link
            href="/signup"
            className="font-semibold text-ink-900 underline underline-offset-2 hover:text-accent-700"
          >
            {tx("Request departmental access")}
          </Link>)}
        </p>
      </AuthCard>
    </AuthShell>
  );
}
