"use client";

/**
 * Filing a document, up to 2 GB, in pieces (E1, ADR 0050).
 *
 * The pieces, the retries and the carrying on are in lib/chunkedUpload; the words for a
 * refusal in lib/uploadErrors. Which uploads are unfinished is asked of the server. This
 * tab keeps only an id and a size. With scripting off the same form posts whole to
 * /actions/upload, up to 25 MB.
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import { IconUpload, IconDoc, IconCheck, IconLock, IconClock, IconAlert } from "./icons";
import { LEVELS, levelHint, levelLabel } from "../lib/levels";
import { docClassLabel } from "../lib/docClass";
import { isRegionalOnly, pick, regional, regionalText, type Language, type Text } from "../lib/i18n";
import {
  MAX_UPLOAD_BYTES, OTHER_READ_BYTES, PDF_READ_BYTES, UploadStopped, codeOf, forget, recall, remember, sendFile,
  type Filed, type Progress, type UploadSession,
} from "../lib/chunkedUpload";
import { sizeLabel } from "../lib/size";
import { uploadErrorText } from "../lib/uploadErrors";
import { browserTransport, call, canDigest, digest, sleeper } from "../lib/uploadTransport";
import { useTr } from "../lib/trClient";

interface EvidenceUploaderProps {
  caseId: string;
  lang?: Language;
  /** Told while a file is on its way, so the page around it does not take it away. */
  onBusyChange?: (busy: boolean) => void;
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
  { value: "other", label: "Video or audio recording", hindi: "वीडियो या ऑडियो रिकॉर्डिंग", marathi: "व्हिडिओ किंवा ऑडिओ रेकॉर्डिंग" },
  { value: "other", label: "Other document", hindi: "अन्य दस्तावेज़", marathi: "इतर दस्तऐवज" },
];

const RECORDING = LEGAL_DOC_CLASSES.findIndex((c) => c.label === "Video or audio recording");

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
// Recognised by infra/media.py: kept and anchored, never read.
const MEDIA_EXTENSIONS = [".mp4", ".m4v", ".mov", ".3gp", ".mkv", ".webm", ".avi", ".mp3", ".wav", ".m4a", ".ogg"];
const ACCEPTED_TYPES = [
  "application/pdf", "image/png", "image/jpeg", "image/gif", "image/tiff", "image/bmp",
  "image/heic", "image/heif", "image/webp",
  "text/plain", "text/xml", "application/xml", "text/csv", "application/json", "text/html", "text/markdown",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];

const endsWithAny = (name: string, endings: string[]) => endings.some((e) => name.toLowerCase().endsWith(e));
const isMedia = (file: File) => /^(video|audio)\//.test(file.type) || endsWithAny(file.name, MEDIA_EXTENSIONS);

/** What will become of this file, said before it is sent. The server decides by content. */
function whatHappens(file: File): Text {
  if (isMedia(file)) {
    return {
      en: "Video and audio are kept and anchored, not read.",
      hi: "वीडियो व ऑडियो रखे व एंकर किए जाते हैं, पढ़े नहीं जाते।",
      mr: "व्हिडिओ व ऑडिओ जतन व अँकर केले जातात, वाचले जात नाहीत.",
    };
  }
  if (file.size > (endsWithAny(file.name, [".pdf"]) ? PDF_READ_BYTES : OTHER_READ_BYTES)) {
    return {
      en: "Larger than this system reads, so it will be kept and anchored, not read.",
      hi: "प्रणाली की पढ़ने की सीमा से बड़ी है, इसलिए रखी व एंकर की जाएगी, पढ़ी नहीं जाएगी।",
      mr: "प्रणालीच्या वाचन मर्यादेपेक्षा मोठी आहे, म्हणून जतन व अँकर केली जाईल, वाचली जाणार नाही.",
    };
  }
  return { en: "Ready to upload", hi: "अपलोड हेतु तैयार", mr: "अपलोडसाठी तयार" };
}

const percentOf = (sent: number, size: number) => Math.min(99, Math.floor((sent / Math.max(1, size)) * 100));

export default function EvidenceUploader({ caseId, lang = "en", onBusyChange, showHeader = true }: EvidenceUploaderProps) {
  const { tx, rich } = useTr();
  const [dragActive, setDragActive] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  // The option's index, not its value: several options share a class, and a select
  // keyed on value snaps back to the first of them after every change.
  const [classIndex, setClassIndex] = useState(0);
  // Once a person has chosen a class, a file does not change it.
  const [classChosen, setClassChosen] = useState(false);
  const [level, setLevel] = useState("");
  const docClass = LEGAL_DOC_CLASSES[classIndex]?.value ?? "other";
  const countsToward = COUNTS_TOWARD[docClass] ?? null;
  const [uploading, setUploading] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  // Unfinished uploads of this person's, from the server, and the one this tab finished.
  const [unfinished, setUnfinished] = useState<UploadSession[]>([]);
  const [finished, setFinished] = useState<UploadSession | null>(null);
  const [resumeId, setResumeId] = useState<string | null>(null);
  const [startOver, setStartOver] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const stopRef = useRef<AbortController | null>(null);
  // True when the page is being left: the upload stops and stays resumable.
  const leaving = useRef(false);
  // The file object a session was being sent from. The same one needs no second look.
  const sentFrom = useRef<{ id: string; file: File } | null>(null);

  const r = regional(lang);
  const only = isRegionalOnly(lang);
  // English for English and paired readers, as before; the regional language alone otherwise.
  const t = (en: string, hi: string, mr: string) => (only ? (r === "mr" ? mr : hi) : en);

  /** What the server still has waiting, and whether this tab's upload ended meanwhile. */
  const askUnfinished = useCallback(async () => {
    const note = recall(window.sessionStorage);
    const reply = await call("/open");
    if (reply.status !== 200 || !Array.isArray(reply.body)) return;
    const open = reply.body as UploadSession[];
    setUnfinished(open);
    if (!note) return;
    if (open.some((u) => u.upload_id === note.id)) {
      setResumeId(note.id);
      return;
    }
    const was = await call(`/${note.id}`);
    if (was.status === 0 || was.status >= 500) return;
    forget(window.sessionStorage);
    const session = was.body as UploadSession | null;
    if (was.status === 200 && session?.status === "completed" && session.case_id === caseId) setFinished(session);
  }, [caseId]);

  useEffect(() => {
    leaving.current = false;
    void askUnfinished();
    return () => {
      leaving.current = true;
      stopRef.current?.abort();
    };
  }, [askUnfinished]);

  useEffect(() => {
    onBusyChange?.(uploading);
    if (!uploading) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [uploading, onBusyChange]);

  const here = unfinished.filter((u) => u.case_id === caseId);
  const elsewhere = unfinished.filter((u) => u.case_id !== caseId);
  // The chosen file could be the one that was being sent: same size, and the bytes the
  // server holds are compared before anything new is sent (sendFile's `verify`).
  const sameSize = selectedFile ? here.filter((u) => u.size === selectedFile.size) : [];
  const match = startOver ? null : sameSize.find((u) => u.upload_id === resumeId) ?? sameSize[0] ?? null;

  const open = (filed: Filed) => {
    // Filed above the level this post reads: opening it would answer "not found".
    window.location.href = filed.readable_by_you === false
      ? `/cases/${caseId}?filed=${Number(filed.level ?? 2)}&uploaded=1`
      : `/documents/${filed.document_id}?uploaded=1${filed.duplicate ? "&duplicate=1" : ""}`;
  };

  /** Give an upload up: the server deletes what it held. */
  const discard = async (id: string) => {
    const wait = sleeper(new AbortController().signal);
    let reply = await call(`/${id}`, { method: "DELETE" });
    // A piece can still be arriving at the server for a moment after it was stopped.
    for (let tries = 0; tries < 5 && reply.status !== 200 && (reply.status === 0 || codeOf(reply) === "upload_busy"); tries++) {
      await wait(1000);
      reply = await call(`/${id}`, { method: "DELETE" });
    }
    if (recall(window.sessionStorage)?.id === id && reply.status !== 0) forget(window.sessionStorage);
    await askUnfinished();
    if (reply.status === 200) return true;
    setUploadError(
      codeOf(reply) === "upload_completed"
        ? t("It had already been filed. It is in the case.", "वह पहले ही दाखिल हो चुका था। वह मुक़दमे में है।", "ते आधीच दाखल झाले होते. ते प्रकरणात आहे.")
        : t(
            "The server could not be told to remove it. It is listed below, and is removed by itself a day after it began.",
            "सर्वर को हटाने का निर्देश नहीं पहुँचा। यह नीचे सूची में है, और आरंभ के एक दिन बाद स्वयं हट जाएगा।",
            "ते काढण्यास सर्व्हरला सांगता आले नाही. ते खाली यादीत आहे, आणि सुरू केल्यापासून एका दिवसाने आपोआप काढले जाईल.",
          ),
    );
    return false;
  };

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
    if (!uploading && e.dataTransfer.files && e.dataTransfer.files[0]) {
      // Also into the form's own input, for the whole-form post.
      if (fileInputRef.current) fileInputRef.current.files = e.dataTransfer.files;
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
    setStartOver(false);
    const refuse = (code: string) => {
      setSelectedFile(null);
      setUploadError(pick(uploadErrorText(code), lang));
    };
    if (file.size === 0) return refuse("empty_upload");
    if (file.size > MAX_UPLOAD_BYTES) return refuse("exceeds_upload_limit");
    // **A hint, not the check.** Intake decides the type from the bytes (ADR 0022).
    if (endsWithAny(file.name, [".doc", ".xls", ".xlsx", ".ppt", ".pptx", ".odt", ".ods", ".rtf"])) return refuse("unsupported_office_format");
    if (!endsWithAny(file.name, ACCEPTED_EXTENSIONS) && !ACCEPTED_TYPES.includes(file.type) && !isMedia(file)) return refuse("content_is_not_pdf");
    // The list starts at FIR: a video left there would count as the case's FIR.
    if (!classChosen) setClassIndex(isMedia(file) ? RECORDING : 0);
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
    if (uploading) return;
    setUploadError(null);
    setUploadSuccess(null);
    const file = selectedFile;
    if (!file) {
      setUploadError(t("Choose a file first.", "कृपया पहले एक दस्तावेज़ चुनें।", "आधी फाइल निवडा."));
      fileInputRef.current?.click();
      return;
    }
    if (!canDigest()) {
      // Each piece is sent with its SHA-256, which a browser computes only on a secure
      // page. A small file still goes, whole, the way it does with scripting off.
      if (file.size <= OTHER_READ_BYTES) formRef.current?.submit();
      else setUploadError(pick(uploadErrorText("needs_secure_page"), lang));
      return;
    }

    const stop = new AbortController();
    stopRef.current = stop;
    setUploading(true);
    setProgress({ state: "sending", sent: match?.received_bytes ?? 0 });
    let session = match;
    try {
      if (!session) {
        const started = await call("/start", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            case_id: caseId, filename: file.name, size: file.size, doc_class: docClass,
            level: level === "" ? null : Number(level),
          }),
        });
        if (started.status !== 201) throw new UploadStopped(started.status === 0 ? "unreachable" : codeOf(started));
        session = started.body as UploadSession;
        const begun = session;
        sentFrom.current = { id: begun.upload_id, file };
        setUnfinished((all) => [...all, begun]);
      }
      setResumeId(session.upload_id);
      setStartOver(false);
      remember(window.sessionStorage, session);
      const filed = await sendFile({
        file, session, digest,
        transport: browserTransport(stop.signal),
        sleep: sleeper(stop.signal),
        signal: stop.signal,
        onProgress: setProgress,
        verify: sentFrom.current?.id !== session.upload_id || sentFrom.current.file !== file,
      });
      forget(window.sessionStorage);
      setUploadSuccess(t("Filed. Opening it...", "दाखिल हुआ। खोला जा रहा है...", "दाखल झाले. उघडत आहे..."));
      setUploading(false);
      setProgress(null);
      open(filed);
    } catch (err: unknown) {
      const code = err instanceof UploadStopped ? err.code : "refused";
      // Left, not cancelled: the server keeps what it has, to carry on from later.
      if (leaving.current) return;
      if (code === "stopped") {
        if (!session || (await discard(session.upload_id))) {
          setUploadSuccess(t("Cancelled. What had been sent was removed from the server.", "रद्द किया गया। जो भेजा गया था वह सर्वर से हटा दिया गया।", "रद्द केले. जे पाठवले होते ते सर्व्हरवरून काढले."));
        }
        sentFrom.current = null;
      } else {
        if (code === "not_same_file") sentFrom.current = null;
        setUploadError(pick(uploadErrorText(code), lang));
        await askUnfinished();
      }
      setCancelling(false);
      setUploading(false);
      setProgress(null);
    } finally {
      stopRef.current = null;
    }
  };

  const openFinished = async (session: UploadSession) => {
    // Asking again to complete one that is complete answers with what was filed.
    const reply = await call(`/${session.upload_id}/complete`, { method: "POST" });
    if (reply.status === 202) open(reply.body as Filed);
    else setUploadError(pick(uploadErrorText(reply.status === 0 ? "unreachable" : codeOf(reply)), lang));
  };

  const finishing = progress?.state === "finishing";
  const percent = progress && selectedFile ? percentOf(progress.sent, selectedFile.size) : 0;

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
          {t("Kept as it arrives · digest anchored", "जैसी आई वैसी रखी जाती है · डाइजेस्ट एंकर", "जशी आली तशी जतन · डायजेस्ट अँकर")}
        </span>
      </div>}

      <form
        ref={formRef}
        method="post"
        action="/actions/upload"
        encType="multipart/form-data"
        onSubmit={handleSubmit}
        className="space-y-6 px-5 py-6 sm:px-6"
      >
        {/* Scripting off: the plain file input, and nothing that only works with it on. */}
        <noscript>
          <style>{".needs-script{display:none!important}.without-script{display:block!important}"}</style>
        </noscript>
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

        {finished && !uploading && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-verified-200 bg-verified-50 px-5 py-4 text-[0.875rem] text-verified-800">
            <span className="font-semibold">{t("Your last upload was filed.", "आपका पिछला अपलोड दाखिल हो गया।", "तुमचे मागील अपलोड दाखल झाले.")}</span>
            <button type="button" className="btn-quiet px-3 py-1.5 text-[0.8125rem]" onClick={() => void openFinished(finished)}>
              {t("Open it", "खोलें", "उघडा")}
            </button>
          </div>
        )}

        {!uploading && here.length > 0 && (
          <section className="space-y-3 rounded-2xl border border-caution-200 bg-caution-50/60 px-5 py-4" aria-labelledby="unfinished-heading">
            <div>
              <h4 id="unfinished-heading" className="text-[0.875rem] font-semibold text-ink-900">
                {pick({ en: "Unfinished uploads in this case", hi: "इस मुक़दमे में अधूरे अपलोड", mr: "या प्रकरणातील अपूर्ण अपलोड" }, lang)}
              </h4>
              <p className="mt-0.5 text-[0.8125rem] text-ink-600">
                {t(
                  "Choose the same file again and it continues from where it stopped. An unfinished upload is removed a day after it began.",
                  "वही फ़ाइल फिर चुनें, अपलोड वहीं से आगे बढ़ेगा। अधूरा अपलोड आरंभ के एक दिन बाद हटा दिया जाता है।",
                  "तीच फाइल पुन्हा निवडा, अपलोड थांबले तेथून पुढे सुरू होईल. अपूर्ण अपलोड सुरू केल्यापासून एका दिवसाने काढले जाते.",
                )}
              </p>
            </div>
            <ul className="space-y-2">
              {here.map((u) => (
                <li key={u.upload_id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3.5 py-2.5 text-[0.8125rem] ring-1 ring-inset ring-paper-300">
                  <span className="min-w-0">
                    <span className="block break-all font-semibold text-ink-900">{u.filename}</span>
                    <span className="num block text-ink-500">
                      {docClassLabel(u, lang)} · {t(
                        `${sizeLabel(u.received_bytes)} of ${sizeLabel(u.size)} sent (${percentOf(u.received_bytes, u.size)}%)`,
                        `${sizeLabel(u.size)} में से ${sizeLabel(u.received_bytes)} भेजा गया (${percentOf(u.received_bytes, u.size)}%)`,
                        `${sizeLabel(u.size)} पैकी ${sizeLabel(u.received_bytes)} पाठवले (${percentOf(u.received_bytes, u.size)}%)`,
                      )}
                    </span>
                  </span>
                  <span className="flex items-center gap-3">
                    <button type="button" className="btn-quiet px-3 py-1.5 text-[0.8125rem]"
                            onClick={() => { setResumeId(u.upload_id); fileInputRef.current?.click(); }}>
                      {t("Choose this file", "यह फ़ाइल चुनें", "ही फाइल निवडा")}
                    </button>
                    <button type="button" className="font-medium text-danger-700 hover:underline"
                            onClick={() => void discard(u.upload_id)}>
                      {t("Discard", "हटाएँ", "काढून टाका")}
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {!uploading && elsewhere.length > 0 && (
          <p className="text-[0.8125rem] text-ink-600">
            {t("You also have an unfinished upload in another case.", "किसी अन्य मुक़दमे में भी आपका अपलोड अधूरा है।", "दुसऱ्या प्रकरणातही तुमचे अपलोड अपूर्ण आहे.")}{" "}
            <a className="font-semibold text-accent-700 hover:underline" href={`/upload?case_id=${elsewhere[0].case_id}`}>
              {t("Go to it", "वहाँ जाएँ", "तेथे जा")}
            </a>
          </p>
        )}

        <div className="grid gap-5 sm:grid-cols-2">
          {/* Document Classification */}
          <div>
            <label className="block">
              <span className="mb-1.5 block text-[0.8125rem] font-semibold text-ink-700">
                {pick({ en: "Document class", hi: "दस्तावेज़ प्रकार", mr: "दस्तऐवज प्रकार" }, lang)}
              </span>
              <select
                name="doc_class"
                value={`${docClass}:${classIndex}`}
                onChange={(e) => {
                  setClassIndex(Number(e.target.value.split(":")[1]));
                  setClassChosen(true);
                }}
                disabled={uploading}
                className="field w-full font-medium"
              >
                {LEGAL_DOC_CLASSES.map((c, idx) => (
                  <option key={`${c.value}-${idx}`} value={`${c.value}:${idx}`}>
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
              <select name="level" value={level} onChange={(e) => setLevel(e.target.value)} disabled={uploading} className="field w-full font-medium">
                <option value="">{t("Automatic, from the class and the case", "प्रकार के अनुसार स्वतः", "प्रकार व प्रकरणानुसार आपोआप")}</option>
                {LEVELS.map((l, i) => (
                  <option key={l.en} value={i}>{levelLabel(i, lang)} - {levelHint(i, lang)}</option>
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
            accept={[...ACCEPTED_EXTENSIONS, ...MEDIA_EXTENSIONS, ...ACCEPTED_TYPES, "video/*", "audio/*"].join(",")}
            onChange={handleFileChange}
            className="without-script relative hidden text-sm"
          />
          <noscript>
            <p className="relative mt-2 text-[0.8125rem] text-ink-600">{pick(uploadErrorText("form_limit"), lang)}</p>
          </noscript>

          <span className={`needs-script relative mb-4 grid h-16 w-16 place-items-center rounded-2xl shadow-lift ring-1 transition group-hover:-translate-y-0.5 ${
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
                {sizeLabel(selectedFile.size)} · {(() => { const w = whatHappens(selectedFile); return t(w.en, w.hi, w.mr ?? w.hi); })()}
              </p>
              <div className="pt-2 flex items-center justify-center gap-3">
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
            <div className="needs-script relative">
              <p className="font-display text-[1.35rem] font-semibold tracking-tight text-ink-900">
                {only ? t("", "फ़ाइल यहाँ छोड़ें, या चुनें", "फाइल येथे सोडा, किंवा निवडा") : <>{rich("Drop a file here, or {0}", <span className="em">{tx("browse")}</span>)}</>}
              </p>
              <p className="mt-1.5 text-[0.875rem] text-ink-500">
                {t("PDF, photo or scan, text file, Word .docx, video or audio", "पीडीएफ़, फ़ोटो या स्कैन, टेक्स्ट फ़ाइल, Word .docx, वीडियो या ऑडियो", "पीडीएफ, फोटो किंवा स्कॅन, टेक्स्ट फाइल, Word .docx, व्हिडिओ किंवा ऑडिओ")}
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
                {t("Up to 2 GB · PDFs are read up to 50 MB, other files up to 25 MB", "अधिकतम 2 जीबी · पीडीएफ़ 50 एमबी तक, अन्य फ़ाइलें 25 एमबी तक पढ़ी जाती हैं", "कमाल 2 जीबी · पीडीएफ 50 एमबीपर्यंत, इतर फाइल 25 एमबीपर्यंत वाचल्या जातात")}
              </p>
            </div>
          )}
        </div>

        {match && !uploading && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent-200 bg-accent-50 px-5 py-4 text-[0.8125rem] text-ink-700" role="status">
            <p className="min-w-0 flex-1">
              <span className="block font-semibold text-ink-900">
                {t("This looks like the file you were sending.", "यह वही फ़ाइल लगती है जो आप भेज रहे थे।", "तुम्ही पाठवत असलेली फाइल हीच दिसते.")}
              </span>
              {t(
                `It will be compared first, then continue from ${percentOf(match.received_bytes, match.size)}%, filed as "${docClassLabel(match, lang)}" as you chose then.`,
                `पहले मिलान होगा, फिर ${percentOf(match.received_bytes, match.size)}% से आगे बढ़ेगा; तब चुने गए प्रकार "${docClassLabel(match, lang)}" में दाखिल होगा।`,
                `आधी पडताळणी होईल, मग ${percentOf(match.received_bytes, match.size)}% पासून पुढे सुरू होईल; तेव्हा निवडलेल्या "${docClassLabel(match, lang)}" प्रकारात दाखल होईल.`,
              )}
            </p>
            <button type="button" className="font-semibold text-accent-700 hover:underline" onClick={() => setStartOver(true)}>
              {t("Start a new upload instead", "इसके बजाय नया अपलोड करें", "त्याऐवजी नवीन अपलोड सुरू करा")}
            </button>
          </div>
        )}

        {uploading && progress && selectedFile && (
          <div className="space-y-3 rounded-2xl border border-accent-200 bg-accent-50 px-5 py-4 animate-rise">
            <div className="flex items-center justify-between gap-3 text-[0.8125rem]">
              <span className="flex items-center gap-1.5 font-semibold text-ink-900" aria-live="polite">
                <IconClock className="h-3.5 w-3.5 shrink-0 text-accent-600" />
                {cancelling
                  ? t("Cancelling", "रद्द हो रहा है", "रद्द होत आहे")
                  : progress.state === "waiting"
                  ? t("No answer from the server. Trying again; what was sent is kept.", "सर्वर से उत्तर नहीं। फिर प्रयास जारी; जो भेजा गया वह सुरक्षित है।", "सर्व्हरकडून उत्तर नाही. पुन्हा प्रयत्न सुरू; जे पाठवले ते ठेवले आहे.")
                  : finishing
                  ? t("All sent. The server is checking the whole file", "सब भेजा गया। सर्वर पूरी फ़ाइल जाँच रहा है", "सर्व पाठवले. सर्व्हर संपूर्ण फाइल तपासत आहे")
                  : t("Uploading", "अपलोड जारी", "अपलोड सुरू आहे")}
              </span>
              {!finishing && <span className="num font-display text-[1.05rem] font-semibold text-ink-900">{percent}%</span>}
            </div>
            <div
              role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={finishing ? undefined : percent}
              aria-label={t("Upload progress", "अपलोड प्रगति", "अपलोड प्रगती")}
              className="h-2 w-full overflow-hidden rounded-full bg-paper-300"
            >
              <div
                className={`h-full rounded-full bg-accent-600 transition-all duration-300 ease-out ${finishing ? "animate-pulse" : ""}`}
                style={{ width: finishing ? "100%" : `${percent}%` }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 text-[0.8125rem] text-ink-600">
              <span className="num">
                {finishing
                  ? t("A large file takes longer to check.", "बड़ी फ़ाइल की जाँच में अधिक समय लगता है।", "मोठी फाइल तपासण्यास जास्त वेळ लागतो.")
                  : t(
                      `${sizeLabel(progress.sent)} of ${sizeLabel(selectedFile.size)} sent`,
                      `${sizeLabel(selectedFile.size)} में से ${sizeLabel(progress.sent)} भेजा गया`,
                      `${sizeLabel(selectedFile.size)} पैकी ${sizeLabel(progress.sent)} पाठवले`,
                    )}
              </span>
              {!finishing && (
                <button type="button" disabled={cancelling} className="btn-quiet px-3 py-1.5 text-[0.8125rem] text-danger-700"
                        onClick={() => { setCancelling(true); stopRef.current?.abort(); }}>
                  {t("Cancel upload", "अपलोड रद्द करें", "अपलोड रद्द करा")}
                </button>
              )}
            </div>
          </div>
        )}

        {/* The four intake steps that stood here are explained once, beside the form,
            on the upload page. They were numbered rather than ticked because ticks
            before anything is uploaded claim work that has not happened. */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-paper-200">
          <p className="text-[0.8125rem] text-ink-500">
            {t(
              "After upload the document's page shows how far reading and anchoring have got.",
              "अपलोड के बाद दस्तावेज़ का पृष्ठ दिखाता है कि पढ़ना व एंकरिंग कहाँ तक पहुँची।",
              "अपलोडनंतर दस्तऐवजाचे पान वाचन व अँकरिंग कुठपर्यंत आले ते दाखवते.",
            )}
          </p>
          <button
            type="submit"
            disabled={uploading}
            className="btn-primary px-6 py-2.5"
          >
            <IconUpload className="h-4 w-4" />
            {uploading
              ? t("Uploading...", "अपलोड जारी...", "अपलोड सुरू आहे...")
              : match
              ? t("Resume", "फिर जारी करें", "पुढे सुरू करा")
              : t("Upload", "साक्ष्य अपलोड करें", "अपलोड करा")}
          </button>
        </div>
      </form>
    </div>
  );
}
