/**
 * Forgot password (slice 13). With e-mail configured: a reset link, and the same answer
 * whether or not the address has an account. Without it: ask the administrator, who
 * can issue a temporary password from the Administration screen.
 */
import { AuthFrame } from "../components/RecoveryForms";
import { get } from "../lib/api";

export const dynamic = "force-dynamic";

export default async function ForgotPage({ searchParams }: { searchParams: Promise<{ sent?: string; error?: string }> }) {
  const { sent, error } = await searchParams;
  const availability = await get<{ email_enabled: boolean }>("/auth/forgot");
  const enabled = Boolean(availability?.email_enabled);

  return (
    <AuthFrame eyebrow="Account recovery" title="Forgot your password?">
      {sent ? (
        <p className="rounded-lg bg-verified-50 px-4 py-3 text-[0.875rem] leading-relaxed text-verified-800 ring-1 ring-inset ring-verified-100">
          If that address belongs to an account, a reset link is on its way. It works once, for 30 minutes.
          Check spam if it does not arrive.
        </p>
      ) : enabled ? (
        <form method="post" action="/actions/account" className="space-y-4">
          <input type="hidden" name="intent" value="forgot" />
          <p className="text-[0.875rem] leading-relaxed text-ink-600">Enter the e-mail address you sign in with.</p>
          <label className="block text-[0.8125rem] font-semibold text-ink-700">
            Departmental email
            <input type="email" name="email" required autoComplete="username" className="field mt-1.5 w-full" />
          </label>
          {error && <p role="alert" className="rounded-lg bg-danger-50 px-4 py-3 text-[0.8125rem] text-danger-700 ring-1 ring-inset ring-danger-100">The server did not respond. Try again.</p>}
          <button type="submit" className="btn-primary w-full justify-center py-2.5">Send reset link</button>
        </form>
      ) : (
        <div className="space-y-3 rounded-lg border border-paper-300 bg-paper-50 px-4 py-3 text-[0.875rem] leading-relaxed text-ink-700">
          <p>This system does not send e-mail.</p>
          <p>
            Ask your <strong>administrator</strong> for a temporary password. They issue it from the
            Administration screen and give it to you in person; you choose your own the moment you sign in with it.
          </p>
        </div>
      )}
      <a href="/login" className="block text-center text-[0.8125rem] text-ink-500 underline underline-offset-2 hover:text-ink-900">Back to sign in</a>
    </AuthFrame>
  );
}
