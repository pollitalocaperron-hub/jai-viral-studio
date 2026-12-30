import assert from "node:assert/strict";
import { createProductionOrchestrator, PRODUCTION_STAGES } from "../jai-production-orchestrator.js";

const makeStages = (handlers, calls) => PRODUCTION_STAGES.map(name => ({
  name,
  run: async args => { calls[name] = (calls[name] || 0) + 1; return handlers[name] ? handlers[name](args) : { ok: true, output: name + "-output" }; }
}));
const memory = () => {
  let value = null;
  return { load: async () => value && structuredClone(value), save: async next => { value = structuredClone(next); }, get: () => structuredClone(value) };
};
const build = (handlers, calls, store, options = {}) => createProductionOrchestrator({ stages: makeStages(handlers, calls), loadCheckpoint: store.load, saveCheckpoint: store.save, ...options });

// 1. Simulated full flow completes and checkpoints every stage.
{
  const calls = {}, store = memory(), orchestrator = build({}, calls, store);
  const result = await orchestrator.run({ resume: false });
  assert.equal(result.ok, true);
  assert.deepEqual(result.state.completed, PRODUCTION_STAGES);
  assert.equal(result.state.status, "completed");
  assert.equal(Object.values(calls).reduce((a, b) => a + b, 0), PRODUCTION_STAGES.length);
}

// 2. Mid-flow failure preserves completed work and outputs.
{
  const calls = {}, store = memory();
  const result = await build({ narration: () => { throw new Error("fixture network failure"); } }, calls, store).run({ resume: false });
  assert.equal(result.ok, false);
  assert.equal(result.state.status, "failed");
  assert.deepEqual(result.state.completed, ["plan", "director", "visuals", "inspection"]);
  assert.equal(result.state.outputs.visuals, "visuals-output");
  assert.equal(store.get().error.stage, "narration");
}

// 3. Resume starts at the first incomplete stage without rerunning completed work.
{
  const calls = {}, store = memory();
  await build({ narration: () => { throw new Error("temporary"); } }, calls, store).run({ resume: false });
  const resumed = await build({}, calls, store).run({ resume: true });
  assert.equal(resumed.ok, true);
  for (const name of ["plan", "director", "visuals", "inspection"]) assert.equal(calls[name], 1, name + " must not rerun");
  assert.equal(calls.narration, 2);
  assert.equal(resumed.state.status, "completed");
}

// 4. HTTP 429 stops immediately; a later explicit resume makes exactly one new attempt.
{
  const calls = {}, store = memory();
  let clock = 1000;
  const options = { nowMs: () => clock };
  const limited = await build({ director: () => { throw Object.assign(new Error("rate limit"), { status: 429, retryAfterSeconds: 30 }); } }, calls, store, options).run({ resume: false });
  assert.equal(limited.state.status, "waiting_retry");
  assert.equal(calls.director, 1);
  assert.equal(calls.visuals || 0, 0);
  const tooEarly = await build({}, calls, store, options).run({ resume: true });
  assert.equal(tooEarly.state.status, "waiting_retry");
  assert.match(tooEarly.error.message, /No se realizó ninguna llamada/);
  assert.equal(calls.director, 1, "Resume before Retry-After must not repeat the provider call");
  clock += 30000;
  const resumed = await build({}, calls, store, options).run({ resume: true });
  assert.equal(resumed.ok, true);
  assert.equal(calls.plan, 1);
  assert.equal(calls.director, 2);
}

// 4b. Transient 5xx failures are checkpointed with a retry window and resume only the failed stage.
{
  const calls = {}, store = memory();
  let clock = 10000;
  const options = { nowMs: () => clock };
  const failed = await build({
    director: () => { throw Object.assign(new Error("Gemini temporarily unavailable"), { status: 503, retryAfterSeconds: 20 }); }
  }, calls, store, options).run({ resume: false });
  assert.equal(failed.state.status, "waiting_retry");
  assert.equal(failed.state.error.status, 503);
  assert.equal(failed.state.error.retryAfterSeconds, 20);
  assert.deepEqual(failed.state.completed, ["plan"]);
  const early = await build({}, calls, store, options).run({ resume: true });
  assert.equal(early.state.status, "waiting_retry");
  assert.equal(early.error.status, 503);
  assert.equal(calls.director, 1, "A 503 retry must not run before its persisted retryAt");
  clock += 20000;
  const resumed = await build({}, calls, store, options).run({ resume: true });
  assert.equal(resumed.ok, true);
  assert.equal(calls.plan, 1, "Completed stages must remain checkpointed during a 503 pause");
  assert.equal(calls.director, 2);
  assert.equal(resumed.state.status, "completed");
}

// 5. A checkpoint missing a completed stage output must rerun from that stage.
{
  const calls = {}, store = memory();
  await build({ narration: () => { throw new Error("pause for checkpoint test"); } }, calls, store).run({ resume: false });
  const corrupted = store.get();
  delete corrupted.outputs.visuals;
  corrupted.outputs.render = "stale-render-output";
  await store.save(corrupted);
  const resumed = await build({}, calls, store).run({ resume: true });
  assert.equal(resumed.ok, true);
  assert.equal(calls.plan, 1, "Valid earlier stage must remain checkpointed");
  assert.equal(calls.director, 1, "Valid director output must remain checkpointed");
  assert.equal(calls.visuals, 2, "Stage with missing output must rerun");
  assert.equal(calls.inspection, 2, "Downstream stages must rerun after checkpoint repair");
  assert.equal(resumed.state.outputs.render, "render-output", "Stale downstream output must be discarded");
}

// 5. Invalid Retry-After values must never permit an early retry.
{
  for (const invalidDelay of [-5, 0, Number.POSITIVE_INFINITY, Number.NaN]) {
    const calls = {}, store = memory();
    let clock = 5000;
    const result = await build({ director: () => { throw Object.assign(new Error("rate limited"), { status: 429, retryAfterSeconds: invalidDelay }); } }, calls, store, { nowMs: () => clock }).run({ resume: false });
    assert.equal(result.state.status, "waiting_retry");
    assert.equal(result.state.error.retryAfterSeconds, 30, String(invalidDelay) + " must use the safe 30-second fallback");
    const early = await build({}, calls, store, { nowMs: () => clock }).run({ resume: true });
    assert.equal(early.state.status, "waiting_retry");
    assert.equal(calls.director, 1, "Invalid Retry-After must not trigger a second provider call");
  }
}

// 5. A simulated visual inspection is never accepted as real QA.
{
  const calls = {}, store = memory();
  const result = await build({ inspection: () => ({ ok: true, inspection_mode: "simulated", output: { pass: true } }) }, calls, store).run({ resume: false });
  assert.equal(result.ok, false);
  assert.equal(result.state.status, "failed");
  assert.deepEqual(result.state.completed, ["plan", "director", "visuals"]);
  assert.equal(result.state.error.code, "SIMULATED_INSPECTION");
  assert.equal(calls.narration || 0, 0);
}

// 6. A different requested topic must not inherit another project's completed stages.
{
  const calls = {}, store = memory(), orchestrator = build({}, calls, store);
  const first = await orchestrator.run({ resume: false, context: { topic: "Tema A" } });
  assert.equal(first.ok, true);
  const second = await orchestrator.run({ resume: true, context: { topic: "Tema B" } });
  assert.equal(second.ok, true);
  assert.notEqual(second.state.runId, first.state.runId);
  for (const name of PRODUCTION_STAGES) assert.equal(calls[name], 2, name + " must run for the new topic");
  assert.equal(second.state.context.topic, "Tema B");
}



// 7. Concurrent start requests cannot launch a second production run.
{
  const calls = {}, store = memory();
  let releaseFirst;
  const firstStage = new Promise(resolve => { releaseFirst = resolve; });
  const handlers = { plan: async () => { await firstStage; return { ok: true, output: "plan-output" }; } };
  const orchestrator = build(handlers, calls, store);
  const firstRun = orchestrator.run({ resume: false });
  await new Promise(resolve => setImmediate(resolve));
  await assert.rejects(
    () => orchestrator.run({ resume: true }),
    /Ya existe una producción en ejecución/
  );
  assert.equal(calls.plan, 1, "Concurrent request must not invoke the first stage twice");
  releaseFirst();
  const completed = await firstRun;
  assert.equal(completed.ok, true);
  assert.equal(completed.state.status, "completed");
}



// 8. Resume without re-supplying context keeps the original production inputs.
{
  const calls = {}, store = memory();
  let receivedContext = null;
  const failed = await build({
    narration: () => { throw new Error("temporary"); }
  }, calls, store).run({ resume: false, context: { topic: "Historia del océano", language: "es-MX", format: "vertical" } });
  assert.equal(failed.ok, false);
  const stages = makeStages({}, calls).map(stage => stage.name === "narration"
    ? { ...stage, run: async args => { receivedContext = args.context; return { ok: true, output: "narration-output" }; } }
    : stage);
  const resumed = await createProductionOrchestrator({
    stages, loadCheckpoint: store.load, saveCheckpoint: store.save
  }).run({ resume: true });
  assert.equal(resumed.ok, true);
  assert.deepEqual(receivedContext, { topic: "Historia del océano", language: "es-MX", format: "vertical" });
}

// 9. A durable adapter can reconcile a remote checkpoint after writing the local seed.
{
  const calls = {};
  let persisted = null;
  const remoteCanonical = {
    version: 1, runId: "remote-existing-run", status: "failed", currentStage: "inspection",
    completed: ["plan", "director", "visuals"], outputs: {
      plan: "plan-output", director: "director-output", visuals: "visuals-output"
    }, attempts: { plan: 1, director: 1, visuals: 1, inspection: 1 },
    error: { stage: "inspection", code: "SIMULATED_INSPECTION", message: "QA stop" },
    context: { topic: "Tema remoto" }, updatedAt: new Date().toISOString()
  };
  const orchestrator = createProductionOrchestrator({
    stages: makeStages({}, calls),
    loadCheckpoint: async () => null,
    saveCheckpoint: async state => {
      // The first local durable write must occur before the adapter waits for remote reconciliation.
      if (!persisted) persisted = structuredClone(state);
      if (!state.completed.length && !state.currentStage) return structuredClone(remoteCanonical);
      persisted = structuredClone(state);
      return structuredClone(state);
    }
  });
  const result = await orchestrator.run({ resume: true, context: { topic: "Tema remoto" } });
  assert.deepEqual(persisted.completed, PRODUCTION_STAGES, "The orchestrator must adopt and resume from the canonical remote checkpoint.");
  assert.equal(calls.plan || 0, 0, "Remote completed stages must not be repeated after reconciliation.");
  assert.equal(calls.inspection, 1, "Only the incomplete inspection stage should run.");
  assert.equal(result.ok, true);
  assert.equal(result.state.runId, "remote-existing-run");
}

console.log("Production orchestrator contract: 12 scenarios passed.");
