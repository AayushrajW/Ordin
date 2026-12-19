/**
 * The second step (ADR 0036): the password was correct and this account also requires
 * its fingerprint. The one-time challenge arrives in a short-lived httpOnly cookie that
 * only this server-side page reads.
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { IconEye, IconLock } from "../../components/icons";
import { AuthCard, AuthShell, BrandPanel } from "../../components/RecoveryForms";
import { SecondStep } from "../../components/PasskeyButtons";
import { loadLanguage, rich, tx } from "../../lib/tr";

export const dynamic = "force-dynamic";

export default async function VerifyPage() {
  await loadLanguage();
  const raw = (await cookies()).get("ordin_second_step")?.value;
  let pending: { challenge_id?: string; options?: Record<string, unknown> } = {};
  try {
    pending = raw ? JSON.parse(raw) : {};
  } catch {
    pending = {};
  }
  if (!pending.challenge_id || !pending.options) redirect("/login?error=expired");

  return (
    <AuthShell brand={<BrandPanel />}>
      <AuthCard
        eyebrow={tx("Second step")}
        title={<>{tx("Confirm it’s you")}</>}
        tile="tile-review"
        icon={<IconLock className="h-5 w-5" />}
        intro={
          <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-600">
            {tx("Your password was correct. This account also requires your fingerprint or passkey - use the device you registered.")}
          </p>
        }
      >
        <SecondStep challengeId={pending.challenge_id} options={pending.options} />
        {/* Slice 13: a lost or broken phone. One code, used once. */}
        <details className="group rounded-2xl border border-paper-300 bg-paper-100 px-4 py-3">
          <summary className="flex cursor-pointer items-center justify-between text-[0.8125rem] font-semibold text-ink-700">
            {rich("Lost your phone? Use a backup code{0}", <span aria-hidden className="text-ink-400 transition group-open:rotate-90">&rsaquo;</span>)}
          </summary>
          <form method="post" action="/actions/account" className="mt-3 space-y-2">
            <input type="hidden" name="intent" value="backup-code" />
            <input name="code" required minLength={6} maxLength={40} autoComplete="one-time-code"
                   placeholder={tx("abcde-fghjk")} className="field w-full font-mono text-sm" aria-label={tx("Backup code")} />
            <button type="submit" className="btn-quiet w-full justify-center">{tx("Use backup code")}</button>
          </form>
        </details>
        <a href="/login" className="block text-center text-[0.8125rem] text-ink-500 underline underline-offset-2 hover:text-ink-900">{tx("Use a different account")}</a>
      </AuthCard>
      <p className="mt-5 flex items-center justify-center gap-2 text-center text-[0.75rem] text-ink-500">
        <IconEye className="h-3.5 w-3.5 text-ink-400" />
        {tx("Your fingerprint never leaves your device.")}
      </p>
    </AuthShell>
  );
}
