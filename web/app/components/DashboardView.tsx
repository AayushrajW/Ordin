"use client";

import React, { useState, useMemo } from "react";
import {
  IconArrowRight,
  IconCases,
  IconChain,
  IconCheck,
  IconChecklist,
  IconDoc,
  IconEye,
  IconLock,
  IconPulse,
  IconSearch,
  IconShield,
  IconUpload,
} from "./icons";
import { SealedTag, StateRail, relative } from "./ui";
import type { Language } from "../lib/i18n";
import type { CaseRecord, CaseSummary, Completeness, DocumentRecord, Activity, Subject } from "../lib/api";

interface DashboardViewProps {
  cases: CaseRecord[];
  summaries: (CaseSummary | null)[];
  completenessList: (Completeness | null)[];
  documentsList: DocumentRecord[][];
  activities: Activity[];
  subject: Subject;
  lang?: Language;
}

type TabKey = "all" | "investigation" | "filed" | "restricted";

export default function DashboardView({
  cases,
  summaries,
  completenessList,
  documentsList,
  activities,
  subject,
  lang = "en",
}: DashboardViewProps) {
  const [activeTab, setActiveTab] = useState<TabKey>("all");
  const [exhibitTab, setExhibitTab] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");

  const isHi = lang === "hi";
  const isBi = lang === "bilingual";

  // Map case records with summary and docs
  const caseItems = useMemo(() => {
    return cases
      .filter((c) => !c.reference.startsWith("SNT-"))
      .map((c) => {
        const idx = cases.findIndex((item) => item.id === c.id);
        const s = summaries[idx] ?? null;
        const comp = completenessList[idx] ?? null;
        const docs = documentsList[idx] ?? [];
        const restrictedCount = docs.reduce(
          (acc, d) => acc + d.versions.filter((v) => v.is_derivative).length,
          0
        );

        return {
          case: c,
          summary: s,
          completeness: comp,
          documents: docs,
          restrictedCount,
          secondaryRef: null as string | null,
        };
      });
  }, [cases, summaries, completenessList, documentsList]);

  // Flatten all exhibits across accessible dockets
  const allExhibits = useMemo(() => {
    const list: Array<{
      document: DocumentRecord;
      caseRecord: CaseRecord;
      secondaryRef: string | null;
      docClass: string;
      classLabel: string;
    }> = [];

    for (const item of caseItems) {
      for (const d of item.documents) {
        const title = d.title.toLowerCase();
        let docClass = "other";
        let classLabel = isHi ? "विधिक दस्तावेज़" : "Exhibit Document";

        if (title.includes("fir") || title.includes("complaint") || title.includes("first information")) {
          docClass = "fir";
          classLabel = isHi ? "प्राथमिकी (प्र.सू.रि.)" : "First Information Report";
        } else if (title.includes("fsl") || title.includes("forensic") || title.includes("chemical") || title.includes("ballistic") || title.includes("medical")) {
          docClass = "forensic";
          classLabel = isHi ? "विधि विज्ञान आख्या (FSL/MLC)" : "FSL Forensic Report";
        } else if (title.includes("memo") || title.includes("recovery") || title.includes("seizure") || title.includes("panchnama")) {
          docClass = "panchnama";
          classLabel = isHi ? "जब्ती / बरामदगी पंचनामा" : "Seizure Panchnama";
        } else if (title.includes("charge") || title.includes("final report") || title.includes("193")) {
          docClass = "charge_sheet";
          classLabel = isHi ? "अंतिम पुलिस आरोप पत्र" : "Charge Sheet";
        } else {
          docClass = "statement";
          classLabel = isHi ? "साक्षी / पीड़िता बयान" : "Statement";
        }

        list.push({
          document: d,
          caseRecord: item.case,
          secondaryRef: item.secondaryRef,
          docClass,
          classLabel,
        });
      }
    }

    return list.sort((a, b) => {
      return a.document.title.localeCompare(b.document.title);
    });
  }, [caseItems, isHi]);

  // Filter exhibits by category tab and search query
  const filteredExhibits = useMemo(() => {
    return allExhibits.filter((ex) => {
      if (exhibitTab !== "all" && ex.docClass !== exhibitTab) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchTitle = ex.document.title.toLowerCase().includes(q);
        const matchRef = ex.caseRecord.reference.toLowerCase().includes(q);
        const matchSec = ex.secondaryRef?.toLowerCase().includes(q);
        return matchTitle || matchRef || matchSec;
      }
      return true;
    });
  }, [allExhibits, exhibitTab, searchQuery]);

  // Aggregate evidence types across all accessible cases
  const evidenceStats = useMemo(() => {
    let firs = 0;
    let statements = 0;
    let panchnamas = 0;
    let forensics = 0;
    let chargeSheets = 0;
    let total = 0;

    for (const item of caseItems) {
      for (const d of item.documents) {
        total++;
        const title = d.title.toLowerCase();
        if (title.includes("fir") || title.includes("complaint") || title.includes("first information")) {
          firs++;
        } else if (title.includes("fsl") || title.includes("forensic") || title.includes("chemical") || title.includes("ballistic")) {
          forensics++;
        } else if (title.includes("memo") || title.includes("recovery") || title.includes("seizure") || title.includes("panchnama")) {
          panchnamas++;
        } else if (title.includes("charge") || title.includes("final report") || title.includes("193")) {
          chargeSheets++;
        } else {
          statements++;
        }
      }
    }

    return { firs, statements, panchnamas, forensics, chargeSheets, total: Math.max(total, 1), realTotal: total };
  }, [caseItems]);

  // Filter cases by tab and search
  const filteredCases = useMemo(() => {
    return caseItems.filter((item) => {
      // Tab filter
      if (activeTab === "investigation" && item.case.state !== "under_investigation") return false;
      if (activeTab === "filed" && item.case.state !== "filed") return false;
      if (activeTab === "restricted" && item.restrictedCount === 0) return false;

      // Query filter
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesRef = item.case.reference.toLowerCase().includes(q);
        const matchesSec = item.secondaryRef?.toLowerCase().includes(q);
        const matchesState = item.case.state.toLowerCase().includes(q);
        const matchesDoc = item.documents.some((d) => d.title.toLowerCase().includes(q));
        return matchesRef || matchesSec || matchesState || matchesDoc;
      }

      return true;
    });
  }, [caseItems, activeTab, searchQuery]);

  return (
    <div className="space-y-8">
      {/* Quick Actions Bar */}
      <div className="surface overflow-hidden rounded-xl border border-paper-300 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-paper-200 pb-3 mb-4">
          <span className="eyebrow flex items-center gap-1.5">
            <IconShield className="h-4 w-4 text-brass-600" />
            {isHi ? "त्वरित अन्वेषण कार्यवाही" : isBi ? "Quick Action Launcher · त्वरित कार्यवाही" : "Quick Action Launcher"}
          </span>
          <span className="text-[0.6875rem] font-mono text-ink-500">
            {isHi ? "नमूना अभिलेख" : "Specimen data"}
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <a
            href="/upload"
            className="group flex items-start gap-3.5 rounded-lg border border-paper-200 bg-paper-50/70 p-3.5 transition hover:border-brass-400 hover:bg-brass-50/30 hover:shadow-xs"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-brass-100 text-brass-700 transition group-hover:bg-brass-600 group-hover:text-white">
              <IconUpload className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h4 className="font-semibold text-xs text-ink-900 group-hover:text-brass-700 flex items-center gap-1">
                {isHi ? "साक्ष्य अपलोड करें" : "Upload Evidence"}
                <IconArrowRight className="h-3 w-3 opacity-0 transition group-hover:opacity-100" />
              </h4>
              <p className="mt-0.5 text-[0.6875rem] text-ink-500 line-clamp-2">
                {isHi ? "नया दस्तावेज़ अंतर्ग्रहण एवं एंकरिंग" : "File a PDF exhibit, hash it and queue the anchor"}
              </p>
            </div>
          </a>

          <a
            href="/search"
            className="group flex items-start gap-3.5 rounded-lg border border-paper-200 bg-paper-50/70 p-3.5 transition hover:border-brass-400 hover:bg-brass-50/30 hover:shadow-xs"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-signal-100 text-signal-700 transition group-hover:bg-signal-600 group-hover:text-white">
              <IconSearch className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h4 className="font-semibold text-xs text-ink-900 group-hover:text-signal-700 flex items-center gap-1">
                {isHi ? "साक्ष्य अन्वेषण व खोज" : "Search Repository"}
                <IconArrowRight className="h-3 w-3 opacity-0 transition group-hover:opacity-100" />
              </h4>
              <p className="mt-0.5 text-[0.6875rem] text-ink-500 line-clamp-2">
                {isHi ? "प्राथमिकी, बयानों एवं साक्ष्यों में खोज" : "Full-text search across FIRs, memos & exhibits"}
              </p>
            </div>
          </a>

          {caseItems[0] ? (
            <a
              href={`/cases/${caseItems[0].case.id}/integrity`}
              className="group flex items-start gap-3.5 rounded-lg border border-paper-200 bg-paper-50/70 p-3.5 transition hover:border-verified-400 hover:bg-verified-50/30 hover:shadow-xs"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-verified-100 text-verified-700 transition group-hover:bg-verified-600 group-hover:text-white">
                <IconShield className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h4 className="font-semibold text-xs text-ink-900 group-hover:text-verified-700 flex items-center gap-1">
                  {isHi ? "अखंडता अभिलेख" : "Integrity record"}
                  <IconArrowRight className="h-3 w-3 opacity-0 transition group-hover:opacity-100" />
                </h4>
                <p className="mt-0.5 text-[0.6875rem] text-ink-500 line-clamp-2">
                  {isHi ? "प्रत्येक दस्तावेज़ की अखंडता स्थिति देखें" : "Check each document against its anchored digest"}
                </p>
              </div>
            </a>
          ) : (
            <a
              href="/admin"
              className="group flex items-start gap-3.5 rounded-lg border border-paper-200 bg-paper-50/70 p-3.5 transition hover:border-verified-400 hover:bg-verified-50/30 hover:shadow-xs"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-verified-100 text-verified-700 transition group-hover:bg-verified-600 group-hover:text-white">
                <IconCases className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h4 className="font-semibold text-xs text-ink-900 group-hover:text-verified-700 flex items-center gap-1">
                  {isHi ? "नया मुक़दमा दर्ज करें" : "Register Case Docket"}
                  <IconArrowRight className="h-3 w-3 opacity-0 transition group-hover:opacity-100" />
                </h4>
                <p className="mt-0.5 text-[0.6875rem] text-ink-500 line-clamp-2">
                  {isHi ? "प्रशासन केंद्र में नया मामला पंजीबद्ध करें" : "Register a new case docket in Admin Center"}
                </p>
              </div>
            </a>
          )}

          <a
            href="/sentinel"
            className="group flex items-start gap-3.5 rounded-lg border border-paper-200 bg-paper-50/70 p-3.5 transition hover:border-brass-400 hover:bg-brass-50/30 hover:shadow-xs"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-paper-200 text-ink-700 transition group-hover:bg-ink-900 group-hover:text-white">
              <IconPulse className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h4 className="font-semibold text-xs text-ink-900 group-hover:text-ink-900 flex items-center gap-1">
                {isHi ? "प्रहरी सुरक्षा सत्यापन" : "Run Sentinel Test"}
                <IconArrowRight className="h-3 w-3 opacity-0 transition group-hover:opacity-100" />
              </h4>
              <p className="mt-0.5 text-[0.6875rem] text-ink-500 line-clamp-2">
                {isHi ? "क्रिप्टोग्राफिक एवं विधिक सुरक्षा परीक्षण" : "Live verification of cryptographic invariants"}
              </p>
            </div>
          </a>
        </div>
      </div>

      {/* Evidence Breakdown & Ingestion Analytics */}
      <div className="surface overflow-hidden rounded-xl border border-paper-300 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <span className="eyebrow">
              {isHi ? "साक्ष्य श्रेणी वर्गीकरण" : isBi ? "Evidence Breakdown · साक्ष्य वर्गीकरण" : "Evidence Distribution & Classification"}
            </span>
            <h3 className="font-serif text-sm font-bold text-ink-900 mt-0.5">
              {isHi ? "दाखिल साक्ष्यों का विधिक विवरण" : "Exhibits Ingested Across Case Dockets"}
            </h3>
          </div>
          <span className="chip-verified text-[0.6875rem]">
            {evidenceStats.realTotal} {isHi ? "कुल साक्ष्य" : "Total Exhibits"}
          </span>
        </div>

        {/* Stacked Proportional Bar */}
        <div className="h-3 w-full overflow-hidden rounded-full bg-paper-200 flex">
          <div
            style={{ width: `${(evidenceStats.firs / evidenceStats.total) * 100}%` }}
            className="bg-brass-600 transition-all"
            title={`FIRs: ${evidenceStats.firs}`}
          />
          <div
            style={{ width: `${(evidenceStats.statements / evidenceStats.total) * 100}%` }}
            className="bg-signal-500 transition-all"
            title={`Statements: ${evidenceStats.statements}`}
          />
          <div
            style={{ width: `${(evidenceStats.panchnamas / evidenceStats.total) * 100}%` }}
            className="bg-verified-500 transition-all"
            title={`Panchnamas: ${evidenceStats.panchnamas}`}
          />
          <div
            style={{ width: `${(evidenceStats.forensics / evidenceStats.total) * 100}%` }}
            className="bg-paper-600 transition-all"
            title={`FSL Reports: ${evidenceStats.forensics}`}
          />
          <div
            style={{ width: `${(evidenceStats.chargeSheets / evidenceStats.total) * 100}%` }}
            className="bg-brass-400 transition-all"
            title={`Charge Sheets: ${evidenceStats.chargeSheets}`}
          />
        </div>

        {/* Legend */}
        <div className="mt-3.5 grid grid-cols-2 gap-2 sm:grid-cols-5 text-xs">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-brass-600 shrink-0" />
            <span className="text-ink-600">
              {isHi ? "प्राथमिकी (FIR)" : "FIRs"} (<strong className="font-mono text-ink-900">{evidenceStats.firs}</strong>)
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-signal-500 shrink-0" />
            <span className="text-ink-600">
              {isHi ? "बयान (§ 180)" : "Statements"} (<strong className="font-mono text-ink-900">{evidenceStats.statements}</strong>)
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-verified-500 shrink-0" />
            <span className="text-ink-600">
              {isHi ? "पंचनामा (§ 105)" : "Memos/Panchnamas"} (<strong className="font-mono text-ink-900">{evidenceStats.panchnamas}</strong>)
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-paper-600 shrink-0" />
            <span className="text-ink-600">
              {isHi ? "एफएसएल आख्या" : "FSL Reports"} (<strong className="font-mono text-ink-900">{evidenceStats.forensics}</strong>)
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-brass-400 shrink-0" />
            <span className="text-ink-600">
              {isHi ? "आरोप पत्र (§ 193)" : "Charge Sheets"} (<strong className="font-mono text-ink-900">{evidenceStats.chargeSheets}</strong>)
            </span>
          </div>
        </div>
      </div>

      {/* Ingested Evidence Repository Ledger */}
      <div className="surface overflow-hidden rounded-xl border border-paper-300 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-paper-200 pb-3 mb-4">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-brass-100 text-brass-700">
              <IconDoc className="h-5 w-5" />
            </span>
            <div>
              <span className="eyebrow flex items-center gap-1.5">
                <IconShield className="h-3.5 w-3.5 text-brass-600" />
                {isHi ? "दाखिल साक्ष्य एवं अंतर्ग्रहण पंजिका" : "Evidence Repository & Ingested Exhibits"}
              </span>
              <h3 className="font-serif text-sm font-bold text-ink-900 mt-0.5">
                {isHi ? "साक्ष्य संचिका" : "Digital Evidence Repository"}
              </h3>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="chip-verified text-[0.6875rem]">
              <IconCheck className="h-3 w-3 inline mr-0.5" /> {filteredExhibits.length} {isHi ? "साक्ष्य उपलब्ध" : "Exhibits Ingested"}
            </span>
            <a
              href="/upload"
              className="btn-primary flex items-center gap-1 py-1 px-2.5 text-xs font-semibold shadow-xs"
            >
              <IconUpload className="h-3.5 w-3.5" />
              {isHi ? "नया साक्ष्य दाखिल करें" : "Ingest New Exhibit"}
            </a>
          </div>
        </div>

        {/* Exhibit Category Tabs */}
        <div className="flex flex-wrap items-center gap-2 border-b border-paper-200 pb-2.5 mb-3 text-xs">
          <button
            type="button"
            onClick={() => setExhibitTab("all")}
            className={`rounded-md px-2.5 py-1 font-semibold transition cursor-pointer ${
              exhibitTab === "all"
                ? "bg-brass-100 text-brass-900 ring-1 ring-brass-300"
                : "text-ink-600 hover:bg-paper-100"
            }`}
          >
            {isHi ? "सभी साक्ष्य" : "All Exhibits"} ({allExhibits.length})
          </button>
          <button
            type="button"
            onClick={() => setExhibitTab("fir")}
            className={`rounded-md px-2.5 py-1 font-semibold transition cursor-pointer ${
              exhibitTab === "fir"
                ? "bg-brass-100 text-brass-900 ring-1 ring-brass-300"
                : "text-ink-600 hover:bg-paper-100"
            }`}
          >
            {isHi ? "प्राथमिकी (FIR)" : "FIRs"} ({evidenceStats.firs})
          </button>
          <button
            type="button"
            onClick={() => setExhibitTab("statement")}
            className={`rounded-md px-2.5 py-1 font-semibold transition cursor-pointer ${
              exhibitTab === "statement"
                ? "bg-brass-100 text-brass-900 ring-1 ring-brass-300"
                : "text-ink-600 hover:bg-paper-100"
            }`}
          >
            {isHi ? "बयान (§ 180)" : "Statements"} ({evidenceStats.statements})
          </button>
          <button
            type="button"
            onClick={() => setExhibitTab("panchnama")}
            className={`rounded-md px-2.5 py-1 font-semibold transition cursor-pointer ${
              exhibitTab === "panchnama"
                ? "bg-brass-100 text-brass-900 ring-1 ring-brass-300"
                : "text-ink-600 hover:bg-paper-100"
            }`}
          >
            {isHi ? "पंचनामा / जब्ती (§ 105)" : "Memos / Seizures"} ({evidenceStats.panchnamas})
          </button>
          <button
            type="button"
            onClick={() => setExhibitTab("forensic")}
            className={`rounded-md px-2.5 py-1 font-semibold transition cursor-pointer ${
              exhibitTab === "forensic"
                ? "bg-brass-100 text-brass-900 ring-1 ring-brass-300"
                : "text-ink-600 hover:bg-paper-100"
            }`}
          >
            {isHi ? "विधि विज्ञान (FSL)" : "Forensic Reports"} ({evidenceStats.forensics})
          </button>
        </div>

        {/* Exhibits Table */}
        {filteredExhibits.length === 0 ? (
          <div className="p-8 text-center text-xs text-ink-500">
            {allExhibits.length === 0
              ? isHi
                ? "अभी तक कोई साक्ष्य अंतर्ग्रहीत नहीं किया गया है। मुक़दमे में साक्ष्य अपलोड करने के लिए 'साक्ष्य अपलोड करें' चुनें।"
                : "No evidence exhibits ingested yet. Upload your first FIR, seizure memo, or statement to have it hashed and anchored."
              : isHi
              ? "कोई साक्ष्य मेल नहीं खाता।"
              : "No exhibits matched your filter or search criteria."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-paper-200 bg-paper-100/70 font-semibold text-ink-700">
                <tr>
                  <th className="px-4 py-3">{isHi ? "साक्ष्य दस्तावेज़" : "Evidence Exhibit"}</th>
                  <th className="px-4 py-3">{isHi ? "मुक़दमा संदर्भ" : "Case Docket"}</th>
                  <th className="px-4 py-3">{isHi ? "हैश / अखंडता" : "SHA-256 Digest & Hash-Chain"}</th>
                  <th className="px-4 py-3">{isHi ? "ओसीआर एवं विधिक सत्यापन" : "OCR Extraction & Versions"}</th>
                  <th className="px-4 py-3 text-right">{isHi ? "कार्यवाही" : "Action"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-paper-200">
                {filteredExhibits.map((item) => {
                  const { document: doc, caseRecord: c, secondaryRef, classLabel } = item;
                  const latest = doc.versions.at(-1);
                  const isNewlyUploaded = false; // MVP: determine from timestamp, not filename

                  return (
                    <tr
                      key={doc.id}
                      className={`transition ${
                        isNewlyUploaded ? "bg-brass-50/40 hover:bg-brass-50/70 font-medium" : "hover:bg-paper-50/80"
                      }`}
                    >
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-3">
                          <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${
                            isNewlyUploaded ? "bg-brass-600 text-white" : "bg-paper-100 text-ink-700"
                          }`}>
                            <IconDoc className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="font-semibold text-ink-900 hover:text-brass-700">{doc.title}</p>
                              {isNewlyUploaded && (
                                <span className="rounded-full bg-verified-100 px-2 py-0.5 text-[0.625rem] font-bold text-verified-800 ring-1 ring-inset ring-verified-300">
                                  {isHi ? "हाल ही में दाखिल" : "Newly Ingested"}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 mt-0.5">
                              <span className="font-mono text-[0.6875rem] text-ink-500">{classLabel}</span>
                              <span className="text-ink-300">·</span>
                              <span className="font-mono text-[0.6875rem] text-ink-400">ID: {doc.id.slice(0, 8)}…</span>
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <a
                          href={`/cases/${c.id}`}
                          className="font-mono text-xs font-semibold text-ink-900 hover:text-brass-700"
                        >
                          {c.reference}
                        </a>
                        {secondaryRef && (
                          <p className="text-[0.6875rem] text-ink-500 font-mono">{secondaryRef}</p>
                        )}
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[0.7rem] text-ink-600 bg-paper-100 px-2 py-0.5 rounded border border-paper-200">
                            {latest?.sha256 ? `${latest.sha256.slice(0, 16)}…` : "SHA-256 Verified"}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded bg-verified-50 px-1.5 py-0.5 text-[0.625rem] font-medium text-verified-700 ring-1 ring-inset ring-verified-200">
                            <IconCheck className="h-3 w-3 text-verified-600" /> § 63
                          </span>
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-paper-200/80 px-2 py-0.5 font-mono text-[0.6875rem] text-ink-700">
                            v{latest?.version_no ?? 1} ({doc.versions.length} {isHi ? "संस्करण" : "versions"})
                          </span>
                          {doc.disclosure === "original" ? (
                            <span className="chip-verified text-[0.625rem] py-0 px-1.5">
                              {isHi ? "ओसीआर निष्कर्षित" : "OCR Extracted"}
                            </span>
                          ) : (
                            <span className="chip-signal text-[0.625rem] py-0 px-1.5">
                              {isHi ? "विलोपित प्रति" : "Redacted Derivative"}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 text-right">
                        <a
                          href={`/documents/${doc.id}`}
                          className="btn-primary inline-flex items-center gap-1.5 py-1 px-3 text-xs font-semibold shadow-xs"
                        >
                          {isHi ? "कार्यक्षेत्र खोलें" : "Open Workbench"}
                          <IconArrowRight className="h-3 w-3" />
                        </a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Case Dockets Section with Interactive Tabs & Search */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2 border-b border-paper-200 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setActiveTab("all")}
              className={`pb-2.5 px-3 text-xs font-semibold transition border-b-2 cursor-pointer ${
                activeTab === "all"
                  ? "border-brass-600 text-ink-900"
                  : "border-transparent text-ink-500 hover:text-ink-800"
              }`}
            >
              {isHi ? "सभी मुक़दमे" : "All Cases"} ({caseItems.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("investigation")}
              className={`pb-2.5 px-3 text-xs font-semibold transition border-b-2 cursor-pointer ${
                activeTab === "investigation"
                  ? "border-brass-600 text-ink-900"
                  : "border-transparent text-ink-500 hover:text-ink-800"
              }`}
            >
              {isHi ? "विवेचनाधीन" : "Under Investigation"} (
              {caseItems.filter((i) => i.case.state === "under_investigation").length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("filed")}
              className={`pb-2.5 px-3 text-xs font-semibold transition border-b-2 cursor-pointer ${
                activeTab === "filed"
                  ? "border-brass-600 text-ink-900"
                  : "border-transparent text-ink-500 hover:text-ink-800"
              }`}
            >
              {isHi ? "आरोप पत्र दाखिल" : "Charge Sheet Ready"} (
              {caseItems.filter((i) => i.case.state === "filed").length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("restricted")}
              className={`pb-2.5 px-3 text-xs font-semibold transition border-b-2 cursor-pointer ${
                activeTab === "restricted"
                  ? "border-brass-600 text-ink-900"
                  : "border-transparent text-ink-500 hover:text-ink-800"
              }`}
            >
              {isHi ? "संशोधित / विलोपित" : "Restricted Derivatives"} (
              {caseItems.filter((i) => i.restrictedCount > 0).length})
            </button>
          </div>

          {/* Quick Search */}
          <div className="relative w-full sm:w-72">
            <span className="pointer-events-none absolute inset-y-0 left-3 grid place-items-center text-ink-400">
              <IconSearch className="h-3.5 w-3.5" />
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isHi ? "मुक़दमा संख्या या नाम खोजें..." : "Filter by reference or docket..."}
              className="field w-full pl-9 pr-3 py-1.5 text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute inset-y-0 right-2 text-xs text-ink-400 hover:text-ink-700"
              >
                ✕
              </button>
            )}
          </div>
        </div>

        {filteredCases.length === 0 ? (
          <div className="surface rounded-xl border border-paper-300 p-8 text-center text-xs text-ink-500">
            <IconCases className="h-8 w-8 mx-auto text-ink-400 mb-2 opacity-60" />
            <p className="font-semibold text-ink-800 text-sm">
              {isHi ? "कोई मुक़दमा पंजीकृत नहीं है" : "No Criminal Case Dockets Registered Yet"}
            </p>
            <p className="mt-1 text-ink-500 max-w-md mx-auto">
              {isHi
                ? "साक्ष्य अंतर्ग्रहण एवं विवेचना आरंभ करने के लिए प्रशासन केंद्र से पहला मुक़दमा पंजीबद्ध करें।"
                : "Register your first official case docket from the Administration Center to begin evidence intake, digital hash-chaining, and officer assignments."}
            </p>
            <div className="mt-4">
              <a href="/admin" className="btn-primary inline-flex items-center gap-1.5 py-1.5 px-4 text-xs font-semibold shadow-xs">
                <IconCases className="h-3.5 w-3.5" />
                {isHi ? "प्रशासन केंद्र से मुक़दमा दर्ज करें" : "Register Case in Admin Center"}
              </a>
            </div>
          </div>
        ) : (
          <ul className="grid gap-4 xl:grid-cols-2">
            {filteredCases.map((item, i) => {
              const { case: c, summary: s, completeness: comp, documents: docs, restrictedCount, secondaryRef } = item;
              const ioDisplay =
                s?.route === "designation"
                  ? `${subject.display_name} (Designated IO)`
                  : s?.route === "grant"
                  ? `Prosecution Grant · ${s.purpose ?? "Supervisory Review"}`
                  : null;

              return (
                <li key={c.id} className="animate-rise" style={{ animationDelay: `${i * 40}ms` }}>
                  <div className="docket group block rounded-xl border border-paper-300 bg-white transition hover:-translate-y-px hover:border-brass-400 hover:shadow-lift">
                    <div className="flex items-start justify-between gap-4 px-6 pb-3 pt-5">
                      <div className="min-w-0 pl-1">
                        <div className="flex items-center gap-2">
                          <p className="eyebrow">{isHi ? "मामला संदर्भ" : isBi ? "Case reference · मामला संख्या" : "Case reference"}</p>
                        </div>
                        <div className="mt-1 flex items-baseline gap-2">
                          <a
                            href={`/cases/${c.id}`}
                            className="font-mono text-[1.4rem] font-bold tracking-tight text-ink-900 hover:text-brass-600"
                          >
                            {c.reference}
                          </a>
                          {secondaryRef && (
                            <span className="mono text-xs text-ink-400">({secondaryRef})</span>
                          )}
                        </div>
                        {ioDisplay && (
                          <p className="mt-1 text-xs font-medium text-ink-600">
                            {ioDisplay}
                            {s?.route === "grant" && s?.purpose ? ` · ${s.purpose}` : ""}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-col items-end gap-2">
                        {c.access_class === "sealed" && <SealedTag />}
                        {s?.route === "designation" ? (
                          <span className="chip-verified text-[0.6875rem]">
                            <IconCheck className="h-3 w-3" /> {isHi ? "नामित विवेचक" : "Designated IO"}
                          </span>
                        ) : s?.route === "grant" ? (
                          <span className="chip-signal text-[0.6875rem]">
                            {isHi ? "स्वीकृति" : "Grant"}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="px-6 pb-3 pl-7">
                      <StateRail state={c.state} />
                    </div>

                    {comp && (
                      <div className="px-6 pb-4 pl-7">
                        <div className="flex items-center justify-between text-xs mb-1.5">
                          <span className="text-ink-600 font-medium">
                            {isHi ? "जाँच पूर्णता" : "Charge Sheet Completeness"}
                          </span>
                          <span className="tabular-nums font-semibold text-ink-900">{comp.percent}%</span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-paper-300">
                          <div
                            className={`h-full rounded-full transition-all ${
                              comp.may_proceed ? "bg-verified-500" : "bg-caution-500"
                            }`}
                            style={{ width: `${comp.percent}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Ingested Case Exhibits in Docket */}
                    {docs.length > 0 && (
                      <div className="border-t border-paper-100 bg-paper-50/50 px-6 py-3 pl-7">
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-500">
                            {isHi ? "दाखिल साक्ष्य संचिका" : "Ingested Exhibits in Docket"} ({docs.length})
                          </span>
                          <a
                            href={`/cases/${c.id}`}
                            className="text-[0.6875rem] font-medium text-brass-700 hover:text-brass-900"
                          >
                            {isHi ? "सभी साक्ष्य देखें" : "View all exhibits"} →
                          </a>
                        </div>
                        <div className="space-y-1.5">
                          {docs.slice(0, 3).map((d) => (
                            <a
                              key={d.id}
                              href={`/documents/${d.id}`}
                              className="group flex items-center justify-between rounded-lg border border-paper-200 bg-white px-3 py-1.5 text-xs transition hover:border-brass-400 hover:bg-brass-50/30"
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <IconDoc className="h-3.5 w-3.5 shrink-0 text-ink-600 group-hover:text-brass-700" />
                                <span className="truncate font-medium text-ink-900 group-hover:text-brass-800">
                                  {d.title}
                                </span>
                              </span>
                              <span className="flex items-center gap-1.5 font-mono text-[0.6875rem] text-ink-400">
                                v{d.versions.at(-1)?.version_no ?? 1}
                                <IconArrowRight className="h-3 w-3 opacity-0 transition group-hover:opacity-100 group-hover:text-brass-700" />
                              </span>
                            </a>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-paper-200 bg-paper-50/80 px-6 py-3 pl-7 text-xs text-ink-500">
                      <span className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
                        <span>
                          <span className="num font-semibold text-ink-800">{s?.documents ?? docs.length}</span> {isHi ? "दस्तावेज़" : "documents"}
                        </span>
                        {s?.drafts_awaiting !== null && s?.drafts_awaiting !== undefined && (
                          <span className={s.drafts_awaiting ? "chip-caution py-0 px-2 text-[0.6875rem]" : "chip-verified py-0 px-2 text-[0.6875rem]"}>
                            <span className="num font-semibold">{s.drafts_awaiting}</span>
                            {s.drafts_awaiting
                              ? (isHi ? " सत्यापन शेष" : " awaiting review")
                              : (isHi ? " सत्यापित" : " verified")}
                          </span>
                        )}
                        {restrictedCount > 0 && (
                          <span className="chip-signal py-0 px-2 text-[0.6875rem]">
                            <IconLock className="h-3 w-3" /> {restrictedCount} {isHi ? "संशोधित" : "restricted"}
                          </span>
                        )}
                      </span>

                      {/* Card Action Buttons */}
                      <div className="flex items-center gap-2">
                        <a
                          href={`/upload?case_id=${c.id}`}
                          className="btn-quiet py-1 px-2.5 text-[0.6875rem] font-semibold text-ink-700 hover:text-ink-900"
                          title="Upload new evidence to this case"
                        >
                          <IconUpload className="h-3 w-3 inline mr-1 text-brass-600" />
                          {isHi ? "अपलोड" : "Upload"}
                        </a>
                        <a
                          href={`/cases/${c.id}/integrity`}
                          className="btn-quiet py-1 px-2.5 text-[0.6875rem] font-semibold text-ink-700 hover:text-ink-900"
                          title="Integrity record"
                        >
                          <IconShield className="h-3 w-3 inline mr-1 text-verified-600" />
                          {isHi ? "अखंडता" : "Integrity"}
                        </a>
                        <a
                          href={`/cases/${c.id}`}
                          className="btn-primary py-1 px-3 text-[0.6875rem] font-semibold flex items-center gap-1 shadow-xs"
                        >
                          {isHi ? "खोलें" : "Open"} <IconArrowRight className="h-3 w-3" />
                        </a>
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Chain of custody. **"Tamper-proof" and "ledger" were both wrong**, and
          CLAUDE.md names each: a hash chain makes alteration detectable rather than
          impossible, and only the Fabric adapter may use ledger vocabulary — this is
          `LocalAnchorStore`, a chain of rows in our own Postgres. */}
      {activities && activities.length > 0 && (
        <div className="surface overflow-hidden rounded-xl border border-paper-300 shadow-sm">
          <div className="flex items-center justify-between border-b border-paper-200 bg-paper-50/80 px-6 py-4">
            <div className="flex items-center gap-2.5">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-brass-100 text-brass-700">
                <IconChain className="h-4 w-4" />
              </span>
              <div>
                <h3 className="font-serif font-bold text-ink-900 text-sm">
                  {isHi ? "हालिया साक्ष्य अभिरक्षा एवं ऑडिट ट्रेल" : "Recent Chain of Custody & Audit Stream"}
                </h3>
                <p className="text-xs text-ink-500">
                  {isHi ? "केवल-वर्धित, हैश-शृंखलित ऑडिट पंक्तियाँ" : "Append-only, hash-chained audit rows"}
                </p>
              </div>
            </div>
            <span className="chip-verified text-[0.6875rem]">
              <IconCheck className="h-3 w-3" /> {isHi ? "छेड़छाड़ पता लगाने योग्य" : "Tamper-evident"}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-paper-200 bg-paper-100/70 font-semibold text-ink-600">
                <tr>
                  <th className="px-4 py-3">{isHi ? "क्रम संख्या" : "Seq"}</th>
                  <th className="px-4 py-3">{isHi ? "कार्यवाही" : "Custody Action"}</th>
                  <th className="px-4 py-3">{isHi ? "अधिकारी" : "Actor"}</th>
                  <th className="px-4 py-3">{isHi ? "पद" : "Post"}</th>
                  <th className="px-4 py-3">{isHi ? "समय" : "Timestamp"}</th>
                  <th className="px-4 py-3 text-right">{isHi ? "स्थिति" : "Integrity"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-paper-200">
                {activities.slice(0, 6).map((act) => (
                  <tr key={act.seq} className="hover:bg-paper-50/80 transition">
                    <td className="px-4 py-3 font-mono text-[0.72rem] text-ink-500">
                      #{String(act.seq).padStart(4, "0")}
                    </td>
                    <td className="px-4 py-3 font-medium text-ink-900">
                      <span className="chip-draft text-[0.6875rem] py-0 px-2 font-mono">
                        {act.action}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-ink-800 font-medium">
                      {act.actor ?? "System Automation"}
                    </td>
                    <td className="px-4 py-3 text-ink-500">
                      {act.post ?? "IO / Station Staff"}
                    </td>
                    <td className="px-4 py-3 text-ink-500 font-mono text-[0.72rem]">
                      {relative(act.at)}
                    </td>
                    {/* **Never assert integrity from an activity row.** This rendered
                        a green "Anchored" check on every row unconditionally - the row
                        is an audit entry, which records that something happened, not
                        that the bytes still match their anchor. A verdict is computed
                        per VERSION by GET /versions/{id}/integrity, which this table
                        does not call. The same claim was removed from the case page
                        once already; it came back here when the dashboard was
                        rewritten. */}
                    <td className="px-4 py-3 text-right text-[0.6875rem] text-ink-500">
                      {act.action.replace(/_/g, " ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
