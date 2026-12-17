/** The e-mailed reset link lands here (slice 13). Single use, 30 minutes. */
import { AuthFrame, RECOVERY_ERRORS, ResetPasswordForm } from "../components/RecoveryForms";

export const dynamic = "force-dynamic";

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  const { token, error } = await searchParams;
  return (
    <AuthFrame eyebrow="Account recovery" title="Set a new password">
      {error && <p role="alert" className="rounded-xl border-l-4 border-danger-500 bg-danger-50 px-4 py-3 text-[0.8125rem] text-danger-700">{RECOVERY_ERRORS[error] ?? RECOVERY_ERRORS.refused}</p>}
      {token && error !== "invalid" ? (
        <ResetPasswordForm token={token} />
      ) : (
        <a href="/forgot" className="btn-primary w-full justify-center py-3">Ask for a new link</a>
      )}
    </AuthFrame>
  );
}
