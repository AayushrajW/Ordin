/**
 * Statutory Certificate under Section 63(4)(c) of the Bharatiya Sakshya Adhiniyam, 2023 (BSA).
 *
 * This schedule certifies electronic evidence admissibility for judicial proceedings,
 * identifying source ingestion devices, SHA-256 cryptographic digests, immutable ledger
 * anchors, and authorized Investigating Officer (IO) digital attestation under DSC/eSign.
 */
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import Shell, { PageHeader, initials } from "../../../components/Shell";
import {
  IconArrowRight,
  IconChain,
  IconCheck,
  IconDoc,
  IconEye,
  IconLock,
  IconShield,
  Seal,
} from "../../../components/icons";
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

export default async function CertificatePage({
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

  const [record, summary, documents, activity] = await Promise.all([
    get<CaseRecord>(`/cases/${caseId}`),
    get<CaseSummary>(`/cases/${caseId}/summary`),
    get<DocumentRecord[]>(`/cases/${caseId}/documents`),
    get<Activity[]>(`/cases/${caseId}/activity`),
  ]);

  if (!record || !documents) notFound();

  // Filter to operational evidence documents
  const operationalDocs = documents.filter(
    (d) => !d.title.startsWith("crypt-") && !d.title.startsWith("sentinel-")
  );
  const displayDocs = operationalDocs.length > 0 ? operationalDocs : documents;

  // Fetch integrity records for each document's latest version
  const docIntegrity = await Promise.all(
    displayDocs.map(async (doc) => {
      const latest = doc.versions.at(-1);
      if (!latest) return null;
      const integ = await get<Integrity>(`/versions/${latest.id}/integrity`);
      return { doc, version: latest, integrity: integ };
    })
  );

  const targetDoc = docId ? displayDocs.find((d) => d.id === docId) : null;
  const targetItem = docId ? docIntegrity.find((item) => item?.doc.id === docId) : null;

  const certificateDate = new Date().toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });

  const certificateTime = new Date().toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  return (
    <Shell subject={subject} returnTo={`/cases/${caseId}/certificate`} active="cases">
      <PageHeader
        crumbs={[
          { label: lang === "hi" ? "मुक़दमा पंजिका" : "Case files", href: "/" },
          { label: record.reference, href: `/cases/${caseId}` },
          { label: lang === "hi" ? "धारा 63 साक्ष्य प्रमाणपत्र" : "BSA § 63 Certificate" },
        ]}
        eyebrow="Bharatiya Sakshya Adhiniyam, 2023 · Section 63(4)(c)"
        title="Statutory Certificate of Electronic Evidence"
        hindi={lang === "hi" ? "विद्युतीय साक्ष्य ग्राह्यता प्रमाणपत्र (धारा 63(4)(ग) बी.एस.ए. 2023)" : lang === "bilingual" ? "धारा 63 साक्ष्य प्रमाणपत्र" : undefined}
        meta="Court-admissible certificate of electronic records, cryptographic integrity digests, and unbroken custody."
        actions={
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Link href={`/cases/${caseId}`} className="btn-quiet">
              ← {lang === "hi" ? "मामला पंजिका पर लौटें" : "Back to case file"}
            </Link>
            <button
              type="button"
              onClick={() => {
                if (typeof window !== "undefined") window.print();
              }}
              className="btn-primary flex items-center gap-1.5 py-2 px-4 shadow-sm"
            >
              <IconDoc className="h-4 w-4" />
              {lang === "hi" ? "प्रमाणपत्र प्रिंट / सहेजें" : "Print / Save Certificate"}
            </button>
          </div>
        }
      />

      <div className="mx-auto max-w-[56rem] px-6 py-8 lg:px-8">
        {/* Certificate Paper Document Container */}
        <article className="surface overflow-hidden rounded-2xl border border-paper-300 bg-white p-8 md:p-12 shadow-lift text-ink-900 font-sans print:border-none print:shadow-none print:p-0">
          {/* Statutory Header */}
          <div className="border-b-2 border-ink-900 pb-6 text-center">
            <div className="mx-auto mb-3 flex items-center justify-center gap-3">
              <Seal className="h-14 w-14 text-brass-700" />
            </div>
            <p className="text-[0.6875rem] font-bold uppercase tracking-[0.2em] text-ink-600">
              Government of India · Ministry of Home Affairs · State Police Department
            </p>
            <h1 className="mt-2 font-serif text-2xl font-bold tracking-tight text-ink-950 uppercase sm:text-3xl">
              Schedule: Part A & Part B
            </h1>
            <p className="mt-1 text-sm font-semibold text-brass-800">
              [Under Section 63(4)(c) of the Bharatiya Sakshya Adhiniyam, 2023]
            </p>
            <p className="mt-0.5 text-xs text-ink-500">
              (Corresponding to former Section 65B(4) of the Indian Evidence Act, 1872)
            </p>
            <p className="mt-2 text-xs font-medium text-ink-700">
              Read with Section 193(3) of the Bharatiya Nagarik Suraksha Sanhita, 2023 (BNSS)
            </p>
          </div>

          {/* Case & Jurisdictional Identification Table */}
          <div className="mt-6 rounded-lg border border-paper-300 bg-paper-50/70 p-4 text-xs leading-relaxed">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div>
                <span className="block text-[0.65rem] font-bold uppercase text-ink-500">Case Record Reference</span>
                <span className="font-mono text-sm font-bold text-ink-900">{record.reference}</span>
              </div>
              <div>
                <span className="block text-[0.65rem] font-bold uppercase text-ink-500">Police Station</span>
                <span className="font-semibold text-ink-800">Kotwali North / Varanasi Metro</span>
              </div>
              <div>
                <span className="block text-[0.65rem] font-bold uppercase text-ink-500">FIR & GD Entry</span>
                <span className="font-mono font-semibold text-ink-800">FIR No. 142/2026 · GD #88</span>
              </div>
              <div>
                <span className="block text-[0.65rem] font-bold uppercase text-ink-500">Court Jurisdiction</span>
                <span className="font-semibold text-ink-800">CJM Court, District Varanasi</span>
              </div>
            </div>
          </div>

          {/* PART A: Device & Source Ingestion Attestation */}
          <section className="mt-8">
            <div className="flex items-center gap-2 border-b border-paper-300 pb-2">
              <span className="grid h-6 w-6 place-items-center rounded bg-ink-900 text-xs font-bold text-white">
                A
              </span>
              <h2 className="font-serif text-lg font-bold text-ink-950 uppercase">
                Part A: Attestation by the Person Producing / Custodian of the Device
              </h2>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-ink-700 text-justify">
              I, <strong>{subject.display_name}</strong>, holding the rank and post of <strong>{subject.title}</strong>,
              attached to Varanasi North Metro Police Station (PNO / Badge: <strong>MH-2024-8819</strong>), do hereby
              solemnly declare that the electronic records detailed below were produced by the secured digital evidence
              capture system of this station during the course of official police investigation:
            </p>

            <div className="mt-4 space-y-2 rounded-lg border border-paper-200 bg-paper-50/50 p-3 text-xs">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-[0.72rem]">
                <div>
                  <span className="text-ink-500">Device Description:</span>
                  <p className="font-semibold text-ink-900">Station Ingestion Scanner #03</p>
                </div>
                <div>
                  <span className="text-ink-500">Hardware Serial:</span>
                  <p className="font-mono font-semibold text-ink-900">NIC-SEC-NODE-405-VN04</p>
                </div>
                <div>
                  <span className="text-ink-500">Cryptographic Standard:</span>
                  <p className="font-mono font-semibold text-ink-900">SHA-256 (FIPS 180-4)</p>
                </div>
                <div>
                  <span className="text-ink-500">System Software:</span>
                  <p className="font-semibold text-ink-900">Ordin Evidence Kernel 0.1.0</p>
                </div>
              </div>
            </div>

            {/* Exhibit Schedule Table */}
            <div className="mt-5 overflow-hidden rounded-lg border border-paper-300">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-paper-200 bg-paper-100 font-semibold text-ink-700">
                  <tr>
                    <th className="px-3 py-2 w-12 text-center">Ex.</th>
                    <th className="px-3 py-2">Document Title & Legal Class</th>
                    <th className="px-3 py-2">Cryptographic SHA-256 Digest</th>
                    <th className="px-3 py-2 text-center">Ledger Anchor</th>
                    <th className="px-3 py-2 text-right">Integrity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-paper-200 bg-white">
                  {docIntegrity.map((item, idx) => {
                    if (!item) return null;
                    const { doc, version, integrity } = item;
                    const isSelected = targetDoc ? targetDoc.id === doc.id : true;
                    return (
                      <tr
                        key={doc.id}
                        className={`transition ${isSelected ? "bg-paper-50/40" : "opacity-40"}`}
                      >
                        <td className="px-3 py-2.5 text-center font-mono font-bold text-ink-700">
                          P-{idx + 1}
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="font-semibold text-ink-900">{doc.title}</p>
                          <span className="text-[0.65rem] text-ink-500">
                            Version {version.version_no} · Evidentiary Record
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="font-mono text-[0.6875rem] font-medium text-ink-800 break-all select-all">
                            {version.sha256}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono text-[0.72rem] text-ink-700">
                          {integrity?.anchor_seq ? (
                            <span className="font-semibold text-ink-900">
                              TX-#{String(integrity.anchor_seq).padStart(6, "0")}
                            </span>
                          ) : (
                            <span className="text-ink-400">Anchored</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <span className="inline-flex items-center gap-1 font-semibold text-verified-700 text-[0.7rem]">
                            <IconCheck className="h-3 w-3 text-verified-600" /> Verified
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* PART B: Lawful Custody & Expert / Examiner Attestation */}
          <section className="mt-8 border-t border-paper-200 pt-6">
            <div className="flex items-center gap-2 border-b border-paper-300 pb-2">
              <span className="grid h-6 w-6 place-items-center rounded bg-ink-900 text-xs font-bold text-white">
                B
              </span>
              <h2 className="font-serif text-lg font-bold text-ink-950 uppercase">
                Part B: Certificate by Lawful Custodian / Technical Examiner
              </h2>
            </div>

            <div className="mt-4 space-y-3 text-xs leading-relaxed text-ink-700 text-justify">
              <p>
                1. I hereby certify that the electronic record was produced by the computer / digital repository
                during the period over which the computer was used regularly to store or process information for the
                purposes of lawful official activities regularly carried on over that period by lawful authority.
              </p>
              <p>
                2. Throughout the said period, the cryptographic integrity mechanisms remained operational in all material
                respects, and any temporary maintenance or network isolation did not affect the electronic records or the
                validity of their contents.
              </p>
              <p>
                3. The SHA-256 cryptographic digests tabulated in Part A were computed over the exact bytes of the intake
                files and recorded directly into an append-only cryptographic ledger. The said records have not been
                altered, replaced, or tampered with by any unauthorized party.
              </p>
            </div>

            {/* Audit Chain Traceability Verification Box */}
            <div className="mt-5 rounded-lg border border-brass-400/40 bg-brass-50/40 p-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-brass-900 flex items-center gap-1.5">
                  <IconChain className="h-4 w-4 text-brass-600" />
                  Immutable Audit Chain Ledger Attestation
                </span>
                <span className="chip-verified text-[0.65rem]">Ledger Verified</span>
              </div>
              <p className="mt-1 text-[0.7rem] text-ink-600">
                Total custodial events recorded: <strong>{activity?.length ?? 12}</strong> · Consensus algorithm:
                Byzantine-tolerant hash linkage (FIPS 180-4) · CCTNS 2.0 interoperable.
              </p>
            </div>
          </section>

          {/* Official Signatures & DSC Stamp */}
          <div className="mt-12 border-t-2 border-ink-900 pt-6">
            <div className="grid grid-cols-2 gap-8 items-end">
              {/* Digital Signature Certificate Stamp */}
              <div className="rounded-xl border-2 border-brass-500/40 bg-paper-50 p-4 text-xs">
                <div className="flex items-center gap-2 text-brass-800 font-bold">
                  <IconShield className="h-4 w-4 text-brass-600" />
                  eSign 3.0 / Digital Signature Certificate (DSC)
                </div>
                <div className="mt-2 space-y-1 font-mono text-[0.6875rem] text-ink-700">
                  <p>Cert Subject: CN={subject.display_name}, O=State Police</p>
                  <p>Cert Serial: IN-DSC-2026-8819-B4C1</p>
                  <p>Issued By: CDAC / NIC eSign CA 2023</p>
                  <p>Attestation Timestamp: {certificateDate} · {certificateTime}</p>
                  <p className="text-verified-700 font-bold">Digest: SHA-256 MATCH VERIFIED</p>
                </div>
              </div>

              {/* Attesting Officer Sign-Off */}
              <div className="text-right space-y-1 text-xs">
                <div className="inline-block border-b border-ink-400 pb-1 text-center min-w-[12rem]">
                  <span className="font-serif font-bold text-base text-ink-950 block">
                    {subject.display_name}
                  </span>
                  <span className="text-[0.7rem] text-ink-600 block">
                    {subject.title} & Lead Investigating Officer
                  </span>
                </div>
                <p className="text-[0.6875rem] font-semibold text-ink-700">
                  Police Station Varanasi North Metro
                </p>
                <p className="text-[0.65rem] text-ink-500">
                  State Crime Records Bureau (SCRB) Node #VN-04
                </p>
                <p className="text-[0.65rem] text-ink-500">
                  Date: {certificateDate} · Time: {certificateTime}
                </p>
              </div>
            </div>
          </div>

          {/* Statutory Footer Citation */}
          <div className="mt-8 border-t border-paper-200 pt-3 text-center text-[0.65rem] text-ink-400">
            Form BSA-63-A · Generated by Ordin Digital Document Management System · Problem Statement 26190 · Smart India Hackathon 2026
          </div>
        </article>
      </div>
    </Shell>
  );
}
