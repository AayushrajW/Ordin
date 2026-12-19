"use client";

import React, { useState } from "react";
import EvidenceUploader from "../components/EvidenceUploader";
import { IconArrowRight, IconCases, IconCheck, IconDoc } from "../components/icons";
import { stateLabel } from "../components/ui";
import NewCase from "../components/NewCase";
import { docClassLabel } from "../lib/docClass";
import { isRegionalOnly, regional, type Language } from "../lib/i18n";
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
    en: ["Keep the original", "The file is kept exactly as it arrives, and its SHA-256 is recorded. It is sent in parts, each checked on arrival, so a dropped connection carries on from where it stopped."],
    hi: ["मूल फ़ाइल रखी जाती है", "फ़ाइल जैसी आती है वैसी ही रखी जाती है और उसका SHA-256 दर्ज होता है। वह भागों में भेजी जाती है, हर भाग पहुँचने पर जाँचा जाता है; संपर्क टूटने पर वहीं से आगे बढ़ती है।"],
    mr: ["मूळ फाइल जतन", "फाइल जशी येते तशीच जतन केली जाते आणि तिचा SHA-256 नोंदवला जातो. ती भागांत पाठवली जाते, प्रत्येक भाग पोहोचल्यावर तपासला जातो; जोडणी तुटल्यास थांबली तेथून पुढे सुरू होते."],
  },
  {
    en: ["Type by content", "Decided by the bytes, never the file name: PDF, photo, text file, Word .docx, video or audio. Anything else is refused."],
    hi: ["सामग्री से प्रकार", "प्रकार फ़ाइल के नाम से नहीं, सामग्री से तय होता है: पीडीएफ़, फ़ोटो, टेक्स्ट फ़ाइल, Word .docx, वीडियो या ऑडियो। शेष सब अस्वीकृत।"],
    mr: ["मजकुरावरून प्रकार", "प्रकार फाइलच्या नावावरून नव्हे, तर मजकुरावरून ठरतो: पीडीएफ, फोटो, टेक्स्ट फाइल, Word .docx, व्हिडिओ किंवा ऑडिओ. इतर काहीही नाकारले जाते."],
  },
  {
    // PyMuPDF opens a permissions-only encrypted PDF without asking, so only files
    // that need a password count here; the permissions-only kind is rebuilt.
    en: ["Make a copy safe to read", "JavaScript, launch actions, forms and links are left out of it. Up to 25 MB, a file that cannot be read (a password, more than 200 pages) is refused; a larger one is kept and marked not read. This is not a malware scan."],
    hi: ["पढ़ने हेतु सुरक्षित प्रति", "जावास्क्रिप्ट, क्रियाएँ, फ़ॉर्म व लिंक उसमें नहीं आते। 25 एमबी तक की जो फ़ाइल पढ़ी न जा सके (पासवर्ड, 200 से अधिक पृष्ठ) वह अस्वीकृत होती है; उससे बड़ी रखी जाती है और \"पढ़ी नहीं गई\" अंकित होती है। यह मैलवेयर स्कैन नहीं है।"],
    mr: ["वाचनासाठी सुरक्षित प्रत", "JavaScript, लाँच क्रिया, फॉर्म व लिंक तिच्यात घेतले जात नाहीत. 25 एमबीपर्यंतची जी फाइल वाचता येत नाही (पासवर्ड, 200 पेक्षा जास्त पाने) ती नाकारली जाते; त्यापेक्षा मोठी जतन केली जाते आणि \"वाचली नाही\" असे नोंदवले जाते. हे मालवेअर स्कॅन नाही."],
  },
  {
    // Not "anchored to the station Merkle audit chain": LocalAnchorStore is a linear
    // hash chain in our own Postgres, and anchoring is a separate retryable stage.
    en: ["Read, then anchor", "The worker reads the copy page by page, then anchors both digests. A new upload reads PENDING until then. Video and audio are anchored without being read."],
    hi: ["पढ़ना, फिर एंकर", "वर्कर प्रति को पृष्ठ-दर-पृष्ठ पढ़ता है, फिर दोनों डाइजेस्ट एंकर करता है। तब तक नया अपलोड PENDING दिखता है। वीडियो व ऑडियो बिना पढ़े एंकर होते हैं।"],
    mr: ["वाचन, नंतर अँकर", "वर्कर प्रत पानागणिक वाचतो, मग दोन्ही डायजेस्ट अँकर करतो. तोपर्यंत नवीन अपलोड PENDING दाखवतो. व्हिडिओ व ऑडिओ न वाचता अँकर केले जातात."],
  },
];

export default function CaseUploaderWorkbench({ cases, documentsMap, defaultCaseId, lang = "en", canUpload = true, canCreate = false }: CaseUploaderWorkbenchProps) {
  const [selectedCaseId, setSelectedCaseId] = useState<string>(defaultCaseId);
  // Choosing another case would take the uploader, and the upload with it, off the page.
  const [busy, setBusy] = useState(false);
  const r = regional(lang);
  const only = isRegionalOnly(lang);
  // English for English and paired readers, as before; the regional language alone otherwise.
  const t = (en: string, hi: string, mr: string) => (only ? (r === "mr" ? mr : hi) : en);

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
          {canUpload ? t("No case to upload to", "कोई मुक़दमा उपलब्ध नहीं", "अपलोड करण्यासाठी कोणतेही प्रकरण नाही") : t("Your post does not file documents", "आपका पद दस्तावेज़ दाखिल नहीं करता", "तुमचे पद दस्तऐवज दाखल करत नाही")}
        </p>
        <p className="mx-auto mt-1 max-w-md text-sm text-ink-500">
          {canUpload
            ? t(
                "A document is always filed into a case. Register one in your station, or ask your station house officer to put you on an existing case.",
                "दस्तावेज़ सदैव किसी मुक़दमे में दाखिल होता है। अपने थाने में मुक़दमा पंजीबद्ध करें, या थाना प्रभारी से नामांकन लें।",
                "दस्तऐवज नेहमी एखाद्या प्रकरणातच दाखल होतो. तुमच्या पोलीस ठाण्यात प्रकरण नोंदवा, किंवा ठाणे प्रभारी अधिकाऱ्यांना तुम्हाला सध्याच्या प्रकरणावर नेमण्यास सांगा.",
              )
            : t(
                "Writers, investigating officers and station house officers file documents. Supervisory, review, records, laboratory, prosecution and court posts do not.",
                "लेखक, विवेचक और थाना प्रभारी दस्तावेज़ दाखिल करते हैं।",
                "लेखनिक, तपास अधिकारी व ठाणे प्रभारी अधिकारी दस्तऐवज दाखल करतात. पर्यवेक्षी, पुनरावलोकन, अभिलेख, प्रयोगशाळा, अभियोजन व न्यायालयीन पदे दाखल करत नाहीत.",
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
    { n: 1, en: "Choose the case", hi: "मुक़दमा चुनें", mr: "प्रकरण निवडा", done: Boolean(selectedCase) },
    { n: 2, en: "Add the document", hi: "दस्तावेज़ जोड़ें", mr: "दस्तऐवज जोडा", done: false },
    { n: 3, en: "The worker reads and anchors", hi: "वर्कर पढ़ता व एंकर करता है", mr: "वर्कर वाचतो व अँकर करतो", done: false },
  ];

  return (
    <div className="space-y-6">
    <ol className="surface grid gap-2 p-2 sm:grid-cols-3" aria-label={t("Upload steps", "अपलोड के चरण", "अपलोडचे टप्पे")}>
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
              {t(`Step ${step.n}`, `चरण ${step.n}`, `टप्पा ${step.n}`)}
            </span>
            <span className="block truncate text-[0.875rem] font-semibold text-ink-900">{t(step.en, step.hi, step.mr)}</span>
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
              <h2 id="step-case" className="panel-title">{t("Choose the case", "मुक़दमा चुनें", "प्रकरण निवडा")}</h2>
            </div>
            {selectedCase && (
              <a href={`/cases/${selectedCase.id}`} className="text-[0.8125rem] font-medium text-accent-700 hover:text-accent-800">
                {t("Open case", "मुक़दमा खोलें", "प्रकरण उघडा")} <IconArrowRight className="inline h-3 w-3" />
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
                  disabled={busy}
                  onClick={() => setSelectedCaseId(c.id)}
                  className={`flex items-start justify-between gap-3 rounded-2xl border px-4 py-3.5 text-left transition disabled:cursor-not-allowed disabled:opacity-60 ${
                    isSelected
                      ? "border-accent-500 bg-accent-50 shadow-card ring-1 ring-accent-500"
                      : "border-paper-300 bg-white hover:-translate-y-0.5 hover:border-ink-200 hover:shadow-card"
                  }`}
                >
                  <span className="tile-cases h-9 w-9"><IconCases className="h-4 w-4" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-mono text-sm font-semibold text-ink-900">{c.reference}</span>
                    <span className="mt-0.5 block text-[0.8125rem] text-ink-500">
                      {stateLabel(c.state, lang)} · {docCount} {t(docCount === 1 ? "document" : "documents", "दस्तावेज़", "दस्तऐवज")}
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
          {canCreate && !busy && (
            <details className="border-t border-paper-200 px-5 py-4">
              <summary className="cursor-pointer text-[0.875rem] font-semibold text-accent-700">
                {t("Not listed? Register a new case", "सूची में नहीं? नया मुक़दमा पंजीबद्ध करें", "यादीत नाही? नवीन प्रकरण नोंदवा")}
              </summary>
              <div className="mt-4 max-w-sm"><NewCase lang={lang} next="/upload" /></div>
            </details>
          )}
        </section>

        {/* Step 2 - the file */}
        {selectedCase && (
          <section aria-labelledby="step-file" className="space-y-3">
            <div className="flex items-center gap-3 px-1">
              <span className="num grid h-8 w-8 place-items-center rounded-full bg-gradient-to-b from-accent-500 to-accent-600 font-display text-[0.9rem] font-semibold text-white shadow-seal">2</span>
              <h2 id="step-file" className="panel-title">
                {t("Add the document", "दस्तावेज़ जोड़ें", "दस्तऐवज जोडा")}
                <span className="ml-2 font-mono text-xs font-normal text-ink-500">{selectedCase.reference}</span>
              </h2>
            </div>
            <EvidenceUploader key={selectedCase.id} caseId={selectedCase.id} lang={lang} showHeader={false} onBusyChange={setBusy} />
          </section>
        )}
      </div>

      <aside className="space-y-6">
        <section className="panel" aria-labelledby="intake-steps">
          <div className="panel-head">
            <div className="flex items-center gap-3">
              <span className="tile-assurance h-9 w-9"><IconCheck className="h-4 w-4" /></span>
              <h2 id="intake-steps" className="panel-title">{t("What happens on upload", "अपलोड पर क्या होता है", "अपलोड केल्यावर काय होते")}</h2>
            </div>
          </div>
          <ol className="relative space-y-4 px-5 py-5">
            <span aria-hidden className="absolute bottom-8 left-[2.05rem] top-8 w-px bg-paper-300" />
            {INTAKE_STEPS.map((step, i) => {
              const [title, body] = only ? (r === "mr" ? step.mr : step.hi) : step.en;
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
          {/* This deployment's settings (api/config.py), measured against the worker's
              memory (ADR 0050). No statute says them. */}
          <p className="border-t border-paper-200 bg-paper-100/60 px-5 py-3 text-[0.8125rem] text-ink-500">
            {t(
              "Any of these up to 2 GB is kept. PDFs are read up to 50 MB; images, text files and Word up to 25 MB.",
              "इनमें से कोई भी 2 जीबी तक रखी जाती है। पीडीएफ़ 50 एमबी तक; चित्र, टेक्स्ट व Word 25 एमबी तक पढ़े जाते हैं।",
              "यांपैकी कोणतीही फाइल 2 जीबीपर्यंत जतन केली जाते. पीडीएफ 50 एमबीपर्यंत; चित्रे, टेक्स्ट फाइल व Word 25 एमबीपर्यंत वाचल्या जातात.",
            )}
          </p>
        </section>

        {selectedCase && (
          <section className="panel" aria-labelledby="in-case">
            <div className="panel-head">
              <h2 id="in-case" className="panel-title flex items-center gap-3">
                <span className="tile-documents h-9 w-9"><IconDoc className="h-4 w-4" /></span>
                {t("Already in this case", "इस मुक़दमे में", "या प्रकरणात आधीपासून")}
                <span className="num ml-2 text-sm font-normal text-ink-400">{caseDocs.length}</span>
              </h2>
            </div>
            {caseDocs.length === 0 ? (
              <p className="px-5 py-4 text-sm text-ink-500">{t("Nothing filed yet.", "अभी कुछ दाखिल नहीं।", "अद्याप काहीही दाखल नाही.")}</p>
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
                            {docClassLabel(doc, lang, true)} · {doc.masked ? t("protected identity", "संरक्षित पहचान", "संरक्षित ओळख") : latest ? `v${latest.version_no}` : "—"}
                            {latest?.lifecycle_state === "disposed" ? ` · ${t("disposed", "निस्तारित", "निकाली")}` : ""}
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
