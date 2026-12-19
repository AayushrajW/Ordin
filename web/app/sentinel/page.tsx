/**
 * Ordin Sentinel — every security claim this system makes, tested live.
 *
 * **Every load runs the scenarios.** Nothing is stored or cached (ADR 0015): a
 * dashboard rendering a saved result can show green from an hour ago, and a check that
 * cannot currently fail manufactures confidence.
 *
 * ERROR is its own state. A scenario that raised proved nothing; folding it into "pass"
 * is how a dashboard lies, and into "fail" makes a broken instrument look like a broken
 * system.
 *
 * To show it working: break something on purpose — comment out `_require_original` in
 * `api/documents.py` — and reload. A critical row goes red with the actual result beside
 * the expected one.
 */
import Shell, { PageHeader } from "../components/Shell";
import { IconAlert, IconArrowRight, IconBolt, IconCheck, IconChevron, IconX, IconPulse } from "../components/icons";
import { AreaTitle, Notice } from "../components/ui";
import { currentSubject, get, post } from "../lib/api";
import { cookies } from "next/headers";
import { parseLanguage, regional, regionalText, type Text } from "../lib/i18n";
import { loadLanguage, msg, rich, tx } from "../lib/tr";

export const dynamic = "force-dynamic";

type Result = {
  id: string;
  invariant: string;
  setup: string;
  expected: string;
  actual: string;
  severity: "critical" | "high" | "medium";
  slice_id: string;
  outcome: "pass" | "fail" | "error";
};
type Run = { ran_at: string; passing: number; total: number; results: Result[] };
type Claim = Pick<Result, "id" | "invariant" | "setup" | "expected" | "severity">;

const FAMILY: Record<string, string> = {
  AUTHZ: msg("Authorization"),
  REDACT: msg("Redaction & disclosure"),
  VERIFY: msg("Human commit"),
  AUDIT: msg("Audit chain"),
  INTEG: msg("Integrity"),
  SEC: msg("Transport & headers"),
  SEARCH: msg("Search"),
  CRYPT: msg("Encryption"),
  SEAL: msg("Sealed records"),
  EXPORT: msg("Export"),
  DISPOSE: msg("Disposal"),
};

/** Severity as the briefing speaks it to a Hindi or Marathi reader. */
const SEVERITY_SPOKEN: Record<"hi" | "mr", Record<Result["severity"], string>> = {
  hi: { critical: "गंभीर", high: "उच्च", medium: "मध्यम" },
  mr: { critical: "गंभीर", high: "उच्च", medium: "मध्यम" },
};

const SEVERITY: Record<Result["severity"], string> = {
  critical: "chip-danger",
  high: "chip-caution",
  medium: "chip-draft",
};

function Ring({ passing, total }: { passing: number; total: number }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const share = total ? passing / total : 0;
  const clean = passing === total;
  return (
    <div className="relative h-36 w-36">
      <svg viewBox="0 0 120 120" className="h-36 w-36 -rotate-90">
        <circle cx="60" cy="60" r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="9" />
        <circle
          cx="60" cy="60" r={r} fill="none"
          stroke={clean ? "#33A97B" : "#D94C63"} strokeWidth="9" strokeLinecap="round"
          strokeDasharray={`${c * share} ${c}`}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div>
          <p className="num font-display text-[2.1rem] font-semibold leading-none text-white">
            {passing}<span className="text-lg text-ink-200">/{total}</span>
          </p>
          <p className="mt-1 font-mono text-[0.65rem] uppercase tracking-eyebrow text-ink-200">{tx("holding")}</p>
        </div>
      </div>
    </div>
  );
}

export default async function SentinelPage() {
  await loadLanguage();
  // The regional subtitle in the reader's language (ADR 0045); Hindi for an English reader, as before.
  const headerRegional = regional(parseLanguage((await cookies()).get("ordin_lang")?.value)) ?? "hi";
  const subject = await currentSubject();
  const run = subject ? await post<Run>("/sentinel/run") : null;

  const results = run && run.ok ? run.data.results : [];
  const families = Object.entries(
    results.reduce<Record<string, Result[]>>((acc, r) => {
      const key = r.id.split("-")[0];
      (acc[key] ??= []).push(r);
      return acc;
    }, {}),
  );
  const runnable = !(run && !run.ok && run.code === "sentinel_needs_specimen_seed");
  // Where the run is refused, the claims are still listed - read from the registry,
  // never with an outcome, so nothing here can read as a pass.
  const claims = !runnable ? ((await get<{ claims: Claim[] }>("/sentinel/claims"))?.claims ?? []) : [];
  const claimFamilies = Object.entries(
    claims.reduce<Record<string, Claim[]>>((acc, c) => {
      (acc[c.id.split("-")[0]] ??= []).push(c);
      return acc;
    }, {}),
  );
  const failing = results.filter((r) => r.outcome !== "pass");
  // **A scenario that raised is not a claim shown false.** The headline counted both
  // as "not holding" and said a promise was untrue, when six scenarios had merely
  // failed to find their fixture: an error proves nothing in either direction.
  const broken = failing.filter((r) => r.outcome === "error");
  const refuted = failing.filter((r) => r.outcome !== "error");
  const critical = results.filter((r) => r.severity === "critical").length;

  const briefing: Text = !run || !run.ok
    ? run && !run.ok && run.code === "sentinel_needs_specimen_seed"
      ? {
          en: "Sentinel did not run here: it runs on the specimen case file, in the test database.",
          hi: "प्रहरी यहाँ नहीं चला: यह परीक्षण डेटाबेस में नमूना मुक़दमा फ़ाइल पर चलता है।",
          mr: "प्रहरी येथे चालला नाही: तो चाचणी डेटाबेसमधील नमुना प्रकरण फाइलवर चालतो.",
        }
      : {
          en: "Sentinel did not run. Authenticate as an officer first.",
          hi: "प्रहरी नहीं चला। पहले अधिकारी के रूप में प्रमाणित करें।",
          mr: "प्रहरी चालला नाही. आधी अधिकारी म्हणून प्रमाणित करा.",
        }
    : failing.length === 0
      ? {
          en: `Sentinel. All ${run.data.total} security claims held against the running system, ` +
            `including ${critical} critical scenarios. Nothing stored, nothing cached.`,
          hi: `प्रहरी। चल रहे सिस्टम पर सभी ${run.data.total} सुरक्षा दावे खरे रहे, ` +
            `जिनमें ${critical} गंभीर परिदृश्य शामिल हैं। कुछ भी संग्रहीत नहीं, कुछ भी कैश नहीं।`,
          mr: `प्रहरी. चालू प्रणालीवर सर्व ${run.data.total} सुरक्षा दावे टिकले, ` +
            `त्यात ${critical} गंभीर परिस्थिती समाविष्ट आहेत. काहीही साठवले नाही, काहीही कॅश केले नाही.`,
        }
      : {
          en: `Sentinel. ${failing.length} of ${run.data.total} claims are not holding: ` +
            `${failing.map((f) => `${f.id}, ${f.severity}`).join("; ")}.`,
          hi: `प्रहरी। ${run.data.total} में से ${failing.length} दावे खरे नहीं हैं: ` +
            `${failing.map((f) => `${f.id}, ${SEVERITY_SPOKEN.hi[f.severity]}`).join("; ")}।`,
          mr: `प्रहरी. ${run.data.total} पैकी ${failing.length} दावे टिकत नाहीत: ` +
            `${failing.map((f) => `${f.id}, ${SEVERITY_SPOKEN.mr[f.severity]}`).join("; ")}.`,
        };

  return (
    <Shell subject={subject} returnTo="/sentinel" active="sentinel"
           voice={{ briefing }}>
      <PageHeader
        eyebrow={tx("Live security verification")}
        title={<AreaTitle tile="tile-search" icon={<IconBolt className="h-6 w-6" />}><span className="em">{tx("Sentinel")}</span></AreaTitle>}
        hindi={regionalText({ en: "Sentinel", hi: "प्रहरी", mr: "प्रहरी" }, headerRegional)}
        meta={
          runnable
            ? tx("Each row is a claim this system makes, expressed as something that can visibly go red — and run against the live application on every load.")
            : tx("Each claim this system makes, expressed as something that can visibly go red. On a system holding real records the scenarios run in the separate test database.")
        }
        // No "Run again" where nothing can run: it would reload the same refusal.
        actions={
          runnable ? (
            <a href="/sentinel?run=1" className="btn-primary">
              <IconPulse className="h-4 w-4" />{" "}{tx("Run again")}
            </a>
          ) : undefined
        }
      />

      <div className="mx-auto max-w-[88rem] space-y-8 px-6 py-6 lg:px-10">
        {!subject || !run ? (
          <Notice tone="signal" title={tx("Authenticate as an officer first")}>
            {tx("Sentinel exercises authorization boundaries, so it is not reachable without an active session.")}
          </Notice>
        ) : !run.ok && run.code === "sentinel_needs_specimen_seed" ? (
          <Notice tone="signal" title={tx("Sentinel runs on the specimen case file, not on this system's records")}>
            {rich("Its scenarios are written about the specimen officers and cases, and several register cases and documents of their own, so running them here would write test records into real ones. Nothing was run and nothing was written. Run {0} to execute them in the separate test database.", <code>{tx("python tasks.py sentinel")}</code>)}
          </Notice>
        ) : null}

        {claimFamilies.length > 0 && (
          <div className="space-y-6">
            {claimFamilies.map(([family, rows]) => (
              <section key={family} className="panel" aria-labelledby={`claims-${family}`}>
                <div className="panel-head">
                  <h2 id={`claims-${family}`} className="panel-title flex items-center gap-3">
                    <span className="tile-assurance h-8 w-8"><IconPulse className="h-4 w-4" /></span>
                    {tx(FAMILY[family] ?? family)}
                  </h2>
                  <span className="chip-draft">{rich("Not run here · {0}", rows.length)}</span>
                </div>
                <ul className="divide-y divide-paper-200">
                  {rows.map((c) => (
                    <li key={c.id} className="grid gap-x-6 gap-y-1 px-5 py-3.5 text-[0.8125rem] md:grid-cols-[7rem_minmax(0,1fr)_minmax(0,1fr)_5rem]">
                      <span className="font-mono text-[0.8125rem] font-semibold text-ink-700">{c.id}</span>
                      <span>
                        <span className="block font-medium text-ink-900">{c.invariant}</span>
                        <span className="mt-0.5 block text-[0.8125rem] text-ink-500">{c.setup}</span>
                      </span>
                      <span className="text-[0.8125rem] text-ink-600">
                        <span className="font-semibold text-ink-700">{tx("Expected:")}{" "}</span>
                        {c.expected}
                      </span>
                      <span className="md:text-right">
                        <span className={SEVERITY[c.severity]}>{c.severity}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}

        {!subject || !run || (!run.ok && run.code === "sentinel_needs_specimen_seed") ? null : !run.ok ? (
          <Notice tone="danger" title={tx("The scenarios did not run")}>
            {rich("{0} The runner is restricted to the development environment (ADR 0015).", run.reason)}
          </Notice>
        ) : (
          <>
            <section className="hero-ink rounded-3xl shadow-glow">
              <div aria-hidden className="hero-grid pointer-events-none absolute inset-0" />
              <div aria-hidden className={`pointer-events-none absolute -left-20 -top-20 h-64 w-64 rounded-full blur-3xl ${
                failing.length === 0 ? "bg-verified-400/25" : refuted.length ? "bg-danger-500/30" : "bg-caution-400/25"}`} />
              <div className="relative flex flex-wrap items-center gap-8 px-7 py-7">
                <Ring passing={run.data.passing} total={run.data.total} />
                <div className="min-w-0 flex-1">
                  <p className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-[0.8125rem] font-semibold ring-1 ring-inset ${
                    failing.length === 0 ? "bg-verified-500/15 text-verified-200 ring-verified-300/30"
                      : refuted.length ? "bg-danger-500/20 text-danger-100 ring-danger-300/30"
                        : "bg-caution-400/15 text-caution-100 ring-caution-300/30"}`}>
                    <span className={`dot ${failing.length === 0 ? "bg-verified-300" : refuted.length ? "bg-danger-300" : "bg-caution-300"}`} />
                    {failing.length === 0
                      ? tx("All claims holding")
                      : [
                          refuted.length ? `${refuted.length} claim${refuted.length === 1 ? "" : "s"} not holding` : null,
                          broken.length ? `${broken.length} scenario${broken.length === 1 ? "" : "s"} could not run` : null,
                        ].filter(Boolean).join(" · ")}
                  </p>
                  <p className="mt-3 max-w-2xl font-display text-[1.75rem] font-semibold leading-tight tracking-tight text-white">
                    {failing.length === 0
                      ? tx("Every security claim held against the running system.")
                      : refuted.length
                        ? tx("Something this system promises is not currently true.")
                        : tx("Some claims went untested: their scenarios broke before deciding anything.")}
                  </p>
                  <p className="mt-3 text-[0.875rem] text-ink-100">
                    {rich("Ran {0} · {1} critical scenarios · nothing stored, nothing cached", new Date(run.data.ran_at).toLocaleTimeString("en-IN", { hour12: false }), critical)}
                  </p>
                </div>
              </div>
            </section>

            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {families.map(([family, rows]) => {
                const ok = rows.filter((r) => r.outcome === "pass").length;
                const clean = ok === rows.length;
                return (
                  <div key={family} className="surface flex items-center gap-3 px-4 py-3.5 transition hover:-translate-y-0.5 hover:shadow-lift">
                    <span className={`tile h-10 w-10 ${clean ? "bg-verified-100 text-verified-700" : "bg-danger-100 text-danger-700"}`}>
                      {clean ? <IconCheck className="h-5 w-5" /> : <IconX className="h-5 w-5" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <dt className="truncate text-[0.8125rem] font-semibold text-ink-700">
                        {tx(FAMILY[family] ?? family)}
                      </dt>
                      <dd className="num mt-0.5 flex items-baseline gap-1 font-display text-xl font-semibold text-ink-900">
                        <span className={clean ? "text-verified-700" : "text-danger-700"}>{ok}</span>
                        <span className="text-[0.8125rem] font-normal text-ink-500">{rich("/ {0} holding", rows.length)}</span>
                      </dd>
                    </div>
                  </div>
                );
              })}
            </dl>

            {families.map(([family, rows]) => (
              <section key={family}>
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="section-title flex items-center gap-3">
                    <span className={`tile h-8 w-8 ${rows.every((r) => r.outcome === "pass") ? "bg-verified-100 text-verified-700" : "bg-danger-100 text-danger-700"}`}>
                      {rows.every((r) => r.outcome === "pass") ? <IconCheck className="h-4 w-4" /> : <IconX className="h-4 w-4" />}
                    </span>
                    {tx(FAMILY[family] ?? family)}
                  </h2>
                  <p className="text-[0.8125rem] text-ink-500">
                    {rich("{0} of {1} holding", rows.filter((r) => r.outcome === "pass").length, rows.length)}
                  </p>
                </div>
                <ul className="panel divide-y divide-paper-200">
                  {rows.map((r) => (
                    <li key={r.id}>
                      <details className="group" open={r.outcome !== "pass"}>
                        <summary className="flex cursor-pointer items-center gap-4 px-5 py-3.5 transition hover:bg-accent-50/40">
                          <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl ${
                            r.outcome === "pass" ? "bg-verified-50 text-verified-600 ring-1 ring-verified-100"
                              : r.outcome === "fail" ? "bg-danger-50 text-danger-600 ring-1 ring-danger-100"
                                : "bg-caution-50 text-caution-600 ring-1 ring-caution-100"}`}>
                            {r.outcome === "pass" ? <IconCheck className="h-3.5 w-3.5" /> : r.outcome === "fail" ? <IconX className="h-3.5 w-3.5" /> : <IconAlert className="h-3.5 w-3.5" />}
                          </span>
                          <span className="mono w-24 shrink-0 font-semibold text-ink-800">{r.id}</span>
                          <span className="min-w-0 flex-1 truncate text-[0.875rem] text-ink-700">{r.invariant}</span>
                          <span className={SEVERITY[r.severity]}>{r.severity}</span>
                          <IconChevron className="h-4 w-4 text-ink-400 transition group-open:rotate-90" />
                        </summary>
                        <div className="grid gap-4 border-t border-paper-200 bg-paper-100 px-5 py-4 md:grid-cols-4">
                          <div>
                            <p className="text-[0.75rem] font-semibold text-ink-500">{tx("Setup · attack")}</p>
                            <p className="mt-1 text-[0.8125rem] leading-relaxed text-ink-700">{r.setup}</p>
                          </div>
                          <div>
                            <p className="text-[0.75rem] font-semibold text-ink-500">{tx("Expected")}</p>
                            <p className="mt-1 text-[0.8125rem] leading-relaxed text-ink-700">{r.expected}</p>
                          </div>
                          <div>
                            <p className="flex items-center gap-1 text-[0.75rem] font-semibold text-ink-500">{tx("Actual")}{" "}<IconArrowRight className="h-3 w-3" /></p>
                            <p className={`mt-1 text-[0.8125rem] font-medium leading-relaxed ${r.outcome === "pass" ? "text-verified-700" : "text-danger-700"}`}>
                              {r.actual}
                            </p>
                          </div>
                          <div>
                            <p className="text-[0.75rem] font-semibold text-ink-500">{tx("Verdict")}</p>
                            <p className={`mt-1 text-[0.875rem] font-semibold capitalize ${r.outcome === "pass" ? "text-verified-700" : r.outcome === "fail" ? "text-danger-700" : "text-caution-700"}`}>
                              {r.outcome}
                            </p>
                            <p className="mt-1 text-[0.75rem] text-ink-500">{tx("Live against this process. Nothing cached.")}</p>
                          </div>
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              </section>
            ))}

            <p className="text-[0.8125rem] text-ink-500">
              {tx("An error row means the scenario itself broke and proved nothing; it is never counted as a pass. Green means these specific claims held just now — not that the system is secure. The accepted risks in the threat model are not covered here.")}
            </p>
          </>
        )}
      </div>
    </Shell>
  );
}
