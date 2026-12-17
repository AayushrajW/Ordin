/**
 * Account recovery forms (slice 13). Plain form posts to /actions/account; the API
 * checks everything. Shared by Settings, the forced-change page and the reset page.
 */
import { Seal } from "./icons";
import PasswordField from "./PasswordField";

export const RECOVERY_ERRORS: Record<string, string> = {
  current_password_wrong: "Your current password was not right. Nothing changed.",
  password_unchanged: "The new password must differ from the current one.",
  weak: "That password is too short - at least 12 characters. Length is the only rule.",
  mismatch: "The two new passwords do not match.",
  unreachable: "The server did not respond. Nothing changed.",
  invalid: "That reset link has expired or was already used. Ask for a new one.",
  refused: "That was refused. Nothing changed.",
};

export function ChangePasswordForm({ next, temporary = false }: { next: string; temporary?: boolean }) {
  return (
    <form method="post" action="/actions/account" className="space-y-4">
      <input type="hidden" name="intent" value="password" />
      <input type="hidden" name="next" value={next} />
      <PasswordField name="current_password" label={temporary ? "Temporary password" : "Current password"}
                     autoComplete="current-password" />
      <PasswordField name="new_password" label="New password" autoComplete="new-password" minLength={12}
                     hint="At least 12 characters. A long phrase is easier to remember and harder to guess." />
      <PasswordField name="confirm_password" label="New password again" autoComplete="new-password" minLength={12} />
      <button type="submit" className="btn-primary w-full justify-center py-2.5">
        {temporary ? "Set my password" : "Change password"}
      </button>
      <p className="text-[0.75rem] leading-snug text-ink-500">
        Changing it signs out every other device using this account.
      </p>
    </form>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  return (
    <form method="post" action="/actions/account" className="space-y-4">
      <input type="hidden" name="intent" value="reset" />
      <input type="hidden" name="token" value={token} />
      <PasswordField name="new_password" label="New password" autoComplete="new-password" minLength={12}
                     hint="At least 12 characters." />
      <PasswordField name="confirm_password" label="New password again" autoComplete="new-password" minLength={12} />
      <button type="submit" className="btn-primary w-full justify-center py-2.5">Set new password</button>
    </form>
  );
}

/** The narrow page frame the sign-in screens share. */
export function AuthFrame({ eyebrow, title, children }: { eyebrow: string; title: string; children: React.ReactNode }) {
  return (
    <main className="grid min-h-screen place-items-center bg-paper-100 px-6 py-12">
      <div className="w-full max-w-md">
        <a href="/login" className="mb-6 flex items-center gap-3">
          <Seal className="h-10 w-10" />
          <span className="font-display text-2xl font-semibold text-ink-900">Ordin</span>
        </a>
        <section className="panel space-y-5 px-7 py-7">
          <div>
            <p className="eyebrow">{eyebrow}</p>
            <h1 className="page-title mt-1 text-2xl">{title}</h1>
          </div>
          {children}
        </section>
      </div>
    </main>
  );
}
