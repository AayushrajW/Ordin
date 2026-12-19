"use client";
/**
 * Passkey controls (ADR 0036): sign in with a fingerprint, answer the second step, and
 * add one in Settings. The device checks the fingerprint; this only relays a signature.
 */
import { useEffect, useState } from "react";

import { createPasskey, getPasskey, passkeyCall, passkeysSupported } from "../lib/webauthn";
import { msg, useTr } from "../lib/trClient";

const MESSAGES: Record<string, string> = {
  passkey_not_verified: msg("That fingerprint or passkey was not accepted."),
  challenge_invalid: msg("That took too long. Try again."),
  too_many_passkeys: msg("This account already has the maximum number of passkeys."),
  passkey_already_registered: msg("That device is already registered."),
  unreachable: msg("The server did not respond."),
  NotAllowedError: msg("Cancelled, or the device did not confirm your fingerprint."),
  unsupported: "This browser or address cannot use passkeys. Open Ordin at its domain name (for example http://localhost:3001), not an IP address.",
};

function messageFor(error: unknown): string {
  const code = error instanceof DOMException ? error.name : error instanceof Error ? error.message : "refused";
  return MESSAGES[code] ?? msg("That did not work. Try again.");
}

function Fingerprint({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" className={className} aria-hidden>
      <path d="M12 11v3a8 8 0 0 1-1 4" /><path d="M8.5 7.5A5 5 0 0 1 17 11v1.5" /><path d="M7 11a5 5 0 0 1 .3-1.7" />
      <path d="M9 13.5c0 2-.4 3.6-1.3 5" /><path d="M15 14.5a14 14 0 0 1-.8 4.5" /><path d="M5.5 5.5A9 9 0 0 1 21 11v1" />
      <path d="M3 11a9 9 0 0 1 .7-3.5" /><path d="M4.5 15.5a12 12 0 0 0 .5-4.5" />
    </svg>
  );
}

export function PasskeySignIn() {
  const { tx, rich, lang } = useTr();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [supported, setSupported] = useState(true);
  useEffect(() => setSupported(passkeysSupported()), []);

  async function go() {
    setBusy(true);
    setError(null);
    try {
      if (!passkeysSupported()) throw new Error("unsupported");
      const begun = await passkeyCall("login-options");
      const credential = await getPasskey(begun.options as Record<string, unknown>);
      const opened = await passkeyCall("login", { challenge_id: begun.challenge_id, credential });
      window.location.assign(opened.placed ? "/" : "/awaiting-placement");
    } catch (e) {
      setError(tx(messageFor(e)));
      setBusy(false);
    }
  }

  return (
    <div className="mt-3">
      <button type="button" onClick={go} disabled={busy}
              className="btn-quiet w-full justify-center py-3 text-sm">
        <span className="tile-review h-6 w-6 rounded-lg"><Fingerprint className="h-3.5 w-3.5" /></span> {busy ? tx("Waiting for your fingerprint…") : tx("Sign in with fingerprint or passkey")}
      </button>
      {!supported && <p className="mt-2 text-[0.75rem] text-ink-500">{MESSAGES.unsupported}</p>}
      {error && <p role="alert" className="mt-2 rounded-lg border-l-4 border-danger-500 bg-danger-50 px-3 py-2 text-xs text-danger-700">{error}</p>}
    </div>
  );
}

export function SecondStep({ challengeId, options }: { challengeId: string; options: Record<string, unknown> }) {
  const { tx, rich, lang } = useTr();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go() {
    setBusy(true);
    setError(null);
    try {
      if (!passkeysSupported()) throw new Error("unsupported");
      const credential = await getPasskey(options);
      const opened = await passkeyCall("second-factor", { challenge_id: challengeId, credential });
      window.location.assign(opened.placed ? "/" : "/awaiting-placement");
    } catch (e) {
      setError(tx(messageFor(e)));
      setBusy(false);
    }
  }

  useEffect(() => {
    void go();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-3">
      <button type="button" onClick={go} disabled={busy} className="btn-primary w-full justify-center py-3">
        <Fingerprint /> {busy ? tx("Waiting for your fingerprint…") : tx("Confirm with fingerprint")}
      </button>
      {error && <p role="alert" className="rounded-lg border-l-4 border-danger-500 bg-danger-50 px-3 py-2 text-xs text-danger-700">{error}</p>}
    </div>
  );
}

export function AddPasskey() {
  const { tx, rich, lang } = useTr();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");

  async function go() {
    setBusy(true);
    setError(null);
    try {
      if (!passkeysSupported()) throw new Error("unsupported");
      const begun = await passkeyCall("register-options");
      const credential = await createPasskey(begun.options as Record<string, unknown>);
      await passkeyCall("register", { challenge_id: begun.challenge_id, credential, name: name || "Passkey" });
      window.location.assign("/settings?passkey=added");
    } catch (e) {
      setError(tx(messageFor(e)));
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60}
               placeholder={tx("Name this device, e.g. My phone")} className="field flex-1 text-sm" aria-label={tx("Device name")} />
        <button type="button" onClick={go} disabled={busy} className="btn-primary whitespace-nowrap px-3 text-xs">
          <Fingerprint /> {busy ? tx("Waiting…") : tx("Add passkey")}
        </button>
      </div>
      {error && <p role="alert" className="rounded-lg border-l-4 border-danger-500 bg-danger-50 px-3 py-2 text-xs text-danger-700">{error}</p>}
    </div>
  );
}

export function PasskeyAction({ op, id, required, label, danger = false }: {
  op: "remove" | "required"; id?: string; required?: boolean; label: string; danger?: boolean;
}) {
  const { tx, rich, lang } = useTr();
  const [error, setError] = useState<string | null>(null);
  const CODES: Record<string, string> = {
    last_passkey_required: tx("Turn off the fingerprint requirement before removing your last passkey."),
    no_passkey_registered: tx("Add a passkey first."),
  };
  async function go() {
    setError(null);
    try {
      await passkeyCall(op, op === "remove" ? { id } : { required });
      window.location.reload();
    } catch (e) {
      const code = e instanceof Error ? e.message : "refused";
      setError(CODES[code] ?? tx("That did not work."));
    }
  }
  return (
    <span className="inline-flex flex-col items-end">
      <button type="button" onClick={go} className={`btn-quiet px-3 py-1 text-xs ${danger ? "text-danger-700 hover:bg-danger-50" : ""}`}>{label}</button>
      {error && <span role="alert" className="mt-1 text-[0.75rem] text-danger-700">{error}</span>}
    </span>
  );
}

/** Ten backup codes, shown once (slice 13). Generating again voids the earlier set. */
export function BackupCodes({ left }: { left: number }) {
  const { tx, rich, lang } = useTr();
  const [codes, setCodes] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function go() {
    setError(null);
    try {
      const data = await passkeyCall("recovery-codes");
      setCodes(data.codes as string[]);
    } catch {
      setError(tx("Could not create backup codes. Try again."));
    }
  }
  if (codes) {
    return (
      <div className="space-y-2 rounded-2xl border border-caution-200 border-l-4 border-l-caution-500 bg-caution-50 p-4">
        <p className="text-xs font-semibold text-caution-800">{tx("Save these now - they will not be shown again.")}</p>
        <ol className="grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-sm text-ink-900">
          {codes.map((c) => <li key={c}>{c}</li>)}
        </ol>
        <p className="text-[0.75rem] text-caution-800">{tx("Each works once, in place of your fingerprint, if you lose your device. Keep them somewhere safe and offline.")}</p>
        <button type="button" onClick={() => window.location.reload()} className="btn-quiet px-3 py-1 text-xs">{tx("I have saved them")}</button>
      </div>
    );
  }
  return (
    <div className="flex items-center justify-between gap-4 rounded-2xl border border-paper-300/80 bg-paper-100 px-4 py-3">
      <p className="text-xs leading-snug text-ink-700">
        <span className="block font-semibold">{tx("Backup codes")}</span>
        {left > 0 ? tx("{0} unused. For a lost or broken phone.", left) : tx("None yet. For a lost or broken phone.")}
      </p>
      <span className="flex flex-col items-end">
        <button type="button" onClick={go} className="btn-quiet px-3 py-1 text-xs">{left > 0 ? tx("Make new codes") : tx("Create codes")}</button>
        {error && <span role="alert" className="mt-1 text-[0.75rem] text-danger-700">{error}</span>}
      </span>
    </div>
  );
}
