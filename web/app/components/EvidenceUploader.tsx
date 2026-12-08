"use client";

import React, { useState, useRef } from "react";
import { IconUpload, IconDoc, IconCheck, IconLock, IconClock, IconAlert } from "./icons";
import type { Language } from "../lib/i18n";

interface EvidenceUploaderProps {
  caseId: string;
  lang?: Language;
  onUploadSuccess?: (documentId?: string) => void;
}

// Document names, without the section numbers that used to follow them. The one on
// the FIR was wrong twice over — the penal code cited for a procedural provision,
// with the superseded CrPC number — and CLAUDE.md forbids guessing the rest.
// **Seizure memo sent `statement`.** It sat in the list under a label nobody would
// read as a statement, so filing one satisfied the BLOCKING "Complainant or witness
// statement" item in `policies/completeness.v1.yaml` and could unblock the move to
// `filed`. It now sends `other`, which counts toward no item, as the Malkhana extract
// already did. `court_order` was a valid class with no option.
const LEGAL_DOC_CLASSES = [
  { value: "fir", label: "First Information Report (FIR)", hindi: "प्रथम सूचना रिपोर्ट (प्र.सू.रि.)" },
  { value: "statement", label: "Complainant Statement", hindi: "शिकायतकर्ता बयान" },
  { value: "statement", label: "Witness Statement", hindi: "साक्षी बयान" },
  { value: "forensic_report", label: "Forensic Science Lab (FSL) Report", hindi: "विधि विज्ञान प्रयोगशाला आख्या" },
  { value: "charge_sheet", label: "Police Final Report / Charge Sheet", hindi: "अंतिम पुलिस रिपोर्ट / आरोप पत्र" },
  { value: "court_order", label: "Court Order", hindi: "न्यायालय आदेश" },
  { value: "other", label: "Seizure & Recovery Memo", hindi: "जब्ती एवं बरामदगी पंचनामा" },
  { value: "other", label: "Malkhana Property Register Extract", hindi: "मालखाना संपत्ति रजिस्टर इंद्राज" },
];

// Which checklist item each class counts toward - the labels in
// `policies/completeness.v1.yaml`, so the helper text names the real consequence.
const COUNTS_TOWARD: Record<string, { en: string; hi: string } | null> = {
  fir: { en: "First Information Report", hi: "प्रथम सूचना रिपोर्ट" },
  statement: { en: "Complainant or witness statement", hi: "शिकायतकर्ता अथवा साक्षी बयान" },
  forensic_report: { en: "Forensic report", hi: "फ़ॉरेंसिक रिपोर्ट" },
  charge_sheet: { en: "Charge sheet", hi: "आरोप पत्र" },
  court_order: { en: "Court order", hi: "न्यायालय आदेश" },
  other: null,
};

const ERROR_MESSAGES: Record<string, string> = {
  // "Statutory evidence requires" and "statutory ingestion limit" described this
  // application's own config as law. 25 MB is MAX_BYTES in `infra/intake.py`.
  notpdf: "The file content is neither a PDF nor a supported image.",
  // Three server codes map here: the size, page and pixel caps.
  toolarge: "The file exceeds this repository's limits: 25 MB, 200 pages, or 80 megapixels per image.",
  encrypted: "The PDF needs a password to open, so it cannot be read or verified.",
  unreadable: "The PDF could not be parsed. The file may be corrupt.",
  unsafe: "Active content (JavaScript/launch macros) detected and could not be sanitized.",
  input: "Invalid submission data. Please verify case docket and file.",
  refused: "You do not hold custody clearance to upload documents to this case.",
  session: "Your session has expired. Please sign in again.",
  unreachable: "The evidence repository is temporarily unreachable. Please check backend connection.",
  rate: "Too many upload requests. Please wait a moment.",
};

export default function EvidenceUploader({ caseId, lang = "en", onUploadSuccess }: EvidenceUploaderProps) {
  const [dragActive, setDragActive] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  // The option's index, not its value: several options share a class, and a select
  // keyed on value snaps back to the first of them after every change.
  const [classIndex, setClassIndex] = useState(0);
  const docClass = LEGAL_DOC_CLASSES[classIndex]?.value ?? "other";
  const countsToward = COUNTS_TOWARD[docClass] ?? null;
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStage, setUploadStage] = useState<string>("");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isHi = lang === "hi";
  const isBi = lang === "bilingual";

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelected(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      handleFileSelected(e.target.files[0]);
    }
  };

  const handleFileSelected = (file: File) => {
    setUploadError(null);
    setUploadSuccess(null);
    if (file.size > 25 * 1024 * 1024) {
      setUploadError(isHi ? "फ़ाइल 25 एमबी की सीमा से अधिक है।" : "File exceeds this repository's 25 MB upload limit.");
      return;
    }
    if (!file.name.toLowerCase().endsWith(".pdf") && file.type !== "application/pdf") {
      // This uploader, not the repository: intake also takes photographs (ADR 0022),
      // through the case page's uploader.
      setUploadError(isHi ? "यह अपलोडर केवल पीडीएफ़ फ़ाइलें लेता है।" : "This uploader takes PDF files only.");
      return;
    }
    setSelectedFile(file);
  };

  const clearSelectedFile = (e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
    }
    setSelectedFile(null);
    setUploadError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploadError(null);
    setUploadSuccess(null);

    if (!selectedFile) {
      setUploadError(
        isHi
          ? "कृपया पहले एक पीडीएफ़ साक्ष्य दस्तावेज़ का चयन करें।"
          : "Please select a PDF evidence file before submitting."
      );
      fileInputRef.current?.click();
      return;
    }

    if (selectedFile.size > 25 * 1024 * 1024) {
      setUploadError(isHi ? "फ़ाइल 25 एमबी की सीमा से अधिक है।" : "File exceeds this repository's 25 MB upload limit.");
      return;
    }

    try {
      // **One indeterminate state, not timed percentages.** 15/45/75% and their stage
      // names were set by setTimeout at 0/300/700 ms, so a slow link showed "Computing
      // the SHA-256 digest... 75%" while the bytes were still in transit. The server
      // reports nothing until it answers; the bar says only that.
      setUploading(true);
      setUploadProgress(0);
      setUploadStage(
        isHi
          ? "अपलोड जारी; सर्वर उत्तर देने से पहले शोधन एवं हैश करता है..."
          : "Uploading; the server sanitises and hashes before it replies...",
      );

      const formData = new FormData();
      formData.append("case_id", caseId);
      formData.append("doc_class", docClass);
      formData.append("file", selectedFile);
      formData.append("next", `/cases/${caseId}`);

      const res = await fetch("/actions/upload", {
        method: "POST",
        body: formData,
        credentials: "same-origin",
      });

      // **Every outcome is a 303, refusals included** (`/actions/upload` answers each
      // with `back(...)`), and fetch follows it. Testing `res.redirected` first sent a
      // refused, encrypted or oversized upload down the success branch - and the
      // error branch below it could never run. The outcome is in where it landed:
      // success goes to `/documents/{id}?uploaded=1`, every failure carries `error=`.
      const landed = new URL(res.url || window.location.href, window.location.href);
      const errCode = landed.searchParams.get("error");
      const succeeded = res.ok && !errCode && landed.searchParams.get("uploaded") === "1";

      if (!succeeded) {
        setUploadError(
          (errCode ? ERROR_MESSAGES[errCode] : undefined) ||
            (isHi ? "यह फ़ाइल अस्वीकार कर दी गई।" : "The upload was refused."),
        );
        setUploading(false);
        setUploadProgress(0);
        return;
      }

      // Queued, not anchored: OCR, extraction, signing and anchoring are worker
      // stages that run after this request returns (`api/documents.py`).
      setUploadProgress(100);
      setUploadStage(isHi ? "अपलोड पूर्ण। दस्तावेज़ खोला जा रहा है..." : "Uploaded. Opening the document...");
      setUploadSuccess(
        isHi
          ? "अपलोड एवं पंक्तिबद्ध। ओसीआर, निष्कर्षण, हस्ताक्षर एवं एंकरिंग वर्कर में चलते हैं।"
          : "Uploaded and queued. OCR, extraction, signing and anchoring run in the worker.",
      );
      setTimeout(() => {
        window.location.href = landed.pathname + landed.search;
      }, 600);
    } catch (err: unknown) {
      setUploading(false);
      setUploadProgress(0);
      setUploadError(
        isHi
          ? "अपलोड विफल रहा। कृपया सर्वर कनेक्शन की जाँच करें।"
          : "Upload request failed. Please check network connection and try again."
      );
    }
  };

  return (
    <div className="surface overflow-hidden rounded-xl border border-paper-300 shadow-sm animate-rise">
      <div className="border-b border-paper-200 bg-paper-50/80 px-6 py-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 place-items-center rounded-lg bg-brass-100 text-brass-700">
              <IconUpload className="h-5 w-5" />
            </span>
            <div>
              <h3 className="font-serif font-bold text-ink-900 text-base">
                {isHi ? "साक्ष्य अंतर्ग्रहण एवं दस्तावेज़ पंजीकरण" : "Evidence Intake & Document Filing"}
              </h3>
              {lang !== "en" && (
                <p lang="hi" className="hi text-xs text-ink-500">
                  {isHi ? "दस्तावेज़ सफ़ाई एवं हैशिंग; एंकरिंग बाद में" : "साक्ष्य अंतर्ग्रहण एवं दस्तावेज़ पंजीकरण"}
                </p>
              )}
            </div>
          </div>
          {/* Was a green "Hashed & anchored", shown before any file was chosen. This
              request hashes; anchoring is the worker's last stage, after it returns.
              A description of the process, in neutral styling, not a verdict. */}
          <span className="chip text-[0.6875rem] bg-paper-100 text-ink-600">
            {isHi ? "अपलोड पर हैश; एंकर वर्कर द्वारा" : "Hashed on upload; anchored by the worker"}
          </span>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="p-6 space-y-5"
      >
        <input type="hidden" name="case_id" value={caseId} />
        <input type="hidden" name="next" value={`/cases/${caseId}`} />

        {uploadError && (
          <div className="flex items-start gap-2.5 rounded-lg bg-danger-50 px-4 py-3 text-xs text-danger-800 ring-1 ring-inset ring-danger-200 animate-rise">
            <IconAlert className="h-4 w-4 shrink-0 text-danger-600 mt-0.5" />
            <div className="flex-1 font-medium">{uploadError}</div>
          </div>
        )}

        {uploadSuccess && (
          <div className="flex items-start gap-2.5 rounded-lg bg-verified-50 px-4 py-3 text-xs text-verified-800 ring-1 ring-inset ring-verified-200 animate-rise">
            <IconCheck className="h-4 w-4 shrink-0 text-verified-600 mt-0.5" />
            <div className="flex-1 font-medium">{uploadSuccess}</div>
          </div>
        )}

        <div className="grid gap-5 sm:grid-cols-2">
          {/* Document Classification */}
          <div>
            <label className="block">
              <span className="mb-1.5 block text-[0.7rem] font-semibold uppercase tracking-wider text-ink-500">
                {isHi ? "साक्ष्य प्रकार" : isBi ? "Evidence Class · दस्तावेज़ प्रकार" : "Evidence Class"}
              </span>
              <select
                value={classIndex}
                onChange={(e) => setClassIndex(Number(e.target.value))}
                disabled={uploading}
                className="field w-full text-xs font-medium"
              >
                {LEGAL_DOC_CLASSES.map((c, idx) => (
                  <option key={`${c.value}-${idx}`} value={idx}>
                    {lang === "en" ? c.label : isHi ? c.hindi : `${c.label} · ${c.hindi}`}
                  </option>
                ))}
              </select>
            </label>
            <p className="mt-1.5 text-[0.6875rem] text-ink-400">
              {countsToward
                ? isHi
                  ? `जाँच सूची में "${countsToward.hi}" मद में गिना जाता है (इस भंडार की नीति संचिका)।`
                  : `Counts toward the checklist item "${countsToward.en}" (this repository's policy file).`
                : isHi
                ? "जाँच सूची के किसी मद में नहीं गिना जाता।"
                : "Counts toward no checklist item."}
            </p>
          </div>

          {/* Evidence Security Classification */}
          <div>
            <label className="block">
              <span className="mb-1.5 block text-[0.7rem] font-semibold uppercase tracking-wider text-ink-500">
                {isHi ? "इसे कौन देख सकता है" : "Who can see it"}
              </span>
              {/* Was "Restricted to Authorized Station Officers & IO" beside a shield.
                  Station and rank open nothing: access is a designation on this case
                  or a grant for it. And AR-12 keeps shields off intake entirely,
                  because intake makes an authenticity claim, never a safety one. */}
              <div className="flex items-center gap-2 rounded-lg border border-paper-300 bg-paper-50 px-3.5 py-2 text-xs text-ink-700">
                <IconLock className="h-4 w-4 text-ink-500 shrink-0" />
                <span className="font-medium">
                  {isHi
                    ? "इस मुक़दमे पर नामित व्यक्ति, या इसकी स्वीकृति धारक"
                    : "Those designated on this case, or holding a grant for it"}
                </span>
              </div>
            </label>
            {/* Was "auto-redacted in compliance with privacy laws": a compliance
                claim, and nothing redacts automatically - a derivative exists only
                when a person holding the original asks for one. */}
            <p className="mt-1.5 text-[0.6875rem] text-ink-400">
              {isHi
                ? "मूल दस्तावेज़ तक पहुँच वाला व्यक्ति विलोपित प्रति बना सकता है; प्रयोजन-सीमित स्वीकृति धारकों को केवल विलोपित प्रतियाँ मिलती हैं।"
                : "A person with access to the original can produce a redacted copy; purpose-limited grantees receive only redacted copies."}
            </p>
          </div>
        </div>

        {/* Drag and Drop Zone */}
        <div
          onDragEnter={handleDrag}
          onDragLeave={handleDrag}
          onDragOver={handleDrag}
          onDrop={handleDrop}
          onClick={() => {
            if (!uploading) fileInputRef.current?.click();
          }}
          className={`relative flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-7 text-center transition cursor-pointer ${
            dragActive
              ? "border-brass-500 bg-brass-50/50 scale-[1.005]"
              : selectedFile
              ? "border-verified-400 bg-verified-50/30"
              : uploadError
              ? "border-danger-300 bg-paper-50/60 hover:bg-paper-100/60"
              : "border-paper-300 bg-paper-50/40 hover:bg-paper-100/60 hover:border-paper-400"
          }`}
        >
          {/* Note: no 'required' on hidden input to prevent Chrome uncompressible focus abort */}
          <input
            ref={fileInputRef}
            type="file"
            name="file"
            accept=".pdf,application/pdf"
            onChange={handleFileChange}
            className="hidden"
          />

          <span className={`grid h-12 w-12 place-items-center rounded-full shadow-sm ring-1 ring-paper-300 mb-3 ${
            selectedFile ? "bg-verified-100 text-verified-700" : "bg-white text-brass-600"
          }`}>
            {selectedFile ? <IconCheck className="h-6 w-6 text-verified-600" /> : <IconDoc className="h-6 w-6" />}
          </span>

          {selectedFile ? (
            <div className="space-y-1">
              <p className="font-semibold text-sm text-ink-900 break-all max-w-lg mx-auto">
                {selectedFile.name}
              </p>
              <p className="text-xs text-ink-500">
                {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB · {isHi ? "अंतर्ग्रहण एवं शोधन हेतु तैयार" : "Ready for sanitising and hashing"}
              </p>
              <div className="pt-2 flex items-center justify-center gap-3">
                <span className="inline-flex items-center gap-1 rounded-full bg-verified-100 px-2.5 py-0.5 text-[0.6875rem] font-semibold text-verified-800">
                  <IconCheck className="h-3 w-3" /> {isHi ? "दस्तावेज़ चयनित" : "File Ready"}
                </span>
                {!uploading && (
                  <button
                    type="button"
                    onClick={clearSelectedFile}
                    className="text-xs font-medium text-danger-700 hover:text-danger-900 hover:underline"
                  >
                    {isHi ? "फ़ाइल बदलें" : "Change File"}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div>
              <p className="font-semibold text-sm text-ink-800">
                {isHi ? "दस्तावेज़ चुनने के लिए यहाँ क्लिक करें या ड्रैग-एंड-ड्रॉप करें" : "Click to browse or drag & drop evidence file here"}
              </p>
              <p className="mt-1 text-xs text-ink-500">
                {isHi
                  ? "पीडीएफ़ संचिका (प्राथमिकी, बयान, या प्रयोगशाला आख्या)"
                  : "A PDF: FIR, statement, or FSL laboratory report"}
              </p>
              <div className="mt-3">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    fileInputRef.current?.click();
                  }}
                  className="btn-quiet py-1.5 px-3.5 text-xs font-medium text-ink-700 shadow-xs hover:border-ink-400"
                >
                  <IconUpload className="h-3.5 w-3.5 mr-1 text-brass-600 inline" />
                  {isHi ? "फ़ाइल चुनें (Browse PDF)" : "Choose PDF File"}
                </button>
              </div>
              <p className="mt-2 text-[0.6875rem] font-medium text-brass-700">
                {isHi ? "अधिकतम 25 एमबी · सक्रिय सामग्री एवं दस्तावेज़ मेटाडेटा हटाया जाता है" : "Max 25 MB · Removes active content and document metadata"}
              </p>
            </div>
          )}
        </div>

        {/* Uploading progress bar */}
        {uploading && (
          <div className="surface rounded-lg border border-brass-300 bg-brass-50/30 p-4 space-y-2 animate-rise">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-ink-900 flex items-center gap-1.5">
                <IconClock className="h-3.5 w-3.5 text-brass-600 animate-spin" />
                {uploadStage}
              </span>
            </div>
            {/* Full only once the server has answered; until then, a pulse - no number. */}
            <div className="h-2 w-full overflow-hidden rounded-full bg-paper-300">
              <div
                className={`h-full rounded-full bg-brass-600 transition-all duration-300 ease-out ${
                  uploadProgress === 100 ? "" : "animate-pulse"
                }`}
                style={{ width: "100%", opacity: uploadProgress === 100 ? 1 : 0.35 }}
              />
            </div>
          </div>
        )}

        {/* The steps intake takes, in order - numbered, not ticked. Four green checks
            sat here before anything was uploaded, and the last said "Audit chain
            anchor": the anchor is a separate chain from the audit log, written by the
            worker after this request returns. */}
        <ol className="grid gap-2 sm:grid-cols-4 text-[0.72rem]">
          {[
            { en: "Magic-bytes check", hi: "मैजिक बाइट्स परीक्षण" },
            { en: "Active-content removal", hi: "सक्रिय सामग्री निष्कासन" },
            { en: "SHA-256 digest", hi: "एसएचए-256 डाइजेस्ट" },
            { en: "Then, in the worker: OCR, extract, sign, anchor", hi: "फिर वर्कर में: ओसीआर, निष्कर्षण, हस्ताक्षर, एंकर" },
          ].map((step, i) => (
            <li key={step.en} className="flex items-center gap-2 rounded-lg border border-paper-200 bg-white p-2 text-ink-600">
              <span className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-paper-200 font-mono text-[0.6rem] text-ink-700">{i + 1}</span>
              <span>{isHi ? step.hi : step.en}</span>
            </li>
          ))}
        </ol>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-paper-200">
          <p className="text-[0.6875rem] text-ink-400">
            {isHi
              ? "अपलोड किया गया दस्तावेज़ ओसीआर निष्कर्षण एवं एंकरिंग हेतु पंक्तिबद्ध होगा।"
              : "The uploaded document is queued for OCR extraction and anchoring."}
          </p>
          <button
            type="submit"
            disabled={uploading}
            className="btn-primary py-2 px-5 text-xs font-semibold shadow-sm disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
          >
            <IconUpload className="h-4 w-4" />
            {uploading
              ? (isHi ? "अपलोड एवं शोधन जारी..." : "Uploading & sanitising...")
              : (isHi ? "साक्ष्य अपलोड करें" : "Upload Evidence")}
          </button>
        </div>
      </form>
    </div>
  );
}
