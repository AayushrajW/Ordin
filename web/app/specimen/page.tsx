/**
 * The specimen identity switcher, and the front panel beside it.
 *
 * Lives at /specimen rather than at / because the product now has a real login. It is
 * kept because the demo depends on it: "same URL, three identities" is the clearest
 * thing this system can show anyone, and logging out and back in three times destroys
 * that.
 *
 * It checks no credential, so `api/session.py` refuses its endpoints entirely unless
 * `ORDIN_ENV=dev`. This page is therefore inert in a deployment: the list comes back
 * empty and the switch would 404. The route guard here is the courtesy; the API's
 * refusal is the control.
 */
import { redirect } from "next/navigation";

import { IconArrowRight, IconChain, IconEye, IconLock, IconRedact } from "../components/icons";
import { AuthShell, BrandPanel, type BrandPoint } from "../components/RecoveryForms";
import { initials } from "../components/Shell";
import { currentSubject, get, type DemoSubject } from "../lib/api";

export const dynamic = "force-dynamic";

const PROMISES: BrandPoint[] = [
  { tile: "tile-cases", icon: <IconLock className="h-[18px] w-[18px]" />, title: "Authorization inside every query",
    // Same correction as the dashboard: purpose is stored and shown, and no predicate
    // tests it, so "seven dimensions evaluated" counted one that is not.
    body: "Designation, organization, jurisdiction, clearance, seal and grant expiry are evaluated in the database; a grant's purpose is recorded and shown, not tested. A case you may not open is not in the list, the count, the search or the autocomplete." },
  { tile: "tile-documents", icon: <IconRedact className="h-[18px] w-[18px]" />, title: "Redaction that destroys, not covers",
    // "Every mention" is a detection claim the detector disclaims (domain/pii.py, AR-6).
    body: "Every recorded party and labelled value, and any phone, ID or e-mail pattern, is found wherever it appears — including the narrative — and burned out of the page. A name nobody recorded is not found." },
  { tile: "tile-audit", icon: <IconChain className="h-[18px] w-[18px]" />, title: "A hash-chained record of custody",
    // "Every view" was false: the OCR-text and field reads write no row.
    body: "Uploads, rendered page views, field commits, exports, redactions and case changes each append an audit row that commits to the one before it." },
  { tile: "tile-lab", icon: <IconEye className="h-[18px] w-[18px]" />, title: "Demonstration runs locally",
    // Dropped "designed for controlled government infrastructure": no such design or
    // deployment exists, and the login page says this is not a government system.
    body: "This demonstration runs entirely on the local machine, and nothing on its path calls an external service." },
];


async function Switcher() {
  const directory = await get<{ subjects: DemoSubject[] }>("/demo/subjects");
  const subjects = directory?.subjects ?? [];
  return (
    <AuthShell
      brand={
        <BrandPanel
          headlineAs="h1"
          points={PROMISES}
          pointsCompact={false}
          headline={
            <>
              The case record, <span className="em text-accent-300">not the document store.</span>
            </>
          }
          lead="Case-centric evidence intelligence for investigation and prosecution. A document here exists as the record that a step in a case took place — and every screen shows only what the person looking is entitled to see."
          footnote="Specimen environment — every record is synthetic."
        />
      }
    >
      <div className="animate-rise">
        <p className="eyebrow">Specimen switcher — not a login</p>
        <h2 className="page-title mt-3">Choose who you are</h2>
        <p className="mt-3 text-[0.875rem] leading-relaxed text-ink-600">
          No credential is checked. The server signs the identity you pick, and every
          decision after that — designation, grant, clearance, purpose, expiry — is made
          from that token on the server, never from anything this page sends.
        </p>

        <div className="mt-8 space-y-3">
          {subjects.map((s, i) => (
            <form key={s.user_id} method="post" action="/actions/session" style={{ animationDelay: `${i * 60}ms` }} className="animate-rise">
              <input type="hidden" name="user_id" value={s.user_id} />
              <input type="hidden" name="next" value="/" />
              <button
                type="submit"
                aria-label={`${s.display_name}, ${s.title}`}
                className="group flex w-full items-center gap-4 rounded-2xl border border-paper-300/80 bg-white px-5 py-4 text-left shadow-card transition hover:-translate-y-0.5 hover:border-accent-300 hover:shadow-lift"
              >
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-ink-700 to-ink-900 text-sm font-semibold text-white">
                  {initials(s.display_name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[0.9rem] font-semibold text-ink-900">{s.display_name}</span>
                  <span className="block text-[0.8125rem] text-ink-500">{s.title}</span>
                </span>
                <IconArrowRight className="h-4 w-4 text-ink-400 transition group-hover:translate-x-0.5 group-hover:text-accent-600" />
              </button>
            </form>
          ))}
        </div>
        {subjects.length === 0 && (
          <p className="mt-8 rounded-xl border-l-4 border-danger-500 bg-danger-50 px-4 py-3 text-sm text-danger-700">
            The API is not answering. Start it with <span className="kbd">python tasks.py up</span>.
          </p>
        )}
      </div>
    </AuthShell>
  );
}

export default async function SpecimenPage() {
  redirect("/login");
}
