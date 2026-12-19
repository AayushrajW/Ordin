/**
 * Sending a large file in pieces, and carrying on after a break (E1, ADR 0050).
 *
 * No browser API and no import here: what talks to the network is handed in, so
 * tests/web/chunked_upload.test.mjs runs this against a server that fails on purpose.
 * It decides nothing about the file - the API checks every chunk and the whole.
 */
const MB = 1024 * 1024;

// What the server applies; tests/test_web_uploads.py compares them. These spare the
// person a wait for a certain refusal, and word what will happen. They refuse nothing.
export const MAX_UPLOAD_BYTES = 2048 * MB;
export const PDF_READ_BYTES = 50 * MB;
export const OTHER_READ_BYTES = 25 * MB;

export type UploadSession = {
  upload_id: string;
  case_id: string;
  status: "open" | "completed" | "cancelled" | "refused" | "expired";
  filename?: string | null;
  size: number;
  doc_class?: string;
  level?: number | null;
  chunk_size: number;
  chunk_count: number;
  held: number[];
  received_bytes: number;
  expires_at?: string;
  refusal?: string | null;
  version_id: string | null;
};

export type Filed = {
  document_id: string;
  version_id: string;
  level?: number;
  readable_by_you?: boolean;
  duplicate?: boolean;
};

/** `status` 0 means no answer came back at all. `retryAfter` is in seconds. */
export type Reply = { status: number; body: unknown; retryAfter?: number | null };

export type Transport = {
  status(id: string): Promise<Reply>;
  chunk(id: string, index: number, piece: Blob, sha256: string, onBytes: (n: number) => void): Promise<Reply>;
  complete(id: string): Promise<Reply>;
};

export type Progress = { state: "sending" | "waiting" | "finishing"; sent: number };

/** Why an upload stopped, as a code a screen has words for (lib/uploadErrors.ts). */
export class UploadStopped extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

const CHUNK_TRIES = 5;
const FULL_ROUNDS = 3;
// Waiting for the network, or for the server to finish checking: about ten minutes.
const LONG_TRIES = 45;
const backoff = (tries: number, most = 15_000) => Math.min(most, 1000 * 2 ** (tries - 1));

const ok = (r: Reply) => r.status >= 200 && r.status < 300;

export function codeOf(reply: Reply): string {
  if (reply.status === 0) return "connection_lost";
  if (reply.status === 401) return "session";
  const detail = (reply.body as { detail?: unknown } | null)?.detail;
  if (typeof detail === "string" && detail) return detail;
  if (reply.status === 429) return "rate";
  return reply.status === 404 ? "not_found" : "refused";
}

/** Nothing was decided about the file: asking again can end differently. */
function worthAnotherTry(reply: Reply): boolean {
  if (reply.status === 507) return false;
  return (
    reply.status === 0 || reply.status === 429 || reply.status >= 500 ||
    ["upload_busy", "chunk_digest_mismatch", "wrong_chunk_length"].includes(codeOf(reply))
  );
}

export async function sendFile(options: {
  file: Blob;
  session: UploadSession;
  transport: Transport;
  digest: (piece: Blob) => Promise<string>;
  sleep: (ms: number) => Promise<void>;
  onProgress: (progress: Progress) => void;
  signal?: AbortSignal;
  /** The file was chosen again after a break: check it is the same one first. */
  verify?: boolean;
}): Promise<Filed> {
  const { file, session, transport, digest, sleep, onProgress, signal } = options;
  const { upload_id: id, chunk_size: step, chunk_count: count } = session;
  let held = new Set(session.held);

  const lengthOf = (i: number) => Math.min(step, file.size - i * step);
  const heldBytes = (except = -1) => [...held].reduce((n, i) => (i === except ? n : n + lengthOf(i)), 0);
  const goOn = () => {
    if (signal?.aborted) throw new UploadStopped("stopped");
  };
  const pause = async (reply: Reply, tries: number) => {
    await sleep(reply.status === 429 && reply.retryAfter ? reply.retryAfter * 1000 : backoff(tries));
    goOn();
  };

  /** After a break: what does the server hold? Waits for it to answer. */
  const askWhatIsHeld = async () => {
    for (let tries = 1; ; tries++) {
      const reply = await transport.status(id);
      goOn();
      if (ok(reply)) {
        const now = reply.body as UploadSession;
        if (now.status !== "open" && now.status !== "completed") throw new UploadStopped(`upload_${now.status}`);
        held = now.status === "completed" ? new Set(Array.from({ length: count }, (_, i) => i)) : new Set(now.held);
        return;
      }
      if (!worthAnotherTry(reply) || tries >= LONG_TRIES) throw new UploadStopped(codeOf(reply));
      onProgress({ state: "waiting", sent: heldBytes() });
      await pause(reply, tries);
    }
  };

  const sendChunk = async (index: number, again: boolean) => {
    const piece = file.slice(index * step, index * step + lengthOf(index));
    let sha256: string;
    try {
      sha256 = await digest(piece);
    } catch {
      // Moved, changed or unplugged since it was chosen.
      throw new UploadStopped("file_unreadable");
    }
    for (let tries = 1; ; tries++) {
      goOn();
      const before = heldBytes(index);
      onProgress({ state: "sending", sent: again ? heldBytes() : before });
      const reply = await transport.chunk(id, index, piece, sha256, (n) => {
        if (!again) onProgress({ state: "sending", sent: before + Math.min(n, piece.size) });
      });
      goOn();
      if (ok(reply)) {
        held.add(index);
        onProgress({ state: "sending", sent: heldBytes() });
        return;
      }
      const code = codeOf(reply);
      if (code === "chunk_conflict") throw new UploadStopped("not_same_file");
      if (!worthAnotherTry(reply)) throw new UploadStopped(code);
      if (tries >= CHUNK_TRIES) throw new UploadStopped(code === "rate" ? code : "chunk_failed");
      if (reply.status !== 429) onProgress({ state: "waiting", sent: heldBytes() });
      await pause(reply, tries);
      if (reply.status === 0 || reply.status >= 500) {
        await askWhatIsHeld();
        // It may have arrived, and only the answer been lost.
        if (!again && held.has(index)) return;
      }
    }
  };

  if (file.size !== session.size) throw new UploadStopped("not_same_file");
  if (options.verify && held.size) {
    // A held chunk sent again is accepted only if its bytes are the same. The first,
    // middle and last held tell two files of one size apart without sending everything.
    const all = [...held].sort((a, b) => a - b);
    for (const i of new Set([all[0], all[all.length >> 1], all[all.length - 1]])) await sendChunk(i, true);
  }

  for (let round = 1; ; round++) {
    for (let i = 0; i < count; i++) if (!held.has(i)) await sendChunk(i, false);

    onProgress({ state: "finishing", sent: file.size });
    for (let tries = 1; ; tries++) {
      goOn();
      const reply = await transport.complete(id);
      if (ok(reply)) return reply.body as Filed;
      const code = codeOf(reply);
      if (["chunks_missing", "upload_damaged"].includes(code) && round < FULL_ROUNDS) {
        if (code === "chunks_missing") await askWhatIsHeld();
        // One of them is not what was sent, and the server does not say which.
        else held = new Set();
        break;
      }
      if (!worthAnotherTry(reply) || tries >= LONG_TRIES) throw new UploadStopped(code);
      await pause(reply, tries);
    }
  }
}

// --- what this tab remembers -------------------------------------------------------------
//
// An id and a size. Never a file's name or anything in it: the server gives the name back,
// to the person who began the upload and nobody else.

export const RESUME_KEY = "ordin_upload";
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function remember(store: Store, session: UploadSession): void {
  try {
    store.setItem(RESUME_KEY, JSON.stringify({ id: session.upload_id, size: session.size }));
  } catch {
    // Storage refused (private window, full): resuming is offered from the server's list.
  }
}

export function recall(store: Store): { id: string; size: number } | null {
  try {
    const note = JSON.parse(store.getItem(RESUME_KEY) ?? "null") as { id?: unknown; size?: unknown } | null;
    return note && typeof note.id === "string" && typeof note.size === "number" ? { id: note.id, size: note.size } : null;
  } catch {
    return null;
  }
}

export function forget(store: Store): void {
  try {
    store.removeItem(RESUME_KEY);
  } catch {
    // Nothing was kept.
  }
}
