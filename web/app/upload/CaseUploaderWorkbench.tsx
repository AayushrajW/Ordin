"use client";

import React, { useState } from "react";
import EvidenceUploader from "../components/EvidenceUploader";
import { IconArrowRight, IconCases, IconCheck, IconDoc } from "../components/icons";
import { stateLabel } from "../components/ui";
import NewCase from "../components/NewCase";
import { docClassLabel } from "../lib/docClass";
import type { Language } from "../lib/i18n";
import type { CaseRecord, DocumentRecord } from "../lib/api";

interface CaseUploaderWorkbenchProps {
  cases: CaseRecord[];
  documentsMap: Record<string, DocumentRecord[]>;
  defaultCaseId: string;
  lang?: Language;
  canUpload?: boolean;
  canCreate?: boolean;
}

/** What the intake stage does, in the order `infra/intake.py` does it. **This panel
 *  used to cite two statutes it does not implement**, a court form, and a "neutralize
 *  weaponized exploits" safety claim; its steps were also out of order (the digest of
 *  what is stored is taken over the rebuilt bytes, so it comes last). */
const INTAKE_STEPS = [
  {
    en: ["Type by content", "Decided by the bytes, never the file name. A photo (JPEG, PNG, iPhone HEIC, WebP) becomes an upright one-page PDF; a text file or Word .docx is typeset into one. The original's digest is kept. Anything else is refused."],
    hi: ["सामग्री से प्रकार", "प्रकार फ़ाइल के नाम से नहीं, सामग्री से तय होता है। शेष सब अस्वीकृत।"],
  },
  {
    // PyMuPDF opens a permissions-only encrypted PDF without asking, so only files
    // that need a password are refused; the permissions-only kind is rebuilt.
    en: ["Refuse", "Files that need a password to open, and anything over 200 pages, are refused."],
    hi: ["अस्वीकृति", "पासवर्ड वाली अथवा 200 पृष्ठ से अधिक संचिका अस्वीकृत होती है।"],
  },
  {
    en: ["Strip and rebuild", "Removes JavaScript, launch actions, XFA forms, annotations and links; rebuilds without metadata or embedded files, then re-checks. This is not a malware scan."],
    hi: ["सक्रिय सामग्री निष्कासन", "जावास्क्रिप्ट, क्रियाएँ, फ़ॉर्म व लिंक हटाकर पुनर्निर्माण। यह मैलवेयर स्कैन नहीं है।"],
  },
  {
    // Not "anchored to the station Merkle audit chain": LocalAnchorStore is a linear
    // hash chain in our own Postgres, and anchoring is a separate retryable stage.
    en: ["Digest, then anchor", "Records the SHA-256 of what arrived and of what was stored. The worker anchors it afterwards, so a new upload reads PENDING until then."],
    hi: ["डाइजेस्ट, फिर एंकर", "जो आया और जो संचित हुआ, दोनों का डाइजेस्ट दर्ज। तब तक संस्करण PENDING।"],
  },
];

export default function CaseUploaderWorkbench({ cases, documentsMap, defaultCaseId, lang = "en", canUpload = true, canCreate = false }: CaseUploaderWorkbenchProps) {
  const [selectedCaseId, setSelectedCaseId] = useState<string>(defaultCaseId);
  const isHi = lang === "hi";
  const t = (en: string, hi: string) => (isHi ? hi : en);

  const workable = cases.filter((c) => !c.reference.startsWith("SNT-"));
  const selectedCase = workable.find((c) => c.id === selectedCaseId) ?? workable[0];
  const caseDocs = (selectedCase ? documentsMap[selectedCase.id] : []) ?? [];

  if (workable.length === 0) {
    return (
      <div className="panel px-6 py-14 text-center">
        <span className="tile-upload mx-auto mb-4 h-14 w-14 rounded-2xl">
          <IconCases className="h-6 w-6" />
        </span>
        <p className="text-sm font-semibold text-ink-800">
          {canUpload ? t("No case to upload to", "कोई मुक़दमा उपलब्ध नहीं") : t("Your post does not file documents", "आपका पद दस्तावेज़ दाखिल नहीं करता")}
        </p>
        <p className="mx-auto mt-1 max-w-md text-sm text-ink-500">
          {canUpload
            ? t(
                "A document is always filed into a case. Register one in your station, or ask your station house officer to put you on an existing case.",
                "दस्तावेज़ सदैव किसी मुक़दमे में दाखिल होता है। अपने थाने में मुक़दमा पंजीबद्ध करें, या थाना प्रभारी से नामांकन लें।",
              )
            : t(
                "Writers, investigating officers and station house officers file documents. Supervisory, review, records, laboratory, prosecution and court posts do not.",
                "लेखक, विवेचक और थाना प्रभारी दस्तावेज़ दाखिल करते हैं।",
              )}
        </p>
        {canUpload && canCreate && (
          <div className="mx-auto mt-6 max-w-sm"><NewCase lang={lang} next="/upload" /></div>
        )}
      </div>
    );
  }

  // The stepper only names the steps below; it decides nothing.
  const steps = [
    { n: 1, en: "Choose the case", hi: "मुक़दमा चुनें", done: Boolean(selectedCase) },
    { n: 2, en: "Add the document", hi: "दस्तावेज़ जोड़ें", done: false },
    { n: 3, en: "The worker reads and anchors", hi: "वर्कर पढ़ता व एंकर करता है", done: false },
  ];

  return (
    <div className="space-y-6">
    <ol className="surface grid gap-2 p-2 sm:grid-cols-3" aria-label={t("Upload steps", "अपलोड के चरण")}>
      {steps.map((step, i) => (
        <li
          key={step.n}
          className={`flex items-center gap-3 rounded-xl px-4 py-3 ${i === 1 ? "bg-accent-50 ring-1 ring-inset ring-accent-100" : ""}`}
        >
          <span className="num grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-b from-accent-500 to-accent-600 font-display text-[0.95rem] font-semibold text-white shadow-seal">
            {step.done ? <IconCheck className="h-4 w-4" /> : step.n}
          </span>
          <span className="min-w-0">
            <span className="block font-mono text-[0.65rem] font-medium uppercase tracking-eyebrow text-ink-400">
              {t(`Step ${step.n}`, `चरण ${step.n}`)}
            </span>
            <span className="block truncate text-[0.875rem] font-semibold text-ink-900">{t(step.en, step.hi)}</span>
          </span>
        </li>
      ))}
    </ol>
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="min-w-0 space-y-6">
        {/* Step 1 - the case */}
        <section className="panel" aria-labelledby="step-case">
          <div className="panel-head">
            <div className="flex items-center gap-3">
              <span className="num grid h-8 w-8 place-items-center rounded-full bg-gradient-to-b from-accent-500 to-accent-600 font-display text-[0.9rem] font-semibold text-white shadow-seal">1</span>
              <h2 id="step-case" className="panel-title">{t("Choose the case", "मुक़दमा चुनें")}</h2>
            </div>
            {selectedCase && (
              <a href={`/cases/${selectedCase.id}`} className="text-[0.8125rem] font-medium text-accent-700 hover:text-accent-800">
                {t("Open case", "मुक़दमा खोलें")} <IconArrowRight className="inline h-3 w-3" />
              </a>
            )}
          </div>
          <div className="panel-body grid gap-3 sm:grid-cols-2 xl:grid-cols-3" role="radiogroup" aria-labelledby="step-case">
            {workable.map((c) => {
              const isSelected = c.id === selectedCase?.id;
              const docCount = documentsMap[c.id]?.length ?? 0;
              return (
                <button
                  key={c.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => setSelectedCaseId(c.id)}
                  className={`flex items-start justify-between gap-3 rounded-2xl border px-4 py-3.5 text-left transition ${
                    isSelected
                      ? "border-accent-500 bg-accent-50 shadow-card ring-1 ring-accent-500"
                      : "border-paper-300 bg-white hover:-translate-y-0.5 hover:border-ink-200 hover:shadow-card"
                  }`}
                >
                  <span className="tile-cases h-9 w-9"><IconCases className="h-4 w-4" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-mono text-sm font-semibold text-ink-900">{c.reference}</span>
                    <span className="mt-0.5 block text-[0.8125rem] text-ink-500">
                      {stateLabel(c.state)} · {docCount} {t(docCount === 1 ? "document" : "documents", "दस्तावेज़")}
                    </span>
                  </span>
                  <span
                    className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border ${
                      isSelected ? "border-accent-600 bg-accent-600 text-white" : "border-paper-400"
                    }`}
                  >
                    {isSelected && <IconCheck className="h-2.5 w-2.5" />}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Step 2 - the file */}
        {selectedCase && (
          <section aria-labelledby="step-file" className="space-y-3">
            <div className="flex items-center gap-3 px-1">
              <span className="num grid h-8 w-8 place-items-center rounded-full bg-gradient-to-b from-accent-500 to-accent-600 font-display text-[0.9rem] font-semibold text-white shadow-seal">2</span>
              <h2 id="step-file" className="panel-title">
                {t("Add the document", "दस्तावेज़ जोड़ें")}
                <span className="ml-2 font-mono text-xs font-normal text-ink-500">{selectedCase.reference}</span>
              </h2>
            </div>
            <EvidenceUploader key={selectedCase.id} caseId={selectedCase.id} lang={lang} showHeader={false} />
          </section>
        )}
      </div>

      <aside className="space-y-6">
        <section className="panel" aria-labelledby="intake-steps">
          <div className="panel-head">
            <div className="flex items-center gap-3">
              <span className="tile-assurance h-9 w-9"><IconCheck className="h-4 w-4" /></span>
              <h2 id="intake-steps" className="panel-title">{t("What happens on upload", "अपलोड पर क्या होता है")}</h2>
            </div>
          </div>
          <ol className="relative space-y-4 px-5 py-5">
            <span aria-hidden className="absolute bottom-8 left-[2.05rem] top-8 w-px bg-paper-300" />
            {INTAKE_STEPS.map((step, i) => {
              const [title, body] = isHi ? step.hi : step.en;
              return (
                <li key={title} className="flex gap-3">
                  <span className="num relative z-10 mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white text-[0.72rem] font-semibold text-ink-700 ring-1 ring-paper-400">
                    {i + 1}
                  </span>
                  <span>
                    <span className="block text-[0.875rem] font-semibold text-ink-900">{title}</span>
                    <span className="mt-0.5 block text-[0.8125rem] leading-relaxed text-ink-500">{body}</span>
                  </span>
                </li>
              );
            })}
          </ol>
          {/* 25 MB is MAX_BYTES in infra/intake.py, chosen to fit 8 GB of RAM. No
              statute says it. */}
          <p className="border-t border-paper-200 bg-paper-100/60 px-5 py-3 text-[0.8125rem] text-ink-500">
            {t("PDF, image, text file or Word .docx, up to 25 MB.", "पीडीएफ़, चित्र, टेक्स्ट या Word .docx, अधिकतम 25 एमबी।")}
          </p>
        </section>

        {selectedCase && (
          <section className="panel" aria-labelledby="in-case">
            <div className="panel-head">
              <h2 id="in-case" className="panel-title flex items-center gap-3">
                <span className="tile-documents h-9 w-9"><IconDoc className="h-4 w-4" /></span>
                {t("Already in this case", "इस मुक़दमे में")}
                <span className="num ml-2 text-sm font-normal text-ink-400">{caseDocs.length}</span>
              </h2>
            </div>
            {caseDocs.length === 0 ? (
              <p className="px-5 py-4 text-sm text-ink-500">{t("Nothing filed yet.", "अभी कुछ दाखिल नहीं।")}</p>
            ) : (
              <ul className="divide-y divide-paper-200">
                {caseDocs.slice(0, 8).map((doc) => {
                  const latest = doc.versions.at(-1);
                  return (
                    <li key={doc.id}>
                      <a href={`/documents/${doc.id}`} className="flex items-center gap-3 px-5 py-3 transition hover:bg-paper-100/60">
                        <span className="tile-documents h-8 w-8 rounded-lg"><IconDoc className="h-4 w-4" /></span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[0.875rem] font-medium text-ink-900">{doc.title}</span>
                          <span className="block text-[0.75rem] text-ink-500">
                            {docClassLabel(doc, lang, true)} · {doc.masked ? t("protected identity", "संरक्षित पहचान") : latest ? `v${latest.version_no}` : "—"}
                            {latest?.lifecycle_state === "disposed" ? ` · ${t("disposed", "निस्तारित")}` : ""}
                          </span>
                        </span>
                        <IconArrowRight className="h-3 w-3 shrink-0 text-ink-300" />
                      </a>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
      </aside>
    </div>
    </div>
  );
}
