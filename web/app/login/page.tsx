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

import PasswordField from "../components/PasswordField";
import FirebaseLogin from "../components/FirebaseLogin";
import { IconChain, IconEye, IconLock, IconShield, Seal } from "../components/icons";
import { authStatus, currentSubject } from "../lib/api";
import type { Language } from "../lib/i18n";

export const dynamic = "force-dynamic";

const MESSAGES: Record<string, string> = {
  refused: "Those credentials do not match an account.",
  throttled: "Too many attempts from this address. Wait a minute and try again.",
  unreachable: "The server is not reachable. Nothing was sent.",
};

const ASSURANCES = [
  {
    icon: <IconShield className="h-4 w-4" />,
    title: "Role-Based Statutory Access",
    body: "Access is bound to your designated police station, post, and judicial clearance level — re-evaluated continuously against active legal warrants.",
  },
  {
    icon: <IconLock className="h-4 w-4" />,
    title: "Argon2id + AES-GCM Encrypted",
    body: "Military-grade cryptographic protection. Passwords and evidence blobs are encrypted at rest with zero plaintext exposure.",
  },
  {
    icon: <IconChain className="h-4 w-4" />,
    title: "BSA § 63 Cryptographic Chain",
    body: "Every document view and verification appends an immutable, hash-chained audit record admissible in high courts.",
  },
  {
    icon: <IconEye className="h-4 w-4" />,
    title: "Central Police Evidence Vault",
    body: "Direct interoperability with CCTNS & ICJS. Full statutory compliance under the Bharatiya Nagarik Suraksha Sanhita (BNSS).",
  },
];

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; created?: string; bootstrapped?: string }>;
}) {
  const { error, created, bootstrapped } = await searchParams;

  const subject = await currentSubject();
  if (subject) redirect("/");
  const status = await authStatus();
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

          <p className="mt-10 inline-flex w-fit items-center gap-2 rounded-full border border-brass-500/30 bg-brass-500/10 px-3 py-1 text-[0.65rem] font-semibold uppercase tracking-eyebrow text-brass-300">
            Government of India · Ministry of Home Affairs · CCTNS Integrated
          </p>

          <h1 className="mt-6 font-serif text-[2.55rem] leading-[1.08] tracking-tight text-white">
            The sovereign case record,
            <br />
            <span className="text-brass-300">tamper-proof & verifiable.</span>
          </h1>
          {lang !== "en" && (
            <p lang="hi" className="hi mt-3 text-lg text-ink-300">
              विधिक साक्ष्य शृंखला एवं अपरिवर्तनीय मुक़दमा पंजिका।
            </p>
          )}
          <p className="mt-4 max-w-md text-[0.95rem] leading-relaxed text-ink-300">
            A digital evidence sanctuary ensuring statutory compliance under the Bharatiya
            Nagarik Suraksha Sanhita (BNSS) and Bharatiya Sakshya Adhiniyam (BSA § 63).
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
            Inter-operable Criminal Justice System (ICJS) Node · Cryptographically Secured
          </p>
        </div>
      </section>

      <section className="flex items-center bg-paper-100 px-6 py-12 lg:px-14">
        <div className="mx-auto w-full max-w-sm">
          <p className="eyebrow text-brass-600">Secure officer authentication</p>
          <h2 className="mt-2 font-serif text-3xl tracking-tight text-ink-900">
            Officer sign-in
          </h2>
          {lang !== "en" && (
            <p lang="hi" className="hi mt-1 text-base text-ink-500">
              अधिकारी सुरक्षित प्रवेश
            </p>
          )}
          <p className="mt-2 text-sm leading-relaxed text-ink-500">
            Authenticate using official Google Firebase SSO or your registered police department credentials.
          </p>

          {bootstrapped && (
            <p className="mt-6 rounded-lg bg-verified-50 px-3.5 py-2.5 text-xs leading-relaxed text-verified-700 ring-1 ring-inset ring-verified-100">
              Station Administrator account created. Sign in below with your credentials to open the police evidence vault and administration center.
            </p>
          )}
          {created && !bootstrapped && (
            <p className="mt-6 rounded-lg bg-verified-50 px-3.5 py-2.5 text-xs leading-relaxed text-verified-700 ring-1 ring-inset ring-verified-100">
              Account created. An administrator has to place it before it can open
              anything — sign in now to check its status.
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

          <div className="mt-6">
            <FirebaseLogin />
          </div>

          <form method="post" action="/actions/auth" className="mt-4 space-y-4">
            <input type="hidden" name="mode" value="login" />
            <label className="block">
              <span className="mb-1.5 block text-[0.7rem] font-semibold uppercase tracking-[0.12em] text-ink-400">
                Departmental Email
              </span>
              <input
                type="email"
                name="email"
                required
                autoComplete="username"
                placeholder="officer@ordin.gov.in"
                className="field w-full"
              />
            </label>

            <PasswordField autoComplete="current-password" />

            <button type="submit" className="btn-primary w-full justify-center py-2.5">
              {lang === "hi" ? "पासवर्ड से प्रवेश करें" : lang === "bilingual" ? "Sign in with Password · प्रवेश" : "Sign in with Password"}
            </button>
          </form>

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
