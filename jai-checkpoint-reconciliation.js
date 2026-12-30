(function installJaiRecoveryReconciliation(root) {
  "use strict";
  const STAGES = Object.freeze(["plan", "director", "visuals", "inspection", "narration", "timeline", "render"]);
  const has = (value, key) => Object.prototype.hasOwnProperty.call(value || {}, key);
  const topicOf = state => String(state?.context?.topic || "").trim();

  function completedPrefix(state) {
    const completed = Array.isArray(state?.completed) ? state.completed : [];
    const outputs = state?.outputs && typeof state.outputs === "object" ? state.outputs : {};
    let length = 0;
    for (let index = 0; index < STAGES.length; index++) {
      const stage = STAGES[index];
      /* Completion is an ordered, contiguous prefix. Do not normalize a
         malformed list such as ["plan", "visuals"] into skipped work. */
      if (completed[index] !== stage || !has(outputs, stage) || outputs[stage] == null) break;
      length++;
    }
    return length;
  }

  function attemptCount(state, stage) {
    const value = Number(state?.attempts?.[stage]);
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  }

  function statusRank(state, completed) {
    if (completed === STAGES.length && state?.status === "completed") return 4;
    if (state?.status === "failed") return 3;
    if (state?.status === "waiting_retry") return 2;
    if (state?.status === "running") return 1;
    return 0;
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
    const nextStage = localPrefix < STAGES.length ? STAGES[localPrefix] : null;
    const localAttempts = nextStage ? attemptCount(local, nextStage) : 0;
    const remoteAttempts = nextStage ? attemptCount(remote, nextStage) : 0;
    /* Attempt counters are evidence only for the same next stage. A stray
       counter on another stage, or a retry after all stages completed, cannot
       replace the local state. Wall-clock timestamps are never authoritative. */
    const remoteAttemptWins = !!nextStage && remote.currentStage === nextStage && remoteAttempts > localAttempts;
    const localAttemptWins = !!nextStage && local.currentStage === nextStage && localAttempts > remoteAttempts;
    const remoteStatusRank = statusRank(remote, remotePrefix);
    const localStatusRank = statusRank(local, localPrefix);
    /* At equal durable progress and retry count, a terminal result must beat
       an older running copy. This preserves failed/completed transitions even
       when both replicas have the same completed prefix and attempt number. */
    const remoteTerminalWins = remoteStatusRank > localStatusRank;
    const remoteWins = remotePrefix > localPrefix ||
      (remotePrefix === localPrefix && remoteAttemptWins) ||
      (remotePrefix === localPrefix && !localAttemptWins && remoteAttempts === localAttempts && remoteTerminalWins);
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
      if (!has(source.outputs, stage) || source.outputs[stage] == null) break;
      completed.push(stage);
      outputs[stage] = source.outputs[stage];
    }

    const attempts = { ...(remote.attempts || {}), ...(local.attempts || {}) };
    for (const stage of STAGES) {
      attempts[stage] = Math.max(attemptCount(local, stage), attemptCount(remote, stage));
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
