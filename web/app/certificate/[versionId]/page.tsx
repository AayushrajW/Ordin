/**
 * A draft of Part A of the evidence certificate for one version (E5, api/originals.py).
 *
 * The form's words are the Gazette's. Ordin fills in the hash value and the tick beside its
 * algorithm and nothing else: every statement about the device, its control and its working
 * is the signer's to make. Unsigned, and no claim that a court will accept it.
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import PrintPage from "../../components/PrintPage";
import Shell, { PageHeader } from "../../components/Shell";
import { IconAlert } from "../../components/icons";
import { Empty } from "../../components/ui";
import { currentSubject, getOrConflict, type CertificateDraft } from "../../lib/api";
import { parseLanguage, pick } from "../../lib/i18n";
import { sizeLabel } from "../../lib/size";
import { loadLanguage } from "../../lib/tr";

export const dynamic = "force-dynamic";

export default async function CertificatePage({ params }: { params: Promise<{ versionId: string }> }) {
  await loadLanguage();
  const lang = parseLanguage((await cookies()).get("ordin_lang")?.value);
  const { versionId } = await params;
  const subject = await currentSubject();
  if (!subject) redirect(`/login?next=/certificate/${versionId}`);
  const t = (en: string, hi: string, mr: string) => pick({ en, hi, mr }, lang);
  const answer = /^[0-9a-f-]{36}$/i.test(versionId) ? await getOrConflict<CertificateDraft>(`/versions/${versionId}/certificate`, "cannot_certify") : null;
  const draft = answer?.body ?? null;
  const refused = Boolean(answer?.conflict);

  return (
    <Shell subject={subject} returnTo={`/certificate/${versionId}`} active="cases">
      <div className="print:hidden">
        <PageHeader
          crumbs={[{ label: t("Case files", "मामले", "प्रकरणे"), href: "/" }, { label: t("Certificate draft", "प्रमाणपत्र प्रारूप", "प्रमाणपत्र मसुदा") }]}
          eyebrow={t("Draft · not signed", "प्रारूप · हस्ताक्षरित नहीं", "मसुदा · स्वाक्षरी नाही")}
          title={t("Electronic-record certificate, Part A", "इलेक्ट्रॉनिक अभिलेख प्रमाणपत्र, भाग A", "इलेक्ट्रॉनिक अभिलेख प्रमाणपत्र, भाग A")}
          meta={draft ? <span lang="en">{draft.act_title}</span> : undefined}
          actions={draft ? <PrintPage label={t("Print the draft", "प्रारूप प्रिंट करें", "मसुदा प्रिंट करा")} /> : undefined}
        />
      </div>
      <div className="mx-auto max-w-[60rem] space-y-6 px-6 py-6 lg:px-10">
        {!draft && (
          <Empty title={t("No draft can be made for this version", "इस संस्करण का प्रारूप नहीं बन सकता", "या आवृत्तीचा मसुदा करता येत नाही")}>
            {refused
              ? t(
                "A draft is made only from the file exactly as it arrived, and only while it matches its anchored digest now. This version's original is not held, is not yet anchored, or does not verify.",
                "प्रारूप केवल ज्यों की त्यों आई फ़ाइल से बनता है, और तभी जब वह अभी अपने एंकर किए डाइजेस्ट से मेल खाती हो। इस संस्करण की मूल फ़ाइल नहीं रखी गई, अभी एंकर नहीं हुई, या मेल नहीं खाती।",
                "मसुदा फक्त जशी आली तशी फाइल वापरून होतो, आणि ती आत्ता तिच्या अँकर केलेल्या डायजेस्टशी जुळत असेल तरच. या आवृत्तीची मूळ फाइल ठेवलेली नाही, अजून अँकर झालेली नाही, किंवा जुळत नाही.",
              )
              : t("It is not available to you.", "यह आपके लिए उपलब्ध नहीं है।", "हे तुमच्यासाठी उपलब्ध नाही.")}
          </Empty>
        )}
        {draft && (
          <>
            <div role="note" className="flex items-start gap-3 rounded-2xl border border-caution-200 bg-caution-50 px-4 py-3 text-[0.875rem] leading-relaxed text-caution-900 print:hidden">
              <IconAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                {t(
                  "Ordin has filled in only the hash value and its algorithm, from the file exactly as it arrived, checked again just now. Everything else is a statement only the person signing can make: fill it in by hand, and sign it. This is a draft, not a certificate, and Ordin makes no claim that a court will accept it. Making it was recorded.",
                  "Ordin ने केवल हैश मान और उसका एल्गोरिद्म भरा है, ज्यों की त्यों आई फ़ाइल से, जिसे अभी फिर जाँचा गया। बाकी सब वह कथन है जो केवल हस्ताक्षर करने वाला व्यक्ति कर सकता है: उसे हाथ से भरें और हस्ताक्षर करें। यह प्रारूप है, प्रमाणपत्र नहीं, और Ordin यह दावा नहीं करता कि न्यायालय इसे स्वीकार करेगा। इसका बनना दर्ज किया गया।",
                  "Ordin ने फक्त हॅश मूल्य आणि त्याचा अल्गोरिदम भरला आहे, जशी आली तशी फाइल वापरून, जी आत्ताच पुन्हा तपासली. बाकी सर्व विधाने फक्त स्वाक्षरी करणारी व्यक्तीच करू शकते: ती हाताने भरा आणि स्वाक्षरी करा. हा मसुदा आहे, प्रमाणपत्र नाही, आणि न्यायालय तो स्वीकारेल असा दावा Ordin करत नाही. तो तयार केल्याची नोंद झाली.",
                )}{" "}
                <a href={draft.source_url} rel="noreferrer noopener" target="_blank" className="font-semibold underline underline-offset-2">
                  {t("The form as published", "प्रकाशित रूप में प्रपत्र", "प्रकाशित स्वरूपातील नमुना")}
                </a>
              </p>
            </div>
            <article lang="en" className="surface px-6 py-7 sm:px-9 print:border-0 print:shadow-none">
              <p className="mb-4 text-center text-[0.75rem] font-semibold uppercase tracking-[0.14em] text-ink-500">
                {t("Draft · not signed · Part A", "प्रारूप · हस्ताक्षरित नहीं · भाग A", "मसुदा · स्वाक्षरी नाही · भाग A")}
              </p>
              <div className="space-y-1.5 font-serif text-[0.95rem] leading-relaxed text-ink-900">
                {draft.lines.map((line, i) => (
                  <p key={i} className={line.startsWith("(") ? "text-center italic text-ink-600" : ""}>
                    {line.includes(draft.hash_report[0]?.original_sha256 ?? "~")
                      ? <span className="break-all">{line}</span>
                      : line}
                  </p>
                ))}
              </div>
            </article>
            <section className="surface px-6 py-6 sm:px-9 print:break-before-page">
              <h2 className="section-title">{t("Hash report", "हैश रिपोर्ट", "हॅश अहवाल")}</h2>
              <p className="mt-1 text-[0.8125rem] text-ink-500">
                {t("To be enclosed with the certificate.", "प्रमाणपत्र के साथ संलग्न करने के लिए।", "प्रमाणपत्रासोबत जोडण्यासाठी.")}
              </p>
              <table className="mt-4 w-full text-left text-[0.8125rem]">
                <thead className="text-ink-500">
                  <tr><th className="py-2 pr-4">{t("Case", "मामला", "प्रकरण")}</th><th className="pr-4">{t("Record", "अभिलेख", "अभिलेख")}</th><th className="pr-4">{t("Size", "आकार", "आकार")}</th><th>{draft.algorithm} · {t("the file as received", "प्राप्त रूप में फ़ाइल", "प्राप्त स्वरूपातील फाइल")}</th></tr>
                </thead>
                <tbody>
                  {draft.hash_report.map((r) => (
                    <tr key={r.original_sha256} className="border-t border-ink-100 align-top">
                      <td className="py-2 pr-4 font-mono">{r.case_reference}</td>
                      <td className="pr-4">{r.document_class} · v{r.version_no}<br /><span className="text-ink-500">{t("received", "प्राप्त", "प्राप्त")} {new Date(r.received_at).toISOString().slice(0, 16).replace("T", " ")} UTC</span></td>
                      <td className="num pr-4">{sizeLabel(r.size_bytes)}</td>
                      <td className="break-all font-mono">{r.original_sha256}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </>
        )}
      </div>
    </Shell>
  );
}
