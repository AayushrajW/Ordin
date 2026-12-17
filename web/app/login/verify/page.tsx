/**
 * The second step (ADR 0036): the password was correct and this account also requires
 * its fingerprint. The one-time challenge arrives in a short-lived httpOnly cookie that
 * only this server-side page reads.
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { Seal } from "../../components/icons";
import { SecondStep } from "../../components/PasskeyButtons";

export const dynamic = "force-dynamic";

export default async function VerifyPage() {
  const raw = (await cookies()).get("ordin_second_step")?.value;
  let pending: { challenge_id?: string; options?: Record<string, unknown> } = {};
  try {
    pending = raw ? JSON.parse(raw) : {};
  } catch {
    pending = {};
  }
  if (!pending.challenge_id || !pending.options) redirect("/login?error=expired");

  return (
    <main className="grid min-h-screen place-items-center bg-paper-100 px-6">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center gap-3">
          <Seal className="h-10 w-10" />
          <p className="font-display text-2xl font-semibold text-ink-900">Ordin</p>
        </div>
        <section className="panel space-y-5 px-7 py-7">
          <div>
            <p className="eyebrow">Second step</p>
            <h1 className="page-title mt-1 text-2xl">Confirm it&rsquo;s you</h1>
            <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-600">
              Your password was correct. This account also requires your fingerprint or passkey -
              use the device you registered.
            </p>
          </div>
          <SecondStep challengeId={pending.challenge_id} options={pending.options} />
          {/* Slice 13: a lost or broken phone. One code, used once. */}
          <details className="rounded-lg border border-paper-300 bg-paper-50 px-4 py-3">
            <summary className="cursor-pointer text-[0.8125rem] font-semibold text-ink-700">Lost your phone? Use a backup code</summary>
            <form method="post" action="/actions/account" className="mt-3 space-y-2">
              <input type="hidden" name="intent" value="backup-code" />
              <input name="code" required minLength={6} maxLength={40} autoComplete="one-time-code"
                     placeholder="abcde-fghjk" className="field w-full font-mono text-sm" aria-label="Backup code" />
              <button type="submit" className="btn-quiet w-full justify-center">Use backup code</button>
            </form>
          </details>
          <a href="/login" className="block text-center text-[0.8125rem] text-ink-500 underline underline-offset-2 hover:text-ink-900">Use a different account</a>
        </section>
        <p className="mt-4 text-center text-[0.75rem] text-ink-500">Your fingerprint never leaves your device.</p>
      </div>
    </main>
  );
}
