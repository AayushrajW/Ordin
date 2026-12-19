/**
 * Request an account.
 *
 * Called "request" rather than "sign up" on purpose: what this creates is an account
 * that holds no post, and therefore no organization, no jurisdiction and no clearance.
 * It can open nothing at all until an administrator places it. The page says so before
 * the form rather than after, because a person who expects to be working in thirty
 * seconds and instead sees an empty screen will reasonably think the system is broken.
 *
 * The refusal text does not distinguish an address already in use from one that was
 * rejected, because the API does not: a signup form that confirms who already has an
 * account is an enumeration oracle.
 */
import Link from "next/link";
import { cookies } from "next/headers";

import PasswordField from "../components/PasswordField";
import { AuthCard, AuthShell, BrandPanel } from "../components/RecoveryForms";
import { IconArrowRight, IconUser } from "../components/icons";
import { MIN_PASSWORD } from "../lib/constants";
import { parseLanguage, regional, regionalText } from "../lib/i18n";
import { loadLanguage, msg, rich, tx } from "../lib/tr";

export const dynamic = "force-dynamic";

const MESSAGES: Record<string, string> = {
  rejected: msg("That address cannot be registered."),
  weak: msg("That password is too short — use at least {0} characters."),
  unreachable: msg("The server is not reachable. Nothing was sent."),
};

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  await loadLanguage();
  const { error } = await searchParams;
  const jar = await cookies();
  const r = regional(parseLanguage(jar.get("ordin_lang")?.value));

  return (
    <AuthShell
      brand={
        <BrandPanel
          headline={
            <>
              {rich("Access comes from {0}", <span className="em text-accent-300">{tx("the post you hold.")}</span>)}
            </>
          }
          lead={tx("An account on its own opens nothing. An administrator places it on a post, and the post decides which cases it may see.")}
        >
          {r && <p lang={r} className="hi mt-3 text-base text-ink-200">{regionalText({ en: "Evidence record", hi: "साक्ष्य अभिलेख", mr: "पुरावा अभिलेख" }, r)}</p>}
        </BrandPanel>
      }
    >
      <AuthCard
        eyebrow={tx("New account")}
        title={tx("Request an account")}
        tile="tile-upload"
        icon={<IconUser className="h-5 w-5" />}
        intro={
          <>
            {r && <p lang={r} className="hi mt-1 text-sm text-ink-500">{regionalText({ en: "Account request", hi: "खाता अनुरोध", mr: "खात्यासाठी विनंती" }, r)}</p>}
            <p className="mt-3 rounded-2xl border-l-4 border-ink-700 bg-ink-100/60 px-4 py-3 text-[0.85rem] leading-relaxed text-ink-700">
              {tx("This creates an account and nothing else. It holds no post, so it can open no case until an administrator places it. You cannot choose your own organization or clearance here — that is the point.")}
            </p>
          </>
        }
      >
        {error && (
          <p role="alert" className="rounded-xl border-l-4 border-danger-500 bg-danger-50 px-4 py-3 text-[0.8125rem] leading-relaxed text-danger-700">
            {tx(MESSAGES[error] ?? MESSAGES.rejected, MIN_PASSWORD)}
          </p>
        )}

        <form method="post" action="/actions/auth" className="space-y-4">
          <input type="hidden" name="mode" value="signup" />
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-ink-700">
              {tx("Name")}
            </span>
            <input
              type="text"
              name="display_name"
              required
              maxLength={120}
              autoComplete="name"
              className="field w-full"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-ink-700">
              {tx("Email")}
            </span>
            <input
              type="email"
              name="email"
              required
              autoComplete="username"
              className="field w-full"
            />
          </label>
          <PasswordField
            autoComplete="new-password"
            minLength={MIN_PASSWORD}
            hint={tx("At least {0} characters. Length is the only rule — required symbols and capitals are known to produce predictable passwords.", MIN_PASSWORD)}
          />
          <button type="submit" className="btn-primary w-full justify-center py-3 text-[0.95rem]">
            {tx("Request an account")}
            <IconArrowRight className="h-4 w-4" />
          </button>
        </form>

        <p className="rounded-2xl bg-paper-200/70 px-4 py-3.5 text-[0.8125rem] text-ink-500">
          {rich("Already have one? {0}", <Link href="/login" className="font-semibold text-ink-900 underline underline-offset-2 hover:text-accent-700">
            {tx("Sign in")}
          </Link>)}
        </p>
      </AuthCard>
    </AuthShell>
  );
}
