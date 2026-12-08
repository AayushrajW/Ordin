import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import Shell, { ClearancePips, PageHeader } from "../components/Shell";
import CaseUploaderWorkbench from "./CaseUploaderWorkbench";
import { IconDoc, IconShield, IconUpload, IconCheck, IconPulse } from "../components/icons";
import { Stat, Bi } from "../components/ui";
import { getDictionaryTerm, type Language } from "../lib/i18n";
import {
  authStatus,
  currentSubject,
  get,
  type CaseRecord,
  type CaseSummary,
  type DocumentRecord,
} from "../lib/api";

export const dynamic = "force-dynamic";

export default async function UploadPage({
  searchParams,
}: {
  searchParams: Promise<{ case_id?: string; uploaded?: string }>;
}) {
  const { case_id: requestedCaseId } = await searchParams;
  const subject = await currentSubject();
  if (!subject) {
    const status = await authStatus();
    redirect(status?.authenticated ? "/awaiting-placement" : "/login");
  }

  const jar = await cookies();
  const lang = (jar.get("ordin_lang")?.value as Language) || "en";
  const isHi = lang === "hi";
  const isBi = lang === "bilingual";

  const cases = (await get<CaseRecord[]>("/cases?limit=50")) ?? [];
  const nonSentinelCases = cases.filter((c) => !c.reference.startsWith("SNT-"));
  const primaryCase = nonSentinelCases[0] ?? cases[0] ?? null;
  const targetCase =
    (requestedCaseId ? nonSentinelCases.find((c) => c.id === requestedCaseId) : null) ??
    primaryCase;

  // Fetch documents for each case
  const docPromises = cases.map(async (c) => {
    const docs = (await get<DocumentRecord[]>(`/cases/${c.id}/documents`)) ?? [];
    return [c.id, docs] as const;
  });
  const docPairs = await Promise.all(docPromises);
  const documentsMap: Record<string, DocumentRecord[]> = Object.fromEntries(docPairs);

  const totalDocs = Object.values(documentsMap).reduce((acc, docs) => acc + docs.length, 0);

  return (
    <Shell
      subject={subject}
      returnTo="/upload"
      active="upload"
      voice={{
        // **Spoken statutory claims are the worst kind**, because nobody can re-read
        // them. This said "for BSA Section 63 hash-chaining": a section number this
        // build does not implement, read aloud as fact. What it does is hash and
        // anchor, so that is what it now says.
        briefing: `Evidence intake. Choose a case, then upload a PDF. Each file is sanitised, hashed and queued for anchoring.`,
      }}
    >
      <PageHeader
        eyebrow={isHi ? "साक्ष्य अंतर्ग्रहण केंद्र" : "Evidence Ingestion & Repository Intake"}
        title={isHi ? "साक्ष्य अंतर्ग्रहण व दस्तावेज़ पंजीकरण" : isBi ? "Evidence Intake Center · साक्ष्य अंतर्ग्रहण" : "Evidence Intake & Ingestion Center"}
        hindi={isHi ? "दस्तावेज़ सफ़ाई, हैशिंग एवं एंकरिंग" : isBi ? "साक्ष्य अंतर्ग्रहण केंद्र" : undefined}
        meta={
          <span className="flex flex-wrap items-center gap-3">
            <span className="font-semibold text-ink-800">{subject.display_name}</span>
            <span className="text-ink-400">·</span>
            <span className="flex items-center gap-1.5 text-xs text-ink-600">
              {isHi ? "सुरक्षा स्तर" : "clearance"} <ClearancePips level={subject.clearance_level} />
            </span>
            <span className="text-ink-400">·</span>
            <span className="chip-verified py-0 px-2 text-[0.6875rem]">
              {isHi ? "नमूना अभिलेख" : "Specimen data"}
            </span>
          </span>
        }
      />

      <div className="mx-auto max-w-[88rem] space-y-8 px-6 py-8 lg:px-10">
        {/* Quick KPI Strip for Ingestion */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat
            label={isHi ? "सुलभ मुक़दमे" : "Accessible Dockets"}
            value={nonSentinelCases.length}
            // Designation (same organization and jurisdiction) or a grant decides
            // this list - not jurisdiction and clearance.
            hint={isHi ? "आपको आवंटित या अनुदत्त मुक़दमे" : "Cases you are designated on or hold a grant for"}
          />
          {/* **Three false claims were in one tile here**, and all of them are the
              kind CLAUDE.md names directly:

                value="100%"           a fabricated integrity figure. Nothing on this
                                       page calls GET /versions/{id}/integrity, so no
                                       verdict was computed for any document.
                "Merkle ledger"        this system has a hash chain in its own Postgres
                                       (LocalAnchorStore). Only the Fabric adapter may
                                       use ledger vocabulary.
                "BSA 2023 s63          a statutory compliance claim, in Hindi, where an
                 compliance"           English reader would not have seen it. Standards
                                       are "aligned to", never "certified".

              What is left is the count this page actually holds. */}
          <Stat
            label={isHi ? "कुल साक्ष्य" : "Ingested Exhibits"}
            value={totalDocs}
            hint={isHi ? "इन मुक़दमों में दर्ज" : "Filed across the cases you can reach"}
          />
          <Stat
            label={isHi ? "अधिकतम फ़ाइल आकार" : "Max File Size"}
            value="25 MB"
            hint={isHi ? "प्रति अपलोड · पीडीएफ़ जावास्क्रिप्ट, क्रियाएँ एवं संलग्न फ़ाइलें हटाई जाती हैं" : "Per upload · strips PDF JavaScript, actions & embedded files"}
          />
        </div>

        {/* Workbench with Target Docket Picker and Ingestion Zone */}
        {targetCase ? (
          <CaseUploaderWorkbench
            cases={cases}
            documentsMap={documentsMap}
            defaultCaseId={targetCase.id}
            lang={lang}
          />
        ) : (
          <div className="surface rounded-xl border border-paper-300 p-8 text-center">
            <IconShield className="mx-auto h-8 w-8 text-ink-400 mb-2" />
            <h3 className="font-serif font-bold text-ink-900">
              {isHi ? "कोई मुक़दमा उपलब्ध नहीं" : "No cases accessible"}
            </h3>
            <p className="mt-1 text-xs text-ink-500">
              {isHi
                ? "आप किसी मुक़दमे पर नामित नहीं हैं, और आपके पास कोई सक्रिय स्वीकृति नहीं है।"
                : "No case is designated to you, and you hold no active grant."}
            </p>
          </div>
        )}
      </div>
    </Shell>
  );
}
