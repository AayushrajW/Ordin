/**
 * The people recorded on a case (phase E2, ADR 0052). Server-rendered forms; the API
 * decides each of them again, and says which fields this reader may see.
 */
import { IconUser } from "./icons";
import type { CasePeople } from "../lib/api";
import { pick, type Language } from "../lib/i18n";

const field = "field mt-1 text-xs";
const caption = "block text-xs font-semibold text-ink-700";

export const PERSON_ROLE: Record<string, { en: string; hi: string; mr: string }> = {
  accused: { en: "Accused", hi: "आरोपी", mr: "आरोपी" },
  victim: { en: "Victim", hi: "पीड़ित", mr: "पीडित" },
  witness: { en: "Witness", hi: "गवाह", mr: "साक्षीदार" },
  complainant: { en: "Complainant", hi: "शिकायतकर्ता", mr: "तक्रारदार" },
  other: { en: "Other", hi: "अन्य", mr: "इतर" },
};

export function PeoplePanel({ caseId, people, lang }: { caseId: string; people: CasePeople; lang: Language }) {
  const t = (en: string, hi: string, mr: string) => pick({ en, hi, mr }, lang);
  const next = `/cases/${caseId}#people`;
  return (
    <section id="people" className="panel scroll-mt-6" aria-labelledby="people-heading">
      <div className="panel-head">
        <div className="flex min-w-0 items-center gap-3">
          <span className="tile-documents h-9 w-9 shadow-sm ring-1 ring-sky-200/60"><IconUser className="h-4 w-4" /></span>
          <h2 id="people-heading" className="panel-title">{t("People", "लोग", "व्यक्ती")}</h2>
        </div>
        <span className="num rounded-full bg-paper-100 px-2.5 py-0.5 font-display text-[0.95rem] font-semibold text-ink-800 ring-1 ring-inset ring-paper-300">{people.people.length}</span>
      </div>
      <div className="space-y-3 px-5 py-4">
        {people.names_withheld && (
          <p className="text-[0.8125rem] text-ink-600">
            {t("This case protects someone's identity, so names are not shown here. Read them in the document, with a written reason.",
               "यह मामला किसी की पहचान की रक्षा करता है, इसलिए नाम यहाँ नहीं दिखते। उन्हें दस्तावेज़ में, लिखित कारण देकर पढ़ें।",
               "हे प्रकरण कोणाची तरी ओळख जपते, त्यामुळे नावे येथे दिसत नाहीत. ती दस्तऐवजात, लेखी कारण देऊन वाचा.")}
          </p>
        )}
        {people.people.length === 0 && (
          <p className="text-xs text-ink-500">{t("Nobody is recorded on this case yet.", "इस मामले में अभी कोई दर्ज नहीं है।", "या प्रकरणात अद्याप कोणाचीही नोंद नाही.")}</p>
        )}
        {people.people.map((p) => (
          <div key={p.person_id} className="flex items-start justify-between gap-3 rounded-xl border border-paper-200 bg-paper-50/70 px-3 py-2.5">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink-900">{p.display_name ?? t("Name protected", "नाम संरक्षित", "नाव संरक्षित")}</p>
              <p className="text-[0.75rem] text-ink-500">
                {pick(PERSON_ROLE[p.role] ?? PERSON_ROLE.other, lang)}
                {p.aadhaar_last4 && <> · Aadhaar <span className="mono">XXXX XXXX {p.aadhaar_last4}</span></>}
                {p.ncrb_reference && <> · NCRB <span className="mono">{p.ncrb_reference}</span></>}
                {p.external_reference && <> · <span className="mono">{p.external_reference}</span></>}
              </p>
            </div>
            {people.may_write && (
              <details className="shrink-0 text-xs">
                <summary className="cursor-pointer text-ink-500 hover:text-danger-700">{t("Withdraw", "वापस लें", "मागे घ्या")}</summary>
                <form method="post" action="/actions/govern" className="mt-1">
                  <input type="hidden" name="intent" value="person-withdraw" />
                  <input type="hidden" name="case_id" value={caseId} />
                  <input type="hidden" name="person_id" value={p.person_id} />
                  <input type="hidden" name="next" value={next} />
                  <button type="submit" className="btn-quiet text-xs">{t("Recorded by mistake", "ग़लती से दर्ज", "चुकून नोंदवले")}</button>
                </form>
              </details>
            )}
          </div>
        ))}
        {people.may_write && (
          <details className="rounded-xl border border-dashed border-paper-300 px-3 py-2">
            <summary className="cursor-pointer text-xs font-semibold text-ink-800">{t("Record a person", "किसी व्यक्ति को दर्ज करें", "व्यक्तीची नोंद करा")}</summary>
            <form method="post" action="/actions/govern" className="mt-2 space-y-2" autoComplete="off">
              <input type="hidden" name="intent" value="person-add" />
              {/* Made when the form is drawn: submitting it twice records one person. */}
              <input type="hidden" name="person_id" value={crypto.randomUUID()} />
              <input type="hidden" name="case_id" value={caseId} />
              <input type="hidden" name="next" value={next} />
              <div className="grid grid-cols-[1fr_2fr] gap-2">
                <label className={caption}>
                  {t("As", "किस रूप में", "कोण म्हणून")}
                  <select name="role" required defaultValue="" className={field}>
                    <option value="" disabled>{t("Choose", "चुनें", "निवडा")}</option>
                    {Object.entries(PERSON_ROLE).map(([key, label]) => <option key={key} value={key}>{pick(label, lang)}</option>)}
                  </select>
                </label>
                <label className={caption}>
                  {t("Name", "नाम", "नाव")}
                  <input name="display_name" required minLength={2} maxLength={120} className={field} />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className={caption}>
                  {t("Aadhaar, last 4 digits only", "आधार, केवल अंतिम 4 अंक", "आधार, फक्त शेवटचे 4 अंक")}
                  <input name="aadhaar_last4" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} className={field} />
                </label>
                <label className={caption}>
                  {t("NCRB measurement reference", "एनसीआरबी माप संदर्भ", "एनसीआरबी मापन संदर्भ")}
                  <input name="ncrb_reference" maxLength={60} className={field} />
                </label>
              </div>
              <label className={caption}>
                {t("Reference in another system", "किसी अन्य प्रणाली में संदर्भ", "अन्य प्रणालीतील संदर्भ")}
                <input name="external_reference" maxLength={60} className={field} />
              </label>
              <button type="submit" className="btn-primary w-full text-xs">{t("Record", "दर्ज करें", "नोंद करा")}</button>
              <p className="text-[0.75rem] leading-snug text-ink-500">
                {t("Ordin never holds a fingerprint, a photograph or DNA. It keeps the reference to where they are held.",
                   "Ordin कभी अंगुलि-छाप, फ़ोटो या डीएनए नहीं रखता। यह केवल संदर्भ रखता है कि वे कहाँ हैं।",
                   "Ordin कधीही बोटांचे ठसे, छायाचित्र किंवा डीएनए ठेवत नाही. ते कोठे आहेत याचा फक्त संदर्भ ठेवते.")}
              </p>
            </form>
          </details>
        )}
      </div>
    </section>
  );
}
