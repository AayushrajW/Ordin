/**
 * Where a signed-in but unplaced account lands.
 *
 * This page exists so that the correct behaviour does not read as a fault. The account
 * is real, the password was right, and `load_subject` forms no Subject because there is
 * no post — so every authorized query is empty and `/session` answers 401. Without
 * somewhere to say that, a new person would log in successfully and be bounced straight
 * back to the login form, which looks exactly like a broken login.
 */
import { redirect } from "next/navigation";

import { IconClock, IconLogout } from "../components/icons";
import { AuthCard, AuthShell, BrandPanel } from "../components/RecoveryForms";
import { authStatus, currentSubject } from "../lib/api";
import { loadLanguage, rich, tx } from "../lib/tr";

export const dynamic = "force-dynamic";

export default async function AwaitingPlacementPage() {
  await loadLanguage();
  const subject = await currentSubject();
  if (subject) redirect("/");

  const status = await authStatus();
  if (!status?.authenticated) redirect("/login");

  return (
    <AuthShell
      brand={
        <BrandPanel
          headline={
            <>
              {rich("Access comes from {0}", <span className="em text-accent-300">{tx("the office you hold.")}</span>)}
            </>
          }
          lead={tx("An administrator places an account on a post. Until then it has no organization, no jurisdiction and no clearance — and nothing to open.")}
        />
      }
    >
      <AuthCard
        eyebrow={tx("Account status")}
        tile="tile-malkhana"
        icon={<IconClock className="h-5 w-5" />}
        title={<>{rich("You are signed in{0}.", status.display_name ? `, ${status.display_name}` : "")}</>}
        intro={
          <p className="chip-caution mt-3 w-fit">
            <span className="dot bg-caution-500" aria-hidden />
            {tx("Awaiting placement")}
          </p>
        }
      >
        <p className="text-[0.9rem] leading-relaxed text-ink-700">
          {tx("Your account holds no post yet, so it has no organization, no jurisdiction and no clearance. Until an administrator places it, there is no case it can open.")}
        </p>
        <p className="rounded-2xl border-l-4 border-ink-700 bg-ink-100/60 px-4 py-3.5 text-[0.8125rem] leading-relaxed text-ink-600">
          {tx("This is not a delay in the system finding your records. Access here comes from the office you hold, and nobody — including you — can assign that from a signup form. It is the same reason a warrant card is issued rather than printed.")}
        </p>

        <form method="post" action="/actions/auth">
          <input type="hidden" name="mode" value="logout" />
          <button type="submit" className="btn-quiet">
            <IconLogout className="h-4 w-4" />
            {tx("Sign out")}
          </button>
        </form>
      </AuthCard>
    </AuthShell>
  );
}
