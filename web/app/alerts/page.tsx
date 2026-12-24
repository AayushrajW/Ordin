/**
 * What this post has been told: identities opened and seals broken by the people it
 * supervises, and diary entries waiting or answered.
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import Shell, { PageHeader } from "../components/Shell";
import { IconAlert, IconArrowRight, IconCases, IconEye, IconLock, IconPen } from "../components/icons";
import { Empty, Notice, when } from "../components/ui";
import { currentSubject, get, type AlertNotice, type DisposalWaiting, type IncomingTransfer } from "../lib/api";
import { docClassLabel } from "../lib/docClass";
import { isRegionalOnly, parseLanguage, pick, regional } from "../lib/i18n";
import { loadLanguage, msg, rich, tx, language } from "../lib/tr";
import { stateLabel } from "../lib/labels";

export const dynamic = "force-dynamic";

const WHAT: Record<AlertNotice["kind"], { en: string; hi: string; mr: string; serious: boolean }> = {
  identity_unmasked: { en: "opened a protected identity", hi: "ने संरक्षित पहचान खोली", mr: "यांनी संरक्षित ओळख उघडली", serious: true },
  seal_broken: { en: "broke the seal on a case", hi: "ने मुहरबंद मुक़दमा खोला", mr: "यांनी सीलबंद प्रकरणाचे सील तोडले", serious: true },
  diary_submitted: { en: "submitted a diary entry for lock", hi: "ने डायरी प्रविष्टि प्रस्तुत की", mr: "यांनी डायरी नोंद लॉकसाठी सादर केली", serious: false },
  diary_returned: { en: "returned your diary entry", hi: "ने आपकी प्रविष्टि लौटाई", mr: "यांनी तुमची डायरी नोंद परत पाठवली", serious: false },
  diary_locked: { en: "locked your diary entry", hi: "ने आपकी प्रविष्टि लॉक की", mr: "यांनी तुमची डायरी नोंद लॉक केली", serious: false },
  transfer_requested: { en: "asked your station to take a case", hi: "ने आपके थाने से मुक़दमा लेने का अनुरोध किया", mr: "यांनी तुमच्या पोलीस ठाण्याला प्रकरण घेण्याची विनंती केली", serious: false },
  transfer_accepted: { en: "accepted a case your station sent", hi: "ने आपके थाने का मुक़दमा स्वीकार किया", mr: "यांनी तुमच्या पोलीस ठाण्याने पाठवलेले प्रकरण स्वीकारले", serious: false },
  transfer_declined: { en: "declined a case your station sent", hi: "ने आपके थाने का मुक़दमा अस्वीकार किया", mr: "यांनी तुमच्या पोलीस ठाण्याने पाठवलेले प्रकरण नाकारले", serious: false },
  transfer_cancelled: { en: "withdrew a case they had asked your station to take", hi: "ने अनुरोध वापस लिया", mr: "यांनी तुमच्या पोलीस ठाण्याला प्रकरण घेण्याची केलेली विनंती मागे घेतली", serious: false },
  access_given: { en: "gave you access to a case", hi: "ने आपको मुक़दमे की पहुँच दी", mr: "यांनी तुम्हाला प्रकरणाचा प्रवेश दिला", serious: false },
  prosecution_opened: { en: "filed the chargesheet; the case is open to your office for prosecution", hi: "ने आरोप पत्र दाखिल किया; अभियोजन हेतु मुक़दमा आपके कार्यालय को खुला", mr: "यांनी दोषारोपपत्र दाखल केले; खटला चालवण्यासाठी प्रकरण तुमच्या कार्यालयाला खुले झाले", serious: false },
  lab_dispatched: { en: "sent an item to your laboratory", hi: "ने आपकी प्रयोगशाला को वस्तु भेजी", mr: "यांनी तुमच्या प्रयोगशाळेला एक वस्तू पाठवली", serious: false },
  bundle_received: { en: "sent your court a case bundle", hi: "ने आपके न्यायालय को मुक़दमे का बंडल भेजा", mr: "यांनी तुमच्या न्यायालयाला प्रकरणाचा संच पाठवला", serious: false },
  disposal_proposed: { en: "proposed disposing of a document; it waits for your decision", hi: "ने एक दस्तावेज़ के निपटान का प्रस्ताव दिया; आपके निर्णय की प्रतीक्षा है", mr: "यांनी एका दस्तऐवजाच्या विल्हेवाटीचा प्रस्ताव दिला; तुमच्या निर्णयाची प्रतीक्षा आहे", serious: true },
  disposal_decided: { en: "decided your disposal proposal", hi: "ने आपके निपटान प्रस्ताव पर निर्णय लिया", mr: "यांनी तुमच्या विल्हेवाट प्रस्तावावर निर्णय घेतला", serious: false },
  custody_awaited: { en: "recorded a seized object for the Malkhana to receive", hi: "ने मालखाने हेतु ज़ब्त वस्तु दर्ज की", mr: "यांनी मालखान्यात जमा करण्यासाठी जप्त मुद्देमाल नोंदवला", serious: false },
};

const RESULT: Record<string, { tone: "verified" | "danger"; text: string }> = {
  "transfer-decline": { tone: "verified", text: msg("Declined. The case stays where it was, and they have been told.") },
  transferdone: { tone: "danger", text: msg("That request was already answered or withdrawn.") },
  refused: { tone: "danger", text: msg("That was refused. Nothing changed.") },
  viewingas: { tone: "danger", text: msg("You are viewing as someone else, which is read-only. Stop viewing (the banner at the top) to make changes.") },
  postmaynot: { tone: "danger", text: msg("Your post does not take cases for this station. Nothing changed.") },
};

/** The colour of the part of Ordin an alert belongs to; the words always say what it is. */
function look(kind: AlertNotice["kind"], serious: boolean): { tile: string; edge: string; icon: React.ReactNode } {
  if (serious)
    return {
      tile: "tile-alerts",
      edge: "border-l-rose-500",
      icon: kind === "identity_unmasked" ? <IconLock className="h-5 w-5" /> : <IconAlert className="h-5 w-5" />,
    };
  if (kind === "custody_awaited") return { tile: "tile-malkhana", edge: "border-l-amber-500", icon: <IconLock className="h-5 w-5" /> };
  if (kind === "bundle_received") return { tile: "tile-court", edge: "border-l-purple-500", icon: <IconCases className="h-5 w-5" /> };
  if (kind === "lab_dispatched") return { tile: "tile-lab", edge: "border-l-teal-500", icon: <IconEye className="h-5 w-5" /> };
  return { tile: "tile-cases", edge: "border-l-ink-600", icon: <IconPen className="h-5 w-5" /> };
}

export default async function AlertsPage({ searchParams }: { searchParams: Promise<{ done?: string; error?: string }> }) {
  await loadLanguage();
  const { done, error } = await searchParams;
  const result = RESULT[error ?? ""] ?? RESULT[done ?? ""] ?? (error ? RESULT.refused : null);
  const subject = await currentSubject();
  if (!subject) redirect("/login");
  const lang = parseLanguage((await cookies()).get("ordin_lang")?.value);
  // Regional text replaces English only for a reader who chose the regional language alone.
  const only = isRegionalOnly(lang) ? lang : "en";
  const t = (en: string, hi: string, mr: string) => pick({ en, hi, mr }, only);
  const notices = await get<AlertNotice[]>("/notices");
  const incoming = subject.capabilities?.includes("case.transfer") ? await get<IncomingTransfer[]>("/transfers/incoming") : null;
  // Disposals waiting on the reader: to decide (the station's SHO) or their own (ADR 0060).
  const disposals = subject.capabilities?.some((c) => c === "document.dispose.approve" || c === "document.dispose")
    ? (await get<DisposalWaiting[]>("/disposals/pending")) ?? [] : [];
  const unseen = (notices ?? []).filter((n) => !n.seen).length;

  return (
    <Shell subject={subject} returnTo="/alerts" active="alerts" voice={{ briefing: { en: `Alerts. ${unseen} not yet seen.`, hi: `सूचनाएँ। ${unseen} अभी देखी नहीं गईं।`, mr: `सूचना. ${unseen} अजून पाहिलेल्या नाहीत.` } }}>
      <PageHeader
        crumbs={[{ label: t("Alerts", "सूचनाएँ", "सूचना") }]}
        eyebrow={t("Sent to your post", "आपके पद हेतु", "तुमच्या पदासाठी")}
        title={isRegionalOnly(lang) ? <span lang={regional(lang) ?? undefined}>{t("Alerts", "सूचनाएँ", "सूचना")}</span> : <>{rich("Your {0}", <span className="em">{tx("alerts")}</span>)}</>}
        meta={t("Sent to your post. Whoever holds it reads them.", "आपके पद को भेजी गई सूचनाएँ।", "तुमच्या पदाला पाठवलेल्या सूचना. जे हे पद धारण करतात ते त्या वाचतात.")}
        actions={unseen > 0 ? (
          <form method="post" action="/actions/govern">
            <input type="hidden" name="intent" value="seen" />
            <input type="hidden" name="next" value="/alerts" />
            <button type="submit" className="btn-quiet text-xs">{t("Mark all as seen", "सभी देखी गईं", "सर्व पाहिल्या म्हणून नोंदवा")}</button>
          </form>
        ) : undefined}
      />
      <div className="mx-auto max-w-4xl space-y-8 px-6 py-6 lg:px-10">
        {result && <Notice tone={result.tone} title={result.text} />}
        {incoming && incoming.length > 0 && (
          <section aria-labelledby="incoming-heading">
            <h2 id="incoming-heading" className="section-title mb-4 flex items-center gap-3 text-lg">
              <span className="tile-cases h-9 w-9"><IconCases className="h-4 w-4" /></span>
              {t("Cases offered to your station", "आपके थाने को भेजे गए मुक़दमे", "तुमच्या पोलीस ठाण्याला देऊ केलेली प्रकरणे")}
            </h2>
            <ul className="space-y-3">
              {incoming.map((x) => (
                <li key={x.transfer_id} className="panel border-l-4 border-l-signal-500 px-6 py-5">
                  <p className="text-[0.9375rem] text-ink-800">
                    {rich("{0} from {1}{2}", <span className="font-mono font-semibold">{x.reference}</span>, <strong>{x.from_station}</strong>, x.sealed && <span className="chip-caution ml-2">{tx("sealed")}</span>)}
                  </p>
                  <p className="mt-0.5 text-[0.8125rem] text-ink-500">
                    {x.requested_by}{x.requester_post ? `, ${x.requester_post}` : ""} · {when(x.requested_at, lang)} · {x.documents} {x.documents === 1 ? tx("document") : tx("documents")} · {stateLabel(x.case_state, language())}
                  </p>
                  <p className="mt-3 rounded-xl border border-paper-300 bg-paper-100 px-3.5 py-2.5 text-[0.8125rem] text-ink-700">{x.reason}</p>
                  <div className="mt-3 flex flex-wrap items-end gap-2">
                    <form method="post" action="/actions/govern">
                      <input type="hidden" name="intent" value="transfer-accept" />
                      <input type="hidden" name="transfer_id" value={x.transfer_id} />
                      <input type="hidden" name="next" value="/alerts" />
                      <button type="submit" className="btn-primary">{t("Accept the case", "मुक़दमा स्वीकार करें", "प्रकरण स्वीकारा")}</button>
                    </form>
                    <form method="post" action="/actions/govern" className="flex flex-1 flex-wrap items-end gap-2">
                      <input type="hidden" name="intent" value="transfer-decline" />
                      <input type="hidden" name="transfer_id" value={x.transfer_id} />
                      <input type="hidden" name="next" value="/alerts" />
                      <input name="remark" maxLength={500} placeholder={t("Why not (optional)", "कारण (वैकल्पिक)", "कारण (ऐच्छिक)")} className="field min-w-[12rem] flex-1" aria-label={tx("Why the case is declined")} />
                      <button type="submit" className="btn-quiet">{t("Decline", "अस्वीकार", "नाकारा")}</button>
                    </form>
                  </div>
                  <p className="mt-2 text-[0.8125rem] text-ink-500">{t("Accepting makes it your station's case. You can open it then, not before.", "स्वीकार करने पर ही मुक़दमा खुलेगा।", "स्वीकारल्यावर ते तुमच्या ठाण्याचे प्रकरण होते. तेव्हाच ते उघडता येईल, आधी नाही.")}</p>
                </li>
              ))}
            </ul>
          </section>
        )}
        {disposals.length > 0 && (
          <section aria-labelledby="disposals-heading">
            <h2 id="disposals-heading" className="section-title mb-4 flex items-center gap-3 text-lg">
              <span className="tile-alerts h-9 w-9"><IconAlert className="h-4 w-4" /></span>
              {t("Disposals waiting for a decision", "निर्णय की प्रतीक्षा में निपटान", "निर्णयाच्या प्रतीक्षेत विल्हेवाट")}
            </h2>
            <ul className="space-y-3">
              {disposals.map((d) => (
                <li key={d.proposal_id} className="panel border-l-4 border-l-danger-500 px-6 py-5">
                  <p className="text-[0.9375rem] text-ink-800">
                    <span className="font-mono font-semibold">{d.case_reference}</span> · <span lang="en">{d.title}</span> · v{d.version_no}
                  </p>
                  <p className="mt-0.5 text-[0.8125rem] text-ink-500">
                    {d.proposed_by} · {when(d.proposed_at, lang)} · {t("Order", "आदेश", "आदेश")} <span className="mono">{d.order_reference}</span>
                  </p>
                  <a href={`/documents/${d.document_id}?version=${d.version_id}`} className="btn-quiet mt-3 inline-flex rounded-full px-3.5 py-1.5 text-[0.8125rem]">
                    {d.may_decide ? t("Open and decide", "खोलें और निर्णय करें", "उघडा आणि निर्णय घ्या") : t("Open", "खोलें", "उघडा")}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
        {notices === null ? (
          <Empty title={tx("Alerts could not be loaded")}>{tx("The server did not answer. This does not mean there are none.")}</Empty>
        ) : notices.length === 0 ? (
          <Empty title={t("Nothing to look at", "कोई सूचना नहीं", "कोणतीही सूचना नाही")}>
            {t("When someone you supervise opens a protected identity or breaks a seal, it appears here at once.", "जब आपके अधीन कोई संरक्षित पहचान खोलेगा, सूचना यहाँ आएगी।", "तुमच्या अधीनस्थांपैकी कोणी संरक्षित ओळख उघडल्यास किंवा सील तोडल्यास, सूचना लगेच येथे दिसेल.")}
          </Empty>
        ) : (
          <ul className="space-y-3">
            {notices.map((n) => {
              const what = WHAT[n.kind];
              const tone = look(n.kind, what.serious);
              return (
                <li key={n.id} className={`panel flex gap-4 border-l-4 px-5 py-4 transition hover:shadow-lift ${tone.edge} ${n.seen ? "opacity-75" : ""}`}>
                  <span className={`${tone.tile} mt-0.5 h-11 w-11 rounded-2xl`}>
                    {tone.icon}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[0.9375rem] text-ink-800">
                      <strong>{n.actor}</strong>{n.post ? `, ${n.post},` : ""} {pick(what, only)}
                      {n.document_class ? ` (${docClassLabel({ doc_class: n.document_class }, lang)})` : ""}
                      {!n.seen && <span className="chip-caution ml-2">{t("new", "नया", "नवीन")}</span>}
                    </p>
                    <p className="mt-0.5 text-[0.8125rem] text-ink-500">
                      {when(n.at, lang)} · {n.station}{n.case_reference ? <> · <span className="font-mono">{n.case_reference}</span></> : null}
                      {n.until ? ` · ${t("open until", "समाप्ति", "मुदत")} ${when(n.until, lang)}` : ""}
                    </p>
                    {n.reason && <p className="mt-2.5 rounded-xl border border-paper-300 bg-paper-100 px-3.5 py-2.5 text-[0.8125rem] text-ink-700">{n.reason}</p>}
                    {!n.case_id && n.kind === "transfer_requested" && (
                      <p className="mt-2 text-[0.8125rem] text-ink-500">{t("Shown under Cases offered to your station, while it waits.", "ऊपर देखें।", "प्रतीक्षेत असेपर्यंत ते वरील ‘तुमच्या पोलीस ठाण्याला देऊ केलेली प्रकरणे’ यात दिसते.")}</p>
                    )}
                    {!n.case_id && n.kind !== "transfer_requested" && (
                      <p className="mt-2 text-[0.8125rem] text-ink-500">{t("Your post does not open this case, so its reference and the reason are not shown.", "आपका पद यह मुक़दमा नहीं खोलता।", "तुमचे पद हे प्रकरण उघडत नाही, म्हणून त्याचा संदर्भ व कारण दाखवले जात नाही.")}</p>
                    )}
                  </div>
                  {n.case_id && (
                    <a href={n.kind.startsWith("diary") ? `/cases/${n.case_id}/diary` : `/cases/${n.case_id}`} className="btn-quiet self-start rounded-full px-3.5 py-1.5 text-[0.8125rem]">
                      {t("Open", "खोलें", "उघडा")} <IconArrowRight className="h-3 w-3" />
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Shell>
  );
}
