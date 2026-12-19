/**
 * System health.
 *
 * Renders `/health` and nothing else, and surfaces no raw error body: `/health`
 * restricts itself to enumerated reasons so nothing carrying a DSN or a driver message
 * reaches a screen (invariant 12). `tasks.py verify-compose` reads this page for the
 * phrase "All dependencies healthy", so that wording is load-bearing.
 */
import Shell, { PageHeader } from "../components/Shell";
import { IconCheck, IconClock, IconPulse, IconServer, IconX } from "../components/icons";
import { AreaTitle } from "../components/ui";
import { currentSubject } from "../lib/api";
import { cookies } from "next/headers";
import { parseLanguage, regional, regionalText, type Text } from "../lib/i18n";
import { loadLanguage, msg, rich, tx } from "../lib/tr";

export const dynamic = "force-dynamic";

const API_ORIGIN = process.env.ORDIN_API_ORIGIN ?? "http://127.0.0.1:8000";

type Check = { name: string; status: "up" | "down"; latency_ms: number | null; reason: string | null };
type HealthReport = { status: "healthy" | "unhealthy"; version: string; checks: Check[]; mail?: "off" | "configured" };

const DESCRIBE: Record<string, string> = {
  database: msg("Postgres reachable as the application role, which owns nothing"),
  migrations: msg("Schema at the head revision this checkout defines"),
  worker: msg("Worker heartbeat fresh — the process running OCR and the intake queue"),
};

async function fetchHealth(): Promise<HealthReport | null> {
  try {
    const response = await fetch(`${API_ORIGIN}/health`, { cache: "no-store" });
    // 503 is a meaningful answer here, not a transport failure.
    return (await response.json()) as HealthReport;
  } catch {
    return null; // Deliberately no detail: see the file docstring.
  }
}

export default async function HealthPage() {
  await loadLanguage();
  // The regional subtitle in the reader's language (ADR 0045); Hindi for an English reader, as before.
  const headerRegional = regional(parseLanguage((await cookies()).get("ordin_lang")?.value)) ?? "hi";
  const [report, subject] = await Promise.all([fetchHealth(), currentSubject()]);
  const healthy = report?.status === "healthy";

  // Check names are service names (postgres, blob store) and stay as they are in every language.
  const briefing: Text = report === null
    ? {
        en: "System health. The API is unreachable.",
        hi: "सिस्टम स्वास्थ्य। API तक पहुँचा नहीं जा सकता।",
        mr: "प्रणाली आरोग्य. API पर्यंत पोहोचता येत नाही.",
      }
    : {
        en: `System health. ${healthy ? "All dependencies healthy" : "Degraded"}. ` +
          report.checks.map((c) => `${c.name} is ${c.status}`).join(", ") + ".",
        hi: `सिस्टम स्वास्थ्य। ${healthy ? "सभी निर्भर सेवाएँ ठीक हैं" : "सेवा बाधित"}। ` +
          report.checks.map((c) => `${c.name} ${c.status === "up" ? "चालू" : "बंद"}`).join(", ") + "।",
        mr: `प्रणाली आरोग्य. ${healthy ? "सर्व अवलंबित सेवा ठीक आहेत" : "सेवा बाधित"}. ` +
          report.checks.map((c) => `${c.name} ${c.status === "up" ? "सुरू" : "बंद"}`).join(", ") + ".",
      };

  return (
    <Shell subject={subject} returnTo="/health" active="health" voice={{ briefing }}>
      <PageHeader
        eyebrow={tx("Operations")}
        title={<AreaTitle tile="tile-assurance" icon={<IconServer className="h-6 w-6" />}>{rich("System {0}", <span className="em">{tx("health")}</span>)}</AreaTitle>}
        hindi={regionalText({ en: "System health", hi: "प्रणाली स्वास्थ्य", mr: "प्रणाली स्थिती" }, headerRegional)}
        meta={tx("Four containers on one machine, no network egress. This page renders health only and enforces nothing.")}
      />
      <div className="mx-auto max-w-3xl space-y-6 px-6 py-6 lg:px-10">
        <section className="hero-ink rounded-3xl px-7 py-7 shadow-glow">
          <div aria-hidden className="hero-grid pointer-events-none absolute inset-0" />
          <div aria-hidden className={`pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full blur-3xl ${
            report === null ? "bg-danger-500/30" : healthy ? "bg-verified-400/30" : "bg-danger-500/30"}`} />
          <div className="relative flex flex-wrap items-center gap-5">
            <span className={`relative grid h-16 w-16 shrink-0 place-items-center rounded-2xl text-white shadow-lift ring-4 ${
              healthy ? "bg-gradient-to-br from-verified-400 to-verified-700 ring-verified-400/20" : "bg-gradient-to-br from-danger-400 to-danger-700 ring-danger-400/20"}`}>
              {healthy ? <IconCheck className="h-8 w-8" /> : <IconX className="h-8 w-8" />}
            </span>
            <div className="min-w-0">
              <p className="font-mono text-[0.7rem] font-medium uppercase tracking-eyebrow text-ink-200">{tx("Status")}</p>
              <p className="mt-1 font-display text-[1.9rem] font-semibold leading-tight tracking-tight text-white">
                {report === null ? tx("API unreachable") : healthy ? tx("All dependencies healthy") : tx("Degraded")}
              </p>
              <p className="mt-1 text-sm text-ink-100">
                {report ? `Ordin API v${report.version}` : <>{rich("Start it with {0}", <span className="rounded-md border border-white/20 bg-white/10 px-1.5 py-0.5 font-mono text-[0.72rem] text-white">{tx("python tasks.py up")}</span>)}</>}
              </p>
            </div>
            {report && (
              <div className="ml-auto flex gap-3">
                <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-center">
                  <p className="num font-display text-[1.6rem] font-semibold leading-none text-white">
                    {report.checks.filter((c) => c.status === "up").length}<span className="text-base text-ink-200">/{report.checks.length}</span>
                  </p>
                  <p className="mt-1 font-mono text-[0.65rem] uppercase tracking-eyebrow text-ink-200">{tx("checks up")}</p>
                </div>
              </div>
            )}
          </div>
        </section>

        {report && (
          <ul className="panel divide-y divide-paper-200">
            {report.checks.map((check) => (
              <li key={check.name} className="flex flex-wrap items-center gap-4 px-5 py-4 transition hover:bg-paper-100">
                <span className={`grid h-10 w-10 place-items-center rounded-xl ${check.status === "up" ? "bg-verified-100 text-verified-700" : "bg-danger-100 text-danger-700"}`}>
                  {check.name === "worker" ? <IconClock className="h-5 w-5" /> : check.name === "database" ? <IconServer className="h-5 w-5" /> : <IconPulse className="h-5 w-5" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="mono font-semibold text-ink-900">{check.name}</p>
                  <p className="text-[0.8125rem] text-ink-500">{tx(DESCRIBE[check.name] ?? "")}</p>
                </div>
                {check.status === "up" && check.latency_ms !== null && (
                  <span className="num text-[0.8125rem] text-ink-500">{rich("{0} ms", check.latency_ms)}</span>
                )}
                {check.reason && <span className="text-[0.8125rem] text-danger-700">{check.reason}</span>}
                <span className={check.status === "up" ? "chip-verified" : "chip-danger"}>
                  <span className={`dot ${check.status === "up" ? "bg-verified-500" : "bg-danger-500"}`} />
                  {check.status}
                </span>
              </li>
            ))}
            <li className="flex flex-wrap items-center gap-4 px-5 py-4 transition hover:bg-paper-100">
              <span className="tile-assurance h-10 w-10">
                <IconPulse className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="mono font-semibold text-ink-900">{tx("e-mail alerts")}</p>
                <p className="text-[0.8125rem] text-ink-500">
                  {report.mail === "configured"
                    ? tx("A mail server is set: alerts are also e-mailed, saying nothing of the case.")
                    : tx("No mail server is set: alerts stay inside Ordin and nothing leaves this machine.")}
                </p>
              </div>
              <span className="chip-draft">{report.mail === "configured" ? tx("configured") : tx("off")}</span>
            </li>
          </ul>
        )}
      </div>
    </Shell>
  );
}
