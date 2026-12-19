/**
 * Forgot password (slice 13). With e-mail configured: a reset link, and the same answer
 * whether or not the address has an account. Without it: ask the administrator, who
 * can issue a temporary password from the Administration screen.
 */
import { AuthFrame } from "../components/RecoveryForms";
import { get } from "../lib/api";
import { loadLanguage, rich, tx } from "../lib/tr";

export const dynamic = "force-dynamic";

export default async function ForgotPage({ searchParams }: { searchParams: Promise<{ sent?: string; error?: string }> }) {
  await loadLanguage();
  const { sent, error } = await searchParams;
  const availability = await get<{ email_enabled: boolean }>("/auth/forgot");
  const enabled = Boolean(availability?.email_enabled);

  return (
    <AuthFrame eyebrow={tx("Account recovery")} title={tx("Forgot your password?")}>
      {sent ? (
        <p className="rounded-xl border-l-4 border-verified-500 bg-verified-50 px-4 py-3 text-[0.875rem] leading-relaxed text-verified-800">
          {tx("If that address belongs to an account, a reset link is on its way. It works once, for 30 minutes. Check spam if it does not arrive.")}
        </p>
      ) : enabled ? (
        <form method="post" action="/actions/account" className="space-y-4">
          <input type="hidden" name="intent" value="forgot" />
          <p className="text-[0.875rem] leading-relaxed text-ink-600">{tx("Enter the e-mail address you sign in with.")}</p>
          <label className="block text-xs font-semibold text-ink-700">
            {tx("Departmental email")}
            <input type="email" name="email" required autoComplete="username" className="field mt-1.5 w-full" />
          </label>
          {error && <p role="alert" className="rounded-xl border-l-4 border-danger-500 bg-danger-50 px-4 py-3 text-[0.8125rem] text-danger-700">{tx("The server did not respond. Try again.")}</p>}
          <button type="submit" className="btn-primary w-full justify-center py-3">{tx("Send reset link")}</button>
        </form>
      ) : (
        <div className="space-y-3 rounded-2xl border-l-4 border-ink-700 bg-ink-100/60 px-4 py-3.5 text-[0.875rem] leading-relaxed text-ink-700">
          <p>{tx("This system does not send e-mail.")}</p>
          <p>
            {rich("Ask your {0} for a temporary password. They issue it from the Administration screen and give it to you in person; you choose your own the moment you sign in with it.", <strong>{tx("administrator")}</strong>)}
          </p>
        </div>
      )}
      <a href="/login" className="block text-center text-[0.8125rem] text-ink-500 underline underline-offset-2 hover:text-ink-900">{tx("Back to sign in")}</a>
    </AuthFrame>
  );
}
