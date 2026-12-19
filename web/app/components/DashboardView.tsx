"use client";

import React, { useMemo, useState } from "react";
import {
  IconArrowRight,
  IconCases,
  IconChain,
  IconDoc,
  IconLock,
  IconSearch,
  IconUpload,
  IconX,
} from "./icons";
import NewCase from "./NewCase";
import { actionLabel } from "../lib/actions";
import { SealedTag, StateRail, relative, stateLabel } from "./ui";
import { isRegionalOnly, regional, regionalText, type Language, type Text, pick } from "../lib/i18n";
import { DOC_CLASS_LABEL as CLASS_LABEL, docClassOf as classOf, type DocClass as ExhibitClass } from "../lib/docClass";
import type { CaseRecord, CaseSummary, Completeness, DocumentRecord, Activity, Subject } from "../lib/api";
import { useTr } from "../lib/trClient";

interface DashboardViewProps {
  cases: CaseRecord[];
  summaries: (CaseSummary | null)[];
  completenessList: (Completeness | null)[];
  documentsList: DocumentRecord[][];
  /** Newest first, across the subject's cases, each naming its case. */
  activities: (Activity & { caseRef: string })[];
  subject: Subject;
  lang?: Language;
}

type TabKey = "all" | "investigation" | "filed" | "restricted";

// Bar colour per class, in the order the bar and the legend draw them.
const SEGMENTS: { key: ExhibitClass; bar: string }[] = [
  { key: "fir", bar: "bg-accent-500" },
  { key: "statement", bar: "bg-signal-500" },
  { key: "forensic_report", bar: "bg-verified-500" },
  { key: "charge_sheet", bar: "bg-accent-300" },
  { key: "court_order", bar: "bg-signal-300" },
  { key: "case_diary", bar: "bg-verified-300" },
  { key: "cdr", bar: "bg-caution-300" },
  { key: "other", bar: "bg-ink-300" },
];

export default function DashboardView({
  cases,
  summaries,
  completenessList,
  documentsList,
  activities,
  subject,
  lang = "en",
}: DashboardViewProps) {
  const { tx, rich } = useTr();
  const [activeTab, setActiveTab] = useState<TabKey>("all");
  const [exhibitTab, setExhibitTab] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Only-regional readers get the regional text; English, and English with a language
  // beneath it, keep the English here, as before.
  const r = isRegionalOnly(lang) ? regional(lang) : null;
  const t = (en: string, hi: string, mr: string) => (r === "mr" ? mr : r === "hi" ? hi : en);
  const classText = (k: ExhibitClass) => (r ? regionalText(CLASS_LABEL[k] as Text, r) : CLASS_LABEL[k].en);

  const caseItems = useMemo(() => {
    return cases
      .map((c, idx) => {
        const docs = documentsList[idx] ?? [];
        return {
          case: c,
          summary: summaries[idx] ?? null,
          completeness: completenessList[idx] ?? null,
          documents: docs,
          restrictedCount: docs.reduce((acc, d) => acc + d.versions.filter((v) => v.is_derivative).length, 0),
        };
      })
      // Sentinel's own fixtures are not casework.
      .filter((item) => !item.case.reference.startsWith("SNT-"));
  }, [cases, summaries, completenessList, documentsList]);

  // **The stored class, not a guess from the filename.** One source feeds the table,
  // the tabs and the distribution bar, so they cannot disagree.
  const allExhibits = useMemo(() => {
    const list = caseItems.flatMap((item) =>
      item.documents.map((d) => ({ document: d, caseRecord: item.case, docClass: classOf(d) })),
    );
    return list.sort((a, b) => a.document.title.localeCompare(b.document.title));
  }, [caseItems]);

  const q = searchQuery.trim().toLowerCase();

  const filteredExhibits = useMemo(
    () =>
      allExhibits.filter((ex) => {
        if (exhibitTab !== "all" && ex.docClass !== exhibitTab) return false;
        if (!q) return true;
        return ex.document.title.toLowerCase().includes(q) || ex.caseRecord.reference.toLowerCase().includes(q);
      }),
    [allExhibits, exhibitTab, q],
  );

  const classCount = useMemo(() => {
    const out = Object.fromEntries(SEGMENTS.map(({ key }) => [key, 0])) as Record<ExhibitClass, number>;
    for (const ex of allExhibits) out[ex.docClass] += 1;
    return out;
  }, [allExhibits]);

  const filteredCases = useMemo(
    () =>
      caseItems.filter((item) => {
        if (activeTab === "investigation" && item.case.state !== "under_investigation") return false;
        if (activeTab === "filed" && item.case.state !== "filed") return false;
        if (activeTab === "restricted" && item.restrictedCount === 0) return false;
        if (!q) return true;
        return (
          item.case.reference.toLowerCase().includes(q) ||
          item.case.state.toLowerCase().includes(q) ||
          item.documents.some((d) => d.title.toLowerCase().includes(q))
        );
      }),
    [caseItems, activeTab, q],
  );

  const tabs: { key: TabKey; label: string; count: number }[] = [
    { key: "all", label: t("All", "सभी", "सर्व"), count: caseItems.length },
    {
      key: "investigation",
      label: t("Investigation", "विवेचनाधीन", "तपासाधीन"),
      count: caseItems.filter((i) => i.case.state === "under_investigation").length,
    },
    { key: "filed", label: t("Filed", "दाखिल", "दाखल"), count: caseItems.filter((i) => i.case.state === "filed").length },
    {
      key: "restricted",
      label: t("With derivatives", "विलोपित प्रतियाँ", "काळेकरण केलेल्या प्रतींसह"),
      count: caseItems.filter((i) => i.restrictedCount > 0).length,
    },
  ];

  return (
    <div className="space-y-8">
      {/* ── Cases ─────────────────────────────────────────────────────────────── */}
      <section aria-labelledby="cases-heading" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">{t("Case files", "मुक़दमा पंजिका", "प्रकरण फाइल्स")}</p>
            <h2 id="cases-heading" className="mt-1.5 font-display text-[1.6rem] font-semibold leading-tight tracking-tight text-ink-900">
              {r ? t("Your cases", "आपके मुक़दमे", "तुमची प्रकरणे") : <>{rich("Your {0}", <span className="em">{tx("cases")}</span>)}</>}
            </h2>
            <p className="mt-1 text-sm text-ink-500">
              {t(
                "The cases your post, a designation or an unexpired grant opens to you.",
                "वे मुक़दमे जो आपके पद, नामांकन या वैध स्वीकृति से खुलते हैं।",
                "तुमचे पद, नियुक्ती किंवा मुदत न संपलेली परवानगी यांमुळे तुमच्यासाठी खुली असलेली प्रकरणे.",
              )}
            </p>
          </div>
          <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
            {/* Offered to a post that may register one; the station is the API's to say. */}
            {subject.capabilities?.includes("case.create") && (
              <details className="relative">
                <summary className="btn-primary cursor-pointer list-none px-3.5 py-2 text-xs">
                  + {t("New case", "नया मुक़दमा", "नवीन प्रकरण")}
                </summary>
                <div className="panel absolute left-0 z-20 mt-2 w-80 rounded-2xl p-5 shadow-page">
                  <NewCase lang={lang} />
                </div>
              </details>
            )}
            <div className="segmented" role="group" aria-label={t("Filter cases by stage", "चरण अनुसार", "टप्प्यानुसार प्रकरणे गाळा")}>
              {tabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  aria-pressed={activeTab === tab.key}
                  onClick={() => setActiveTab(tab.key)}
                >
                  {tab.label}
                  <span className="num ml-1.5 text-ink-400">{tab.count}</span>
                </button>
              ))}
            </div>
            <label className="relative block w-full sm:w-64">
              <span className="sr-only">{t("Filter cases and exhibits", "खोजें", "प्रकरणे व पुरावे गाळा")}</span>
              <span className="pointer-events-none absolute inset-y-0 left-3 grid place-items-center text-ink-400">
                <IconSearch className="h-3.5 w-3.5" />
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t("Filter by reference or title", "संदर्भ या शीर्षक", "संदर्भ किंवा शीर्षकानुसार गाळा")}
                className="field rounded-full py-2 pl-9 pr-8 text-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label={t("Clear filter", "साफ़ करें", "फिल्टर काढा")}
                  className="absolute inset-y-0 right-2 grid place-items-center text-ink-400 hover:text-ink-700"
                >
                  <IconX className="h-3.5 w-3.5" />
                </button>
              )}
            </label>
          </div>
        </div>

        {/* **A filter that matches nothing is not an empty register.** */}
        {filteredCases.length === 0 ? (
          <div className="panel px-6 py-12 text-center">
            <span className="tile-cases mx-auto mb-3 h-12 w-12 rounded-2xl">
              <IconCases className="h-6 w-6" />
            </span>
            <p className="text-sm font-semibold text-ink-800">
              {caseItems.length > 0 ? t("No case matches this filter", "कोई मेल नहीं", "या फिल्टरशी कोणतेही प्रकरण जुळत नाही") : t("No case within your reach", "कोई मुक़दमा नहीं", "तुमच्या कक्षेत कोणतेही प्रकरण नाही")}
            </p>
            <p className="mx-auto mt-1 max-w-md text-xs text-ink-500">
              {caseItems.length > 0
                ? t("Clear the filter or choose another stage.", "फ़िल्टर हटाएँ।", "फिल्टर काढा किंवा दुसरा टप्पा निवडा.")
                : t(
                    "An administrator registers a case and designates an officer; it appears here once you are designated or hold a grant.",
                    "प्रशासक मुक़दमा पंजीबद्ध कर अधिकारी नामित करते हैं।",
                    "प्रशासक प्रकरण नोंदवून अधिकारी नियुक्त करतात; तुमची नियुक्ती झाल्यावर किंवा तुम्हाला परवानगी मिळाल्यावर ते येथे दिसते.",
                  )}
            </p>
          </div>
        ) : (
          <ul className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
            {filteredCases.map((item, i) => {
              const { case: c, summary: s, completeness: comp, documents: docs, restrictedCount } = item;
              // A designation row has no role column, so no role is invented here, and
              // a grant shows its recorded purpose rather than a guessed one.
              const route =
                s?.route === "designation"
                  ? t(`Designated · ${subject.display_name}`, `नामित · ${subject.display_name}`, `नियुक्त · ${subject.display_name}`)
                  : s?.route === "grant"
                  ? `${t("Grant", "स्वीकृति", "परवानगी")} · ${s.purpose ?? "—"}`
                  : s?.route === "assist"
                  ? t("Assisting from another station", "अन्य थाने से सहायता", "दुसऱ्या ठाण्याकडून मदत")
                  : s?.route === "station"
                  ? t("Your station", "आपका थाना", "तुमचे पोलीस ठाणे")
                  : s?.route === "supervision"
                  ? t("Under your supervision · read only", "आपके पर्यवेक्षण में · केवल पठन", "तुमच्या पर्यवेक्षणाखाली · केवळ वाचन")
                  : null;

              return (
                <li key={c.id} className="animate-rise" style={{ animationDelay: `${i * 40}ms` }}>
                  <article className="docket group relative flex h-full flex-col">
                    {/* A thin indigo edge along the top: the colour of case files. */}
                    <span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-ink-700 via-ink-600 to-sky-500" />
                    <a href={`/cases/${c.id}`} className="block px-5 pb-4 pt-6">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-3.5">
                          <span className="tile-cases h-11 w-11 rounded-2xl">
                            <IconCases className="h-5 w-5" />
                          </span>
                          <div className="min-w-0">
                            <p className="font-mono text-[0.68rem] font-medium uppercase tracking-eyebrow text-ink-400">{stateLabel(c.state, lang)}</p>
                            <p className="mt-0.5 truncate font-mono text-lg font-semibold tracking-tight text-ink-900 group-hover:text-accent-700">
                              {c.reference}
                            </p>
                            {route && <p className="mt-0.5 truncate text-xs text-ink-500">{route}</p>}
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1.5">
                          {c.access_class === "sealed" && <SealedTag lang={lang} />}
                          {s?.route === "grant" && <span className="chip-signal">{t("Grant", "स्वीकृति", "परवानगी")}</span>}
                        </div>
                      </div>

                      <div className="mt-5 rounded-xl bg-paper-100 px-3 py-2.5 ring-1 ring-inset ring-paper-200">
                        {""}
                        <StateRail state={c.state} compact lang={lang} />
                      </div>

                      {/* A document checklist for reaching "filed" (a policy file, not
                          law) - not the charge sheet's completeness. */}
                      {comp && comp.percent !== null && (
                        <div className="mt-4">
                          <div className="mb-1.5 flex items-center justify-between text-[0.75rem]">
                            <span className="text-ink-500">{t("Filing checklist", "दाखिल सूची", "दाखल तपासणी सूची")}</span>
                            <span className="num font-semibold text-ink-800">{comp.percent}%</span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-paper-200">
                            <div
                              className={`h-full rounded-full ${
                                comp.may_proceed === true ? "bg-verified-500" : comp.may_proceed === false ? "bg-caution-400" : "bg-paper-400"
                              }`}
                              style={{ width: `${comp.percent}%` }}
                            />
                          </div>
                        </div>
                      )}
                    </a>

                    {docs.length > 0 && (
                      <ul className="mx-5 mb-4 divide-y divide-paper-200 overflow-hidden rounded-xl border border-paper-200">
                        {docs.slice(0, 3).map((d) => (
                          <li key={d.id}>
                            <a
                              href={`/documents/${d.id}`}
                              className="flex items-center justify-between gap-3 px-3 py-2 text-[0.8125rem] transition hover:bg-paper-100"
                            >
                              <span className="flex min-w-0 items-center gap-2.5">
                                <span className="tile-documents h-6 w-6 rounded-lg"><IconDoc className="h-3.5 w-3.5" /></span>
                                <span className="truncate font-medium text-ink-800">{d.title}</span>
                              </span>
                              <span className="flex shrink-0 items-center gap-2">
                                {(d.drafts_awaiting ?? 0) > 0 && (
                                  <span className="chip-caution py-0">{d.drafts_awaiting} {t("to review", "शेष", "पडताळणी बाकी")}</span>
                                )}
                                <span className="num font-mono text-[0.75rem] text-ink-400">{d.versions.length ? `v${d.versions.at(-1)!.version_no}` : "L3"}</span>
                              </span>
                            </a>
                          </li>
                        ))}
                        {docs.length > 3 && (
                          <li>
                            <a href={`/cases/${c.id}`} className="block px-3 py-1.5 text-[0.75rem] font-medium text-ink-500 hover:text-ink-900">
                              {t(`+ ${docs.length - 3} more`, `+ ${docs.length - 3} और`, `+ आणखी ${docs.length - 3}`)}
                            </a>
                          </li>
                        )}
                      </ul>
                    )}

                    <footer className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-paper-200 bg-paper-100/70 px-5 py-3 text-xs">
                      <span className="flex flex-wrap items-center gap-2 text-ink-500">
                        <span>
                          <span className="num font-semibold text-ink-800">{s?.documents ?? docs.length}</span>{" "}
                          {t((s?.documents ?? docs.length) === 1 ? "document" : "documents", "दस्तावेज़", "दस्तऐवज")}
                        </span>
                        {/* drafts_awaiting is null for a reader of derivatives only. */}
                        {s?.drafts_awaiting ? (
                          <span className="chip-caution">
                            <span className="num">{s.drafts_awaiting}</span> {t("to review", "समीक्षा शेष", "पडताळणी बाकी")}
                          </span>
                        ) : null}
                        {restrictedCount > 0 && (
                          <span className="chip-signal">
                            <IconLock className="h-3 w-3" /> {restrictedCount} {t("redacted", "विलोपित", "काळेकरण केलेले")}
                          </span>
                        )}
                      </span>
                      <span className="flex items-center gap-1">
                        {s?.may?.includes("document.upload") && (
                        <a
                          href={`/upload?case_id=${c.id}`}
                          className="rounded-md p-1.5 text-ink-400 transition hover:bg-white hover:text-ink-900"
                          title={t("Upload to this case", "इस मुक़दमे में अपलोड", "या प्रकरणात अपलोड करा")}
                          aria-label={t(`Upload to ${c.reference}`, "अपलोड", "अपलोड करा")}
                        >
                          <IconUpload className="h-4 w-4" />
                        </a>
                        )}
                        <a
                          href={`/cases/${c.id}/integrity`}
                          className="rounded-md p-1.5 text-ink-400 transition hover:bg-white hover:text-ink-900"
                          title={t("Integrity record", "अखंडता अभिलेख", "अखंडता अभिलेख")}
                          aria-label={t(`Integrity record for ${c.reference}`, "अखंडता", "अखंडता")}
                        >
                          <IconChain className="h-4 w-4" />
                        </a>
                        <a href={`/cases/${c.id}`} className="btn-primary ml-1 px-3.5 py-1.5 text-xs">
                          {t("Open", "खोलें", "उघडा")} <IconArrowRight className="h-3 w-3" />
                        </a>
                      </span>
                    </footer>
                  </article>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* ── Exhibits ──────────────────────────────────────────────────────────── */}
      <section className="panel" aria-labelledby="exhibits-heading">
        <div className="panel-head">
          <div className="flex items-center gap-3">
            <span className="tile-documents h-10 w-10"><IconDoc className="h-5 w-5" /></span>
            <div>
            <h2 id="exhibits-heading" className="panel-title">
              {t("Exhibits", "साक्ष्य", "पुरावे")}
              <span className="num ml-2 text-sm font-normal text-ink-400">{allExhibits.length}</span>
            </h2>
            <p className="panel-sub">{t("Every document you may see, across your cases.", "आपके सभी मुक़दमों के दस्तावेज़।", "तुमच्या सर्व प्रकरणांतील, तुम्ही पाहू शकता असे प्रत्येक दस्तऐवज.")}</p>
            </div>
          </div>
          {allExhibits.length > 0 && (
            <div className="segmented" role="group" aria-label={t("Filter by class", "वर्ग", "वर्गानुसार गाळा")}>
              <button type="button" aria-pressed={exhibitTab === "all"} onClick={() => setExhibitTab("all")}>
                {t("All", "सभी", "सर्व")}
              </button>
              {SEGMENTS.filter(({ key }) => classCount[key] > 0).map(({ key }) => (
                <button key={key} type="button" aria-pressed={exhibitTab === key} onClick={() => setExhibitTab(key)}>
                  {classText(key)}
                  <span className="num ml-1.5 text-ink-400">{classCount[key]}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Distribution by stored class: one thin bar, not a chart pretending to analysis. */}
        {allExhibits.length > 0 && (
          <div className="border-b border-paper-200 px-5 py-3">
            <div className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-paper-200">
              {SEGMENTS.map(({ key, bar }) =>
                classCount[key] ? (
                  <div
                    key={key}
                    style={{ width: `${(classCount[key] / allExhibits.length) * 100}%` }}
                    className={bar}
                    title={`${pick(CLASS_LABEL[key], lang)}: ${classCount[key]}`}
                  />
                ) : null,
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[0.75rem] text-ink-500">
              {SEGMENTS.filter(({ key }) => classCount[key] > 0).map(({ key, bar }) => (
                <span key={key} className="flex items-center gap-1.5">
                  <span className={`h-2 w-2 rounded-full ${bar}`} />
                  {classText(key)}
                  <span className="num font-semibold text-ink-700">{classCount[key]}</span>
                </span>
              ))}
            </div>
          </div>
        )}

        {filteredExhibits.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-ink-500">
            {allExhibits.length === 0 ? (
              <>
                <span className="tile-documents mx-auto mb-3 h-12 w-12 rounded-2xl"><IconDoc className="h-6 w-6" /></span>
                <p className="text-sm font-semibold text-ink-800">{t("No exhibits yet", "अभी कोई साक्ष्य नहीं", "अद्याप कोणताही पुरावा नाही")}</p>
                <p className="mt-1">
                  {t(
                    "Upload an FIR, statement or report: it is hashed on upload and anchored by the worker.",
                    "प्राथमिकी या बयान अपलोड करें।",
                    "प्रथम खबरी अहवाल, जबाब किंवा अहवाल अपलोड करा: अपलोड करताना त्याचा हॅश घेतला जातो आणि वर्कर त्याला अँकर करतो.",
                  )}
                </p>
                {subject.capabilities?.includes("document.upload") && (
                  <a href="/upload" className="btn-primary mt-4 px-3 py-1.5 text-xs">
                    <IconUpload className="h-3.5 w-3.5" /> {t("Upload evidence", "साक्ष्य अपलोड", "पुरावा अपलोड करा")}
                  </a>
                )}
              </>
            ) : (
              t("No exhibit matches this filter.", "कोई साक्ष्य मेल नहीं खाता।", "या फिल्टरशी कोणताही पुरावा जुळत नाही.")
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-register">
              <thead>
                <tr>
                  <th>{t("Document", "दस्तावेज़", "दस्तऐवज")}</th>
                  <th>{t("Case", "मुक़दमा", "प्रकरण")}</th>
                  <th>{t("Recorded digest", "डाइजेस्ट", "नोंदवलेला डायजेस्ट")}</th>
                  <th>{t("Version", "संस्करण", "आवृत्ती")}</th>
                  <th className="text-right">
                    <span className="sr-only">{t("Open", "खोलें", "उघडा")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredExhibits.map(({ document: doc, caseRecord: c, docClass }) => {
                  const latest = doc.versions.at(-1);
                  return (
                    <tr key={doc.id}>
                      <td>
                        <a href={`/documents/${doc.id}`} className="flex items-center gap-3">
                          <span className="tile-documents h-9 w-9">
                            <IconDoc className="h-4 w-4" />
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate font-semibold text-ink-900 hover:text-accent-700">{doc.title}</span>
                            <span className="block text-[0.75rem] text-ink-500">{classText(docClass)}</span>
                          </span>
                        </a>
                      </td>
                      <td>
                        <a href={`/cases/${c.id}`} className="font-mono text-xs font-semibold text-ink-700 hover:text-accent-600">
                          {c.reference}
                        </a>
                      </td>
                      <td>
                        {/* The recorded digest and a link to the page that checks it -
                            this table computes no integrity verdict of its own. */}
                        <span className="flex items-center gap-2">
                          <code className="rounded bg-paper-100 px-1.5 py-0.5 font-mono text-[0.75rem] text-ink-600 ring-1 ring-inset ring-paper-300">
                            {latest?.sha256 ? `${latest.sha256.slice(0, 12)}…` : "—"}
                          </code>
                          <a
                            href={`/cases/${c.id}/integrity?docId=${doc.id}`}
                            className="text-[0.75rem] font-medium text-ink-500 underline decoration-paper-400 underline-offset-2 hover:text-ink-900"
                          >
                            {t("Check", "जाँचें", "तपासा")}
                          </a>
                        </span>
                      </td>
                      <td>
                        <span className="flex items-center gap-2">
                          <span className="num font-mono text-xs text-ink-700">{latest ? `v${latest.version_no}` : "—"}</span>
                          {doc.masked ? (
                            <span className="chip-danger"><IconLock className="h-3 w-3" /> {t("Protected identity", "संरक्षित पहचान", "संरक्षित ओळख")}</span>
                          ) : doc.disclosure === "original" ? (
                            <span className="chip-draft">{t("Original", "मूल", "मूळ")}</span>
                          ) : (
                            <span className="chip-signal">
                              <IconLock className="h-3 w-3" /> {t("Redacted", "विलोपित", "काळेकरण केलेले")}
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="text-right">
                        <a
                          href={`/documents/${doc.id}`}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-ink-700 hover:text-accent-600"
                        >
                          {t("Open", "खोलें", "उघडा")} <IconArrowRight className="h-3 w-3" />
                        </a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ── Recent audit rows ─────────────────────────────────────────────────── */}
      {/* "Tamper-proof" overstated it: a hash chain makes alteration detectable, not
          impossible. These are `audit_event` rows (infra/audit_log.py) from ONE case,
          named in the heading. A row records that something happened - never that
          bytes still match their anchor, so no integrity tick is drawn per row. */}
      {activities.length > 0 && (
        <section className="panel" aria-labelledby="audit-heading">
          <div className="panel-head">
            <div className="flex items-center gap-3">
              <span className="tile-audit h-10 w-10"><IconChain className="h-5 w-5" /></span>
              <div>
              <h2 id="audit-heading" className="panel-title">
                {t("Recent activity", "हालिया गतिविधि", "अलीकडील हालचाली")}
              </h2>
              <p className="panel-sub">{t("Append-only audit rows; each commits to the one before it.", "केवल-वर्धित, हैश-शृंखलित ऑडिट पंक्तियाँ।", "केवळ जोडता येणाऱ्या ऑडिट नोंदी; प्रत्येक नोंद आधीच्या नोंदीशी बांधलेली.")}</p>
              </div>
            </div>
            <span className="chip-draft">
              <IconChain className="h-3 w-3" /> {t("Tamper-evident", "छेड़छाड़ पता लगाने योग्य", "फेरफार उघड होणारे")}
            </span>
          </div>
          <ol className="relative px-5 py-2">
            <span aria-hidden className="absolute bottom-5 left-[1.6rem] top-5 w-px bg-emerald-200" />
            {activities.slice(0, 6).map((act) => (
              <li key={`${act.caseRef}-${act.seq}`} className="relative flex items-center gap-4 py-3 text-[0.875rem]">
                <span aria-hidden className="relative z-10 h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500 ring-4 ring-emerald-100" />
                <span className="w-36 shrink-0 truncate rounded-md bg-paper-100 px-2 py-0.5 font-mono text-[0.75rem] text-ink-600 ring-1 ring-inset ring-paper-200">{act.caseRef}</span>
                <span className="min-w-0 flex-1">
                  <span className="font-medium text-ink-900">{actionLabel(act.action, lang)}</span>
                  <span className="text-ink-500">
                    {" "}
                    · {act.actor ?? t("System", "प्रणाली", "प्रणाली")}
                    {act.post ? `, ${act.post}` : ""}
                  </span>
                </span>
                <time dateTime={act.at} className="shrink-0 font-mono text-[0.72rem] text-ink-400">
                  {relative(act.at, lang)}
                </time>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
