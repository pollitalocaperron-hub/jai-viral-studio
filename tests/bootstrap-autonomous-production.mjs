import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";

let worker = String(process.env.JAI_REMOTE_WORKER_URL || "");
while (worker.endsWith("/")) worker = worker.slice(0, -1);
const topicFile = String(process.env.JAI_PRODUCTION_TOPIC_FILE || "tests/triggers/autonomous-production-runner");
const token = String(process.env.JAI_RUNNER_CALLBACK_SECRET || "");
const runId = String(process.env.GITHUB_RUN_ID || "");
const topic = fs.readFileSync(topicFile, "utf8").trim();

assert.ok(worker.startsWith("https://"), "A protected HTTPS development Worker URL is required.");
assert.match(token, /^[A-Za-z0-9_-]{64}$/, "The protected runner capability must contain exactly 64 URL-safe characters.");
assert.ok(topic.length > 0 && topic.length <= 300, "The autonomous production topic must contain 1-300 characters.");
assert.ok(Number.isSafeInteger(Number(runId)) && Number(runId) > 0, "A GitHub Actions run ID is required.");

const productionId = "jai_auto_" + runId + "_" + crypto.randomBytes(8).toString("hex");
const checkpoint = {
  version: 1,
  runId: "first-autonomous-production-" + runId,
  status: "pending",
  currentStage: null,
  completed: [],
  outputs: {},
  attempts: {},
  error: null,
  context: { topic },
  updatedAt: new Date().toISOString()
};
const stages = ["plan", "director", "visuals", "inspection", "narration", "timeline", "render"]
  .map(name => ({ name, status: "pending", attempts: 0 }));
const headers = {
  Authorization: "Bearer " + token,
  Origin: "https://pollitalocaperron-hub.github.io",
  "Content-Type": "application/json"
};

async function checkedJson(response, label, expectedStatus) {
  const body = await response.text();
  if (response.status !== expectedStatus) {
    throw new Error(label + " failed (HTTP " + response.status + "): " + body.slice(0, 700));
  }
  try { return JSON.parse(body); }
  catch { throw new Error(label + " returned invalid JSON."); }
}

await checkedJson(await fetch(worker + "/api/productions/" + productionId + "/checkpoint", {
  method: "PUT",
  headers,
  body: JSON.stringify({ status: "pending", checkpoint, stages })
}), "Remote checkpoint initialization", 200);

const activation = await checkedJson(await fetch(worker + "/api/productions/trigger", {
  method: "POST",
  headers,
  body: JSON.stringify({ topic, productionId })
}), "Autonomous runner activation", 202);

assert.equal(activation.accepted, true);
assert.equal(activation.productionId, productionId);
assert.ok(activation.commit, "The Worker must commit the runner queue record.");
console.log("PASS: remote checkpoint initialized for all seven production stages.");
console.log("PASS: protected Worker accepted the autonomous runner request.");
console.log(JSON.stringify({ topic, productionId, queueFile: activation.queueFile, queueCommit: activation.commit }));
