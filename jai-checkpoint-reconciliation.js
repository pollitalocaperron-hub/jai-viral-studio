(function installJaiRecoveryReconciliation(root) {
  "use strict";
  const STAGES = Object.freeze(["plan", "director", "visuals", "inspection", "narration", "timeline", "render"]);
  const has = (value, key) => Object.prototype.hasOwnProperty.call(value || {}, key);
  const topicOf = state => String(state?.context?.topic || "").trim();

  function completedPrefix(state) {
    const completed = new Set(Array.isArray(state?.completed) ? state.completed : []);
    const outputs = state?.outputs && typeof state.outputs === "object" ? state.outputs : {};
    let length = 0;
    for (const stage of STAGES) {
      if (!completed.has(stage) || !has(outputs, stage) || outputs[stage] === undefined) break;
      length++;
    }
    return length;
  }

  function reconcile(local, remote, expectedTopic = "") {
    if (!local) {
      if (!remote) return null;
      const expected = String(expectedTopic || "").trim();
      return !expected || topicOf(remote) === expected ? remote : null;
    }
    if (!remote) return local;
    const topic = String(expectedTopic || "").trim();
    /* With an expected project identity, an absent topic is unknown, not a match. */
    const localMatches = !topic || topicOf(local) === topic;
    const remoteMatches = !topic || topicOf(remote) === topic;
    if (!localMatches && remoteMatches) return remote;
    if (localMatches && !remoteMatches) return local;
    if (!localMatches && !remoteMatches) return local;

    /* A run ID is an execution boundary. Wall-clock timestamps cannot bridge it. */
    if (!local.runId || local.runId !== remote.runId) return local;

    const localPrefix = completedPrefix(local);
    const remotePrefix = completedPrefix(remote);
    const nextStage = STAGES[Math.min(localPrefix, STAGES.length - 1)];
    const localAttempts = Math.max(0, Number(local.attempts?.[nextStage]) || 0);
    const remoteAttempts = Math.max(0, Number(remote.attempts?.[nextStage]) || 0);
    /* Progress and explicit attempt counters are monotonic evidence; updatedAt is not. */
    const remoteWins = remotePrefix > localPrefix ||
      (remotePrefix === localPrefix && remoteAttempts > localAttempts);
    const winner = remoteWins ? remote : local;

    const outputs = {};
    const completed = [];
    for (let index = 0; index < STAGES.length; index++) {
      const stage = STAGES[index];
      const localDone = index < localPrefix;
      const remoteDone = index < remotePrefix;
      if (!localDone && !remoteDone) break;
      /* A local committed output is immutable during reconciliation. Remote can
         fill only stages that are genuinely ahead of the local durable prefix. */
      const source = localDone ? local : remote;
      if (!has(source.outputs, stage) || source.outputs[stage] === undefined) break;
      completed.push(stage);
      outputs[stage] = source.outputs[stage];
    }

    const attempts = { ...(remote.attempts || {}), ...(local.attempts || {}) };
    for (const stage of STAGES) {
      attempts[stage] = Math.max(0, Number(local.attempts?.[stage]) || 0, Number(remote.attempts?.[stage]) || 0);
    }
    const result = { ...winner, completed, outputs, attempts };
    if (remote.remoteRender && (!local.remoteRender || remoteWins)) result.remoteRender = remote.remoteRender;
    else if (local.remoteRender) result.remoteRender = local.remoteRender;
    if (result.status === "completed" && completed.length !== STAGES.length) {
      result.status = "running";
      result.error = null;
    }
    return result;
  }

  function reconcileLocalFirst(localCheckpoint, remoteCheckpoint, expectedTopic = "") {
    return reconcile(localCheckpoint, remoteCheckpoint, expectedTopic);
  }

  root.JAIRecoveryReconciliation = Object.freeze({ stages: STAGES, completedPrefix, reconcile, reconcileLocalFirst });
})(globalThis);
