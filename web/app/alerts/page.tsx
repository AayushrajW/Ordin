/**
 * What this post has been told: identities opened and seals broken by the people it
 * supervises, and diary entries waiting or answered.
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import Shell, { PageHeader } from "../components/Shell";
import { IconAlert, IconArrowRight, IconLock, IconPen } from "../components/icons";
import { Empty, when } from "../components/ui";
import { currentSubject, get, type AlertNotice } from "../lib/api";
import { docClassLabel } from "../lib/docClass";
import type { Language } from "../lib/i18n";

export const dynamic = "force-dynamic";

const WHAT: Record<AlertNotice["kind"], { en: string; hi: string; serious: boolean }> = {
  identity_unmasked: { en: "opened a protected identity", hi: "ने संरक्षित पहचान खोली", serious: true },
  seal_broken: { en: "broke the seal on a case", hi: "ने मुहरबंद मुक़दमा खोला", serious: true },
  diary_submitted: { en: "submitted a diary entry for lock", hi: "ने डायरी प्रविष्टि प्रस्तुत की", serious: false },
  diary_returned: { en: "returned your diary entry", hi: "ने आपकी प्रविष्टि लौटाई", serious: false },
  diary_locked: { en: "locked your diary entry", hi: "ने आपकी प्रविष्टि लॉक की", serious: false },
};

export default async function AlertsPage() {
  const subject = await currentSubject();
  if (!subject) redirect("/login");
  const lang = ((await cookies()).get("ordin_lang")?.value as Language) || "en";
  const t = (en: string, hi: string) => (lang === "hi" ? hi : en);
  const notices = await get<AlertNotice[]>("/notices");
  const unseen = (notices ?? []).filter((n) => !n.seen).length;

  return (
    <Shell subject={subject} returnTo="/alerts" active="alerts" voice={{ briefing: `Alerts. ${unseen} not yet seen.` }}>
      <PageHeader
        crumbs={[{ label: t("Alerts", "सूचनाएँ") }]}
        title={t("Alerts", "सूचनाएँ")}
        meta={t("Sent to your post. Whoever holds it reads them.", "आपके पद को भेजी गई सूचनाएँ।")}
        actions={unseen > 0 ? (
          <form method="post" action="/actions/govern">
            <input type="hidden" name="intent" value="seen" />
            <input type="hidden" name="next" value="/alerts" />
            <button type="submit" className="btn-quiet text-xs">{t("Mark all as seen", "सभी देखी गईं")}</button>
          </form>
        ) : undefined}
      />
      <div className="mx-auto max-w-4xl px-6 py-8 lg:px-10">
        {notices === null ? (
          <Empty title="Alerts could not be loaded">The server did not answer. This does not mean there are none.</Empty>
        ) : notices.length === 0 ? (
          <Empty title={t("Nothing to look at", "कोई सूचना नहीं")}>
            {t("When someone you supervise opens a protected identity or breaks a seal, it appears here at once.", "जब आपके अधीन कोई संरक्षित पहचान खोलेगा, सूचना यहाँ आएगी।")}
          </Empty>
        ) : (
          <ul className="space-y-3">
            {notices.map((n) => {
              const what = WHAT[n.kind];
              return (
                <li key={n.id} className={`panel flex gap-4 px-5 py-4 ${n.seen ? "opacity-70" : ""}`}>
                  <span className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full ${what.serious ? "bg-danger-50 text-danger-700" : "bg-paper-200 text-ink-600"}`}>
                    {n.kind === "identity_unmasked" ? <IconLock className="h-4 w-4" /> : what.serious ? <IconAlert className="h-4 w-4" /> : <IconPen className="h-4 w-4" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-ink-800">
                      <strong>{n.actor}</strong>{n.post ? `, ${n.post},` : ""} {what[lang === "hi" ? "hi" : "en"]}
                      {n.document_class ? ` (${docClassLabel({ doc_class: n.document_class }, lang)})` : ""}
                      {!n.seen && <span className="chip-caution ml-2">{t("new", "नया")}</span>}
                    </p>
                    <p className="mt-0.5 text-[0.6875rem] text-ink-500">
                      {when(n.at)} · {n.station}{n.case_reference ? <> · <span className="font-mono">{n.case_reference}</span></> : null}
                      {n.until ? ` · ${t("open until", "समाप्ति")} ${when(n.until)}` : ""}
                    </p>
                    {n.reason && <p className="mt-2 rounded-lg bg-paper-100 px-3 py-2 text-xs text-ink-700">{n.reason}</p>}
                    {!n.case_id && (
                      <p className="mt-2 text-xs text-ink-500">{t("Your post does not open this case, so its reference and the reason are not shown.", "आपका पद यह मुक़दमा नहीं खोलता।")}</p>
                    )}
                  </div>
                  {n.case_id && (
                    <a href={what.serious ? `/cases/${n.case_id}` : `/cases/${n.case_id}/diary`} className="btn-quiet self-start px-3 py-1 text-xs">
                      {t("Open", "खोलें")} <IconArrowRight className="h-3 w-3" />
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
