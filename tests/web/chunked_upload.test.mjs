// The browser's side of a large upload, against a server that fails on purpose.
// Run by tests/test_web_uploads.py: node --experimental-strip-types --test <this file>
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import { RESUME_KEY, forget, recall, remember, sendFile } from "../../web/app/lib/chunkedUpload.ts";

const STEP = 4;
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const digest = async (blob) => sha(Buffer.from(await blob.arrayBuffer()));

/** A server holding chunks. `script` answers calls before the real behaviour does. */
function server(size, { held = {}, script = {} } = {}) {
  const chunks = new Map(Object.entries(held).map(([i, s]) => [Number(i), s]));
  const calls = { status: 0, chunk: [], complete: 0 };
  const total = Math.ceil(size / STEP);
  const next = (kind) => (script[kind] ?? []).shift();
  const session = () => ({
    upload_id: "u", case_id: "c", status: "open", size, chunk_size: STEP, chunk_count: total,
    held: [...chunks.keys()].sort((a, b) => a - b), received_bytes: 0, version_id: null,
  });
  return {
    calls, chunks, session,
    transport: {
      async status() { calls.status++; return next("status") ?? { status: 200, body: session() }; },
      async chunk(_id, index, blob, hash, onBytes) {
        calls.chunk.push(index);
        const scripted = next("chunk");
        if (scripted) {
          if (scripted.stored) chunks.set(index, hash);
          return scripted;
        }
        onBytes(blob.size);
        if (chunks.has(index) && chunks.get(index) !== hash) return { status: 409, body: { detail: "chunk_conflict" } };
        chunks.set(index, hash);
        return { status: 200, body: { index } };
      },
      async complete() {
        calls.complete++;
        const scripted = next("complete");
        if (scripted) { if (scripted.lose) chunks.clear(); return scripted; }
        if (chunks.size !== total) return { status: 409, body: { detail: "chunks_missing" } };
        return { status: 202, body: { document_id: "d", version_id: "v" } };
      },
    },
  };
}

const DATA = new Blob(["aaaabbbbccccdd"]);
const run = (s, extra = {}) => {
  const waits = [];
  const seen = [];
  const promise = sendFile({
    file: DATA, session: s.session(), transport: s.transport, digest,
    sleep: async (ms) => { waits.push(ms); }, onProgress: (p) => seen.push(p), ...extra,
  });
  return { promise, waits, seen };
};
const DROPPED = { status: 0, body: null };

test("sends every chunk and completes, and progress is bytes", async () => {
  const s = server(DATA.size);
  const { promise, seen } = run(s);
  assert.equal((await promise).document_id, "d");
  assert.deepEqual(s.calls.chunk, [0, 1, 2, 3]);
  assert.equal(seen.at(-1).sent, DATA.size);
  assert.ok(seen.every((p, i) => i === 0 || p.sent >= 0 && p.sent <= DATA.size));
});

test("a dropped connection asks what is held and sends only the rest", async () => {
  // The chunk arrived, its answer did not: the server holds it, so it is not sent again.
  const s = server(DATA.size, { script: { chunk: [{ ...DROPPED, stored: true }], status: [DROPPED, DROPPED] } });
  const { promise, seen } = run(s);
  await promise;
  assert.equal(s.calls.status, 3);
  assert.deepEqual(s.calls.chunk, [0, 1, 2, 3]);
  assert.ok(seen.some((p) => p.state === "waiting"));
});

test("a failed chunk is retried with growing waits, then given up on", async () => {
  const fail = () => ({ status: 422, body: { detail: "chunk_digest_mismatch" } });
  const ok = server(DATA.size, { script: { chunk: [fail(), fail()] } });
  const first = run(ok);
  await first.promise;
  assert.deepEqual(ok.calls.chunk.slice(0, 3), [0, 0, 0]);
  assert.ok(first.waits[1] > first.waits[0]);

  const never = server(DATA.size, { script: { chunk: Array.from({ length: 50 }, fail) } });
  await assert.rejects(run(never).promise, { code: "chunk_failed" });
  assert.ok(never.calls.chunk.length < 10);
});

test("a refusal is not retried", async () => {
  const s = server(DATA.size, { script: { chunk: [{ status: 422, body: { detail: "content_is_not_pdf" } }] } });
  await assert.rejects(run(s).promise, { code: "content_is_not_pdf" });
  assert.equal(s.calls.chunk.length, 1);
});

test("a slow-down answer is waited out for as long as it says", async () => {
  const s = server(DATA.size, { script: { chunk: [{ status: 429, body: null, retryAfter: 7 }] } });
  const { promise, waits } = run(s);
  await promise;
  assert.equal(waits[0], 7000);
});

test("resuming sends only what is missing, after checking it is the same file", async () => {
  const s = server(DATA.size, { held: { 0: sha("aaaa"), 1: sha("bbbb") } });
  await run(s, { verify: true }).promise;
  assert.deepEqual(s.calls.chunk, [0, 1, 2, 3]);

  const other = server(DATA.size, { held: { 0: sha("aaaa"), 2: sha("XXXX") } });
  await assert.rejects(run(other, { verify: true }).promise, { code: "not_same_file" });
  assert.equal(other.calls.complete, 0);
});

test("a damaged upload is sent again", async () => {
  const s = server(DATA.size, { script: { complete: [{ status: 409, body: { detail: "upload_damaged" }, lose: true }] } });
  assert.equal((await run(s).promise).version_id, "v");
  assert.equal(s.calls.chunk.length, 8);
});

test("completing is asked again after a lost answer or a busy one", async () => {
  const s = server(DATA.size, { script: { complete: [DROPPED, { status: 409, body: { detail: "upload_busy" } }] } });
  await run(s).promise;
  assert.equal(s.calls.complete, 3);
});

test("stopping stops", async () => {
  const s = server(DATA.size);
  const stop = new AbortController();
  stop.abort();
  await assert.rejects(run(s, { signal: stop.signal }).promise, { code: "stopped" });
  assert.equal(s.calls.chunk.length, 0);
});

test("the tab keeps an id and a size, and nothing else", () => {
  const kept = new Map();
  const store = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
  remember(store, { ...server(14).session(), filename: "name-of-a-person.mp4" });
  assert.deepEqual([...kept.keys()], [RESUME_KEY]);
  assert.deepEqual(JSON.parse(kept.get(RESUME_KEY)), { id: "u", size: 14 });
  assert.deepEqual(recall(store), { id: "u", size: 14 });
  kept.set(RESUME_KEY, "{broken");
  assert.equal(recall(store), null);
  forget(store);
  assert.equal(kept.size, 0);
});
