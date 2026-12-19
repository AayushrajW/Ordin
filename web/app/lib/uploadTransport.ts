/**
 * The browser's half of `lib/chunkedUpload`: same-origin calls to /actions/upload/*.
 * Chunks go by XMLHttpRequest because `fetch` cannot say how much of a body has left.
 */
import type { Reply, Transport } from "./chunkedUpload";

const BASE = "/actions/upload";

/** A call that always answers: no connection is status 0, never an exception. */
export async function call(path: string, init: RequestInit = {}): Promise<Reply> {
  try {
    const response = await fetch(`${BASE}${path}`, { credentials: "same-origin", cache: "no-store", ...init });
    return {
      status: response.status,
      body: await response.json().catch(() => null),
      retryAfter: Number(response.headers.get("retry-after")) || null,
    };
  } catch {
    return { status: 0, body: null };
  }
}

export function browserTransport(signal: AbortSignal): Transport {
  return {
    status: (id) => call(`/${id}`, { signal }),
    complete: (id) => call(`/${id}/complete`, { method: "POST" }),
    chunk: (id, index, piece, sha256, onBytes) =>
      new Promise<Reply>((resolve) => {
        const request = new XMLHttpRequest();
        const stop = () => request.abort();
        const done = (reply: Reply) => {
          signal.removeEventListener("abort", stop);
          resolve(reply);
        };
        request.open("PUT", `${BASE}/${id}/chunks/${index}`);
        request.setRequestHeader("x-chunk-sha256", sha256);
        request.setRequestHeader("content-type", "application/octet-stream");
        // A connection that died without saying so must not hang the upload.
        request.timeout = 10 * 60 * 1000;
        request.upload.onprogress = (e) => onBytes(e.loaded);
        request.onload = () => {
          let body: unknown = null;
          try {
            body = JSON.parse(request.responseText);
          } catch {
            // No body is no detail; the status still says what happened.
          }
          done({ status: request.status, body, retryAfter: Number(request.getResponseHeader("retry-after")) || null });
        };
        request.onerror = request.ontimeout = request.onabort = () => done({ status: 0, body: null });
        signal.addEventListener("abort", stop);
        if (signal.aborted) done({ status: 0, body: null });
        else request.send(piece);
      }),
  };
}

/** SHA-256 from the platform. Undefined where the page was not served securely. */
export const canDigest = () => typeof crypto !== "undefined" && crypto.subtle !== undefined;

export async function digest(piece: Blob): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", await piece.arrayBuffer());
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function sleeper(signal: AbortSignal): (ms: number) => Promise<void> {
  return (ms) =>
    new Promise((resolve) => {
      if (signal.aborted) return resolve();
      const end = () => {
        window.clearTimeout(timer);
        window.removeEventListener("online", end);
        signal.removeEventListener("abort", end);
        resolve();
      };
      const timer = window.setTimeout(end, ms);
      // Back on the network: no reason to wait out the rest.
      window.addEventListener("online", end);
      signal.addEventListener("abort", end);
    });
}
