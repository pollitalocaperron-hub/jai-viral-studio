import assert from "node:assert/strict";
import { handleRequest } from "../worker.js";

const origin = "https://pollitalocaperron-hub.github.io";
const id = "jai_test-production-01";
const token = "a".repeat(64);
let stored = null;
const namespace = {
  idFromName(value) { assert.equal(value, id); return value; },
  get(value) {
    assert.equal(value, id);
    return { async fetch(request) {
      assert.equal(request.url, "https://production-store.internal/" + id + "/checkpoint");
      const auth = request.headers.get("Authorization");
      assert.equal(auth, "Bearer " + token);
      if (request.method === "PUT") {
        stored = await request.json();
        return Response.json({ id, revision: 1 });
      }
      if (!stored) return Response.json({ id, status: "pending", revision: 0, checkpoint: null, stages: [] });
      return Response.json({ id, checkpoint: stored.checkpoint, stages: stored.stages });
    } };
  }
};
const env = { ALLOWED_ORIGIN: origin, PRODUCTION_STORE: namespace };
const headers = { Origin: origin, Authorization: "Bearer " + token, "Content-Type": "application/json" };

let response = await handleRequest(new Request("https://worker.example.workers.dev/api/productions/" + id + "/checkpoint", {
  method: "PUT", headers, body: JSON.stringify({ status: "running", checkpoint: { runId: "run-1" }, stages: [] })
}), env);
assert.equal(response.status, 200);
assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin);

response = await handleRequest(new Request("https://worker.example.workers.dev/api/productions/" + id + "/checkpoint", {
  method: "GET", headers
}), env);
assert.equal(response.status, 200);
assert.deepEqual((await response.json()).checkpoint, { runId: "run-1" });

response = await handleRequest(new Request("https://worker.example.workers.dev/api/productions/" + id + "/checkpoint", {
  method: "GET", headers: { ...headers, Origin: "https://attacker.example" }
}), env);
assert.equal(response.status, 403, "Cross-origin requests must be rejected.");

response = await handleRequest(new Request("https://worker.example.workers.dev/api/productions/" + id + "/checkpoint", {
  method: "POST", headers
}), env);
assert.equal(response.status, 405, "Unsupported methods must be rejected.");

response = await handleRequest(new Request("https://worker.example.workers.dev/api/productions/" + id + "/checkpoint", {
  method: "GET", headers
}), { ALLOWED_ORIGIN: origin });
assert.equal(response.status, 503, "Missing Durable Object binding must fail closed.");
console.log("Worker remote checkpoint route contract: PASS");
