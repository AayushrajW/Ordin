"use client";

import React, { useState } from "react";
import EvidenceUploader from "../components/EvidenceUploader";
import {
  IconArrowRight,
  IconCases,
  IconChain,
  IconCheck,
  IconDoc,
  IconLock,
  IconShield,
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
  const [selectedCaseId, setSelectedCaseId] = useState<string>(defaultCaseId);

  const isHi = lang === "hi";
  const isBi = lang === "bilingual";

  const selectedCase = cases.find((c) => c.id === selectedCaseId) ?? cases[0];
  const caseDocs = (selectedCase ? documentsMap[selectedCase.id] : []) ?? [];

  return (
    <div className="space-y-8">
      {/* Target Case Docket Selector */}
      <div className="surface overflow-hidden rounded-xl border border-paper-300 p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-paper-200 pb-4">
          <div>
            <span className="eyebrow">
              {isHi ? "गंतव्य मुक़दमा संचिका" : isBi ? "Target Docket · मुक़दमा चयन" : "Target Case Docket"}
            </span>
            <h2 className="mt-1 font-serif text-lg font-bold text-ink-900">
              {isHi ? "साक्ष्य अंतर्ग्रहण हेतु मुक़दमा चुनें" : "Select Case Docket for Evidence Filing"}
            </h2>
          </div>
          {selectedCase && (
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
          )}
        </div>

        {cases.filter((c) => !c.reference.startsWith("SNT-")).length === 0 ? (
          <div className="py-8 text-center text-xs text-ink-500">
            <IconCases className="h-8 w-8 mx-auto text-ink-400 mb-2 opacity-60" />
            <p className="font-semibold text-ink-800 text-sm">
              {isHi ? "कोई मुक़दमा संचिका उपलब्ध नहीं है" : "No Case Dockets Available"}
            </p>
            <p className="mt-1 text-ink-500 max-w-md mx-auto">
              {isHi
                ? "साक्ष्य अंतर्ग्रहण के लिए पहले प्रशासन केंद्र से मुक़दमा दर्ज करें।"
                : "You must register a case docket in the Administration Center before uploading evidence documents."}
            </p>
            <div className="mt-4">
              <a href="/admin" className="btn-primary inline-flex items-center gap-1.5 py-1.5 px-4 text-xs font-semibold shadow-xs">
                <IconCases className="h-3.5 w-3.5" />
                {isHi ? "नया मुक़दमा दर्ज करें" : "Register Case in Admin Center"}
              </a>
            </div>
          </div>
        ) : (
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {cases.filter((c) => !c.reference.startsWith("SNT-")).map((c) => {
              const isSelected = c.id === selectedCaseId;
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
                    <span className="capitalize">{c.state.replace(/_/g, " ")}</span> · {docCount} {isHi ? "दस्तावेज़" : "documents"}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Main Evidence Uploader Component */}
      {selectedCase && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="section-title">
              {isHi ? "दस्तावेज़ अंतर्ग्रहण एवं मुहरबन्दी" : "Evidence Ingestion & Anchoring"}
              <span className="font-mono text-xs font-normal text-ink-500 ml-2">
                ({selectedCase.reference})
              </span>
            </h3>
            <span className="text-xs text-ink-400">
              {isHi ? "अधिकतम आकार: 25 एमबी" : "Statutory PDF limit: 25 MB"}
            </span>
          </div>

          <EvidenceUploader
            key={selectedCase.id}
            caseId={selectedCase.id}
            lang={lang}
          />
        </div>
      )}

      {/* Ingestion Pipeline Architecture & Statutory Admissibility */}
      <div className="surface overflow-hidden rounded-xl border border-paper-300 bg-paper-50/60 p-6 shadow-sm">
        <div className="flex items-center gap-2 mb-3">
          <IconShield className="h-5 w-5 text-brass-600" />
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
      <div className="surface overflow-hidden rounded-xl border border-paper-300 shadow-sm">
        <div className="flex items-center justify-between border-b border-paper-200 bg-paper-50/80 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <IconDoc className="h-5 w-5 text-brass-600" />
            <div>
              <h3 className="font-serif font-bold text-ink-900 text-sm">
                {isHi ? "मुक़दमे में हाल ही में दाखिल साक्ष्य" : "Exhibits Filed in Selected Docket"}
              </h3>
              <p className="text-xs text-ink-500">
                {selectedCase ? selectedCase.reference : ""} · {caseDocs.length} {isHi ? "दस्तावेज़" : "exhibits"}
              </p>
            </div>
          </div>
          {/* "100% SHA-256 Anchored" was a quantified claim about cryptographic
              state, rendered unconditionally for every case. The count of documents
              is a fact this component actually holds. */}
          <span className="chip-draft text-[0.6875rem]">
            {caseDocs.length} {isHi ? "दस्तावेज़" : caseDocs.length === 1 ? "document" : "documents"}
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
                            <span className="font-mono text-[0.6875rem] text-ink-400">ID: {doc.id.slice(0, 8)}…</span>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-ink-700">
                        v{latest?.version_no ?? 1}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[0.72rem] text-ink-500">
                        {latest?.sha256 ? `${latest.sha256.slice(0, 18)}…` : "—"}
                      </td>
                      {/* The lifecycle state, which this row actually carries, rather
                          than an integrity verdict it never computed. */}
                      <td className="px-4 py-3.5 text-[0.6875rem] text-ink-600">
                        {latest?.lifecycle_state === "disposed"
                          ? isHi ? "निपटाया गया" : "Disposed"
                          : latest?.is_derivative
                            ? isHi ? "संपादित" : "Redacted"
                            : isHi ? "मूल" : "Original"}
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
    </div>
  );
}
