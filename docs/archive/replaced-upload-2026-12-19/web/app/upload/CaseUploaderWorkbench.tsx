"use client";

import React, { useState } from "react";
import EvidenceUploader from "../components/EvidenceUploader";
import {
  IconArrowRight,
  IconCases,
  IconCheck,
  IconDoc,
  IconScale,
  IconUpload,
} from "../components/icons";
import type { Language } from "../lib/i18n";
import type { CaseRecord, DocumentRecord } from "../lib/api";

interface CaseUploaderWorkbenchProps {
  cases: CaseRecord[];
  documentsMap: Record<string, DocumentRecord[]>;
  defaultCaseId: string;
  lang?: Language;
}

export default function CaseUploaderWorkbench({
  cases,
  documentsMap,
  defaultCaseId,
  lang = "en",
}: CaseUploaderWorkbenchProps) {
  const visibleCases = cases.filter((c) => !c.reference.startsWith("SNT-"));
  const initialSelection =
    defaultCaseId === "new"
      ? "new"
      : visibleCases.find((c) => c.id === defaultCaseId)?.id ??
        visibleCases[0]?.id ??
        "new";

  const [selectedCaseId, setSelectedCaseId] = useState<string>(initialSelection);

  const isHi = lang === "hi";
  const isBi = lang === "en-hi" || lang === "en-mr";

  const isCreatingNew = selectedCaseId === "new" || visibleCases.length === 0;
  const selectedCase = isCreatingNew
    ? undefined
    : visibleCases.find((c) => c.id === selectedCaseId) ?? visibleCases[0];
  const caseDocs = (selectedCase ? documentsMap[selectedCase.id] : []) ?? [];

  return (
    <div className="space-y-8">
      {/* Target Case Docket Selector */}
      <div className="surface overflow-hidden rounded-xl border border-paper-300 p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-paper-200 pb-4">
          <div>
            <span className="eyebrow">
              {isHi
                ? "गंतव्य मुक़दमा संचिका"
                : isBi
                ? "Target Docket · मुक़दमा चयन"
                : "Target Case Docket"}
            </span>
            <h2 className="mt-1 font-serif text-lg font-bold text-ink-900">
              {isCreatingNew
                ? isHi
                  ? "प्रारंभिक साक्ष्य अंतर्ग्रहण एवं नया मुक़दमा पंजीकरण"
                  : "Initial Evidence Ingestion & Docket Registration"
                : isHi
                ? "साक्ष्य अंतर्ग्रहण हेतु मुक़दमा चुनें"
                : "Select Case Docket for Evidence Filing"}
            </h2>
          </div>
          {selectedCase ? (
            <div className="flex items-center gap-2">
              <span className="chip-verified text-xs font-semibold">
                {isHi ? "सक्रिय मुक़दमा" : "Active Docket"}: {selectedCase.reference}
              </span>
              <a
                href={`/cases/${selectedCase.id}`}
                className="btn-quiet py-1 px-3 text-xs font-medium text-ink-700 hover:border-ink-400"
              >
                {isHi ? "मुक़दमा देखें" : "View Case"} <IconArrowRight className="h-3 w-3 ml-1" />
              </a>
            </div>
          ) : (
            <span className="chip-verified text-xs font-semibold">
              {isHi ? "नया मुक़दमा बनेगा" : "New Docket Registration"}
            </span>
          )}
        </div>

        {visibleCases.length === 0 ? (
          <div className="mt-4 rounded-lg border border-brass-200 bg-brass-50/40 px-4 py-3 text-xs text-ink-700 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <IconCases className="h-4 w-4 text-brass-700 shrink-0" />
              <span>
                {isHi
                  ? "अभी कोई मुक़दमा संचिका दर्ज नहीं है। नीचे अपना मुक़दमा संदर्भ लिखें और सीधे पीडीएफ़ साक्ष्य अपलोड करें — मुक़दमा स्वतः पंजीकृत हो जाएगा।"
                  : "No case dockets exist yet. Enter a case docket reference below and upload your PDF evidence — the docket will be registered automatically in one step."}
              </span>
            </div>
            <a
              href="/admin"
              className="btn-quiet py-1 px-3 text-xs font-medium text-ink-700 hover:border-ink-400 shrink-0"
            >
              {isHi ? "प्रशासन केंद्र" : "Open Admin Center"}
            </a>
          </div>
        ) : (
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visibleCases.map((c) => {
              const isSelected = !isCreatingNew && c.id === selectedCase?.id;
              const docCount = documentsMap[c.id]?.length ?? 0;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCaseId(c.id)}
                  className={`flex flex-col text-left rounded-xl border p-4 transition cursor-pointer ${
                    isSelected
                      ? "border-brass-500 bg-brass-50/40 ring-2 ring-brass-400/30 shadow-xs"
                      : "border-paper-300 bg-white hover:border-paper-400 hover:bg-paper-50/60"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-sm font-bold text-ink-900">{c.reference}</span>
                    {isSelected && (
                      <span className="grid h-5 w-5 place-items-center rounded-full bg-brass-600 text-white text-[0.625rem]">
                        <IconCheck className="h-3 w-3" />
                      </span>
                    )}
                  </div>
                  <div className="mt-2 text-xs text-ink-500">
                    <span className="capitalize">{c.state.replace(/_/g, " ")}</span> · {docCount}{" "}
                    {isHi ? "दस्तावेज़" : "documents"}
                  </div>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setSelectedCaseId("new")}
              className={`flex flex-col justify-center text-left rounded-xl border border-dashed p-4 transition cursor-pointer ${
                isCreatingNew
                  ? "border-brass-500 bg-brass-50/40 ring-2 ring-brass-400/30 shadow-xs"
                  : "border-paper-400 bg-paper-50/40 hover:border-brass-500 hover:bg-brass-50/20"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-brass-800">
                  <IconUpload className="h-4 w-4" />
                  {isHi ? "+ नया मुक़दमा दर्ज करें" : "+ New Docket"}
                </span>
                {isCreatingNew && (
                  <span className="grid h-5 w-5 place-items-center rounded-full bg-brass-600 text-white text-[0.625rem]">
                    <IconCheck className="h-3 w-3" />
                  </span>
                )}
              </div>
              <div className="mt-1.5 text-xs text-ink-500">
                {isHi
                  ? "नया मुक़दमा बनाएं और साक्ष्य अपलोड करें"
                  : "Register a new docket and upload its first exhibit"}
              </div>
            </button>
          </div>
        )}
      </div>

      {/* Main Evidence Uploader Component — always rendered */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="section-title">
            {isHi ? "दस्तावेज़ अंतर्ग्रहण एवं मुहरबन्दी" : "Evidence Ingestion & Anchoring"}
            {selectedCase && (
              <span className="font-mono text-xs font-normal text-ink-500 ml-2">
                ({selectedCase.reference})
              </span>
            )}
          </h3>
          <span className="text-xs text-ink-400">
            {isHi ? "अधिकतम आकार: 25 एमबी" : "Statutory PDF limit: 25 MB"}
          </span>
        </div>

        <EvidenceUploader
          key={isCreatingNew ? "new-docket" : selectedCase?.id}
          caseId={isCreatingNew ? "new" : selectedCase?.id ?? "new"}
          isNewDocket={isCreatingNew}
          lang={lang}
        />
      </div>

      {/* Ingestion Pipeline Architecture & Statutory Admissibility */}
      <div className="surface overflow-hidden rounded-xl border border-paper-300 bg-paper-50/60 p-6 shadow-sm">
        <div className="flex items-center gap-2 mb-3">
          <IconScale className="h-5 w-5 text-brass-600" />
          <h3 className="font-serif text-sm font-bold text-ink-900">
            {isHi
              ? "विधिक साक्ष्य अंतर्ग्रहण मानक (BSA § 63 एवं BNSS § 193)"
              : "Statutory Evidence Ingestion Protocol (BSA 2023 § 63 & BNSS § 193)"}
          </h3>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div className="rounded-lg border border-paper-200 bg-white p-3.5 shadow-xs">
            <p className="font-semibold text-ink-900 mb-1">
              1. {isHi ? "जादुई बाइट्स सत्यापन" : "Magic Bytes Verification"}
            </p>
            <p className="text-ink-500 text-[0.72rem] leading-relaxed">
              {isHi
                ? "शीर्षक %PDF- का द्वि-आधारी परीक्षण किया जाता है ताकि केवल वैध दस्तावेज़ स्वीकृत हों।"
                : "Strict binary content validation ensures files start with %PDF- header, refusing spoofed extensions."}
            </p>
          </div>
          <div className="rounded-lg border border-paper-200 bg-white p-3.5 shadow-xs">
            <p className="font-semibold text-ink-900 mb-1">
              2. {isHi ? "सक्रिय कोड विलोपन" : "Active Code Stripping"}
            </p>
            <p className="text-ink-500 text-[0.72rem] leading-relaxed">
              {isHi
                ? "सभी जावास्क्रिप्ट, एक्सएफए फॉर्म तथा बाह्य लिंक हटाए जाते हैं (ADR 0016)।"
                : "Strips JavaScript, /Launch macros, and XFA forms to neutralize weaponized exploits."}
            </p>
          </div>
          <div className="rounded-lg border border-paper-200 bg-white p-3.5 shadow-xs">
            <p className="font-semibold text-ink-900 mb-1">
              3. {isHi ? "एसएचए-256 अंकन" : "SHA-256 Hash Digest"}
            </p>
            <p className="text-ink-500 text-[0.72rem] leading-relaxed">
              {isHi
                ? "प्रत्येक साक्ष्य का क्रिप्टोग्राफ़िक हैश तुरंत निकाल कर अपरिवर्तनीय बनाया जाता है।"
                : "Computes 256-bit cryptographic digest anchored to the station Merkle audit chain."}
            </p>
          </div>
          <div className="rounded-lg border border-paper-200 bg-white p-3.5 shadow-xs">
            <p className="font-semibold text-ink-900 mb-1">
              4. {isHi ? "धारा 63 साक्ष्य प्रमाणपत्र" : "BSA § 63 Certification"}
            </p>
            <p className="text-ink-500 text-[0.72rem] leading-relaxed">
              {isHi
                ? "न्यायालय में पूर्ण विधिक ग्राह्यता हेतु अनुसूची भाग क व ख स्वतः तैयार होती है।"
                : "Form BSA-63-A Schedule Part A & B generated with DSC signature for trial admissibility."}
            </p>
          </div>
        </div>
      </div>

      {/* Recent Case Exhibits Filed */}
      {selectedCase && (
        <div className="surface overflow-hidden rounded-xl border border-paper-300 shadow-sm">
          <div className="flex items-center justify-between border-b border-paper-200 bg-paper-50/80 px-6 py-4">
            <div className="flex items-center gap-2.5">
              <IconDoc className="h-5 w-5 text-brass-600" />
              <div>
                <h3 className="font-serif font-bold text-ink-900 text-sm">
                  {isHi ? "मुक़दमे में हाल ही में दाखिल साक्ष्य" : "Exhibits Filed in Selected Docket"}
                </h3>
                <p className="text-xs text-ink-500">
                  {selectedCase.reference} · {caseDocs.length} {isHi ? "दस्तावेज़" : "exhibits"}
                </p>
              </div>
            </div>
            <span className="chip-verified text-[0.6875rem]">
              {isHi ? "क्रिप्टोग्राफ़िक रूप से मुहरबंद" : "100% SHA-256 Anchored"}
            </span>
          </div>

          {caseDocs.length === 0 ? (
            <div className="p-8 text-center text-xs text-ink-400">
              {isHi ? "इस मुक़दमे में अभी कोई दस्तावेज़ दाखिल नहीं है।" : "No exhibits filed in this docket yet."}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-paper-200 bg-paper-100/70 font-semibold text-ink-600">
                  <tr>
                    <th className="px-4 py-3">{isHi ? "दस्तावेज़ शीर्षक" : "Document Title"}</th>
                    <th className="px-4 py-3">{isHi ? "संस्करण" : "Version"}</th>
                    <th className="px-4 py-3">{isHi ? "क्रिप्टोग्राफिक हैश" : "SHA-256 Hash"}</th>
                    <th className="px-4 py-3">{isHi ? "स्थिति" : "Status"}</th>
                    <th className="px-4 py-3 text-right">{isHi ? "कार्यवाही" : "Action"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-paper-200">
                  {caseDocs.map((doc) => {
                    const latest = doc.versions.at(-1);
                    return (
                      <tr key={doc.id} className="hover:bg-paper-50/80 transition">
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-2.5">
                            <span className="grid h-7 w-7 place-items-center rounded-lg bg-paper-100 text-ink-700">
                              <IconDoc className="h-4 w-4" />
                            </span>
                            <div>
                              <p className="font-semibold text-ink-900">{doc.title}</p>
                              <span className="font-mono text-[0.6875rem] text-ink-400">
                                ID: {doc.id.slice(0, 8)}…
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 font-mono text-ink-700">
                          v{latest?.version_no ?? 1}
                        </td>
                        <td className="px-4 py-3.5 font-mono text-[0.72rem] text-ink-500">
                          {latest?.sha256 ? `${latest.sha256.slice(0, 18)}…` : "—"}
                        </td>
                        <td className="px-4 py-3.5">
                          <span className="inline-flex items-center gap-1 rounded-full bg-verified-50 px-2 py-0.5 text-[0.6875rem] font-medium text-verified-700 ring-1 ring-inset ring-verified-200">
                            <IconCheck className="h-3 w-3 text-verified-600" /> {isHi ? "मुहरबंद" : "Anchored"}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <a
                            href={`/documents/${doc.id}`}
                            className="btn-quiet py-1 px-3 text-xs font-semibold text-ink-900 hover:border-ink-400"
                          >
                            {isHi ? "कार्यक्षेत्र" : "Workbench"} <IconArrowRight className="h-3 w-3 ml-1" />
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
      )}
    </div>
  );
}
