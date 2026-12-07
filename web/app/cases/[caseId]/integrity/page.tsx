/**
 * Evidence Integrity Record — what this case holds, and whether it still verifies.
 *
 * **This page was a forged statutory form, and that is why it was rewritten.** It
 * rendered "Government of India · Ministry of Home Affairs · State Police Department"
 * over a "Schedule: Part A & Part B [Under Section 63(4)(c) of the Bharatiya Sakshya
 * Adhiniyam, 2023]", declared itself court-admissible, named a real police station and
 * a real court ("Kotwali North / Varanasi Metro", "CJM Court, District Varanasi") while
 * the rest of this build uses fictional Vranaspur, carried a hardcoded "FIR No. 142/2026
 * · GD #88", and stamped the output with "eSign 3.0 / Digital Signature Certificate
 * (DSC)" — over `SimulatedESignProvider`, a soft HMAC.
 *
 * Every one of those is something CLAUDE.md forbids by name: no fabricated compliance
 * claims or certifications in UI copy, standards are "aligned to" and never "certified",
 * never name a stand-in after the real thing, never guess section numbers, and the
 * product does not give legal advice. A system that prints a court-admissible
 * certificate is producing a document somebody could put in front of a court.
 *
 * What is left is the part that was always real: the digests, the per-version integrity
 * verdicts this page already fetched from `/versions/{id}/integrity`, and the custody
 * trail. That is an integrity record. It makes no claim about admissibility, because
 * admissibility is a judgement a court makes and this is a report a person checks.
 */
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import Shell, { PageHeader } from "../../../components/Shell";
import { IconChain, IconCheck, IconDoc, IconLock, IconShield } from "../../../components/icons";
import {
  currentSubject,
  get,
  type Activity,
  type CaseRecord,
  type CaseSummary,
  type DocumentRecord,
  type Integrity,
} from "../../../lib/api";
import { type Language } from "../../../lib/i18n";

export const dynamic = "force-dynamic";

/** The five states of `verify()`, rendered as what they are. Never collapsed to a tick. */
const VERDICT: Record<string, { label: string; tone: string }> = {
  VERIFIED: { label: "Matches its anchored digest", tone: "text-verified-700" },
  MISMATCH: { label: "DOES NOT match its anchored digest", tone: "text-danger-700" },
  PENDING: { label: "Not yet anchored", tone: "text-signal-700" },
  DISPOSED_ANCHOR_ONLY: { label: "Lawfully disposed; anchor retained", tone: "text-ink-600" },
  UNAVAILABLE: { label: "Stored bytes could not be read", tone: "text-caution-700" },
};

export default async function IntegrityRecordPage({
  params,
  searchParams,
}: {
  params: Promise<{ caseId: string }>;
  searchParams: Promise<{ docId?: string }>;
}) {
  const { caseId } = await params;
  const { docId } = await searchParams;

  const subject = await currentSubject();
  if (!subject) redirect("/login");

  const jar = await cookies();
  const lang = (jar.get("ordin_lang")?.value as Language) || "en";
  const isHi = lang === "hi";

  const [record, summary, documents, activity] = await Promise.all([
    get<CaseRecord>(`/cases/${caseId}`),
    get<CaseSummary>(`/cases/${caseId}/summary`),
    get<DocumentRecord[]>(`/cases/${caseId}/documents`),
    get<Activity[]>(`/cases/${caseId}/activity`),
  ]);

  if (!record || !documents) notFound();

  const operationalDocs = documents.filter(
    (d) => !d.title.startsWith("crypt-") && !d.title.startsWith("sentinel-")
  );
  const displayDocs = operationalDocs.length > 0 ? operationalDocs : documents;

  const docIntegrity = await Promise.all(
    displayDocs.map(async (doc) => {
      const latest = doc.versions.at(-1);
      if (!latest) return null;
      const integ = await get<Integrity>(`/versions/${latest.id}/integrity`);
      return { doc, version: latest, integrity: integ };
    })
  );

  const items = docIntegrity.filter(Boolean) as NonNullable<(typeof docIntegrity)[number]>[];
  const shown = docId ? items.filter((i) => i.doc.id === docId) : items;
  const generatedAt = new Date().toISOString().replace("T", " ").slice(0, 19) + " UTC";
  const unverified = shown.filter((i) => i.integrity?.state !== "VERIFIED").length;

  return (
    <Shell subject={subject} returnTo={`/cases/${caseId}/integrity`} active="cases">
      <PageHeader
        crumbs={[
          { label: "Case files", href: "/" },
          { label: record.reference, href: `/cases/${caseId}` },
          { label: isHi ? "अखंडता अभिलेख" : "Integrity record" },
        ]}
        eyebrow={isHi ? "अखंडता अभिलेख" : "Evidence integrity record"}
        title={record.reference}
        meta={
          <p className="text-xs text-ink-600">
            {isHi
              ? "प्रत्येक दस्तावेज़ का संग्रहीत डाइजेस्ट, अभी जाँचा गया।"
              : "Each document's stored digest, checked at the moment this page was built."}
          </p>
        }
        actions={
          <Link href={`/cases/${caseId}`} className="btn-quiet">
            {isHi ? "मामले पर लौटें" : "Back to case"}
          </Link>
        }
      />

      <div className="mx-auto max-w-[70rem] space-y-4 px-6 py-8 lg:px-10">
        {/* What this is, said before anything else, so it cannot be mistaken for
            something it is not. The page it replaced asserted the opposite. */}
        <div className="surface-quiet px-5 py-4 text-xs leading-relaxed text-ink-600">
          <p>
            <strong className="text-ink-800">
              {isHi ? "यह प्रमाणपत्र नहीं है।" : "This is not a certificate."}
            </strong>{" "}
            {isHi
              ? "यह एक रिपोर्ट है: इस मामले में क्या रखा है और क्या वह अपने संग्रहीत डाइजेस्ट से मेल खाता है। यह स्वीकार्यता के बारे में कोई दावा नहीं करता।"
              : "It is a report of what this case holds and whether each document still matches the digest recorded for it. It makes no claim about admissibility, compliance, or the weight any of it should carry — those are judgements for a court, not outputs of a system."}
          </p>
          <p className="mt-2">
            {isHi
              ? "हस्ताक्षर SimulatedESignProvider द्वारा बनाए गए हैं — एक सॉफ़्ट HMAC, डिजिटल हस्ताक्षर प्रमाणपत्र नहीं।"
              : "Signatures here are produced by SimulatedESignProvider, a soft HMAC — not a Digital Signature Certificate. The anchor store is a hash chain inside this system's own database, so it detects alteration after the fact; it does not prevent it, and it is not witnessed by anyone else."}
          </p>
        </div>

        <div className="surface overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-paper-200 px-5 py-3.5">
            <h2 className="section-title flex items-center gap-2">
              <IconShield className="h-4 w-4 text-brass-500" />
              {isHi ? "दस्तावेज़" : "Documents"}
              <span className="text-xs font-normal text-ink-500">
                ({shown.length})
              </span>
            </h2>
            <p className="mono text-[0.6875rem] text-ink-500">{generatedAt}</p>
          </div>

          {shown.length === 0 ? (
            <p className="px-5 py-6 text-sm text-ink-500">
              {isHi ? "इस मामले में कुछ नहीं है।" : "There is nothing in this case to report on."}
            </p>
          ) : (
            <ul className="divide-y divide-paper-200">
              {shown.map(({ doc, version, integrity }) => {
                const verdict = VERDICT[integrity?.state ?? ""] ?? {
                  label: "No verdict was returned",
                  tone: "text-caution-700",
                };
                return (
                  <li key={doc.id} className="px-5 py-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="flex items-center gap-2 text-sm font-semibold text-ink-900">
                        <IconDoc className="h-4 w-4 text-ink-400" />
                        {doc.title}
                        <span className="mono text-[0.6875rem] font-normal text-ink-500">
                          v{version.version_no}
                          {version.is_derivative ? " · redacted derivative" : ""}
                        </span>
                      </p>
                      <p className={`text-xs font-semibold ${verdict.tone}`}>
                        {integrity?.state === "VERIFIED" ? (
                          <IconCheck className="mr-1 inline h-3.5 w-3.5" />
                        ) : integrity?.state === "DISPOSED_ANCHOR_ONLY" ? (
                          <IconLock className="mr-1 inline h-3.5 w-3.5" />
                        ) : null}
                        {verdict.label}
                      </p>
                    </div>
                    <p className="mono mt-1.5 break-all text-[0.6875rem] text-ink-500">
                      {version.sha256}
                    </p>
                    {integrity?.detail && (
                      <p className="mt-1 text-[0.6875rem] text-ink-500">{integrity.detail}</p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {unverified > 0 && (
            <p className="border-t border-paper-200 bg-caution-50 px-5 py-3 text-xs text-caution-800">
              {unverified}{" "}
              {isHi
                ? "दस्तावेज़ अपने एंकर से मेल नहीं खाते या अभी एंकर नहीं हुए।"
                : unverified === 1
                  ? "document does not currently verify. Read its state above rather than treating this record as a clean bill."
                  : "documents do not currently verify. Read their states above rather than treating this record as a clean bill."}
            </p>
          )}
        </div>

        {activity && activity.length > 0 && (
          <div className="surface overflow-hidden">
            <h2 className="section-title flex items-center gap-2 border-b border-paper-200 px-5 py-3.5">
              <IconChain className="h-4 w-4 text-brass-500" />
              {isHi ? "अभिरक्षा" : "Custody"}
            </h2>
            <ol className="divide-y divide-paper-200">
              {activity.slice(0, 20).map((a) => (
                <li
                  key={a.seq}
                  className="flex items-baseline justify-between gap-3 px-5 py-2 text-xs"
                >
                  <span>
                    <span className="font-semibold text-ink-800">{a.actor ?? "System"}</span>
                    <span className="text-ink-600"> {a.action.replace(/_/g, " ")}</span>
                  </span>
                  <span className="mono shrink-0 text-[0.6875rem] text-ink-500">#{a.seq}</span>
                </li>
              ))}
            </ol>
            <p className="border-t border-paper-200 bg-paper-50 px-5 py-2.5 text-[0.625rem] text-ink-500">
              {isHi
                ? "केवल क्रियाएँ और पहचानकर्ता — कभी दस्तावेज़ का पाठ नहीं।"
                : "Append-only hash chain. Actions and identifiers only — never document text."}
            </p>
          </div>
        )}

        <p className="px-1 text-[0.6875rem] leading-relaxed text-ink-500">
          {isHi ? "द्वारा तैयार" : "Generated for"}{" "}
          <span className="font-semibold text-ink-700">{subject.display_name}</span>
          {summary?.route === "grant"
            ? isHi
              ? " — अनुदान के माध्यम से, केवल संपादित प्रतियाँ।"
              : " — reaching this case by grant, so it lists only the versions they may receive."
            : "."}
        </p>
      </div>
    </Shell>
  );
}
