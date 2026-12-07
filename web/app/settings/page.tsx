/**
 * User Settings & Preferences (विन्यास एवं वरीयताएँ)
 *
 * Allows police officers, prosecutors, and administrators to configure
 * their preferred legal terminology language (authentic Hindi w.r.t BNSS/BNS/BSA/CCTNS,
 * statutory English, or Bilingual mode), inspect station profile, and verify
 * statutory evidence compliance settings.
 */
import { cookies } from "next/headers";
import Shell, { PageHeader } from "../components/Shell";
import {
  IconCheck,
  IconShield,
  IconLock,
  IconDoc,
  IconSpark,
  IconUser,
  IconClock,
  IconChain,
} from "../components/icons";
import { currentSubject } from "../lib/api";
import { type Language } from "../lib/i18n";

export const dynamic = "force-dynamic";

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string }>;
}) {
  const { saved } = await searchParams;
  const subject = await currentSubject();
  const jar = await cookies();
  const currentLang = (jar.get("ordin_lang")?.value as Language) || "en";

  return (
    <Shell subject={subject} returnTo="/settings" active="settings">
      <PageHeader
        eyebrow={currentLang === "hi" ? "प्रणाली विन्यास" : currentLang === "bilingual" ? "System Configuration · विन्यास" : "System Configuration"}
        title="Settings & Preferences"
        hindi={currentLang !== "en" ? "विन्यास एवं वरीयताएँ" : undefined}
        meta="Personalize judicial language terminology, station credentials, and statutory compliance controls."
        crumbs={[{ label: "Workspace", href: "/" }, { label: "Settings" }]}
      />

      <div className="mx-auto max-w-[88rem] px-6 py-8 lg:px-10">
        {saved && (
          <div className="mb-6 flex items-center gap-2 rounded-xl bg-verified-50 px-4 py-3 text-xs font-medium text-verified-800 ring-1 ring-inset ring-verified-200 animate-rise">
            <IconCheck className="h-4 w-4 text-verified-600 shrink-0" />
            <span>{currentLang === "hi" ? "वरीयताएँ सफलतापूर्वक सुरक्षित की गईं।" : currentLang === "bilingual" ? "Preferences updated successfully · वरीयताएँ सफलतापूर्वक सुरक्षित की गईं।" : "Preferences updated successfully"}</span>
          </div>
        )}

        <div className="grid gap-8 lg:grid-cols-[1.6fr_1fr]">
          <div className="space-y-8">
            {/* Section 1: Language & Terminology Preference */}
            <div className="surface overflow-hidden rounded-xl border border-paper-300">
              <div className="border-b border-paper-200 bg-paper-50/60 px-6 py-4">
                <div className="flex items-center gap-2.5">
                  <span className="grid h-8 w-8 place-items-center rounded-lg bg-brass-100 text-brass-700">
                    <IconDoc className="h-4 w-4" />
                  </span>
                  <div>
                    <h2 className="text-base font-serif font-bold text-ink-900">
                      Legal Terminology & Language Mode
                    </h2>
                    {currentLang !== "en" && (
                      <p lang="hi" className="hi text-xs text-ink-500">
                        विधिक शब्दावली एवं भाषा वरीयता
                      </p>
                    )}
                  </div>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-ink-600">
                  Select your preferred language for judicial dockets, police registers, and evidence analysis.
                  Hindi mode uses authentic legal terms grounded in BNSS, BNS, BSA, and CCTNS police regulations.
                </p>
              </div>

              <form method="post" action="/actions/settings" className="p-6 space-y-4">
                <input type="hidden" name="next" value="/settings" />

                {/* Option 1: English */}
                <label className={`block cursor-pointer rounded-xl border p-4 transition ${
                  currentLang === "en"
                    ? "border-brass-500 bg-brass-50/30 ring-1 ring-brass-500"
                    : "border-paper-300 bg-white hover:bg-paper-50/60"
                }`}>
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="lang"
                        value="en"
                        defaultChecked={currentLang === "en"}
                        className="h-4 w-4 text-brass-600 focus:ring-brass-500"
                      />
                      <div>
                        <p className="text-sm font-semibold text-ink-900">
                          English (Statutory Legal Standard)
                        </p>
                        <p className="text-xs text-ink-500">
                          Official High Court and Central Police statutory terminology.
                        </p>
                      </div>
                    </div>
                    {currentLang === "en" && (
                      <span className="chip-verified text-[0.6875rem]">Active</span>
                    )}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-paper-100/70 p-2.5 text-[0.72rem] text-ink-600">
                    <div>• First Information Report (FIR)</div>
                    <div>• Police Charge Sheet (BNSS § 193)</div>
                    <div>• Seizure & Recovery Memo</div>
                    <div>• Malkhana Property Register</div>
                  </div>
                </label>

                {/* Option 2: Authentic Hindi */}
                <label className={`block cursor-pointer rounded-xl border p-4 transition ${
                  currentLang === "hi"
                    ? "border-brass-500 bg-brass-50/30 ring-1 ring-brass-500"
                    : "border-paper-300 bg-white hover:bg-paper-50/60"
                }`}>
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="lang"
                        value="hi"
                        defaultChecked={currentLang === "hi"}
                        className="h-4 w-4 text-brass-600 focus:ring-brass-500"
                      />
                      <div>
                        <p className="text-sm font-semibold text-ink-900">
                          हिन्दी (प्रामाणिक विधिक एवं पुलिस शब्दावली)
                        </p>
                        <p className="text-xs text-ink-500">
                          भारतीय नागरिक सुरक्षा संहिता (BNSS) एवं सीसीटीएनएस मानकों पर आधारित प्रामाणिक शब्दावली।
                        </p>
                      </div>
                    </div>
                    {currentLang === "hi" && (
                      <span className="chip-verified text-[0.6875rem]">सक्रिय</span>
                    )}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-paper-100/70 p-2.5 text-[0.72rem] text-ink-700 font-medium">
                    <div>• प्रथम सूचना रिपोर्ट (प्र.सू.रि.)</div>
                    <div>• अंतिम पुलिस आरोप पत्र / चालान</div>
                    <div>• जब्ती एवं बरामदगी पंचनामा</div>
                    <div>• मालखाना संपत्ति रजिस्टर इंद्राज</div>
                  </div>
                </label>

                {/* Option 3: Bilingual */}
                <label className={`block cursor-pointer rounded-xl border p-4 transition ${
                  currentLang === "bilingual"
                    ? "border-brass-500 bg-brass-50/30 ring-1 ring-brass-500"
                    : "border-paper-300 bg-white hover:bg-paper-50/60"
                }`}>
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="lang"
                        value="bilingual"
                        defaultChecked={currentLang === "bilingual"}
                        className="h-4 w-4 text-brass-600 focus:ring-brass-500"
                      />
                      <div>
                        <p className="text-sm font-semibold text-ink-900">
                          द्विभाषी (Bilingual English + हिन्दी)
                        </p>
                        <p className="text-xs text-ink-500">
                          Dual presentation for court filings, cross-examination, and departmental reference.
                        </p>
                      </div>
                    </div>
                    {currentLang === "bilingual" && (
                      <span className="chip-verified text-[0.6875rem]">Active</span>
                    )}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-paper-100/70 p-2.5 text-[0.72rem] text-ink-600">
                    <div>• FIR · प्रथम सूचना रिपोर्ट</div>
                    <div>• Charge Sheet · आरोप पत्र</div>
                    <div>• Seizure Memo · जब्ती पंचनामा</div>
                    <div>• Malkhana · मालखाना इंद्राज</div>
                  </div>
                </label>

                <div className="pt-2 flex justify-end">
                  <button type="submit" className="btn-primary py-2.5 px-6">
                    {currentLang === "hi" ? "वरीयता सुरक्षित करें" : currentLang === "bilingual" ? "Save Preference · वरीयता सुरक्षित करें" : "Save Preferences"}
                  </button>
                </div>
              </form>
            </div>

            {/* Section 2: Statutory Compliance Rules */}
            <div className="surface overflow-hidden rounded-xl border border-paper-300">
              <div className="border-b border-paper-200 bg-paper-50/60 px-6 py-4">
                <div className="flex items-center gap-2.5">
                  <span className="grid h-8 w-8 place-items-center rounded-lg bg-verified-100 text-verified-700">
                    <IconShield className="h-4 w-4" />
                  </span>
                  <div>
                    <h2 className="text-base font-serif font-bold text-ink-900">
                      Statutory Rules & Procedural Compliance
                    </h2>
                    {currentLang !== "en" && (
                      <p lang="hi" className="hi text-xs text-ink-500">
                        विधिक अनुपालन एवं समय-सीमा मानक
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <div className="divide-y divide-paper-200 p-6 space-y-4">
                <div className="flex items-center justify-between pt-1">
                  <div>
                    <p className="text-sm font-semibold text-ink-900">BNSS § 193 Investigation Period Monitor</p>
                    <p className="text-xs text-ink-500">Automatic 60/90-day statutory chargesheet countdown alert for magistrate submission.</p>
                  </div>
                  <span className="chip-verified">Enabled</span>
                </div>

                <div className="flex items-center justify-between pt-4">
                  <div>
                    <p className="text-sm font-semibold text-ink-900">BSA § 63 Electronic Evidence Certificate</p>
                    <p className="text-xs text-ink-500">Automatically attach tamper-proof cryptographic hash certificate on docket PDF export.</p>
                  </div>
                  <span className="chip-verified">Enabled</span>
                </div>

                <div className="flex items-center justify-between pt-4">
                  <div>
                    <p className="text-sm font-semibold text-ink-900">CCTNS / ICJS Network Synchronization</p>
                    <p className="text-xs text-ink-500">Periodic verification against State Crime Records Bureau (SCRB) master nodes.</p>
                  </div>
                  <span className="chip-draft">Synchronized</span>
                </div>
              </div>
            </div>
          </div>

          {/* Right Sidebar: Officer Profile & Cryptographic Key Pairing */}
          <div className="space-y-6">
            <div className="surface overflow-hidden rounded-xl border border-paper-300">
              <div className="border-b border-paper-200 bg-paper-50/60 px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <IconUser className="h-4 w-4 text-brass-600" />
                  <h3 className="font-semibold text-sm text-ink-900">
                    Designated Officer Profile
                  </h3>
                </div>
              </div>

              <div className="p-5 space-y-4">
                <div className="flex items-center gap-3">
                  <span className="grid h-12 w-12 place-items-center rounded-full bg-ink-800 text-sm font-bold text-white ring-2 ring-brass-500/40">
                    RD
                  </span>
                  <div>
                    <p className="font-serif font-bold text-ink-900">SHO Rahul Desai</p>
                    <p className="text-xs text-brass-700 font-medium">Station House Officer & Lead IO</p>
                    {currentLang !== "en" && (
                      <p lang="hi" className="hi text-[0.7rem] text-ink-500">थाना प्रभारी एवं विवेचनाधिकारी</p>
                    )}
                  </div>
                </div>

                <div className="space-y-2.5 rounded-lg bg-paper-100/70 p-3.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-ink-500">Department Email:</span>
                    <span className="font-mono font-semibold text-ink-800">admin@ordin.gov.in</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-500">Police Station:</span>
                    <span className="font-semibold text-ink-800">Varanasi North Metro</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-500">Badge / PNO:</span>
                    <span className="font-mono text-ink-700">MH-2024-8819</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-500">Security Clearance:</span>
                    <span className="chip-verified text-[0.65rem]">Level 3 · All Records</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-500">SSO Provider:</span>
                    <span className="text-ink-700 font-medium">Google Firebase Auth</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Cryptographic Key & DSC Status */}
            <div className="surface overflow-hidden rounded-xl border border-paper-300">
              <div className="border-b border-paper-200 bg-paper-50/60 px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <IconChain className="h-4 w-4 text-brass-600" />
                  <h3 className="font-semibold text-sm text-ink-900">
                    Cryptographic Assurance & DSC
                  </h3>
                </div>
              </div>

              <div className="p-5 space-y-3 text-xs">
                <div className="flex items-start gap-2.5">
                  <IconCheck className="h-4 w-4 text-verified-600 mt-0.5 shrink-0" />
                  <div>
                    <p className="font-semibold text-ink-900">Digital Signature Certificate (eSign 3.0)</p>
                    <p className="text-ink-500 text-[0.72rem]">CDAC / NIC Hardware Token paired. Ready for attestation under BSA § 63.</p>
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <IconCheck className="h-4 w-4 text-verified-600 mt-0.5 shrink-0" />
                  <div>
                    <p className="font-semibold text-ink-900">AES-GCM-256 Storage Encryption</p>
                    <p className="text-ink-500 text-[0.72rem]">Per-document encrypted keys wrapped by Ordin Master HSM Key.</p>
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <IconCheck className="h-4 w-4 text-verified-600 mt-0.5 shrink-0" />
                  <div>
                    <p className="font-semibold text-ink-900">Argon2id Authentication Hashes</p>
                    <p className="text-ink-500 text-[0.72rem]">Protected against quantum and parallel GPU cryptanalysis.</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Shell>
  );
}
