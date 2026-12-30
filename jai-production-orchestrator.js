/**
 * J.A.I. production orchestration core.
 * Provider calls are made only by injected stage handlers; this module never
 * selects or retries a provider automatically.
 */
let productionRunSequence = 0;

export const PRODUCTION_STAGES = Object.freeze([
  "plan", "director", "visuals", "inspection", "narration", "timeline", "render"
]);

export function createProductionOrchestrator({ stages, loadCheckpoint, saveCheckpoint, now = () => new Date().toISOString(), nowMs = () => Date.now() }) {
  if (!Array.isArray(stages) || !stages.length) throw new TypeError("Se requiere una lista de etapas.");
  if (typeof loadCheckpoint !== "function" || typeof saveCheckpoint !== "function") {
    throw new TypeError("Se requieren funciones de lectura y guardado de checkpoints.");
  }
  const names = stages.map(stage => stage.name);
  if (new Set(names).size !== names.length || stages.some(stage => !stage.name || typeof stage.run !== "function")) {
    throw new TypeError("Cada etapa debe tener un nombre único y una función run.");
  }

  let running = false;

  async function persist(state) {
    state.updatedAt = now();
    if (typeof window !== "undefined") {
      window.__jaiRecoveryTrace = window.__jaiRecoveryTrace || [];
      window.__jaiRecoveryTrace.push({ event: "orchestrator-persist-start", stage: state.currentStage, status: state.status, completed: [...state.completed] });
    }
    const canonical = await saveCheckpoint(structuredClone(state));
    /* A durable adapter may reconcile a newer remote checkpoint after the
       local seed has been committed. Adopt that canonical state before any
       provider stage runs, so local-first persistence does not sacrifice resume. */
    if (canonical && canonical !== state && canonical.version === 1 && Array.isArray(canonical.completed)) {
      for (const key of Object.keys(state)) delete state[key];
      Object.assign(state, structuredClone(canonical));
    }
    if (typeof window !== "undefined") window.__jaiRecoveryTrace.push({ event: "orchestrator-persist-done", stage: state.currentStage, status: state.status, completed: [...state.completed], runId: state.runId });
  }

  async function run({ context = {}, resume = true } = {}) {
    if (running) throw new Error("Ya existe una producción en ejecución.");
    running = true;
    try {
      if (typeof window !== "undefined") { window.__jaiRecoveryTrace = window.__jaiRecoveryTrace || []; window.__jaiRecoveryTrace.push({ event: "orchestrator-core-enter", resume, contextTopic: context?.topic || "" }); }
      let state = null;
      if (resume) {
        if (typeof window !== "undefined") window.__jaiRecoveryTrace.push({ event: "orchestrator-load-checkpoint-call" });
        try {
          state = await loadCheckpoint();
          if (typeof window !== "undefined") window.__jaiRecoveryTrace.push({ event: "orchestrator-load-checkpoint-resolved", hasState: !!state, runId: state?.runId || null });
        } catch (error) {
          if (typeof window !== "undefined") window.__jaiRecoveryTrace.push({ event: "orchestrator-load-checkpoint-error", name: error?.name || "", message: String(error?.message || error) });
          throw error;
        }
      }
      if (typeof window !== "undefined") window.__jaiRecoveryTrace.push({ event: "orchestrator-core-loaded", hasState: !!state, status: state?.status || "", currentStage: state?.currentStage || null, completed: [...(state?.completed || [])], retryAtMs: state?.error?.retryAtMs || null, errorCode: state?.error?.code || "" });
      const topicChanged = state?.context?.topic && context?.topic && state.context.topic !== context.topic;
      const wasWaitingRetry = state?.status === "waiting_retry";
      const previousError = state?.error;
      if (!state || state.version !== 1 || !Array.isArray(state.completed) || topicChanged) {
        state = { version: 1, runId: "jai-" + Date.now() + "-" + (++productionRunSequence), status: "running", currentStage: null, completed: [], outputs: {}, attempts: {}, error: null, context: { ...context }, updatedAt: now() };
      } else {
        state.context = { ...(state.context || {}), ...context };
      }
      // A checkpoint is resumable only while every completed stage still has its output.
      // Trim the first inconsistent stage and every downstream stage to avoid skipping lost data.
      const validCompleted = [];
      for (const name of stages.map(stage => stage.name)) {
        const completedIndex = state.completed.indexOf(name);
        if (completedIndex === -1) break;
        if (completedIndex !== validCompleted.length || !Object.prototype.hasOwnProperty.call(state.outputs || {}, name)) break;
        validCompleted.push(name);
      }
      if (validCompleted.length !== state.completed.length) {
        const retained = new Set(validCompleted);
        state.completed = validCompleted;
        for (const name of Object.keys(state.outputs || {})) if (!retained.has(name)) delete state.outputs[name];
        state.currentStage = null;
        state.status = "running";
        state.error = null;
      }
      if (!topicChanged && wasWaitingRetry && Number(previousError?.retryAtMs) > nowMs()) {
        if (typeof window !== "undefined") window.__jaiRecoveryTrace.push({ event: "orchestrator-core-retry-gated", retryAtMs: previousError.retryAtMs, nowMs: nowMs() });
        const remaining = Math.ceil((Number(previousError.retryAtMs) - nowMs()) / 1000);
        const status = Number(previousError.status) || 429;
        const error = Object.assign(new Error("El proveedor pidió esperar "+remaining+" segundos antes de reintentar. No se realizó ninguna llamada."), { status, retryAfterSeconds: remaining });
        return { ok: false, state: structuredClone(state), error };
      }
      state.status = "running";
      state.error = null;
      if (typeof window !== "undefined") window.__jaiRecoveryTrace.push({ event: "orchestrator-core-first-persist", currentStage: state.currentStage, completed: [...state.completed] });
      await persist(state);

      for (const stage of stages) {
        if (state.completed.includes(stage.name)) continue;
        state.currentStage = stage.name;
        state.attempts[stage.name] = (state.attempts[stage.name] || 0) + 1;
        await persist(state);
        try {
          if (typeof window !== "undefined") window.__jaiRecoveryTrace.push({ event: "orchestrator-stage-run-enter", stage: stage.name, runId: state.runId, completed: [...state.completed] });
          const result = await stage.run({ context: structuredClone(state.context), outputs: structuredClone(state.outputs), checkpoint: structuredClone(state) });
          if (typeof window !== "undefined") window.__jaiRecoveryTrace.push({ event: "orchestrator-stage-run-done", stage: stage.name, ok: result?.ok === true });
          if (!result || result.ok !== true) throw new Error(result?.error || "La etapa no confirmó un resultado válido.");
          if (stage.name === "inspection" && result.inspection_mode === "simulated") {
            throw Object.assign(new Error("La inspección simulada no acredita calidad visual real."), { code: "SIMULATED_INSPECTION" });
          }
          state.outputs[stage.name] = result.output ?? result;
          state.completed.push(stage.name);
          state.error = null;
          await persist(state);
        } catch (error) {
          const status = Number(error?.status || error?.statusCode || error?.code) || 0;
          const rateLimited = status === 429;
          const transientHttp = [408, 500, 502, 503, 504].includes(status);
          const transientNetwork = ["AbortError", "TimeoutError"].includes(error?.name) ||
            (error?.name === "TypeError" && /fetch|network|connection/i.test(String(error?.message || "")));
          const retryable = rateLimited || transientHttp || transientNetwork;
          state.status = retryable ? "waiting_retry" : "failed";
          const requestedRetryAfter = Number(error?.retryAfterSeconds);
          const retryAfterSeconds = retryable
            ? (Number.isFinite(requestedRetryAfter) && requestedRetryAfter > 0
              ? Math.ceil(requestedRetryAfter)
              : rateLimited ? 30 : transientHttp ? 10 : 5)
            : null;
          state.error = {
            stage: stage.name,
            code: error?.code || (status ? "HTTP_" + status : retryable ? "TRANSIENT_NETWORK_ERROR" : "STAGE_FAILED"),
            status: status || null,
            retryable,
            message: String(error?.message || error),
            retryAfterSeconds,
            retryAtMs: retryable ? nowMs() + retryAfterSeconds * 1000 : null
          };
          await persist(state);
          return { ok: false, state: structuredClone(state), error };
        }
      }

      state.currentStage = null;
      state.status = "completed";
      state.error = null;
      await persist(state);
      return { ok: true, state: structuredClone(state) };
    } finally {
      running = false;
    }
  }

  return Object.freeze({ run, get isRunning() { return running; } });
}
