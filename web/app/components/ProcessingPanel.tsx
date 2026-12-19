"use client";

/**
 * What the worker is doing with a document, while it is doing it.
 *
 * Everything shown comes from GET /versions/{id}/progress, first as the server rendered
 * it and then every two seconds, so a refresh loses nothing. Asking stops while the tab is
 * hidden, and for good once the work has ended - the page then reloads its data and shows
 * the results. A time is shown only when the API gives one.
 */
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import type { VersionProgress } from "../lib/api";
import { isRegionalOnly, pick, regional, regionalText, type Language, type Text } from "../lib/i18n";
import { call } from "../lib/uploadTransport";
import { IconClock } from "./icons";

const EVERY_MS = 2000;

const STAGES: { key: VersionProgress["stage"]; text: Text }[] = [
  { key: "queued", text: { en: "Waiting its turn", hi: "अपनी बारी की प्रतीक्षा में", mr: "आपल्या पाळीच्या प्रतीक्षेत" } },
  { key: "working_copy", text: { en: "Making a safe copy to read", hi: "पढ़ने हेतु सुरक्षित प्रति बनाई जा रही है", mr: "वाचनासाठी सुरक्षित प्रत तयार होत आहे" } },
  { key: "ocr", text: { en: "Reading the pages", hi: "पृष्ठ पढ़े जा रहे हैं", mr: "पाने वाचली जात आहेत" } },
  { key: "extract", text: { en: "Finding the details to check", hi: "जाँच योग्य विवरण खोजे जा रहे हैं", mr: "तपासण्याचे तपशील शोधले जात आहेत" } },
  { key: "sign", text: { en: "Signing the record", hi: "अभिलेख पर हस्ताक्षर हो रहे हैं", mr: "अभिलेखावर स्वाक्षरी होत आहे" } },
  { key: "anchor", text: { en: "Anchoring the digest", hi: "डाइजेस्ट एंकर हो रहा है", mr: "डायजेस्ट अँकर होत आहे" } },
];

const ended = (p: VersionProgress) => p.status === "done" || p.status === "failed";

export default function ProcessingPanel({ versionId, initial, lang = "en" }: {
  versionId: string; initial: VersionProgress; lang?: Language;
}) {
  const router = useRouter();
  const [now, setNow] = useState(initial);
  const [silent, setSilent] = useState(false);
  const first = useRef(initial);
  const r = regional(lang);
  const t = (en: string, hi: string, mr: string) => (r && isRegionalOnly(lang) ? regionalText({ en, hi, mr }, r) : en);

  useEffect(() => {
    let timer: number | undefined;
    let reading = first.current.reading.state;
    let over = ended(first.current);
    let asking = false;

    const ask = async () => {
      window.clearTimeout(timer);
      if (over || asking || document.hidden) return;
      asking = true;
      // A server that never answers is said to be silent, not waited on for ever.
      const reply = await call(`/progress/${versionId}`, { signal: AbortSignal.timeout(15_000) });
      asking = false;
      if (over) return;
      if (reply.status === 200) {
        const next = reply.body as VersionProgress;
        setNow(next);
        setSilent(false);
        over = ended(next);
        // Finished, or there are now pages to look at: show them.
        if (over || (reading === "pending" && next.reading.state !== "pending")) router.refresh();
        reading = next.reading.state;
      } else if ([401, 403, 404].includes(reply.status)) {
        // Signed out, or no longer theirs: the page itself says which.
        over = true;
        router.refresh();
      } else {
        setSilent(true);
      }
      if (!over) timer = window.setTimeout(ask, EVERY_MS);
    };

    timer = window.setTimeout(ask, EVERY_MS);
    document.addEventListener("visibilitychange", ask);
    return () => {
      over = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", ask);
    };
  }, [versionId, router]);

  // Over: the refreshed page shows the results, or why it stopped, in this panel's place.
  if (ended(now)) return null;

  const at = STAGES.findIndex((s) => s.key === now.stage);
  const minutes = now.seconds_left === null ? null : Math.ceil(now.seconds_left / 60);
  return (
    <section className="panel border-l-4 border-l-accent-400" aria-labelledby="processing-heading">
      <div className="panel-head">
        <div className="flex items-center gap-3">
          <span aria-hidden className="tile-upload h-9 w-9"><IconClock className="h-4 w-4" /></span>
          <h2 id="processing-heading" className="panel-title">
            {pick({ en: "This document is being processed", hi: "इस दस्तावेज़ पर काम जारी है", mr: "या दस्तऐवजावर काम सुरू आहे" }, lang)}
          </h2>
        </div>
      </div>
      <div className="space-y-3 px-5 py-4">
        <p className="text-[0.9rem] font-semibold text-ink-900" aria-live="polite">
          {now.status === "interrupted"
            ? t("The work stopped part-way. It starts again by itself.", "काम बीच में रुक गया। वह स्वयं फिर आरंभ होगा।", "काम मध्येच थांबले. ते आपोआप पुन्हा सुरू होईल.")
            : pick(STAGES[Math.max(0, at)].text, lang)}
        </p>
        {now.pages_total !== null && now.pages_done !== null && (
          <>
            <div
              role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={now.percent ?? undefined}
              aria-label={t("Pages read", "पढ़े गए पृष्ठ", "वाचलेली पाने")}
              className="h-2 w-full overflow-hidden rounded-full bg-paper-300"
            >
              <div className="h-full rounded-full bg-accent-600 transition-all duration-300 ease-out" style={{ width: `${now.percent ?? 0}%` }} />
            </div>
            <p className="num flex flex-wrap justify-between gap-2 text-[0.8125rem] text-ink-600">
              <span>
                {t(
                  `${now.pages_done} of ${now.pages_total} pages read`,
                  `${now.pages_total} में से ${now.pages_done} पृष्ठ पढ़े गए`,
                  `${now.pages_total} पैकी ${now.pages_done} पाने वाचली`,
                )}
                {now.percent !== null && ` · ${now.percent}%`}
              </span>
              {minutes !== null && (
                <span>
                  {minutes <= 1
                    ? t("about a minute left, at this document's pace", "इस दस्तावेज़ की गति से लगभग एक मिनट शेष", "या दस्तऐवजाच्या गतीने सुमारे एक मिनिट बाकी")
                    : t(
                        `about ${minutes} minutes left, at this document's pace`,
                        `इस दस्तावेज़ की गति से लगभग ${minutes} मिनट शेष`,
                        `या दस्तऐवजाच्या गतीने सुमारे ${minutes} मिनिटे बाकी`,
                      )}
                </span>
              )}
            </p>
          </>
        )}
        <p className="text-[0.8125rem] leading-relaxed text-ink-500">
          {now.reading.state === "not_read"
            ? t(
                "This file is kept and not read, so only its digest is left to anchor.",
                "यह फ़ाइल रखी जाती है, पढ़ी नहीं जाती; केवल इसका डाइजेस्ट एंकर होना शेष है।",
                "ही फाइल जतन केली जाते, वाचली जात नाही; फक्त तिचा डायजेस्ट अँकर होणे बाकी आहे.",
              )
            : t(
                "Large files take time: every page is read one by one. You can leave this page; the work goes on, and the results appear here when it is done.",
                "बड़ी फ़ाइलों में समय लगता है: हर पृष्ठ एक-एक कर पढ़ा जाता है। आप यह पृष्ठ छोड़ सकते हैं; काम चलता रहेगा और पूरा होने पर परिणाम यहीं दिखेंगे।",
                "मोठ्या फाइलना वेळ लागतो: प्रत्येक पान एकेक करून वाचले जाते. तुम्ही हे पान सोडू शकता; काम सुरू राहील आणि पूर्ण झाल्यावर निकाल येथेच दिसतील.",
              )}
        </p>
        {silent && (
          <p role="status" className="text-[0.8125rem] font-medium text-caution-700">
            {t("The server is not answering just now. Still asking.", "सर्वर अभी उत्तर नहीं दे रहा। पूछना जारी है।", "सर्व्हर सध्या उत्तर देत नाही. विचारणे सुरू आहे.")}
          </p>
        )}
        <noscript>
          <p className="text-[0.8125rem] text-ink-600">
            {t("Reload this page to see how far it has got.", "प्रगति देखने हेतु पृष्ठ फिर खोलें।", "प्रगती पाहण्यासाठी हे पान पुन्हा उघडा.")}
          </p>
        </noscript>
      </div>
    </section>
  );
}
