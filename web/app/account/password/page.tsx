/**
 * The forced change (slice 13): an administrator issued a temporary password, and until
 * it is replaced the account reaches nothing else - the API answers 403 everywhere.
 */
import { redirect } from "next/navigation";

import { AuthFrame, ChangePasswordForm, RECOVERY_ERRORS } from "../../components/RecoveryForms";
import { authStatus } from "../../lib/api";

export const dynamic = "force-dynamic";

export default async function ForcedChangePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const status = await authStatus();
  if (!status?.authenticated) redirect("/login");
  if (!status.must_change_password) redirect("/");

  return (
    <AuthFrame eyebrow="Temporary password" title="Choose your own password">
      <p className="text-[0.875rem] leading-relaxed text-ink-600">
        You signed in with a temporary password from your administrator. Set your own before
        anything else opens. Nobody else will know it.
      </p>
      {error && <p role="alert" className="rounded-lg bg-danger-50 px-4 py-3 text-[0.8125rem] text-danger-700 ring-1 ring-inset ring-danger-100">{RECOVERY_ERRORS[error] ?? RECOVERY_ERRORS.refused}</p>}
      <ChangePasswordForm next="/account/password" temporary />
    </AuthFrame>
  );
}
