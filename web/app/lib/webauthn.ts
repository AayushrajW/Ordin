/**
 * Browser side of passkeys (ADR 0036): turn the server's JSON options into what
 * `navigator.credentials` takes, and the credential it returns back into JSON.
 *
 * The fingerprint is checked by the device itself; nothing biometric reaches this code,
 * the web tier or the server - only a signature over a one-time challenge.
 */

function toBytes(b64url: string): ArrayBuffer {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(b64url.length / 4) * 4, "=");
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out.buffer;
}

function toB64url(buf: ArrayBuffer | null): string {
  if (!buf) return "";
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

type Json = Record<string, unknown>;
type Descriptor = { id: string; type: string; transports?: string[] };

export function passkeysSupported(): boolean {
  return typeof window !== "undefined" && "PublicKeyCredential" in window && window.isSecureContext;
}

export async function createPasskey(options: Json): Promise<Json> {
  const o = options as Json & { challenge: string; user: Json & { id: string }; excludeCredentials?: Descriptor[] };
  const credential = (await navigator.credentials.create({
    publicKey: {
      ...(o as object),
      challenge: toBytes(o.challenge),
      user: { ...(o.user as object), id: toBytes(o.user.id) },
      excludeCredentials: (o.excludeCredentials ?? []).map((c) => ({ ...c, id: toBytes(c.id) })),
    } as PublicKeyCredentialCreationOptions,
  })) as PublicKeyCredential;
  const response = credential.response as AuthenticatorAttestationResponse;
  return {
    id: credential.id,
    rawId: toB64url(credential.rawId),
    type: credential.type,
    response: {
      clientDataJSON: toB64url(response.clientDataJSON),
      attestationObject: toB64url(response.attestationObject),
    },
  };
}

export async function getPasskey(options: Json): Promise<Json> {
  const o = options as Json & { challenge: string; allowCredentials?: Descriptor[] };
  const credential = (await navigator.credentials.get({
    publicKey: {
      ...(o as object),
      challenge: toBytes(o.challenge),
      allowCredentials: (o.allowCredentials ?? []).map((c) => ({ ...c, id: toBytes(c.id) })),
    } as PublicKeyCredentialRequestOptions,
  })) as PublicKeyCredential;
  const response = credential.response as AuthenticatorAssertionResponse;
  return {
    id: credential.id,
    rawId: toB64url(credential.rawId),
    type: credential.type,
    response: {
      clientDataJSON: toB64url(response.clientDataJSON),
      authenticatorData: toB64url(response.authenticatorData),
      signature: toB64url(response.signature),
      userHandle: toB64url(response.userHandle),
    },
  };
}

/** One call to the web tier's passkey route; returns the parsed JSON or throws its code. */
export async function passkeyCall(op: string, body: Json = {}): Promise<Json> {
  const res = await fetch("/actions/passkey", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ op, ...body }),
  });
  const data = (await res.json().catch(() => ({}))) as Json;
  if (!res.ok) throw new Error(String(data.code ?? "refused"));
  return data;
}
