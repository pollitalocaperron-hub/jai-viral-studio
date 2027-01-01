import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRemoteProductionRecovery } from "../jai-remote-production-recovery.js";

const records = new Map();
const calls = [];
const storage = {
  getItem(key) { return records.get(key) || null; },
  setItem(key, value) { records.set(key, value); }
};
let cryptoCounter = 0;
const fakeCrypto = {
  getRandomValues(bytes) { const seed = cryptoCounter++; for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 17 + 29 + seed * 31) % 256; return bytes; },
  subtle: { async digest(algorithm, value) {
    assert.equal(algorithm, "SHA-256");
    const digest = createHash("sha256").update(Buffer.from(value)).digest();
    return digest.buffer.slice(digest.byteOffset, digest.byteOffset + digest.byteLength);
  } }
};
const remote = new Map(), artifacts = new Map();
const fetchImpl = async (url, init = {}) => {
  if (String(url).endsWith("/api/productions/trigger")) {
    const payload = JSON.parse(init.body);
    assert.match(init.headers.Authorization, /^Bearer [A-Za-z0-9_-]{64}$/);
    assert.ok(payload.productionId && payload.topic);
    return Response.json({ accepted: true, productionId: payload.productionId, topic: payload.topic }, { status: 202 });
  }
  if (String(url).startsWith("data:")) return new Response(Uint8Array.from(atob(String(url).split(",")[1]), char => char.charCodeAt(0)), { headers: { "Content-Type": "image/png" } });
  calls.push({ url, init });
  const match = url.match(/productions\/([^/]+)\/(checkpoint|artifacts)(?:\?(.*))?$/);
  assert.ok(match);
  const [, id, resource, query] = match;
  const auth = init.headers.Authorization;
  assert.match(auth, /^Bearer [A-Za-z0-9_-]{64}$/);
  if (resource === "checkpoint") {
    if (init.method === "GET") {
      const record = remote.get(id);
      return record ? Response.json(record) : Response.json({ id, status: "pending", revision: 0, checkpoint: null, stages: [] });
    }
    assert.equal(init.method, "PUT");
    const payload = JSON.parse(init.body);
    remote.set(id, { checkpoint: payload.checkpoint, stages: payload.stages });
    return Response.json({ id, revision: 1 });
  }
  if (init.method === "PUT") {
    const payload = JSON.parse(init.body);
    const bytes = Uint8Array.from(atob(payload.dataBase64), char => char.charCodeAt(0));
    artifacts.set(id + ":" + payload.artifactId, {
      artifact_id: payload.artifactId, mime_type: payload.mimeType,
      data_base64: payload.dataBase64, byte_length: bytes.byteLength,
      sha256: createHash("sha256").update(payload.dataBase64).digest("hex")
    });
    return Response.json({ id, artifactId: payload.artifactId, byteLength: bytes.byteLength });
  }
  const artifactId = new URLSearchParams(query).get("artifactId");
  const artifact = artifacts.get(id + ":" + artifactId);
  return artifact ? Response.json(artifact) : Response.json({ error: "not found" }, { status: 404 });
};

const recovery = createRemoteProductionRecovery({
  baseUrl: "https://worker.example.workers.dev/",
  storage, fetchImpl, cryptoImpl: fakeCrypto
});
assert.equal(await recovery.load("Tema de prueba"), null);
const state = {
  version: 1, runId: "run-1", status: "running", currentStage: "visuals",
  completed: ["plan", "director"], outputs: { plan: { ok: true }, director: { ok: true } },
  attempts: { plan: 1, director: 1, visuals: 2 }, error: null,
  context: { topic: "Tema de prueba" }, updatedAt: new Date().toISOString()
};
const sourceProject = {
  topic: "Tema de prueba", plan: "Storyboard", data: { story: [{ title: "Escena 1" }] },
  images: [{ src: "data:image/png;base64,AQIDBA==", shot: "wide", sceneIndex: 0 }],
  audio: new Blob([new Uint8Array([8, 7, 6, 5])], { type: "audio/webm" }),
  audioDuration: 2.5, timeline: [{ seconds: 2.5 }]
};
const remoteProject = await recovery.saveProject("Tema de prueba", sourceProject);
assert.equal(remoteProject.images[0].src, null);
assert.ok(remoteProject.images[0].remoteMedia);
assert.equal(remoteProject.audio, null);
assert.ok(remoteProject.remoteMedia.audio);
state.projectSnapshot = remoteProject;
const saved = await recovery.save(state);
assert.equal(saved.revision, 1);
const loaded = await recovery.load("Tema de prueba");
assert.deepEqual(loaded, state);
const restoredProject = await recovery.loadProject("Tema de prueba", loaded.projectSnapshot);
assert.equal(restoredProject.images[0].src, "data:image/png;base64,AQIDBA==");
assert.deepEqual([...new Uint8Array(await restoredProject.audio.arrayBuffer())], [8, 7, 6, 5]);
assert.equal(restoredProject.audio.type, "audio/webm");
const stored = [...remote.values()][0];
assert.deepEqual(stored.stages.map(stage => stage.status), [
  "completed", "completed", "running", "pending", "pending", "pending", "pending"
]);

const media = new Blob([new Uint8Array([0, 1, 2, 3, 254, 255])], { type: "audio/webm" });
const manifest = await recovery.saveMedia("Tema de prueba", "voice-track", media);
assert.equal(manifest.byteLength, 6);
assert.equal(manifest.mimeType, "audio/webm");
assert.equal(manifest.chunks.length, 1);
const restored = await recovery.loadMedia("Tema de prueba", manifest);
assert.equal(restored.type, "audio/webm");
assert.deepEqual([...new Uint8Array(await restored.arrayBuffer())], [0, 1, 2, 3, 254, 255]);
const largeVideo = new Blob([new Uint8Array(3 * 1024 * 1024 + 7).fill(23)], { type: "video/mp4" });
const largeManifest = await recovery.saveMedia("Tema de prueba", "large-render", largeVideo);
assert.equal(largeManifest.chunks.length, 2, "A large MP4 must be split below the Durable Object's per-artifact limit.");
assert.equal(largeManifest.chunks[0].byteLength, 3 * 1024 * 1024);
assert.equal(largeManifest.chunks[1].byteLength, 7);
const largeRestored = await recovery.loadMedia("Tema de prueba", largeManifest);
assert.equal(largeRestored.size, largeVideo.size);
assert.equal(largeRestored.type, "video/mp4");
assert.deepEqual(new Uint8Array(await largeRestored.arrayBuffer()), new Uint8Array(await largeVideo.arrayBuffer()));
const topicIdentity = JSON.parse(records.get("jai.remote-production.v1:Tema de prueba"));
const firstChunkKey = topicIdentity.id + ":" + largeManifest.chunks[0].artifactId;
const originalChunk = artifacts.get(firstChunkKey);
const corruptedBase64 = (originalChunk.data_base64[0] === "A" ? "B" : "A") + originalChunk.data_base64.slice(1);
artifacts.set(firstChunkKey, { ...originalChunk, data_base64: corruptedBase64 });
await assert.rejects(() => recovery.loadMedia("Tema de prueba", largeManifest), /SHA-256/);
artifacts.set(firstChunkKey, originalChunk);
await assert.rejects(() => recovery.loadMedia("Tema de prueba", { ...manifest, byteLength: 99 }), /tamaño total/);
await assert.rejects(() => recovery.saveMedia("Tema de prueba", "../bad", media), /Identificador/);
assert.equal(records.size, 1, "The capability token and production ID must persist for recovery after reload.");
assert.throws(() => createRemoteProductionRecovery({ baseUrl: "http://insecure.example", storage, fetchImpl, cryptoImpl: fakeCrypto }), /HTTPS/);
const activation = await recovery.trigger("Tema de activación", { ...sourceProject, topic: "Tema de activación" });
assert.equal(activation.accepted, true);
assert.equal(activation.topic, "Tema de activación");
assert.ok(activation.productionId);
assert.equal(remote.get(activation.productionId).checkpoint.status, "pending", "Runner dispatch must create a resumable remote checkpoint first.");
assert.ok(remote.get(activation.productionId).checkpoint.projectSnapshot.remoteMedia.audio, "Runner activation must upload the current narration before dispatch.");
assert.ok(remote.get(activation.productionId).checkpoint.projectSnapshot.images[0].remoteMedia, "Runner activation must upload current images before dispatch.");
const runnerIdentity = { id: "jai_runner_resume_12345678", token: "a".repeat(31) + "-_" + "b".repeat(31) };
const runnerTopic = "Autonomous runner resume";
const runnerStorageRecords = new Map([[
  "jai.remote-production.v1:" + runnerTopic,
  JSON.stringify(runnerIdentity)
]]);
const runnerStorage = {
  getItem(key) { return runnerStorageRecords.get(key) || null; },
  setItem(key, value) { runnerStorageRecords.set(key, value); }
};
const runnerCheckpoint = { status: "pending", context: { topic: runnerTopic }, completed: [], outputs: {}, attempts: {} };
remote.set(runnerIdentity.id, { checkpoint: runnerCheckpoint, stages: [] });
const runnerRecovery = createRemoteProductionRecovery({
  baseUrl: "https://worker.example.workers.dev/",
  storage: runnerStorage, fetchImpl, cryptoImpl: fakeCrypto
});
assert.deepEqual(await runnerRecovery.load(runnerTopic), runnerCheckpoint,
  "The autonomous runner must reuse its URL-safe callback credential and original production identity.");
assert.deepEqual(JSON.parse(runnerStorageRecords.get("jai.remote-production.v1:" + runnerTopic)), runnerIdentity,
  "A valid URL-safe runner credential must not be silently replaced with a browser-generated identity.");

// A stalled Worker request must abort deterministically rather than hold an
// orchestration checkpoint load/save promise forever.
let timeoutSignal = null;
const timeoutRecovery = createRemoteProductionRecovery({
  baseUrl: "https://worker.example.workers.dev",
  storage: runnerStorage, cryptoImpl: fakeCrypto, requestTimeoutMs: 1000,
  fetchImpl: async (_url, init = {}) => {
    timeoutSignal = init.signal;
    return new Promise((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })), { once: true });
    });
  }
});
await assert.rejects(
  () => timeoutRecovery.load(runnerTopic),
  error => error?.name === "TimeoutError" && error?.code === "REMOTE_REQUEST_TIMEOUT"
);
assert.equal(timeoutSignal?.aborted, true, "A stalled remote request must receive an AbortSignal when its deadline expires.");
console.log("Remote production recovery, bounded requests and chunked media contract: PASS");
