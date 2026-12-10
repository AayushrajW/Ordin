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
import { SealedTag, StateRail, relative, stateLabel } from "./ui";
import type { Language } from "../lib/i18n";
import { DOC_CLASS_LABEL as CLASS_LABEL, docClassOf as classOf, type DocClass as ExhibitClass } from "../lib/docClass";
import type { CaseRecord, CaseSummary, Completeness, DocumentRecord, Activity, Subject } from "../lib/api";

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
  { key: "fir", bar: "bg-brass-500" },
  { key: "statement", bar: "bg-signal-500" },
  { key: "forensic_report", bar: "bg-verified-500" },
  { key: "charge_sheet", bar: "bg-brass-300" },
  { key: "court_order", bar: "bg-signal-300" },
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
  const [activeTab, setActiveTab] = useState<TabKey>("all");
  const [exhibitTab, setExhibitTab] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");

  const isHi = lang === "hi";
  const t = (en: string, hi: string) => (isHi ? hi : en);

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
    { key: "all", label: t("All", "सभी"), count: caseItems.length },
    {
      key: "investigation",
      label: t("Investigation", "विवेचनाधीन"),
      count: caseItems.filter((i) => i.case.state === "under_investigation").length,
    },
    { key: "filed", label: t("Filed", "दाखिल"), count: caseItems.filter((i) => i.case.state === "filed").length },
    {
      key: "restricted",
      label: t("With derivatives", "विलोपित प्रतियाँ"),
      count: caseItems.filter((i) => i.restrictedCount > 0).length,
    },
  ];

  return (
    <div className="space-y-8">
      {/* ── Cases ─────────────────────────────────────────────────────────────── */}
      <section aria-labelledby="cases-heading" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="cases-heading" className="font-serif text-xl tracking-tight text-ink-900">
              {t("Your cases", "आपके मुक़दमे")}
            </h2>
            <p className="mt-0.5 text-xs text-ink-500">
              {t(
                "Only cases you are designated on, or hold an unexpired grant for, are listed.",
                "केवल वे मुक़दमे जिन पर आप नामित हैं या जिनकी वैध स्वीकृति आपके पास है।",
              )}
            </p>
          </div>
          <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
            {/* An officer opens a case in their own station and is designated on it.
                The station is never chosen here: the API takes it from their post. */}
            <details className="relative">
              <summary className="btn-primary cursor-pointer list-none px-3 py-1.5 text-xs">
                + {t("New case", "नया मुक़दमा")}
              </summary>
              <form method="post" action="/actions/govern" className="panel absolute right-0 z-20 mt-2 w-80 space-y-3 p-4 shadow-lift">
                <input type="hidden" name="intent" value="create-case" />
                <input type="hidden" name="next" value="/" />
                <label className="block text-xs font-semibold text-ink-700">
                  {t("Case reference", "मुक़दमा संदर्भ")}
                  <input name="reference" required minLength={3} maxLength={64} placeholder="VRN-N/2026/0005" className="field mt-1 font-mono text-sm" />
                </label>
                <label className="flex items-start gap-2 text-[0.6875rem] leading-snug text-ink-600">
                  <input type="checkbox" name="sealed" className="mt-0.5" />
                  {t("Sealed - only open to those with sealed-records clearance", "मुहरबंद")}
                </label>
                <p className="text-[0.6875rem] leading-snug text-ink-500">
                  {t("Registered in your own station, with you designated on it.", "आपके थाने में, आप नामित।")}
                </p>
                <button type="submit" className="btn-primary w-full text-xs">{t("Register case", "पंजीबद्ध करें")}</button>
              </form>
            </details>
            <div className="segmented" role="group" aria-label={t("Filter cases by stage", "चरण अनुसार")}>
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
              <span className="sr-only">{t("Filter cases and exhibits", "खोजें")}</span>
              <span className="pointer-events-none absolute inset-y-0 left-3 grid place-items-center text-ink-400">
                <IconSearch className="h-3.5 w-3.5" />
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t("Filter by reference or title", "संदर्भ या शीर्षक")}
                className="field py-1.5 pl-9 pr-8 text-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label={t("Clear filter", "साफ़ करें")}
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
          <div className="panel px-6 py-10 text-center">
            <span className="mx-auto mb-3 grid h-10 w-10 place-items-center rounded-full bg-paper-200 text-ink-400">
              <IconCases className="h-5 w-5" />
            </span>
            <p className="text-sm font-semibold text-ink-800">
              {caseItems.length > 0 ? t("No case matches this filter", "कोई मेल नहीं") : t("No case within your reach", "कोई मुक़दमा नहीं")}
            </p>
            <p className="mx-auto mt-1 max-w-md text-xs text-ink-500">
              {caseItems.length > 0
                ? t("Clear the filter or choose another stage.", "फ़िल्टर हटाएँ।")
                : t(
                    "An administrator registers a case and designates an officer; it appears here once you are designated or hold a grant.",
                    "प्रशासक मुक़दमा पंजीबद्ध कर अधिकारी नामित करते हैं।",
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
                  ? t(`Designated · ${subject.display_name}`, `नामित · ${subject.display_name}`)
                  : s?.route === "grant"
                  ? `${t("Grant", "स्वीकृति")} · ${s.purpose ?? "—"}`
                  : null;

              return (
                <li key={c.id} className="animate-rise" style={{ animationDelay: `${i * 40}ms` }}>
                  <article className="docket group flex h-full flex-col">
                    <a href={`/cases/${c.id}`} className="block px-5 pb-4 pt-5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="eyebrow">{stateLabel(c.state)}</p>
                          <p className="mt-1 truncate font-mono text-lg font-semibold tracking-tight text-ink-900 group-hover:text-brass-600">
                            {c.reference}
                          </p>
                          {route && <p className="mt-0.5 truncate text-xs text-ink-500">{route}</p>}
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1.5">
                          {c.access_class === "sealed" && <SealedTag />}
                          {s?.route === "grant" && <span className="chip-signal">{t("Grant", "स्वीकृति")}</span>}
                        </div>
                      </div>

                      <div className="mt-4">
                        <StateRail state={c.state} compact />
                      </div>

                      {/* A document checklist for reaching "filed" (a policy file, not
                          law) - not the charge sheet's completeness. */}
                      {comp && comp.percent !== null && (
                        <div className="mt-4">
                          <div className="mb-1.5 flex items-center justify-between text-[0.6875rem]">
                            <span className="text-ink-500">{t("Filing checklist", "दाखिल सूची")}</span>
                            <span className="num font-semibold text-ink-800">{comp.percent}%</span>
                          </div>
                          <div className="h-1 w-full overflow-hidden rounded-full bg-paper-200">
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
                      <ul className="mx-5 mb-4 divide-y divide-paper-200 rounded-lg border border-paper-200">
                        {docs.slice(0, 3).map((d) => (
                          <li key={d.id}>
                            <a
                              href={`/documents/${d.id}`}
                              className="flex items-center justify-between gap-3 px-3 py-2 text-xs transition hover:bg-paper-100"
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                <IconDoc className="h-3.5 w-3.5 shrink-0 text-ink-400" />
                                <span className="truncate font-medium text-ink-800">{d.title}</span>
                              </span>
                              <span className="flex shrink-0 items-center gap-2">
                                {(d.drafts_awaiting ?? 0) > 0 && (
                                  <span className="chip-caution py-0 text-[0.625rem]">{d.drafts_awaiting} {t("to review", "शेष")}</span>
                                )}
                                <span className="num font-mono text-[0.6875rem] text-ink-400">v{d.versions.at(-1)?.version_no ?? 1}</span>
                              </span>
                            </a>
                          </li>
                        ))}
                        {docs.length > 3 && (
                          <li>
                            <a href={`/cases/${c.id}`} className="block px-3 py-1.5 text-[0.6875rem] font-medium text-ink-500 hover:text-ink-900">
                              {t(`+ ${docs.length - 3} more`, `+ ${docs.length - 3} और`)}
                            </a>
                          </li>
                        )}
                      </ul>
                    )}

                    <footer className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-paper-200 bg-paper-100/60 px-5 py-3 text-xs">
                      <span className="flex flex-wrap items-center gap-2 text-ink-500">
                        <span>
                          <span className="num font-semibold text-ink-800">{s?.documents ?? docs.length}</span>{" "}
                          {t((s?.documents ?? docs.length) === 1 ? "document" : "documents", "दस्तावेज़")}
                        </span>
                        {/* drafts_awaiting is null for a reader of derivatives only. */}
                        {s?.drafts_awaiting ? (
                          <span className="chip-caution">
                            <span className="num">{s.drafts_awaiting}</span> {t("to review", "समीक्षा शेष")}
                          </span>
                        ) : null}
                        {restrictedCount > 0 && (
                          <span className="chip-signal">
                            <IconLock className="h-3 w-3" /> {restrictedCount} {t("redacted", "विलोपित")}
                          </span>
                        )}
                      </span>
                      <span className="flex items-center gap-1">
                        {s?.disclosure === "original" && (
                        <a
                          href={`/upload?case_id=${c.id}`}
                          className="rounded-md p-1.5 text-ink-400 transition hover:bg-white hover:text-ink-900"
                          title={t("Upload to this case", "इस मुक़दमे में अपलोड")}
                          aria-label={t(`Upload to ${c.reference}`, "अपलोड")}
                        >
                          <IconUpload className="h-4 w-4" />
                        </a>
                        )}
                        <a
                          href={`/cases/${c.id}/integrity`}
                          className="rounded-md p-1.5 text-ink-400 transition hover:bg-white hover:text-ink-900"
                          title={t("Integrity record", "अखंडता अभिलेख")}
                          aria-label={t(`Integrity record for ${c.reference}`, "अखंडता")}
                        >
                          <IconChain className="h-4 w-4" />
                        </a>
                        <a href={`/cases/${c.id}`} className="btn-primary ml-1 px-3 py-1 text-xs">
                          {t("Open", "खोलें")} <IconArrowRight className="h-3 w-3" />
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
          <div>
            <h2 id="exhibits-heading" className="panel-title">
              {t("Exhibits", "साक्ष्य")}
              <span className="num ml-2 text-sm font-normal text-ink-400">{allExhibits.length}</span>
            </h2>
            <p className="panel-sub">{t("Every document you may see, across your cases.", "आपके सभी मुक़दमों के दस्तावेज़।")}</p>
          </div>
          {allExhibits.length > 0 && (
            <div className="segmented" role="group" aria-label={t("Filter by class", "वर्ग")}>
              <button type="button" aria-pressed={exhibitTab === "all"} onClick={() => setExhibitTab("all")}>
                {t("All", "सभी")}
              </button>
              {SEGMENTS.filter(({ key }) => classCount[key] > 0).map(({ key }) => (
                <button key={key} type="button" aria-pressed={exhibitTab === key} onClick={() => setExhibitTab(key)}>
                  {CLASS_LABEL[key][isHi ? "hi" : "en"]}
                  <span className="num ml-1.5 text-ink-400">{classCount[key]}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Distribution by stored class: one thin bar, not a chart pretending to analysis. */}
        {allExhibits.length > 0 && (
          <div className="border-b border-paper-200 px-5 py-3">
            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-paper-200">
              {SEGMENTS.map(({ key, bar }) =>
                classCount[key] ? (
                  <div
                    key={key}
                    style={{ width: `${(classCount[key] / allExhibits.length) * 100}%` }}
                    className={bar}
                    title={`${CLASS_LABEL[key].en}: ${classCount[key]}`}
                  />
                ) : null,
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[0.6875rem] text-ink-500">
              {SEGMENTS.filter(({ key }) => classCount[key] > 0).map(({ key, bar }) => (
                <span key={key} className="flex items-center gap-1.5">
                  <span className={`h-2 w-2 rounded-full ${bar}`} />
                  {CLASS_LABEL[key][isHi ? "hi" : "en"]}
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
                <p className="text-sm font-semibold text-ink-800">{t("No exhibits yet", "अभी कोई साक्ष्य नहीं")}</p>
                <p className="mt-1">
                  {t(
                    "Upload an FIR, statement or report: it is hashed on upload and anchored by the worker.",
                    "प्राथमिकी या बयान अपलोड करें।",
                  )}
                </p>
                <a href="/upload" className="btn-primary mt-4 px-3 py-1.5 text-xs">
                  <IconUpload className="h-3.5 w-3.5" /> {t("Upload evidence", "साक्ष्य अपलोड")}
                </a>
              </>
            ) : (
              t("No exhibit matches this filter.", "कोई साक्ष्य मेल नहीं खाता।")
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-register">
              <thead>
                <tr>
                  <th>{t("Document", "दस्तावेज़")}</th>
                  <th>{t("Case", "मुक़दमा")}</th>
                  <th>{t("Recorded digest", "डाइजेस्ट")}</th>
                  <th>{t("Version", "संस्करण")}</th>
                  <th className="text-right">
                    <span className="sr-only">{t("Open", "खोलें")}</span>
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
                          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-paper-200 text-ink-500">
                            <IconDoc className="h-4 w-4" />
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate font-semibold text-ink-900 hover:text-brass-600">{doc.title}</span>
                            <span className="block text-[0.6875rem] text-ink-500">{CLASS_LABEL[docClass][isHi ? "hi" : "en"]}</span>
                          </span>
                        </a>
                      </td>
                      <td>
                        <a href={`/cases/${c.id}`} className="font-mono text-xs font-semibold text-ink-700 hover:text-brass-600">
                          {c.reference}
                        </a>
                      </td>
                      <td>
                        {/* The recorded digest and a link to the page that checks it -
                            this table computes no integrity verdict of its own. */}
                        <span className="flex items-center gap-2">
                          <code className="rounded bg-paper-100 px-1.5 py-0.5 font-mono text-[0.6875rem] text-ink-600 ring-1 ring-inset ring-paper-300">
                            {latest?.sha256 ? `${latest.sha256.slice(0, 12)}…` : "—"}
                          </code>
                          <a
                            href={`/cases/${c.id}/integrity?docId=${doc.id}`}
                            className="text-[0.6875rem] font-medium text-ink-500 underline decoration-paper-400 underline-offset-2 hover:text-ink-900"
                          >
                            {t("Check", "जाँचें")}
                          </a>
                        </span>
                      </td>
                      <td>
                        <span className="flex items-center gap-2">
                          <span className="num font-mono text-xs text-ink-700">v{latest?.version_no ?? 1}</span>
                          {doc.disclosure === "original" ? (
                            <span className="chip-draft">{t("Original", "मूल")}</span>
                          ) : (
                            <span className="chip-signal">
                              <IconLock className="h-3 w-3" /> {t("Redacted", "विलोपित")}
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="text-right">
                        <a
                          href={`/documents/${doc.id}`}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-ink-700 hover:text-brass-600"
                        >
                          {t("Open", "खोलें")} <IconArrowRight className="h-3 w-3" />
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
            <div>
              <h2 id="audit-heading" className="panel-title">
                {t("Recent activity", "हालिया गतिविधि")}
              </h2>
              <p className="panel-sub">{t("Append-only audit rows; each commits to the one before it.", "केवल-वर्धित, हैश-शृंखलित ऑडिट पंक्तियाँ।")}</p>
            </div>
            <span className="chip-draft">
              <IconChain className="h-3 w-3" /> {t("Tamper-evident", "छेड़छाड़ पता लगाने योग्य")}
            </span>
          </div>
          <ol className="divide-y divide-paper-200">
            {activities.slice(0, 6).map((act) => (
              <li key={`${act.caseRef}-${act.seq}`} className="flex items-center gap-4 px-5 py-2.5 text-[0.8125rem]">
                <span className="w-36 shrink-0 truncate font-mono text-[0.6875rem] text-ink-500">{act.caseRef}</span>
                <span className="min-w-0 flex-1">
                  <span className="font-medium text-ink-900">{act.action.replace(/_/g, " ")}</span>
                  <span className="text-ink-500">
                    {" "}
                    · {act.actor ?? t("System", "प्रणाली")}
                    {act.post ? `, ${act.post}` : ""}
                  </span>
                </span>
                <time dateTime={act.at} className="shrink-0 text-xs text-ink-400">
                  {relative(act.at)}
                </time>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
