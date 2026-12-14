import assert from "node:assert/strict";
import { createRemoteProductionRecovery } from "../jai-remote-production-recovery.js";

const records = new Map();
const calls = [];
const storage = {
  getItem(key) { return records.get(key) || null; },
  setItem(key, value) { records.set(key, value); }
};
const fakeCrypto = { getRandomValues(bytes) { for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 17 + 29) % 256; return bytes; } };
const remote = new Map();
const fetchImpl = async (url, init) => {
  calls.push({ url, init });
  const id = url.match(/productions\/([^/]+)\/checkpoint$/)?.[1];
  assert.ok(id);
  const auth = init.headers.Authorization;
  assert.match(auth, /^Bearer [a-f0-9]{64}$/);
  if (init.method === "GET") {
    const record = remote.get(id);
    return record ? Response.json(record) : Response.json({ id, status: "pending", revision: 0, checkpoint: null, stages: [] });
  }
  assert.equal(init.method, "PUT");
  const payload = JSON.parse(init.body);
  remote.set(id, { checkpoint: payload.checkpoint, stages: payload.stages });
  return Response.json({ id, revision: 1 });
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
const saved = await recovery.save(state);
assert.equal(saved.revision, 1);
const loaded = await recovery.load("Tema de prueba");
assert.deepEqual(loaded, state);
const stored = [...remote.values()][0];
assert.deepEqual(stored.stages.map(stage => stage.status), [
  "completed", "completed", "running", "pending", "pending", "pending", "pending"
]);
assert.equal(calls.length, 3);
assert.equal(records.size, 1, "The capability token and production ID must persist for recovery after reload.");
assert.throws(() => createRemoteProductionRecovery({ baseUrl: "http://insecure.example", storage, fetchImpl, cryptoImpl: fakeCrypto }), /HTTPS/);
console.log("Remote production recovery client contract: PASS");
