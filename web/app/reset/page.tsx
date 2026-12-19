/** The e-mailed reset link lands here (slice 13). Single use, 30 minutes. */
import { AuthFrame, RECOVERY_ERRORS, ResetPasswordForm } from "../components/RecoveryForms";
import { loadLanguage, tx } from "../lib/tr";

export const dynamic = "force-dynamic";

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  await loadLanguage();
  const { token, error } = await searchParams;
  return (
    <AuthFrame eyebrow={tx("Account recovery")} title={tx("Set a new password")}>
      {error && <p role="alert" className="rounded-xl border-l-4 border-danger-500 bg-danger-50 px-4 py-3 text-[0.8125rem] text-danger-700">{tx(RECOVERY_ERRORS[error] ?? RECOVERY_ERRORS.refused)}</p>}
      {token && error !== "invalid" ? (
        <ResetPasswordForm token={token} />
      ) : (
        <a href="/forgot" className="btn-primary w-full justify-center py-3">{tx("Ask for a new link")}</a>
      )}
    </AuthFrame>
  );
}
