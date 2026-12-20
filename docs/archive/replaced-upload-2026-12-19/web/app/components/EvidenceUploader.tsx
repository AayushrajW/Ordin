"use client";

import React, { useState, useRef } from "react";
import { IconUpload, IconDoc, IconCheck, IconLock, IconClock, IconAlert } from "./icons";
import type { Language } from "../lib/i18n";

interface EvidenceUploaderProps {
  caseId: string;
  isNewDocket?: boolean;
  initialCaseReference?: string;
  lang?: Language;
  onUploadSuccess?: (documentId?: string) => void;
}

const LEGAL_DOC_CLASSES = [
  { value: "fir", label: "First Information Report (FIR · BNS § 154)", hindi: "प्रथम सूचना रिपोर्ट (प्र.सू.रि.)" },
  { value: "statement", label: "Victim / Complainant Statement (BNSS § 180)", hindi: "पीड़िता / शिकायतकर्ता बयान" },
  { value: "statement", label: "Independent Witness Statement (BNSS § 180)", hindi: "स्वतंत्र साक्षी बयान" },
  { value: "statement", label: "Seizure & Physical Recovery Memo (BNSS § 105)", hindi: "जब्ती एवं बरामदगी पंचनामा" },
  { value: "forensic_report", label: "Forensic Science Lab (FSL) Chemical Report", hindi: "विधि विज्ञान प्रयोगशाला आख्या" },
  { value: "other", label: "Malkhana Property Register Extract", hindi: "मालखाना संपत्ति रजिस्टर इंद्राज" },
  { value: "charge_sheet", label: "Police Final Report / Charge Sheet (BNSS § 193)", hindi: "अंतिम पुलिस आरोप पत्र / चालान" },
];

const ERROR_MESSAGES: Record<string, string> = {
  notpdf: "The file content is not a valid PDF document. Statutory evidence requires standardized PDF exhibits.",
  toolarge: "The file exceeds the 25 MB statutory ingestion limit.",
  encrypted: "The PDF is encrypted. Encrypted evidence cannot be cryptographically verified.",
  unreadable: "The PDF could not be parsed. The file may be corrupt.",
  unsafe: "Active content (JavaScript/launch macros) detected and could not be sanitized.",
  input: "Invalid submission data. Please verify case docket and file.",
  case_ref: "Please enter a valid case docket reference (3 to 64 characters).",
  duplicate: "A case docket with that reference already exists. Select it from the list or use a unique reference.",
  refused: "You do not hold custody clearance to upload documents to this case.",
  session: "Your session has expired. Please sign in again.",
  unreachable: "The evidence repository is temporarily unreachable. Please check backend connection.",
  rate: "Too many upload requests. Please wait a moment.",
};

export default function EvidenceUploader({
  caseId,
  isNewDocket = false,
  initialCaseReference = "",
  lang = "en",
}: EvidenceUploaderProps) {
  const [dragActive, setDragActive] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [docClass, setDocClass] = useState("fir");
  const [caseReference, setCaseReference] = useState(initialCaseReference);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStage, setUploadStage] = useState<string>("");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isHi = lang === "hi";
  const isBi = lang === "en-hi" || lang === "en-mr";
  const creatingDocket = isNewDocket || !caseId || caseId === "new";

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
      setUploadError(isHi ? "फ़ाइल 25 एमबी विधिक सीमा से अधिक है।" : "File exceeds 25 MB statutory ingestion limit.");
      return;
    }
    if (!file.name.toLowerCase().endsWith(".pdf") && file.type !== "application/pdf") {
      setUploadError(isHi ? "केवल पीडीएफ़ प्रारूप साक्ष्य ही स्वीकार्य हैं।" : "Statutory requirement: Evidence exhibits must be valid PDF documents (BSA 2023 § 63).");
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

    const trimmedRef = caseReference.trim();
    if (creatingDocket && (trimmedRef.length < 3 || trimmedRef.length > 64)) {
      setUploadError(
        isHi
          ? "कृपया मान्य मुक़दमा संचिका संदर्भ दर्ज करें (3 से 64 अक्षर)।"
          : ERROR_MESSAGES.case_ref
      );
      return;
    }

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
      setUploadError("File exceeds 25 MB statutory ingestion limit.");
      return;
    }

    try {
      setUploading(true);
      setUploadProgress(15);
      setUploadStage(
        creatingDocket
          ? isHi
            ? "मुक़दमा संचिका पंजीकरण एवं पीडीएफ़ सत्यापन..."
            : "Registering case docket & verifying PDF structure..."
          : isHi
          ? "पीडीफ़ प्रारूप एवं हेडर सत्यापन..."
          : "Verifying PDF structure & magic bytes..."
      );

      const formData = new FormData();
      formData.append("case_id", creatingDocket ? "new" : caseId);
      if (creatingDocket) {
        formData.append("case_reference", trimmedRef);
      }
      formData.append("doc_class", docClass);
      formData.append("file", selectedFile);
      formData.append("next", creatingDocket ? "/upload" : `/cases/${caseId}`);

      // Progress animation
      const t1 = setTimeout(() => {
        setUploadProgress(45);
        setUploadStage(isHi ? "सक्रिय जावास्क्रिप्ट विलोपन एवं शोधन (ADR 0016)..." : "Sanitizing active JavaScript & stripping EXIF (ADR 0016)...");
      }, 300);

      const t2 = setTimeout(() => {
        setUploadProgress(75);
        setUploadStage(isHi ? "एसएचए-256 हैश पाचन एवं साक्ष्य शृंखला अंकन..." : "Computing SHA-256 Merkle leaf & chain anchor...");
      }, 700);

      const res = await fetch("/actions/upload", {
        method: "POST",
        body: formData,
        credentials: "same-origin",
      });

      clearTimeout(t1);
      clearTimeout(t2);

      // Check error redirects BEFORE treating res.redirected as success.
      const finalUrl = res.url || "";
      if (finalUrl.includes("error=")) {
        const match = finalUrl.match(/[?&]error=([^&]+)/);
        const errCode = match ? decodeURIComponent(match[1]) : "refused";
        setUploadError(ERROR_MESSAGES[errCode] ?? "Upload refused by statutory intake pipeline.");
        setUploading(false);
        setUploadProgress(0);
        return;
      }

      if (res.redirected && finalUrl.includes("/documents/")) {
        setUploadProgress(100);
        setUploadStage(isHi ? "सफलतापूर्वक दाखिल! दस्तावेज़ कार्यक्षेत्र पर ले जाया जा रहा है..." : "Successfully filed! Opening Evidence Workbench...");
        setUploadSuccess(isHi ? "साक्ष्य सफलतापूर्वक दर्ज किया गया।" : "Evidence document successfully anchored & filed.");
        setTimeout(() => {
          window.location.href = finalUrl;
        }, 500);
        return;
      }

      if (res.status === 303 || res.status === 200 || res.ok) {
        const locationHeader = res.headers.get("location");
        if (locationHeader && locationHeader.includes("error=")) {
          const match = locationHeader.match(/[?&]error=([^&]+)/);
          const errCode = match ? decodeURIComponent(match[1]) : "refused";
          setUploadError(ERROR_MESSAGES[errCode] ?? "Upload refused by statutory intake pipeline.");
          setUploading(false);
          setUploadProgress(0);
          return;
        }
        setUploadProgress(100);
        setUploadStage(isHi ? "सफलतापूर्वक दाखिल! दस्तावेज़ कार्यक्षेत्र पर ले जाया जा रहा है..." : "Successfully filed! Opening Evidence Workbench...");
        setUploadSuccess(isHi ? "साक्ष्य सफलतापूर्वक दर्ज किया गया।" : "Evidence document successfully anchored & filed.");
        setTimeout(() => {
          if (locationHeader) {
            window.location.href = locationHeader;
          } else if (finalUrl && finalUrl.includes("/documents/")) {
            window.location.href = finalUrl;
          } else {
            window.location.reload();
          }
        }, 500);
        return;
      }

      setUploadError("The request was refused by the evidence server.");
      setUploading(false);
      setUploadProgress(0);
    } catch {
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
                {creatingDocket
                  ? isHi
                    ? "नया मुक़दमा एवं साक्ष्य अंतर्ग्रहण"
                    : "Initial Evidence Ingestion & Docket Registration"
                  : isHi
                  ? "साक्ष्य अंतर्ग्रहण एवं विधिक पंजिकरण"
                  : "Evidence Intake & Document Filing"}
              </h3>
              {lang !== "en" && (
                <p lang="hi" className="hi text-xs text-ink-500">
                  {isHi ? "भारतीय साक्ष्य अधिनियम (BSA 2023) अनुपालन" : "साक्ष्य अंतर्ग्रहण एवं विधिक दस्तावेज़ पंजीकरण"}
                </p>
              )}
            </div>
          </div>
          <span className="chip-verified text-[0.6875rem]">
            BSA § 63 Auto-Chain
          </span>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="p-6 space-y-5">
        <input type="hidden" name="case_id" value={creatingDocket ? "new" : caseId} />
        <input type="hidden" name="next" value={creatingDocket ? "/upload" : `/cases/${caseId}`} />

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

        {creatingDocket && (
          <div>
            <label className="block">
              <span className="mb-1.5 block text-[0.7rem] font-semibold uppercase tracking-wider text-ink-500">
                {isHi
                  ? "मुक़दमा संचिका संदर्भ (अनिवार्य)"
                  : isBi
                  ? "Case Docket Reference · मुक़दमा संख्या"
                  : "Case Docket Reference (Required)"}
              </span>
              <input
                type="text"
                name="case_reference"
                value={caseReference}
                onChange={(e) => {
                  setCaseReference(e.target.value);
                  if (uploadError === ERROR_MESSAGES.case_ref) setUploadError(null);
                }}
                disabled={uploading}
                placeholder="e.g. VRN/2026/0001 or FIR 101/2026"
                minLength={3}
                maxLength={64}
                required
                className="field w-full text-xs font-mono font-medium"
              />
            </label>
            <p className="mt-1.5 text-[0.6875rem] text-ink-400">
              {isHi
                ? "यह नया मुक़दमा आपके थाने में स्वतः पंजीकृत होगा और दस्तावेज़ सीधे इसमें दाखिल होगा।"
                : "Registers this docket under your station and immediately files the uploaded PDF exhibit into it."}
            </p>
          </div>
        )}

        <div className="grid gap-5 sm:grid-cols-2">
          {/* Document Classification */}
          <div>
            <label className="block">
              <span className="mb-1.5 block text-[0.7rem] font-semibold uppercase tracking-wider text-ink-500">
                {isHi ? "साक्ष्य प्रकार" : isBi ? "Statutory Evidence Class · दस्तावेज़ प्रकार" : "Statutory Evidence Class"}
              </span>
              <select
                name="doc_class"
                value={docClass}
                onChange={(e) => setDocClass(e.target.value)}
                disabled={uploading}
                className="field w-full text-xs font-medium"
              >
                {LEGAL_DOC_CLASSES.map((c, idx) => (
                  <option key={`${c.value}-${idx}`} value={c.value}>
                    {lang === "en" ? c.label : isHi ? c.hindi : `${c.label} · ${c.hindi}`}
                  </option>
                ))}
              </select>
            </label>
            <p className="mt-1.5 text-[0.6875rem] text-ink-400">
              {isHi
                ? "यह प्रकार बीएनएसएस धारा 193 आरोप पत्र पूर्णता मानक निर्धारित करता है।"
                : "Class determines completeness rules under BNSS § 193 charge-sheet requirements."}
            </p>
          </div>

          {/* Evidence Security Classification */}
          <div>
            <label className="block">
              <span className="mb-1.5 block text-[0.7rem] font-semibold uppercase tracking-wider text-ink-500">
                {isHi ? "प्रकटीकरण एवं अभिरक्षा स्तर" : "Initial Disclosure & Custody Clearance"}
              </span>
              <div className="flex items-center gap-2 rounded-lg border border-paper-300 bg-paper-50 px-3.5 py-2 text-xs text-ink-700">
                <IconLock className="h-4 w-4 text-brass-600 shrink-0" />
                <span className="font-medium">
                  {isHi ? "अधिकृत थाना प्रभारी एवं विवेचना अधिकारी हेतु सुरक्षित" : "Restricted to Authorized Station Officers & IO"}
                </span>
              </div>
            </label>
            <p className="mt-1.5 text-[0.6875rem] text-ink-400">
              {isHi
                ? "अभियोजकों हेतु विधिक विलोपित प्रतियाँ स्वतः तैयार की जाती हैं।"
                : "Derivatives for public prosecutors are auto-redacted in compliance with privacy laws."}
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
                {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB · {isHi ? "अंतर्ग्रहण एवं शोधन हेतु तैयार" : "Ready for BSA § 63 hash-chain ingestion"}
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
                  ? "आधिकारिक पीडीएफ़ संचिका (प्राथमिकी, बयान, या प्रयोगशाला आख्या)"
                  : "Official PDF docket, FIR, witness statement, or FSL laboratory report"}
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
                {isHi ? "अधिकतम 25 एमबी · सक्रिय जावास्क्रिप्ट का स्वतः निष्कासन" : "Max 25 MB · Strips EXIF metadata & active JavaScript automatically"}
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
              <span className="font-mono font-bold text-brass-800">{uploadProgress}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-paper-300">
              <div
                className="h-full rounded-full bg-brass-600 transition-all duration-300 ease-out"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        )}

        {/* Real-time intake pipeline badges */}
        <div className="grid gap-2 sm:grid-cols-4 text-[0.72rem]">
          <div className="flex items-center gap-2 rounded-lg border border-paper-200 bg-white p-2 text-ink-600">
            <IconCheck className="h-3.5 w-3.5 text-verified-600 shrink-0" />
            <span>{isHi ? "जादुई बाइट्स परीक्षण" : "Magic bytes check"}</span>
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-paper-200 bg-white p-2 text-ink-600">
            <IconCheck className="h-3.5 w-3.5 text-verified-600 shrink-0" />
            <span>{isHi ? "सक्रिय शोधन" : "Active sanitization"}</span>
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-paper-200 bg-white p-2 text-ink-600">
            <IconCheck className="h-3.5 w-3.5 text-verified-600 shrink-0" />
            <span>{isHi ? "एसएचए-256 पाचन" : "SHA-256 Digesting"}</span>
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-paper-200 bg-white p-2 text-ink-600">
            <IconCheck className="h-3.5 w-3.5 text-verified-600 shrink-0" />
            <span>{isHi ? "अपरिवर्तनीय अंकन" : "Audit chain anchor"}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-paper-200">
          <p className="text-[0.6875rem] text-ink-400">
            {creatingDocket
              ? isHi
                ? "अपलोड पर मुक़दमा पंजीकृत होगा और दस्तावेज़ ओसीआर एवं बीएसए धारा 63 अंकन हेतु पंक्तिबद्ध होगा।"
                : "Creates the case docket and queues the PDF for OCR extraction and BSA § 63 hash-chain anchoring."
              : isHi
              ? "अपलोड किया गया दस्तावेज़ ओसीआर निष्कर्षण एवं बीएसए धारा 63 अंकन हेतु पंक्तिबद्ध होगा।"
              : "Uploaded document will be queued for OCR extraction and BSA § 63 hash-chain anchoring."}
          </p>
          <button
            type="submit"
            disabled={uploading}
            className="btn-primary py-2 px-5 text-xs font-semibold shadow-sm disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
          >
            <IconUpload className="h-4 w-4" />
            {uploading
              ? isHi
                ? "अंतर्ग्रहण एवं मुहरबन्दी जारी..."
                : "Ingesting & Anchoring..."
              : creatingDocket
              ? isHi
                ? "मुक़दमा दर्ज व साक्ष्य अपलोड करें"
                : "Upload & File Evidence"
              : isHi
              ? "साक्ष्य अपलोड एवं मुहरबंद करें"
              : "Upload & File Evidence"}
          </button>
        </div>
      </form>
    </div>
  );
}
