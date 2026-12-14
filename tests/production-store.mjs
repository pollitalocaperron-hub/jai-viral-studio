import assert from "node:assert/strict";
import { ProductionStore } from "../production-store.js";

const state = { production: null, stages: [], artifacts: [] };
const sql = { exec(statement, ...args) {
  if (statement.startsWith("CREATE TABLE")) return { toArray: () => [] };
  if (statement.startsWith("SELECT token_hash")) return { toArray: () => state.production ? [{ token_hash: state.production.token_hash }] : [] };
  if (statement.startsWith("INSERT INTO production (")) {
    const [id, token_hash, status, checkpoint_json, created_at, updated_at] = args;
    state.production = { id, token_hash, status, checkpoint_json, revision: 1, created_at, updated_at };
  } else if (statement.startsWith("UPDATE production SET status")) {
    const [status, checkpoint_json, updated_at] = args;
    Object.assign(state.production, { status, checkpoint_json, revision: state.production.revision + 1, updated_at });
  } else if (statement.startsWith("INSERT INTO production_stages")) {
    const [production_id, stage, status, attempts, updated_at, detail_json] = args;
    state.stages = state.stages.filter(item => item.stage !== stage);
    state.stages.push({ production_id, stage, status, attempts, updated_at, detail_json });
  } else if (statement.startsWith("SELECT revision")) return { toArray: () => [{ revision: state.production.revision }] };
  else if (statement.startsWith("SELECT id, status, checkpoint_json")) return { toArray: () => state.production ? [state.production] : [] };
  else if (statement.startsWith("SELECT stage, status")) return { toArray: () => state.stages };
  else if (statement.startsWith("INSERT INTO production_artifacts")) {
    const [production_id, artifact_id, mime_type, data_base64, byte_length, digest, created_at] = args;
    state.artifacts = state.artifacts.filter(item => item.artifact_id !== artifact_id);
    state.artifacts.push({ production_id, artifact_id, mime_type, data_base64, byte_length, sha256: digest, created_at });
  } else if (statement.startsWith("SELECT artifact_id")) {
    const [production_id, artifact_id] = args;
    return { toArray: () => state.artifacts.filter(item => item.production_id === production_id && item.artifact_id === artifact_id) };
  }
  return { toArray: () => [] };
} };
const runnerSecret = "b".repeat(64);
const store = new ProductionStore({ storage: { sql } }, { JAI_RUNNER_CALLBACK_SECRET: runnerSecret });
const token = "a".repeat(40);
const auth = { Authorization: "Bearer " + token, "Content-Type": "application/json" };
const url = "https://store.internal/production_123/checkpoint";

let response = await store.fetch(new Request(url, { method: "GET", headers: auth }));
assert.equal(response.status, 200, "A first-load checkpoint lookup must return an explicit empty state.");
const empty = await response.json();
assert.equal(empty.id, "production_123");
assert.equal(empty.checkpoint, null);
assert.deepEqual(empty.stages, []);
assert.equal(empty.revision, 0);

response = await store.fetch(new Request(url, { method: "PUT", headers: auth, body: JSON.stringify({
  status: "pending", checkpoint: { currentStage: "director", cursor: 4 },
  stages: [{ name: "plan", status: "completed" }, { name: "director", status: "completed" }, { name: "visuals", status: "pending" }, { name: "inspection", status: "pending" }, { name: "narration", status: "pending" }, { name: "timeline", status: "pending" }, { name: "render", status: "pending" }]
}) }));
assert.equal(response.status, 200);
assert.equal((await response.json()).revision, 1);

response = await store.fetch(new Request(url, { method: "GET", headers: auth }));
assert.equal(response.status, 200);
const saved = await response.json();
assert.equal(saved.checkpoint.currentStage, "director");
assert.equal(saved.stages.length, 7);
assert.deepEqual(saved.stages.map(stage => stage.name), ["plan", "director", "visuals", "inspection", "narration", "timeline", "render"]);

response = await store.fetch(new Request(url, { method: "GET", headers: { Authorization: "Bearer " + "c".repeat(64) } }));
assert.equal(response.status, 403, "A different capability token must not read the production.");
response = await store.fetch(new Request(url, { method: "GET", headers: { "X-JAI-Worker-Internal": runnerSecret } }));
assert.equal(response.status, 200, "The protected internal runner may read its assigned production without exposing the browser capability token.");
response = await store.fetch(new Request(url, { method: "GET", headers: { "X-JAI-Worker-Internal": "d".repeat(64) } }));
assert.equal(response.status, 401, "An incorrect internal runner secret must be rejected.");

response = await store.fetch(new Request(url, { method: "PUT", headers: auth, body: JSON.stringify({
  status: "pending", checkpoint: { currentStage: "director", cursor: 5 },
  stages: [{ name: "director", status: "running", attempts: 1 }]
}) }));
assert.equal(response.status, 200);
assert.equal((await response.json()).revision, 2);

const artifactUrl = "https://store.internal/production_123/artifacts";
response = await store.fetch(new Request(artifactUrl, { method: "PUT", headers: auth, body: JSON.stringify({
  artifactId: "preview-frame", mimeType: "image/png", dataBase64: "AQID"
}) }));
assert.equal(response.status, 200);
const artifact = await response.json();
assert.equal(artifact.byteLength, 3);
assert.equal(artifact.sha256.length, 64);

response = await store.fetch(new Request(artifactUrl + "?artifactId=preview-frame", { headers: auth }));
assert.equal(response.status, 200);
assert.equal((await response.json()).data_base64, "AQID");

response = await store.fetch(new Request(url, { method: "PUT", headers: auth, body: JSON.stringify({
  status: "unknown", checkpoint: {}, stages: [{ name: "render", status: "imaginary" }]
}) }));
assert.equal(response.status, 400, "Unknown stage states must be rejected.");
console.log("Production durable-store contract: PASS");
