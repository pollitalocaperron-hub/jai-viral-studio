import assert from "node:assert/strict";
import "../jai-checkpoint-reconciliation.js";

const { reconcile, reconcileLocalFirst, completedPrefix, stages } = globalThis.JAIRecoveryReconciliation;
const make = (overrides = {}) => ({
  version: 1,
  runId: "run-local",
  status: "running",
  currentStage: "visuals",
  completed: ["plan", "director"],
  outputs: { plan: { source: "plan" }, director: { source: "director" } },
  attempts: { plan: 1, director: 2, visuals: 1 },
  error: null,
  context: { topic: "Tema A" },
  updatedAt: "2026-12-30T10:00:00.000Z",
  ...overrides
});

// A remote checkpoint from another execution must never replace the local
// execution merely because its clock is ahead or its completed count is larger.
{
  const local = make({ runId: "local-run", updatedAt: "2026-12-30T08:00:00.000Z" });
  const staleRemote = make({
    runId: "remote-old-run",
    status: "completed",
    currentStage: null,
    completed: [...stages],
    outputs: Object.fromEntries(stages.map(name => [name, { source: "stale-remote" }])),
    updatedAt: "2027-12-30T08:00:00.000Z"
  });
  const chosen = reconcile(local, staleRemote, "Tema A");
  assert.equal(chosen.runId, "local-run");
  assert.deepEqual(chosen.completed, ["plan", "director"]);
  assert.equal(chosen.outputs.director.source, "director");
}

// For the same run, monotonic progress wins even when the lagging remote copy
// has a future timestamp caused by clock skew.
{
  const local = make({ completed: ["plan", "director", "visuals"], currentStage: "inspection",
    outputs: { plan: "p", director: "d", visuals: "v" }, updatedAt: "2026-12-30T10:00:00.000Z" });
  const staleRemote = make({ completed: ["plan"], currentStage: "director",
    outputs: { plan: "remote-p" }, updatedAt: "2030-01-01T00:00:00.000Z" });
  const chosen = reconcile(local, staleRemote, "Tema A");
  assert.deepEqual(chosen.completed, ["plan", "director", "visuals"]);
  assert.equal(chosen.outputs.director, "d");
  assert.equal(chosen.outputs.visuals, "v");
}

// The local-save adapter must pass IndexedDB first and the remote candidate second.
// A stale remote run with a newer wall clock and more stages cannot replace the local run.
{
  const local = make({ runId: "active-local-run", completed: ["plan", "director"],
    outputs: { plan: "local-plan", director: "local-director" }, updatedAt: "2026-12-30T10:00:00.000Z" });
  const staleRemote = make({ runId: "previous-remote-run", status: "completed", completed: [...stages],
    outputs: Object.fromEntries(stages.map(stage => [stage, "stale-" + stage])),
    updatedAt: "2035-12-30T10:00:00.000Z" });
  const chosen = reconcileLocalFirst(local, staleRemote, "Tema A");
  assert.equal(chosen.runId, "active-local-run");
  assert.deepEqual(chosen.completed, ["plan", "director"]);
  assert.equal(chosen.outputs.director, "local-director");
}

// A remote same-run checkpoint may contribute a genuinely committed later
// stage and its output without discarding the local checkpoint's earlier data.
{
  const local = make({ completed: ["plan"], currentStage: "director",
    outputs: { plan: "local-plan" }, attempts: { plan: 1, director: 1 } });
  const remote = make({ completed: ["plan", "director"], currentStage: "visuals",
    outputs: { plan: "remote-plan", director: "remote-director" }, attempts: { plan: 2, director: 3 } });
  const chosen = reconcile(local, remote, "Tema A");
  assert.deepEqual(chosen.completed, ["plan", "director"]);
  assert.equal(chosen.outputs.plan, "local-plan", "A later remote checkpoint must not overwrite an already committed local stage output.");
  assert.equal(chosen.outputs.director, "remote-director");
  assert.equal(chosen.attempts.plan, 2);
  assert.equal(chosen.attempts.director, 3);
}

// Completed counts alone are insufficient: gaps and missing outputs are not
// durable completion and must not skip the first incomplete stage.
{
  const malformed = make({ completed: ["plan", "visuals"], outputs: { plan: "p", visuals: "v" } });
  assert.equal(completedPrefix(malformed), 1);
  const chosen = reconcile(malformed, null, "Tema A");
  assert.equal(completedPrefix(chosen), 1, "A malformed checkpoint cannot claim progress beyond its first missing stage output.");
}

// Topic identity takes precedence over a checkpoint belonging to another
// project; a matching remote checkpoint can recover when local belongs elsewhere.
{
  const localOtherTopic = make({ context: { topic: "Tema anterior" } });
  const remoteExpectedTopic = make({ runId: "remote-topic-run", context: { topic: "Tema nuevo" } });
  assert.equal(reconcile(localOtherTopic, remoteExpectedTopic, "Tema nuevo").runId, "remote-topic-run");
  assert.equal(reconcile(localOtherTopic, remoteExpectedTopic, "Tema desconocido").runId, "run-local");
}

// No local state allows a valid remote checkpoint to bootstrap recovery.
{
  const remote = make({ runId: "remote-bootstrap" });
  assert.equal(reconcile(null, remote, "Tema A"), remote);
}


// Equal progress must not be resolved by device wall clocks. Local committed
// outputs and state win unless the remote checkpoint proves a higher attempt.
{
  const local = make({ completed: ["plan", "director"], currentStage: "visuals",
    outputs: { plan: "local-plan", director: "local-director" },
    attempts: { plan: 1, director: 1, visuals: 2 },
    updatedAt: "2026-12-30T10:00:00.000Z" });
  const skewedRemote = make({ completed: ["plan", "director"], currentStage: "visuals",
    outputs: { plan: "old-plan", director: "old-director" },
    attempts: { plan: 1, director: 1, visuals: 1 },
    updatedAt: "2040-01-01T00:00:00.000Z" });
  const chosen = reconcile(local, skewedRemote, "Tema A");
  assert.equal(chosen.outputs.plan, "local-plan");
  assert.equal(chosen.outputs.director, "local-director");
  assert.equal(chosen.currentStage, "visuals");
  assert.equal(chosen.attempts.visuals, 2);
}

// If a same-run remote checkpoint proves a later attempt on the active stage,
// its retry/error metadata may advance while local completed outputs stay intact.
{
  const local = make({ completed: ["plan"], currentStage: "director",
    outputs: { plan: "local-plan" }, attempts: { plan: 1, director: 1 } });
  const remote = make({ completed: ["plan"], currentStage: "director", status: "waiting_retry",
    outputs: { plan: "stale-plan" }, attempts: { plan: 1, director: 2 },
    error: { stage: "director", code: "HTTP_429", retryable: true } });
  const chosen = reconcile(local, remote, "Tema A");
  assert.equal(chosen.status, "waiting_retry");
  assert.equal(chosen.error.code, "HTTP_429");
  assert.equal(chosen.outputs.plan, "local-plan");
  assert.equal(chosen.attempts.director, 2);
}

// A checkpoint with no project identity cannot displace a checkpoint for the
// requested topic, nor can it bootstrap a project when identity is required.
{
  const local = make({ context: {} });
  const remote = make({ runId: "topic-bound-remote", context: { topic: "Tema A" } });
  assert.equal(reconcile(local, remote, "Tema A").runId, "topic-bound-remote");
  const unidentified = make({ runId: "unidentified-remote", context: {} });
  assert.equal(reconcile(null, unidentified, "Tema A"), null,
    "A remote bootstrap without the requested project identity must be rejected.");
}

// Completed stages must be an ordered contiguous prefix, not a set.
{
  const outOfOrder = make({ completed: ["plan", "visuals", "director"],
    outputs: { plan: "p", visuals: "v", director: "d" } });
  assert.equal(completedPrefix(outOfOrder), 1,
    "Out-of-order completed stages must not be normalized into skipped work.");
  const nullOutput = make({ completed: ["plan"], outputs: { plan: null } });
  assert.equal(completedPrefix(nullOutput), 0,
    "A null stage output is not durable completion.");
}

// An attempt counter can advance state only for the active next stage.
{
  const local = make({ completed: ["plan"], currentStage: "director",
    outputs: { plan: "local-plan" }, attempts: { plan: 1, director: 1, visuals: 0 } });
  const wrongStageRemote = make({ completed: ["plan"], currentStage: "visuals",
    status: "waiting_retry", outputs: { plan: "remote-plan" },
    attempts: { plan: 1, director: 9, visuals: 1 },
    error: { stage: "visuals", code: "UNRELATED_RETRY" } });
  const chosen = reconcile(local, wrongStageRemote, "Tema A");
  assert.equal(chosen.currentStage, "director");
  assert.equal(chosen.status, "running");
  assert.equal(chosen.outputs.plan, "local-plan");
  assert.equal(chosen.attempts.director, 9, "Attempt telemetry is merged monotonically without allowing an unrelated stage to win.");
}

// Once every stage is complete, a stray retry counter cannot regress completion.
{
  const local = make({ status: "completed", currentStage: null, completed: [...stages],
    outputs: Object.fromEntries(stages.map(stage => [stage, "local-" + stage])),
    attempts: { render: 1 } });
  const remote = make({ status: "waiting_retry", currentStage: "render", completed: [...stages],
    outputs: Object.fromEntries(stages.map(stage => [stage, "remote-" + stage])),
    attempts: { render: 2 }, error: { stage: "render", code: "STALE_RETRY" } });
  const chosen = reconcile(local, remote, "Tema A");
  assert.equal(chosen.status, "completed");
  assert.equal(chosen.currentStage, null);
  assert.equal(chosen.outputs.render, "local-render");
}

// Invalid numeric attempt counters are ignored rather than propagated.
{
  const local = make({ completed: ["plan"], currentStage: "director",
    outputs: { plan: "local-plan" }, attempts: { director: 1 } });
  const remote = make({ completed: ["plan"], currentStage: "director",
    outputs: { plan: "remote-plan" }, attempts: { director: Number.POSITIVE_INFINITY } });
  const chosen = reconcile(local, remote, "Tema A");
  assert.equal(chosen.attempts.director, 1);
  assert.equal(chosen.outputs.plan, "local-plan");
}

// A local terminal failure must not be downgraded to the older remote
// running state when both replicas have the same completed prefix and attempts.
{
  const localFailure = make({ status: "failed", currentStage: "inspection",
    completed: ["plan", "director", "visuals"],
    outputs: { plan: "p", director: "d", visuals: "v" },
    attempts: { plan: 1, director: 1, visuals: 1, inspection: 1 },
    error: { stage: "inspection", code: "SIMULATED_INSPECTION" } });
  const staleRemoteRunning = make({ status: "running", currentStage: "inspection",
    completed: ["plan", "director", "visuals"],
    outputs: { plan: "p", director: "d", visuals: "v" },
    attempts: { plan: 1, director: 1, visuals: 1, inspection: 1 } });
  const chosen = reconcileLocalFirst(localFailure, staleRemoteRunning, "Tema A");
  assert.equal(chosen.status, "failed");
  assert.equal(chosen.error.code, "SIMULATED_INSPECTION");
  assert.deepEqual(chosen.completed, ["plan", "director", "visuals"]);
}

// A remote terminal failure can recover over a stale local running copy with
// equal progress, but only when it does not contradict a newer retry attempt.
{
  const localRunning = make({ status: "running", currentStage: "inspection",
    completed: ["plan", "director", "visuals"],
    outputs: { plan: "p", director: "d", visuals: "v" },
    attempts: { plan: 1, director: 1, visuals: 1, inspection: 1 } });
  const remoteFailure = make({ status: "failed", currentStage: "inspection",
    completed: ["plan", "director", "visuals"],
    outputs: { plan: "p", director: "d", visuals: "v" },
    attempts: { plan: 1, director: 1, visuals: 1, inspection: 1 },
    error: { stage: "inspection", code: "SIMULATED_INSPECTION" } });
  assert.equal(reconcile(localRunning, remoteFailure, "Tema A").status, "failed");

  const newerLocalRetry = { ...localRunning, attempts: { ...localRunning.attempts, inspection: 2 } };
  const chosen = reconcile(newerLocalRetry, remoteFailure, "Tema A");
  assert.equal(chosen.status, "running", "A strictly newer retry attempt outranks an older terminal checkpoint.");
  assert.equal(chosen.attempts.inspection, 2);
}

// A completed run remains completed over a stale same-run retry state.
{
  const localComplete = make({ status: "completed", currentStage: null, completed: [...stages],
    outputs: Object.fromEntries(stages.map(stage => [stage, "local-" + stage])) });
  const remoteRetry = make({ status: "waiting_retry", currentStage: "render", completed: [...stages],
    outputs: Object.fromEntries(stages.map(stage => [stage, "remote-" + stage])),
    error: { stage: "render", code: "STALE_RETRY" } });
  const chosen = reconcileLocalFirst(localComplete, remoteRetry, "Tema A");
  assert.equal(chosen.status, "completed");
  assert.equal(chosen.outputs.render, "local-render");
}

console.log("Checkpoint reconciliation contract: 17 scenarios passed.");
