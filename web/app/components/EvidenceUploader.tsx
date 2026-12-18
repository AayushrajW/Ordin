"use client";

import React, { useState, useRef } from "react";
import { IconUpload, IconDoc, IconCheck, IconLock, IconClock, IconAlert } from "./icons";
import { LEVELS } from "../lib/levels";
import { isRegionalOnly, pick, regional, regionalText, type Language } from "../lib/i18n";

interface EvidenceUploaderProps {
  caseId: string;
  lang?: Language;
  onUploadSuccess?: (documentId?: string) => void;
  /** Off where the surrounding page already titles this step. */
  showHeader?: boolean;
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
  { value: "fir", label: "First Information Report (FIR)", hindi: "प्रथम सूचना रिपोर्ट (प्र.सू.रि.)", marathi: "प्रथम खबरी अहवाल (प्र.ख.अ.)" },
  { value: "statement", label: "Complainant Statement", hindi: "शिकायतकर्ता बयान", marathi: "तक्रारदाराचा जबाब" },
  { value: "statement", label: "Witness Statement", hindi: "साक्षी बयान", marathi: "साक्षीदाराचा जबाब" },
  { value: "forensic_report", label: "Forensic Science Lab (FSL) Report", hindi: "विधि विज्ञान प्रयोगशाला आख्या", marathi: "न्यायसहायक वैज्ञानिक प्रयोगशाळा (FSL) अहवाल" },
  { value: "charge_sheet", label: "Police Final Report / Charge Sheet", hindi: "अंतिम पुलिस रिपोर्ट / आरोप पत्र", marathi: "अंतिम पोलीस अहवाल / दोषारोपपत्र" },
  { value: "court_order", label: "Court Order", hindi: "न्यायालय आदेश", marathi: "न्यायालयाचा आदेश" },
  { value: "case_diary", label: "Case Diary", hindi: "केस डायरी", marathi: "केस डायरी" },
  { value: "cdr", label: "Call Detail Records (CDR)", hindi: "कॉल विवरण अभिलेख", marathi: "कॉल तपशील नोंदी (CDR)" },
  { value: "other", label: "Seizure & Recovery Memo", hindi: "जब्ती एवं बरामदगी पंचनामा", marathi: "जप्ती व हस्तगत पंचनामा" },
  { value: "other", label: "Malkhana Property Register Extract", hindi: "मालखाना संपत्ति रजिस्टर इंद्राज", marathi: "मालखाना मुद्देमाल नोंदवही उतारा" },
  { value: "other", label: "Other document", hindi: "अन्य दस्तावेज़", marathi: "इतर दस्तऐवज" },
];

// Which checklist item each class counts toward - the labels in
// `policies/completeness.v1.yaml`, so the helper text names the real consequence.
const COUNTS_TOWARD: Record<string, { en: string; hi: string; mr: string } | null> = {
  fir: { en: "First Information Report", hi: "प्रथम सूचना रिपोर्ट", mr: "प्रथम खबरी अहवाल" },
  statement: { en: "Complainant or witness statement", hi: "शिकायतकर्ता अथवा साक्षी बयान", mr: "तक्रारदार किंवा साक्षीदाराचा जबाब" },
  forensic_report: { en: "Forensic report", hi: "फ़ॉरेंसिक रिपोर्ट", mr: "न्यायसहायक अहवाल" },
  charge_sheet: { en: "Charge sheet", hi: "आरोप पत्र", mr: "दोषारोपपत्र" },
  court_order: { en: "Court order", hi: "न्यायालय आदेश", mr: "न्यायालयाचा आदेश" },
  other: null,
};

// What intake sniffs for (infra/intake.py). The server decides from the content; these
// only spare the person a round trip for an obviously wrong file.
// Text is typeset into a PDF exactly as it arrived, and a .docx is filed as its
// paragraph text (infra/intake.py); the digest of the original is kept either way.
const ACCEPTED_EXTENSIONS = [
  ".pdf", ".png", ".jpg", ".jpeg", ".gif", ".tif", ".tiff", ".bmp", ".heic", ".heif", ".webp",
  ".txt", ".text", ".log", ".md", ".xml", ".csv", ".json", ".html", ".htm", ".docx",
];
const ACCEPTED_TYPES = [
  "application/pdf", "image/png", "image/jpeg", "image/gif", "image/tiff", "image/bmp",
  "image/heic", "image/heif", "image/webp",
  "text/plain", "text/xml", "application/xml", "text/csv", "application/json", "text/html", "text/markdown",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];

const ERROR_MESSAGES: Record<string, string> = {
  // "Statutory evidence requires" and "statutory ingestion limit" described this
  // application's own config as law. 25 MB is MAX_BYTES in `infra/intake.py`.
  notpdf: "That file type cannot be filed. Accepted: PDF, images (PNG, JPEG, HEIC, WebP, TIFF, BMP, GIF), text files (TXT, XML, CSV, JSON, HTML) and Word .docx.",
  unsupportedimage: "That photo could not be decoded. Export it from the phone as JPEG, then upload that.",
  unsupportedoffice: "Only Word .docx is read. Save .doc, spreadsheets and presentations as PDF, then upload the PDF.",
  // Three server codes map here: the size, page and pixel caps.
  toolarge: "The file exceeds this repository's limits: 25 MB, 200 pages, or 80 megapixels per image.",
  encrypted: "The PDF needs a password to open, so it cannot be read or verified.",
  unreadable: "The PDF could not be parsed. The file may be corrupt.",
  unsafe: "Active content (JavaScript/launch macros) detected and could not be sanitized.",
  input: "Invalid submission data. Please verify case docket and file.",
  refused: "This case is not open to you for filing. Clearance does not open a case: your post, or a designation on it, does.",
  viewingas: "You are viewing as someone else, which is read-only. Stop viewing (the banner at the top) to make changes.",
  postmaynot: "Your post reads this case and does not file into it. A writer, investigating officer or station house officer does.",
  session: "Your session has expired. Please sign in again.",
  unreachable: "The evidence repository is temporarily unreachable. Please check backend connection.",
  rate: "Too many upload requests. Please wait a moment.",
};

export default function EvidenceUploader({ caseId, lang = "en", onUploadSuccess, showHeader = true }: EvidenceUploaderProps) {
  const [dragActive, setDragActive] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  // The option's index, not its value: several options share a class, and a select
  // keyed on value snaps back to the first of them after every change.
  const [classIndex, setClassIndex] = useState(0);
  const [level, setLevel] = useState("");
  const docClass = LEGAL_DOC_CLASSES[classIndex]?.value ?? "other";
  const countsToward = COUNTS_TOWARD[docClass] ?? null;
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStage, setUploadStage] = useState<string>("");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const r = regional(lang);
  const only = isRegionalOnly(lang);
  // English for English and paired readers, as before; the regional language alone otherwise.
  const t = (en: string, hi: string, mr: string) => (only ? (r === "mr" ? mr : hi) : en);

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
      setUploadError(t("File exceeds this repository's 25 MB upload limit.", "फ़ाइल 25 एमबी की सीमा से अधिक है।", "फाइल या प्रणालीच्या 25 एमबी अपलोड मर्यादेपेक्षा मोठी आहे."));
      return;
    }
    // **A hint, not the check.** Intake decides the type from the bytes (ADR 0022) and
    // takes photographs as well as PDFs, re-encoding an image into a one-page PDF. This
    // uploader used to refuse anything not named .pdf - and it is the only uploader in
    // the interface, so no screen could file a photograph at all.
    const name = file.name.toLowerCase();
    if ([".doc", ".xls", ".xlsx", ".ppt", ".pptx", ".odt", ".ods", ".rtf"].some((ext) => name.endsWith(ext))) {
      setUploadError(ERROR_MESSAGES.unsupportedoffice);
      return;
    }
    if (!ACCEPTED_EXTENSIONS.some((ext) => name.endsWith(ext)) && !ACCEPTED_TYPES.includes(file.type)) {
      setUploadError(
        t(
          ERROR_MESSAGES.notpdf,
          "यह फ़ाइल प्रकार स्वीकार्य नहीं। पीडीएफ़, चित्र, टेक्स्ट फ़ाइलें एवं Word .docx स्वीकार्य हैं।",
          "हा फाइल प्रकार दाखल करता येत नाही. पीडीएफ, चित्रे (PNG, JPEG, HEIC, WebP, TIFF, BMP, GIF), टेक्स्ट फाइल (TXT, XML, CSV, JSON, HTML) आणि Word .docx स्वीकारल्या जातात.",
        ),
      );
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
        t("Choose a file first.", "कृपया पहले एक दस्तावेज़ चुनें।", "आधी फाइल निवडा.")
      );
      fileInputRef.current?.click();
      return;
    }

    if (selectedFile.size > 25 * 1024 * 1024) {
      setUploadError(t("File exceeds this repository's 25 MB upload limit.", "फ़ाइल 25 एमबी की सीमा से अधिक है।", "फाइल या प्रणालीच्या 25 एमबी अपलोड मर्यादेपेक्षा मोठी आहे."));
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
        t(
          "Uploading; the server sanitises and hashes before it replies...",
          "अपलोड जारी; सर्वर उत्तर देने से पहले शोधन एवं हैश करता है...",
          "अपलोड सुरू आहे; उत्तर देण्यापूर्वी सर्व्हर फाइल स्वच्छ करतो व हॅश करतो...",
        ),
      );

      const formData = new FormData();
      formData.append("case_id", caseId);
      formData.append("doc_class", docClass);
      if (level !== "") formData.append("level", level);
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
            t("The upload was refused.", "यह फ़ाइल अस्वीकार कर दी गई।", "अपलोड नाकारले गेले."),
        );
        setUploading(false);
        setUploadProgress(0);
        return;
      }

      // Queued, not anchored: OCR, extraction, signing and anchoring are worker
      // stages that run after this request returns (`api/documents.py`).
      setUploadProgress(100);
      setUploadStage(t("Uploaded. Opening the document...", "अपलोड पूर्ण। दस्तावेज़ खोला जा रहा है...", "अपलोड झाले. दस्तऐवज उघडत आहे..."));
      setUploadSuccess(
        t(
          "Uploaded and queued. OCR, extraction, signing and anchoring run in the worker.",
          "अपलोड एवं पंक्तिबद्ध। ओसीआर, निष्कर्षण, हस्ताक्षर एवं एंकरिंग वर्कर में चलते हैं।",
          "अपलोड झाले व रांगेत ठेवले. ओसीआर, काढणी, स्वाक्षरी व अँकरिंग वर्करमध्ये चालतात.",
        ),
      );
      setTimeout(() => {
        window.location.href = landed.pathname + landed.search;
      }, 600);
    } catch (err: unknown) {
      setUploading(false);
      setUploadProgress(0);
      setUploadError(
        t(
          "Upload request failed. Please check network connection and try again.",
          "अपलोड विफल रहा। कृपया सर्वर कनेक्शन की जाँच करें।",
          "अपलोड अयशस्वी झाले. कृपया नेटवर्क जोडणी तपासा आणि पुन्हा प्रयत्न करा.",
        )
      );
    }
  };

  return (
    <div className="panel animate-rise">
      {showHeader && <div className="panel-head">
        <div className="flex items-center gap-3">
          <span className="tile-upload h-9 w-9">
            <IconUpload className="h-4 w-4" />
          </span>
          <h3 className="panel-title">{t("Add a document", "दस्तावेज़ जोड़ें", "दस्तऐवज जोडा")}</h3>
        </div>
        {/* Was a green "Hashed & anchored", shown before any file was chosen. This
            request hashes; anchoring is the worker's last stage, after it returns. */}
        <span className="chip-draft">
          {t("Hashed on upload · anchored by the worker", "अपलोड पर हैश; एंकर वर्कर द्वारा", "अपलोडवेळी हॅश · वर्करद्वारे अँकर")}
        </span>
      </div>}

      <form
        onSubmit={handleSubmit}
        className="space-y-6 px-5 py-6 sm:px-6"
      >
        <input type="hidden" name="case_id" value={caseId} />
        <input type="hidden" name="next" value={`/cases/${caseId}`} />

        {uploadError && (
          <div className="flex items-start gap-2.5 rounded-lg bg-danger-50 px-4 py-3 text-[0.875rem] text-danger-800 ring-1 ring-inset ring-danger-200 animate-rise">
            <IconAlert className="h-4 w-4 shrink-0 text-danger-600 mt-0.5" />
            <div className="flex-1 font-medium">{uploadError}</div>
          </div>
        )}

        {uploadSuccess && (
          <div className="flex items-start gap-2.5 rounded-lg bg-verified-50 px-4 py-3 text-[0.875rem] text-verified-800 ring-1 ring-inset ring-verified-200 animate-rise">
            <IconCheck className="h-4 w-4 shrink-0 text-verified-600 mt-0.5" />
            <div className="flex-1 font-medium">{uploadSuccess}</div>
          </div>
        )}

        <div className="grid gap-5 sm:grid-cols-2">
          {/* Document Classification */}
          <div>
            <label className="block">
              <span className="mb-1.5 block text-[0.8125rem] font-semibold text-ink-700">
                {pick({ en: "Document class", hi: "दस्तावेज़ प्रकार", mr: "दस्तऐवज प्रकार" }, lang)}
              </span>
              <select
                value={classIndex}
                onChange={(e) => setClassIndex(Number(e.target.value))}
                disabled={uploading}
                className="field w-full font-medium"
              >
                {LEGAL_DOC_CLASSES.map((c, idx) => (
                  <option key={`${c.value}-${idx}`} value={idx}>
                    {pick({ en: c.label, hi: c.hindi, mr: c.marathi }, lang)}
                  </option>
                ))}
              </select>
            </label>
            <p className="mt-1.5 text-[0.75rem] text-ink-500">
              {countsToward
                ? t(
                    `Counts toward the checklist item "${countsToward.en}" (this repository's policy file).`,
                    `जाँच सूची में "${countsToward.hi}" मद में गिना जाता है (इस भंडार की नीति संचिका)।`,
                    `तपासणी सूचीतील "${countsToward.mr}" या बाबीत गणला जातो (या प्रणालीची धोरण फाइल).`,
                  )
                : t("Counts toward no checklist item.", "जाँच सूची के किसी मद में नहीं गिना जाता।", "तपासणी सूचीतील कोणत्याही बाबीत गणला जात नाही.")}
            </p>
          </div>

          {/* The level sits on the document (policies/classification). The server never
              files below the floor its class and case give it, whatever is chosen here. */}
          <div>
            <label className="block">
              <span className="mb-1.5 block text-[0.8125rem] font-semibold text-ink-700">
                {pick({ en: "Level", hi: "गोपनीयता स्तर", mr: "गोपनीयता स्तर" }, lang)}
              </span>
              <select value={level} onChange={(e) => setLevel(e.target.value)} disabled={uploading} className="field w-full font-medium">
                <option value="">{t("Automatic, from the class and the case", "प्रकार के अनुसार स्वतः", "प्रकार व प्रकरणानुसार आपोआप")}</option>
                {LEVELS.map((l, i) => (
                  <option key={l.en} value={i}>{r && only ? regionalText(l, r) : `${l.en} - ${l.hint}`}</option>
                ))}
              </select>
            </label>
            <p className="mt-1.5 text-[0.75rem] text-ink-500">
              {t(
                "Statements, the case diary and call records are L2 at least; in a protected-identity case everything is L3. Changing it later needs a written reason.",
                "बयान, केस डायरी व कॉल विवरण कम से कम L2; संरक्षित पहचान वाले मुक़दमे में सब L3।",
                "जबाब, केस डायरी व कॉल नोंदी किमान L2; संरक्षित ओळखीच्या प्रकरणात सर्व काही L3. नंतर बदलण्यासाठी लेखी कारण लागते.",
              )}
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
          className={`group relative flex cursor-pointer flex-col items-center justify-center overflow-hidden rounded-3xl border-2 border-dashed px-6 py-12 text-center transition ${
            dragActive
              ? "scale-[1.01] border-accent-500 bg-accent-50 shadow-seal"
              : selectedFile
              ? "border-verified-400 bg-verified-50/40"
              : uploadError
              ? "border-danger-300 bg-paper-50/60 hover:bg-paper-100/60"
              : "border-paper-400 bg-gradient-to-b from-paper-100 to-accent-50/40 hover:border-accent-300 hover:shadow-card"
          }`}
        >
          {/* Soft colour behind the drop target; decoration only. */}
          <span aria-hidden className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-accent-200/30 blur-3xl" />
          <span aria-hidden className="pointer-events-none absolute -bottom-14 -left-10 h-40 w-40 rounded-full bg-sky-200/30 blur-3xl" />
          {/* Note: no 'required' on hidden input to prevent Chrome uncompressible focus abort */}
          <input
            ref={fileInputRef}
            type="file"
            name="file"
            accept={[...ACCEPTED_EXTENSIONS, ...ACCEPTED_TYPES].join(",")}
            onChange={handleFileChange}
            className="hidden"
          />

          <span className={`relative mb-4 grid h-16 w-16 place-items-center rounded-2xl shadow-lift ring-1 transition group-hover:-translate-y-0.5 ${
            selectedFile ? "bg-verified-100 text-verified-700 ring-verified-200" : "bg-white text-accent-600 ring-paper-300"
          }`}>
            {selectedFile ? <IconCheck className="h-7 w-7 text-verified-600" /> : <IconUpload className="h-7 w-7" />}
          </span>

          {selectedFile ? (
            <div className="relative space-y-1">
              <p className="mx-auto flex max-w-lg items-center justify-center gap-2 break-all text-sm font-semibold text-ink-900">
                <IconDoc className="h-4 w-4 shrink-0 text-ink-400" />
                {selectedFile.name}
              </p>
              <p className="text-[0.8125rem] text-ink-500">
                {selectedFile.size < 1024 * 1024 ? `${Math.max(1, Math.round(selectedFile.size / 1024))} KB` : `${(selectedFile.size / (1024 * 1024)).toFixed(1)} MB`} · {t("Ready for sanitising and hashing", "अंतर्ग्रहण एवं शोधन हेतु तैयार", "स्वच्छता व हॅशसाठी तयार")}
              </p>
              <div className="pt-2 flex items-center justify-center gap-3">
                <span className="chip-verified">
                  <IconCheck className="h-3 w-3" /> {t("Ready", "दस्तावेज़ चयनित", "तयार")}
                </span>
                {!uploading && (
                  <button
                    type="button"
                    onClick={clearSelectedFile}
                    className="text-[0.8125rem] font-medium text-danger-700 hover:text-danger-900 hover:underline"
                  >
                    {t("Change file", "फ़ाइल बदलें", "फाइल बदला")}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="relative">
              <p className="font-display text-[1.35rem] font-semibold tracking-tight text-ink-900">
                {only ? t("", "फ़ाइल यहाँ छोड़ें, या चुनें", "फाइल येथे सोडा, किंवा निवडा") : <>Drop a file here, or <span className="em">browse</span></>}
              </p>
              <p className="mt-1.5 text-[0.875rem] text-ink-500">
                {t("PDF, photo or scan, text file, or Word .docx", "पीडीएफ़, अथवा किसी पृष्ठ का फ़ोटो", "पीडीएफ, फोटो किंवा स्कॅन, टेक्स्ट फाइल, किंवा Word .docx")}
              </p>
              <div className="mt-5">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    fileInputRef.current?.click();
                  }}
                  className="btn-quiet rounded-full px-4 py-2 text-[0.8125rem]"
                >
                  <IconUpload className="h-3.5 w-3.5 text-accent-600" />
                  {t("Choose file", "फ़ाइल चुनें", "फाइल निवडा")}
                </button>
              </div>
              <p className="mt-3 font-mono text-[0.7rem] uppercase tracking-[0.08em] text-ink-400">
                {t("Up to 25 MB · active content and metadata are removed", "अधिकतम 25 एमबी · सक्रिय सामग्री एवं मेटाडेटा हटाया जाता है", "कमाल 25 एमबी · सक्रिय मजकूर व मेटाडेटा काढून टाकला जातो")}
              </p>
            </div>
          )}
        </div>

        {/* Uploading progress bar */}
        {uploading && (
          <div className="space-y-2 rounded-2xl border border-accent-200 bg-accent-50 px-5 py-4 animate-rise">
            <div className="flex items-center justify-between text-[0.8125rem]">
              <span className="font-semibold text-ink-900 flex items-center gap-1.5">
                <IconClock className="h-3.5 w-3.5 text-accent-600 animate-spin" />
                {uploadStage}
              </span>
            </div>
            {/* Full only once the server has answered; until then, a pulse - no number. */}
            <div className="h-2 w-full overflow-hidden rounded-full bg-paper-300">
              <div
                className={`h-full rounded-full bg-accent-600 transition-all duration-300 ease-out ${
                  uploadProgress === 100 ? "" : "animate-pulse"
                }`}
                style={{ width: "100%", opacity: uploadProgress === 100 ? 1 : 0.35 }}
              />
            </div>
          </div>
        )}

        {/* The four intake steps that stood here are explained once, beside the form,
            on the upload page. They were numbered rather than ticked because ticks
            before anything is uploaded claim work that has not happened. */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-paper-200">
          <p className="text-[0.8125rem] text-ink-500">
            {t(
              "After upload the worker reads the text, proposes fields and anchors the digest.",
              "अपलोड किया गया दस्तावेज़ ओसीआर निष्कर्षण एवं एंकरिंग हेतु पंक्तिबद्ध होगा।",
              "अपलोडनंतर वर्कर मजकूर वाचतो, क्षेत्रे सुचवतो आणि डायजेस्ट अँकर करतो.",
            )}
          </p>
          <button
            type="submit"
            disabled={uploading}
            className="btn-primary px-6 py-2.5"
          >
            <IconUpload className="h-4 w-4" />
            {uploading
              ? t("Uploading & sanitising...", "अपलोड एवं शोधन जारी...", "अपलोड व स्वच्छता सुरू आहे...")
              : t("Upload", "साक्ष्य अपलोड करें", "अपलोड करा")}
          </button>
        </div>
      </form>
    </div>
  );
}
