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

import { IconArrowRight, IconChain, IconEye, IconLock, IconRedact, Seal } from "../components/icons";
import { initials } from "../components/Shell";
import { currentSubject, get, type DemoSubject } from "../lib/api";

export const dynamic = "force-dynamic";

const PROMISES = [
  { icon: <IconLock className="h-4 w-4" />, title: "Authorization inside every query",
    // Same correction as the dashboard: purpose is stored and shown, and no predicate
    // tests it, so "seven dimensions evaluated" counted one that is not.
    body: "Designation, organization, jurisdiction, clearance, seal and grant expiry are evaluated in the database; a grant's purpose is recorded and shown, not tested. A case you may not open is not in the list, the count, the search or the autocomplete." },
  { icon: <IconRedact className="h-4 w-4" />, title: "Redaction that destroys, not covers",
    // "Every mention" is a detection claim the detector disclaims (domain/pii.py, AR-6).
    body: "Every recorded party and labelled value, and any phone, ID or e-mail pattern, is found wherever it appears — including the narrative — and burned out of the page. A name nobody recorded is not found." },
  { icon: <IconChain className="h-4 w-4" />, title: "A hash-chained record of custody",
    // "Every view" was false: the OCR-text and field reads write no row.
    body: "Uploads, rendered page views, field commits, exports, redactions and case changes each append an audit row that commits to the one before it." },
  { icon: <IconEye className="h-4 w-4" />, title: "Demonstration runs locally",
    // Dropped "designed for controlled government infrastructure": no such design or
    // deployment exists, and the login page says this is not a government system.
    body: "This demonstration runs entirely on the local machine, and nothing on its path calls an external service." },
];


async function Switcher() {
  const directory = await get<{ subjects: DemoSubject[] }>("/demo/subjects");
  const subjects = directory?.subjects ?? [];
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <section className="relative overflow-hidden border-b border-paper-300 bg-white px-8 py-12 text-ink-700 lg:border-b-0 lg:border-r lg:px-14 lg:py-16">
        <div className="relative flex h-full max-w-xl flex-col">
          <div className="flex items-center gap-3">
            <Seal className="h-11 w-11" />
            <div>
              <p className="font-display text-2xl font-semibold leading-none text-ink-900">Ordin</p>
              <p className="eyebrow mt-1">
                Evidence registry
              </p>
            </div>
          </div>

          <h1 className="mt-14 font-display text-[2.4rem] font-semibold leading-[1.1] tracking-tight text-ink-900 lg:mt-20">
            The case record,
            <br />
            <span className="text-accent-700">not the document store.</span>
          </h1>
          <p className="mt-5 max-w-md text-[0.95rem] leading-relaxed text-ink-600">
            Case-centric evidence intelligence for investigation and prosecution. A document
            here exists as the record that a step in a case took place — and every screen
            shows only what the person looking is entitled to see.
          </p>

          <ul className="mt-10 grid gap-5 sm:grid-cols-2">
            {PROMISES.map((p) => (
              <li key={p.title} className="animate-rise">
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-accent-50 text-accent-700 ring-1 ring-inset ring-accent-100">
                  {p.icon}
                </span>
                <p className="mt-3 text-[0.9rem] font-semibold text-ink-900">{p.title}</p>
                <p className="mt-1 text-[0.8125rem] leading-relaxed text-ink-600">{p.body}</p>
              </li>
            ))}
          </ul>

          <p className="mt-auto pt-12 text-[0.75rem] text-ink-500">
            Specimen environment — every record is synthetic.
          </p>
        </div>
      </section>

      <section className="flex items-center bg-paper-100 px-6 py-12 lg:px-14">
        <div className="mx-auto w-full max-w-md">
          <p className="eyebrow">Specimen switcher — not a login</p>
          <h2 className="page-title mt-2">Choose who you are</h2>
          <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-600">
            No credential is checked. The server signs the identity you pick, and every
            decision after that — designation, grant, clearance, purpose, expiry — is made
            from that token on the server, never from anything this page sends.
          </p>

          <div className="mt-8 space-y-2.5">
            {subjects.map((s, i) => (
              <form key={s.user_id} method="post" action="/actions/session" style={{ animationDelay: `${i * 60}ms` }} className="animate-rise">
                <input type="hidden" name="user_id" value={s.user_id} />
                <input type="hidden" name="next" value="/" />
                <button
                  type="submit"
                  aria-label={`${s.display_name}, ${s.title}`}
                  className="surface group flex w-full items-center gap-4 px-5 py-4 text-left transition hover:border-accent-300 hover:shadow-lift"
                >
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-ink-800 text-sm font-semibold text-white ring-2 ring-paper-200">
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
            <p className="mt-8 rounded-xl border border-danger-100 bg-danger-50 px-4 py-3 text-sm text-danger-700">
              The API is not answering. Start it with <span className="kbd">python tasks.py up</span>.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}


export default async function SpecimenPage() {
  redirect("/login");
}
