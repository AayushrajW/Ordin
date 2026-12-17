import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import Shell, { PageHeader } from "../components/Shell";
import CaseUploaderWorkbench from "./CaseUploaderWorkbench";
import type { Language } from "../lib/i18n";
import {
  authStatus,
  currentSubject,
  get,
  type CaseRecord,
  type CaseSummary,
  type DocumentRecord,
} from "../lib/api";

import { CASE_REGISTRATION_ERRORS } from "../lib/caseErrors";
import { Notice } from "../components/ui";

export const dynamic = "force-dynamic";

export default async function UploadPage({
  searchParams,
}: {
  searchParams: Promise<{ case_id?: string; uploaded?: string; error?: string }>;
}) {
  const { case_id: requestedCaseId, error } = await searchParams;
  const subject = await currentSubject();
  if (!subject) {
    const status = await authStatus();
    redirect(status?.must_change_password ? "/account/password" : status?.authenticated ? "/awaiting-placement" : "/login");
  }

  const jar = await cookies();
  const lang = (jar.get("ordin_lang")?.value as Language) || "en";
  const isHi = lang === "hi";
  const isBi = lang === "bilingual";

  const reachable = (await get<CaseRecord[]>("/cases?limit=50")) ?? [];
  // **Only cases this person can file into.** A grant admits redacted derivatives and
  // refuses an upload (test_a_grantee_cannot_upload), so a prosecutor holding grants
  // was offered a form whose every submission came back refused.
  const summaries = await Promise.all(
    reachable.map((c) => get<CaseSummary>(`/cases/${c.id}/summary`)),
  );
  const cases = reachable.filter((_, i) => summaries[i]?.may?.includes("document.upload"));
  const may = new Set(subject.capabilities ?? []);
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
        crumbs={[{ label: isHi ? "मुक़दमा पंजिका" : "Case files", href: "/" }, { label: isHi ? "साक्ष्य अपलोड" : "Upload evidence" }]}
        eyebrow={isHi ? "साक्ष्य अंतर्ग्रहण" : "Evidence intake"}
        title={isHi ? "साक्ष्य अपलोड" : <>Upload <span className="em">evidence</span></>}
        hindi={isBi ? "साक्ष्य अंतर्ग्रहण" : undefined}
        meta={
          isHi
            ? "प्रत्येक संचिका सामग्री से जाँची, साफ़ की, हैश की और एंकर हेतु पंक्तिबद्ध की जाती है।"
            : "Each file is checked by content, stripped of active content, hashed, and queued for anchoring."
        }
      />
      {/* The new-case form here posts back to /upload: a refused registration says why. */}
      {error && CASE_REGISTRATION_ERRORS[error] && (
        <div className="mx-auto max-w-[88rem] px-6 pt-4 lg:px-10">
          <Notice tone="danger" title={CASE_REGISTRATION_ERRORS[error]} />
        </div>
      )}

      <div className="mx-auto max-w-[88rem] px-6 py-6 lg:px-10">
        {/* **Three false claims sat in a KPI tile here** - a "100%" integrity figure
            nothing computed, a "Merkle ledger" that is a hash chain in our own
            Postgres, and a statutory compliance claim in the Hindi only. The strip is
            gone; the workbench below holds only counts it actually has. */}
        <CaseUploaderWorkbench
          cases={cases}
          documentsMap={documentsMap}
          defaultCaseId={targetCase?.id ?? ""}
          lang={lang}
          canUpload={may.has("document.upload")}
          canCreate={may.has("case.create")}
        />
      </div>
    </Shell>
  );
}
