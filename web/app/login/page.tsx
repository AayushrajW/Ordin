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
import { IconChain, IconEye, IconLock, Seal } from "../components/icons";
import { authStatus, currentSubject } from "../lib/api";
import type { Language } from "../lib/i18n";

export const dynamic = "force-dynamic";

const MESSAGES: Record<string, string> = {
  expired: "The fingerprint step timed out. Sign in again.",
  code: "That backup code was not accepted. Sign in again and use another one.",
  refused: "Those credentials do not match an account.",
  // Not "from this address": logins reach the API through the web server, so the
  // limiter sees one address for every browser.
  throttled: "Too many sign-in attempts. Wait a minute and try again.",
  unreachable: "The server is not reachable. Nothing was sent.",
};

// **The sign-in page was the least honest screen in the build**, which is the worst
// place for it: it is the first thing a judge reads and nothing on it had been
// through a code path. "Direct interoperability with CCTNS & ICJS" and "Full
// statutory compliance under the BNSS" were both untrue - nothing in this build
// calls an external system (invariant 11), so there is no interoperability with anything -
// "admissible in high courts" claimed a judicial finding, "immutable" and
// "tamper-proof" overstate a hash chain that detects alteration rather than
// preventing it, "Military-grade" is marketing, "zero plaintext exposure" is false
// of any system that serves the bytes back, and there are no warrants in this
// model at all. Each line below now describes something that exists in the code.
const ASSURANCES = [
  {
    icon: <IconLock className="h-4 w-4" />,
    title: "Access decided per request",
    // Purpose is recorded on a grant and shown, but no predicate reads it. And a
    // single-document route decides per request in Python after finding the row's
    // case, rather than inside the query; its 404 is uniform, so nothing leaks.
    body: "Post, organization, jurisdiction, case designation, clearance and grant expiry are re-checked on every request — inside the query for every list, count, search and export, and as a fresh decision for a single document. A grant's purpose is recorded, not tested.",
  },
  {
    icon: <IconLock className="h-4 w-4" />,
    title: "Argon2id passwords, AES-256-GCM blobs",
    // Blobs are encrypted only when ORDIN_MASTER_KEY is set; without it they are
    // written in plaintext (api/config.py), which is the development default.
    body: "Passwords are hashed with Argon2id, and evidence blobs are encrypted at rest with envelope encryption when a master key is configured — using established libraries only.",
  },
  {
    icon: <IconChain className="h-4 w-4" />,
    title: "Append-only hash-chained audit",
    // Not "every view": the OCR-text and field reads write no audit row.
    body: "Every rendered page view, field commit and upload appends a row that commits to the one before it. The application's database role holds no UPDATE or DELETE grant on it.",
  },
  {
    icon: <IconEye className="h-4 w-4" />,
    title: "Runs entirely offline",
    body: "No external network calls on the demo path, no cloud account and no paid API. Four containers on one laptop.",
  },
];

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; created?: string; reset?: string }>;
}) {
  const { error, created, reset } = await searchParams;

  const subject = await currentSubject();
  if (subject) redirect("/");
  const status = await authStatus();
  if (status?.authenticated && status.must_change_password) redirect("/account/password");
  if (status?.authenticated && status.awaiting_placement) redirect("/awaiting-placement");

  const jar = await cookies();
  const lang = (jar.get("ordin_lang")?.value as Language) || "en";

  return (
    <main className="grid min-h-screen lg:grid-cols-[1.08fr_1fr]">
      <section className="relative overflow-hidden bg-ink-900 text-ink-100">
        <div className="tricolor" aria-hidden />
        <div className="pointer-events-none absolute inset-0 top-[9px] bg-[radial-gradient(90%_70%_at_10%_0%,rgba(200,156,75,0.16),transparent_60%),radial-gradient(70%_60%_at_100%_100%,rgba(68,89,214,0.14),transparent_60%)]" />
        <div className="relative flex h-full max-w-xl flex-col px-8 py-12 lg:px-14 lg:py-16">
          <div className="flex items-center gap-3">
            <Seal className="h-11 w-11" />
            <div>
              <p className="font-serif text-2xl leading-none text-white">Ordin</p>
              <p className="mt-1 text-[0.625rem] font-semibold uppercase tracking-eyebrow text-brass-300/90">
                Evidence registry
              </p>
              {lang !== "en" && (
                <p lang="hi" className="hi mt-0.5 text-[0.8rem] text-ink-300">
                  डिजिटल साक्ष्य अभिलेखागार
                </p>
              )}
            </div>
          </div>

          {/* This chip read "Government of India · Ministry of Home Affairs · CCTNS
              Integrated" — a government masthead over a student prototype, which is
              impersonation whatever the intent, and an integration claim besides. */}
          <p className="mt-10 inline-flex w-fit items-center gap-2 rounded-full border border-brass-500/30 bg-brass-500/10 px-3 py-1 text-[0.65rem] font-semibold uppercase tracking-eyebrow text-brass-300">
            SIH 2026 prototype · Specimen data · Not a government system
          </p>

          <h1 className="mt-6 font-serif text-[2.55rem] leading-[1.08] tracking-tight text-white">
            The case record,
            <br />
            <span className="text-brass-300">and whether it still verifies.</span>
          </h1>
          {lang !== "en" && (
            <p lang="hi" className="hi mt-3 text-lg text-ink-300">
              मुक़दमे का अभिलेख, और क्या वह अब भी सत्यापित होता है।
            </p>
          )}
          <p className="mt-4 max-w-md text-[0.95rem] leading-relaxed text-ink-300">
            A case record that keeps each document's digest, re-decides who may see it on
            every request, and reports what still matches — or plainly what does not.
          </p>

          <ul className="mt-10 grid gap-5 sm:grid-cols-2">
            {ASSURANCES.map((a) => (
              <li key={a.title} className="animate-rise">
                <span className="grid h-8 w-8 place-items-center rounded-lg bg-ink-800 text-brass-300 ring-1 ring-ink-700">
                  {a.icon}
                </span>
                <p className="mt-3 text-[0.8125rem] font-semibold text-white">{a.title}</p>
                <p className="mt-1 text-xs leading-relaxed text-ink-300">{a.body}</p>
              </li>
            ))}
          </ul>

          <p className="mt-auto pt-12 text-[0.6875rem] text-ink-500">
            Every stand-in in this build declares its own maturity. The signer is a soft
            HMAC, and the anchor store is a hash chain in this system's own database.
          </p>
        </div>
      </section>

      <section className="flex items-center bg-paper-100 px-6 py-12 lg:px-14">
        <div className="mx-auto w-full max-w-sm">
          <p className="eyebrow text-brass-600">Officer access</p>
          <h2 className="mt-2 font-serif text-3xl tracking-tight text-ink-900">
            Officer sign-in
          </h2>
          {lang !== "en" && (
            <p lang="hi" className="hi mt-1 text-base text-ink-500">
              अधिकारी सुरक्षित प्रवेश
            </p>
          )}
          <p className="mt-2 text-sm leading-relaxed text-ink-500">
            Sign in with the email address and password an administrator placed on your account.
          </p>

          {created && (
            <p className="mt-6 rounded-lg bg-verified-50 px-3.5 py-2.5 text-xs leading-relaxed text-verified-700 ring-1 ring-inset ring-verified-100">
              Account created. An administrator has to place it before it can open
              anything — sign in now to check its status.
            </p>
          )}
          {reset && (
            <p className="mt-6 rounded-lg bg-verified-50 px-3.5 py-2.5 text-xs leading-relaxed text-verified-700 ring-1 ring-inset ring-verified-100">
              Password changed. Sign in with the new one.
            </p>
          )}
          {error && (
            <p
              role="alert"
              className="mt-6 rounded-lg bg-danger-50 px-3.5 py-2.5 text-xs leading-relaxed text-danger-700 ring-1 ring-inset ring-danger-100"
            >
              {MESSAGES[error] ?? MESSAGES.refused}
            </p>
          )}

          <form method="post" action="/actions/auth" className="mt-4 space-y-4">
            <input type="hidden" name="mode" value="login" />
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-ink-700">
                Departmental email
              </span>
              <input
                type="email"
                name="email"
                required
                autoComplete="username"
                placeholder="officer@vranaspur.police.invalid"
                className="field w-full"
              />
            </label>

            <PasswordField autoComplete="current-password" />
            <p className="-mt-2 text-right text-xs">
              <a href="/forgot" className="text-ink-500 underline underline-offset-2 hover:text-ink-900">Forgot password?</a>
            </p>

            <button type="submit" className="btn-primary w-full justify-center py-2.5">
              {lang === "hi" ? "प्रवेश करें" : lang === "bilingual" ? "Sign in · प्रवेश" : "Sign in"}
            </button>
          </form>

          {/* ADR 0036: the device checks the fingerprint; Ordin never sees it. */}
          <div className="mt-4 flex items-center gap-3 text-[0.6875rem] text-ink-400">
            <span className="h-px flex-1 bg-paper-300" /> or <span className="h-px flex-1 bg-paper-300" />
          </div>
          <PasskeySignIn />

          <p className="mt-6 border-t border-paper-300 pt-5 text-xs text-ink-500">
            No account?{" "}
            <Link
              href="/signup"
              className="font-semibold text-ink-900 underline underline-offset-2 hover:text-brass-600"
            >
              Request departmental access
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}
