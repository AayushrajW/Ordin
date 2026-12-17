/**
 * User Settings & Preferences (विन्यास एवं वरीयताएँ)
 *
 * Lets officers, prosecutors and administrators choose their terminology language
 * (Hindi, English or bilingual), see the identity they are signed in as, and read
 * what the cryptographic components of this build actually are.
 *
 * **That last panel used to be a list of claims rather than a list of components.**
 * It reported a paired CDAC/NIC hardware token, an "Ordin Master HSM Key", quantum
 * resistance and periodic synchronisation with SCRB master nodes. Each provider here
 * declares its own maturity, and the panel now reports what they declare.
 */
import { cookies } from "next/headers";
import Shell, { PageHeader } from "../components/Shell";
import {
  IconCheck,
  IconLock,
  IconSpark,
  IconUser,
  IconClock,
  IconChain,
  IconSettings,
  IconKey,
  IconLanguage,
} from "../components/icons";
import { AddPasskey, BackupCodes, PasskeyAction } from "../components/PasskeyButtons";
import { ChangePasswordForm, RECOVERY_ERRORS } from "../components/RecoveryForms";
import { AreaTitle, relative } from "../components/ui";
import { currentSubject, get } from "../lib/api";

type MyPasskeys = {
  required: boolean;
  recovery_codes_left?: number;
  passkeys: { id: string; name: string; created_at: string; last_used_at: string | null }[];
};
import { type Language } from "../lib/i18n";

export const dynamic = "force-dynamic";

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; passkey?: string; updated?: string; error?: string }>;
}) {
  const { saved, passkey, updated, error } = await searchParams;
  const subject = await currentSubject();
  const mine = subject ? await get<MyPasskeys>("/auth/passkeys") : null;
  const signing = await get<{ algorithm: string; maturity: string; key_id: string | null; second_digest?: boolean }>("/signing/public-key");
  const secondDigest = Boolean(signing?.second_digest);
  const jar = await cookies();
  const currentLang = (jar.get("ordin_lang")?.value as Language) || "en";

  return (
    <Shell subject={subject} returnTo="/settings" active="settings">
      <PageHeader
        eyebrow={currentLang === "hi" ? "प्रणाली विन्यास" : currentLang === "bilingual" ? "System Configuration · विन्यास" : "System Configuration"}
        title={<AreaTitle tile="tile-assurance" icon={<IconSettings className="h-6 w-6" />}>Settings &amp; <span className="em">Preferences</span></AreaTitle>}
        hindi={currentLang !== "en" ? "विन्यास एवं वरीयताएँ" : undefined}
        meta="Choose your terminology language, see the identity you are signed in as, and read what this build's cryptographic components actually are."
        crumbs={[{ label: "Workspace", href: "/" }, { label: "Settings" }]}
      />

      <div className="mx-auto max-w-[88rem] px-6 py-6 lg:px-10">
        {saved && (
          <div className="mb-6 flex items-center gap-2 rounded-xl bg-verified-50 px-5 py-3 text-[0.875rem] font-medium text-verified-800 ring-1 ring-inset ring-verified-200 animate-rise">
            <IconCheck className="h-4 w-4 text-verified-600 shrink-0" />
            <span>{currentLang === "hi" ? "वरीयताएँ सफलतापूर्वक सुरक्षित की गईं।" : currentLang === "bilingual" ? "Preferences updated successfully · वरीयताएँ सफलतापूर्वक सुरक्षित की गईं।" : "Preferences updated successfully"}</span>
          </div>
        )}

        <div className="grid gap-8 lg:grid-cols-[1.6fr_1fr]">
          <div className="space-y-8">
            {subject && (
              <section className="panel" aria-labelledby="password-heading">
                <div className="panel-head">
                  <div className="flex items-center gap-3">
                    <span className="tile-cases h-10 w-10"><IconKey className="h-5 w-5" /></span>
                    <div>
                      <h2 id="password-heading" className="panel-title">Password</h2>
                      <p className="panel-sub">Change the password you sign in with.</p>
                    </div>
                  </div>
                </div>
                <div className="max-w-md space-y-3 px-5 py-4">
                  {updated === "credentials" && <p className="text-[0.8125rem] font-medium text-verified-700">Password changed. Every other device using this account was signed out.</p>}
                  {error && RECOVERY_ERRORS[error] && <p role="alert" className="text-[0.8125rem] text-danger-700">{RECOVERY_ERRORS[error]}</p>}
                  <ChangePasswordForm next="/settings" />
                </div>
              </section>
            )}
            {mine && (
              // ADR 0036. The device checks the fingerprint; Ordin stores a public key.
              <section className="panel" aria-labelledby="passkeys-heading">
                <div className="panel-head">
                  <div className="flex items-start gap-3">
                    <span className="tile-review h-10 w-10"><IconLock className="h-5 w-5" /></span>
                    <div>
                    <h2 id="passkeys-heading" className="panel-title">Fingerprint &amp; passkeys</h2>
                    <p className="panel-sub">
                      Sign in with your phone or laptop&rsquo;s fingerprint, face or PIN. Your fingerprint never
                      leaves the device; Ordin keeps only a public key.
                    </p>
                    </div>
                  </div>
                  {mine.required && <span className="chip-verified">Required at sign-in</span>}
                </div>
                <div className="space-y-4 px-5 py-4">
                  {passkey === "added" && <p className="text-[0.8125rem] font-medium text-verified-700">Passkey added. You can now sign in with it.</p>}
                  {mine.passkeys.length > 0 ? (
                    <ul className="divide-y divide-paper-200 overflow-hidden rounded-xl border border-paper-300">
                      {mine.passkeys.map((k) => (
                        <li key={k.id} className="flex items-center gap-3 px-4 py-3 text-[0.875rem]">
                          <span className="min-w-0 flex-1">
                            <span className="block font-semibold text-ink-900">{k.name}</span>
                            <span className="block text-[0.8125rem] text-ink-500">
                              Added {relative(k.created_at)} · {k.last_used_at ? `last used ${relative(k.last_used_at)}` : "not used yet"}
                            </span>
                          </span>
                          <PasskeyAction op="remove" id={k.id} label="Remove" danger />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[0.8125rem] text-ink-500">No passkey yet. Add one from the device you sign in on.</p>
                  )}
                  <AddPasskey />
                  {mine.passkeys.length > 0 && <BackupCodes left={mine.recovery_codes_left ?? 0} />}
                  <div className="flex items-center justify-between gap-4 rounded-xl border border-violet-100 bg-violet-50/50 px-4 py-3">
                    <p className="text-[0.8125rem] leading-snug text-ink-700">
                      <span className="block font-semibold">Require fingerprint after my password</span>
                      A stolen password alone will not open your account.
                    </p>
                    <PasskeyAction op="required" required={!mine.required} label={mine.required ? "Turn off" : "Turn on"} />
                  </div>
                </div>
              </section>
            )}
            {/* Section 1: Language & Terminology Preference */}
            <div className="panel">
              <div className="border-b border-paper-300 bg-gradient-to-r from-paper-100 to-white px-5 py-4">
                <div className="flex items-center gap-3">
                  <span className="tile-documents h-10 w-10">
                    <IconLanguage className="h-5 w-5" />
                  </span>
                  <div>
                    <h2 className="panel-title">
                      Legal Terminology & Language Mode
                    </h2>
                    {currentLang !== "en" && (
                      <p lang="hi" className="hi text-xs text-ink-500">
                        शब्दावली एवं भाषा वरीयता
                      </p>
                    )}
                  </div>
                </div>
                <p className="mt-2 text-[0.8125rem] leading-relaxed text-ink-600">
                  Select your preferred language for case files, registers and evidence
                  analysis. Hindi mode uses the terminology officers use for these
                  documents; it does not cite statutes, because this build has had no
                  legal review and a guessed citation is worse than none.
                </p>
              </div>

              <form method="post" action="/actions/settings" className="space-y-4 px-5 py-5">
                <input type="hidden" name="next" value="/settings" />

                {/* Option 1: English */}
                <label className={`block cursor-pointer rounded-2xl border p-4 transition hover:shadow-card ${
                  currentLang === "en"
                    ? "border-accent-500 bg-accent-50/50 ring-1 ring-accent-500"
                    : "border-paper-300 bg-white hover:bg-paper-100"
                }`}>
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="lang"
                        value="en"
                        defaultChecked={currentLang === "en"}
                        className="h-4 w-4 text-accent-600 focus:ring-accent-500"
                      />
                      <div>
                        <p className="text-[0.9rem] font-semibold text-ink-900">
                          English
                        </p>
                        <p className="text-[0.8125rem] text-ink-500">
                          Document names and procedural terms in English.
                        </p>
                      </div>
                    </div>
                    {currentLang === "en" && (
                      <span className="chip-verified">Active</span>
                    )}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-paper-100 p-3 text-[0.8125rem] text-ink-600">
                    <div>• First Information Report (FIR)</div>
                    <div>• Police Charge Sheet</div>
                    <div>• Seizure & Recovery Memo</div>
                    <div>• Malkhana Property Register</div>
                  </div>
                </label>

                {/* Option 2: Authentic Hindi */}
                <label className={`block cursor-pointer rounded-2xl border p-4 transition hover:shadow-card ${
                  currentLang === "hi"
                    ? "border-accent-500 bg-accent-50/50 ring-1 ring-accent-500"
                    : "border-paper-300 bg-white hover:bg-paper-100"
                }`}>
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="lang"
                        value="hi"
                        defaultChecked={currentLang === "hi"}
                        className="h-4 w-4 text-accent-600 focus:ring-accent-500"
                      />
                      <div>
                        <p className="text-[0.9rem] font-semibold text-ink-900">
                          हिन्दी (पुलिस एवं विवेचना शब्दावली)
                        </p>
                        <p className="text-[0.8125rem] text-ink-500">
                          पुलिस एवं विवेचना कार्य में प्रयुक्त शब्दावली। इसकी विधिक समीक्षा नहीं हुई है।
                        </p>
                      </div>
                    </div>
                    {currentLang === "hi" && (
                      <span className="chip-verified">सक्रिय</span>
                    )}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-paper-100 p-3 text-[0.8125rem] text-ink-700 font-medium">
                    <div>• प्रथम सूचना रिपोर्ट (प्र.सू.रि.)</div>
                    <div>• अंतिम पुलिस आरोप पत्र / चालान</div>
                    <div>• जब्ती एवं बरामदगी पंचनामा</div>
                    <div>• मालखाना संपत्ति रजिस्टर इंद्राज</div>
                  </div>
                </label>

                {/* Option 3: Bilingual */}
                <label className={`block cursor-pointer rounded-2xl border p-4 transition hover:shadow-card ${
                  currentLang === "bilingual"
                    ? "border-accent-500 bg-accent-50/50 ring-1 ring-accent-500"
                    : "border-paper-300 bg-white hover:bg-paper-100"
                }`}>
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="lang"
                        value="bilingual"
                        defaultChecked={currentLang === "bilingual"}
                        className="h-4 w-4 text-accent-600 focus:ring-accent-500"
                      />
                      <div>
                        <p className="text-[0.9rem] font-semibold text-ink-900">
                          द्विभाषी (Bilingual English + हिन्दी)
                        </p>
                        <p className="text-[0.8125rem] text-ink-500">
                          Document names and procedural terms shown in English and Hindi side by side.
                        </p>
                      </div>
                    </div>
                    {currentLang === "bilingual" && (
                      <span className="chip-verified">Active</span>
                    )}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-paper-100 p-3 text-[0.8125rem] text-ink-600">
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

            {/* Section 2: Procedural rules and components */}
            <div className="panel">
              <div className="border-b border-paper-300 bg-gradient-to-r from-paper-100 to-white px-5 py-4">
                <div className="flex items-center gap-3">
                  <span className="tile-audit h-10 w-10">
                    <IconSettings className="h-5 w-5" />
                  </span>
                  <div>
                    <h2 className="panel-title">
                      Procedural Rules & Components
                    </h2>
                    {currentLang !== "en" && (
                      <p lang="hi" className="hi text-xs text-ink-500">
                        प्रक्रियात्मक नियम एवं घटक
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <div className="divide-y divide-paper-200 space-y-4 px-5 py-5">
                <div className="flex items-center justify-between pt-1">
                  <div>
                    {/* **A countdown that did not exist, against a period nobody
                        checked.** This advertised an "Automatic 60/90-day statutory
                        chargesheet countdown alert"; no such timer is implemented, and
                        CLAUDE.md says never to guess a deadline period. What does run
                        on every case is the completeness gate. */}
                    <p className="text-[0.9rem] font-semibold text-ink-900">Completeness gate on case transitions</p>
                    {/* The checklist belongs to the TARGET state, only `blocking`
                        items stop a move, and only filing has blocking items today. */}
                    <p className="text-[0.8125rem] text-ink-500">A case cannot move into a state while a blocking item on that state&apos;s checklist is missing. Today only filing is gated: FIR, statement and charge sheet are blocking; other items are reported, not enforced. The checklist is a versioned policy file in this repository, not a statutory period.</p>
                  </div>
                  <span className="chip-verified">Enabled</span>
                </div>

                <div className="flex items-center justify-between pt-4">
                  <div>
                    <p className="text-[0.9rem] font-semibold text-ink-900">Integrity record on export</p>
                    <p className="text-[0.8125rem] text-ink-500">An exported case carries each version&apos;s digest and its verification state at the time of export.</p>
                  </div>
                  <span className="chip-verified">Enabled</span>
                </div>

                {/* **This row claimed the system was synchronising with a real
                    government network.** "CCTNS / ICJS Network Synchronization ·
                    Periodic verification against State Crime Records Bureau (SCRB)
                    master nodes", status "Synchronized" — over a build that makes no
                    external network calls by default (invariant 11). Nothing was
                    ever contacted. What is true, and worth a reader's attention, is the
                    reverse. */}
                <div className="flex items-center justify-between pt-4">
                  <div>
                    <p className="text-[0.9rem] font-semibold text-ink-900">External network</p>
                    <p className="text-[0.8125rem] text-ink-500">No external calls by default: nothing leaves this machine unless an operator sets a mail server for alerts, and no component requires an account, a key or a download to work.</p>
                  </div>
                  <span className="chip-draft">Offline by design</span>
                </div>
              </div>
            </div>
          </div>

          {/* Right Sidebar: the signed-in identity, and the cryptographic components */}
          <div className="space-y-6">
            {/* **The profile was a hardcoded person for every caller**: "SHO Rahul
                Desai", a .gov.in address, a real city's station and a Maharashtra-style
                badge number, with "Level 3 · All Records" - while `subject` sat unused.
                It now shows what the session resolves to, and nothing the API does
                not supply. Clearance grants no case on its own; designation or a grant
                does. */}
            <div className="hero-ink overflow-hidden rounded-2xl shadow-glow">
              <div aria-hidden className="hero-grid pointer-events-none absolute inset-0" />
              <div className="relative flex items-center gap-2 border-b border-white/10 px-5 py-3.5">
                <IconUser className="h-4 w-4 text-accent-300" />
                <h3 className="font-display text-[1.05rem] font-semibold tracking-tight text-white">
                  Signed in as
                </h3>
              </div>

              <div className="relative space-y-4 px-5 py-5">
                <div className="flex items-center gap-3">
                  <span className="grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-ink-600 to-ink-800 text-base font-bold text-white ring-2 ring-accent-400/50">
                    {(subject?.display_name ?? "—")
                      .split(/\s+/)
                      .filter(Boolean)
                      .slice(-2)
                      .map((w) => w[0]?.toUpperCase() ?? "")
                      .join("")}
                  </span>
                  <div>
                    <p className="font-display text-[1.15rem] font-semibold text-white">{subject?.display_name ?? "—"}</p>
                    <p className="text-[0.8125rem] font-medium text-accent-200">{subject?.title ?? "—"}</p>
                  </div>
                </div>

                <div className="space-y-2.5 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-[0.8125rem]">
                  <div className="flex justify-between gap-3">
                    <span className="text-ink-200">Security clearance:</span>
                    <span className="chip bg-white/10 text-white ring-1 ring-inset ring-white/20">
                      Level {subject?.clearance_level ?? "—"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-ink-200">Identity provider:</span>
                    <span className="font-mono text-ink-100">
                      {subject ? `${subject.provider} · ${subject.maturity}` : "—"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-ink-200">Sign-in:</span>
                    <span className="text-right font-medium text-ink-100">Email and password (Argon2id)</span>
                  </div>
                </div>
                <p className="text-[0.75rem] leading-relaxed text-ink-200">
                  Clearance opens no case by itself. A case is reachable through a
                  designation on it or an unexpired grant; clearance additionally
                  decides whether a sealed case is.
                </p>
              </div>
            </div>

            {/* Cryptographic components, as each provider declares itself */}
            <div className="panel">
              <div className="panel-head">
                <div className="flex items-center gap-3">
                  <span className="tile-assurance h-9 w-9"><IconChain className="h-4 w-4" /></span>
                  <h3 className="panel-title">
                    Signing, encryption and password hashing
                  </h3>
                </div>
              </div>

              <div className="space-y-4 px-5 py-5 text-[0.8125rem]">
                <div className="flex items-start gap-2.5">
                  <IconCheck className="h-4 w-4 text-verified-600 mt-0.5 shrink-0" />
                  <div>
                    {/* Was "Digital Signature Certificate (eSign 3.0)" over "CDAC /
                        NIC Hardware Token paired" — naming two real government services
                        as the thing doing the signing. CLAUDE.md's first honesty rule
                        is about this exact class name. */}
                    {/* Read from the API, so this says what actually signs here - it used
                        to describe the HMAC stand-in after Ed25519 had replaced it. */}
                    {signing?.algorithm === "Ed25519" ? (
                      <>
                        <p className="font-semibold text-ink-900">LocalEd25519Signer · maturity: {signing.maturity}</p>
                        <p className="mt-0.5 text-[0.8125rem] leading-relaxed text-ink-500">Ed25519 signatures binding each version&apos;s SHA-256{secondDigest ? " and SHA3-512" : ""} to its case, document, version, signer and time, and signed checkpoints of the audit chain. Anyone can verify them with the published public key (key id <span className="mono">{signing.key_id}</span>); only this deployment&apos;s key can make them. A server key, not an officer&apos;s Digital Signature Certificate.</p>
                      </>
                    ) : (
                      <>
                        <p className="font-semibold text-ink-900">SimulatedESignProvider · maturity: mvp</p>
                        <p className="mt-0.5 text-[0.8125rem] leading-relaxed text-ink-500">No signing key is configured, so the development stand-in signs: an HMAC-SHA256 that anyone able to verify could also forge. Set ORDIN_SIGNING_KEY (python tasks.py newkey) for Ed25519.</p>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <IconLock className="h-4 w-4 text-ink-500 mt-0.5 shrink-0" />
                  <div>
                    <p className="font-semibold text-ink-900">AES-256-GCM storage encryption — when a master key is set</p>
                    {/* There is no HSM. The master key is read from the environment,
                        which `EnvironmentMasterKey` says of itself in as many words.
                        **And it is conditional**: without ORDIN_MASTER_KEY,
                        LocalBlobStore writes plaintext (infra/blobstore.py), so this
                        row cannot carry an unconditional green tick. */}
                    <p className="mt-0.5 text-[0.8125rem] leading-relaxed text-ink-500">Per-document keys wrapped by EnvironmentMasterKey (maturity: mvp), read from this machine&apos;s ORDIN_MASTER_KEY. Without it, blobs are written in plaintext — the development default. Its declared replacement is a KMS or HSM holding the key off-host.</p>
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <IconCheck className="h-4 w-4 text-verified-600 mt-0.5 shrink-0" />
                  <div>
                    <p className="font-semibold text-ink-900">Argon2id password hashes</p>
                    {/* Argon2id is memory-hard, which is what frustrates GPU and ASIC
                        parallelism. It says nothing about quantum adversaries, and
                        claiming otherwise would be a false claim. */}
                    <p className="mt-0.5 text-[0.8125rem] leading-relaxed text-ink-500">Memory-hard, which is what makes large-scale GPU and ASIC guessing expensive.</p>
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
