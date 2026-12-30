(function installJaiRecoveryReconciliation(root) {
  "use strict";
  const STAGES = Object.freeze(["plan", "director", "visuals", "inspection", "narration", "timeline", "render"]);
  const has = (value, key) => Object.prototype.hasOwnProperty.call(value || {}, key);
  const timestamp = value => { const parsed = Date.parse(value || ""); return Number.isFinite(parsed) ? parsed : 0; };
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
    if (!local) return remote || null;
    if (!remote) return local;
    const topic = String(expectedTopic || "").trim();
    const localMatches = !topic || !topicOf(local) || topicOf(local) === topic;
    const remoteMatches = !topic || !topicOf(remote) || topicOf(remote) === topic;
    if (!localMatches && remoteMatches) return remote;
    if (localMatches && !remoteMatches) return local;
    if (!localMatches && !remoteMatches) return local;

    /* Run IDs identify executions; timestamps from different devices cannot order them. */
    if (local.runId !== remote.runId) return local;

    const localPrefix = completedPrefix(local);
    const remotePrefix = completedPrefix(remote);
    const winner = remotePrefix > localPrefix ||
      (remotePrefix === localPrefix && timestamp(remote.updatedAt) > timestamp(local.updatedAt))
      ? remote : local;

    const outputs = {};
    const completed = [];
    for (let index = 0; index < STAGES.length; index++) {
      const stage = STAGES[index];
      const localDone = index < localPrefix;
      const remoteDone = index < remotePrefix;
      if (!localDone && !remoteDone) break;
      const source = has(winner.outputs, stage) && winner.outputs[stage] !== undefined
        ? winner : localDone ? local : remote;
      if (!has(source.outputs, stage) || source.outputs[stage] === undefined) break;
      completed.push(stage);
      outputs[stage] = source.outputs[stage];
    }

    const attempts = { ...(remote.attempts || {}), ...(local.attempts || {}) };
    for (const stage of STAGES) {
      attempts[stage] = Math.max(0, Number(local.attempts?.[stage]) || 0, Number(remote.attempts?.[stage]) || 0);
    }
    const result = { ...winner, completed, outputs, attempts };
    if (remote.remoteRender && (!local.remoteRender || winner === remote)) result.remoteRender = remote.remoteRender;
    else if (local.remoteRender) result.remoteRender = local.remoteRender;
    if (result.status === "completed" && completed.length !== STAGES.length) {
      result.status = "running";
      result.error = null;
    }
    return result;
  }

  /* Explicit local-first entry point for call sites that merge an IndexedDB checkpoint with a remote candidate. */
  function reconcileLocalFirst(localCheckpoint, remoteCheckpoint, expectedTopic = "") {
    return reconcile(localCheckpoint, remoteCheckpoint, expectedTopic);
  }

  root.JAIRecoveryReconciliation = Object.freeze({ stages: STAGES, completedPrefix, reconcile, reconcileLocalFirst });
})(globalThis);
