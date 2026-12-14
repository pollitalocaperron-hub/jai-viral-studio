const STAGES = Object.freeze(["plan", "director", "visuals", "inspection", "narration", "timeline", "render"]);
const CREDENTIAL_PREFIX = "jai.remote-production.v1:";
const TOKEN_BYTES = 32;

function encodeToken(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}
function safeTopicKey(topic) {
  return String(topic || "").trim().slice(0, 500);
}
function stageStates(state) {
  const completed = new Set(Array.isArray(state?.completed) ? state.completed : []);
  return STAGES.map((name, index) => ({
    name,
    status: completed.has(name) ? "completed"
      : state?.currentStage === name && state?.status === "running" ? "running"
      : state?.error?.stage === name ? (state.status === "waiting_retry" ? "blocked" : "failed")
      : "pending",
    attempts: Math.max(0, Math.min(100, Number(state?.attempts?.[name]) || 0))
  }));
}

/**
 * Capability-token client for the Worker Durable Object checkpoint API.
 * The local IndexedDB snapshot remains the source of browser media; this
 * remote record stores only the small, resumable orchestration state.
 */
export function createRemoteProductionRecovery({
  baseUrl,
  storage = globalThis.localStorage,
  fetchImpl = globalThis.fetch,
  cryptoImpl = globalThis.crypto
} = {}) {
  const endpoint = String(baseUrl || "").replace(/\/+$/, "");
  if (!endpoint || !/^https:\/\//i.test(endpoint)) throw new TypeError("Se requiere una URL HTTPS del Worker.");
  if (!storage || typeof storage.getItem !== "function" || typeof storage.setItem !== "function") {
    throw new TypeError("El almacenamiento local de credenciales no está disponible.");
  }
  if (typeof fetchImpl !== "function" || !cryptoImpl?.getRandomValues) {
    throw new TypeError("El runtime no admite fetch o generación criptográfica segura.");
  }

  async function credentials(topic) {
    const key = CREDENTIAL_PREFIX + safeTopicKey(topic);
    let saved = null;
    try { saved = JSON.parse(storage.getItem(key) || "null"); } catch {}
    if (saved && /^[A-Za-z0-9_-]{8,100}$/.test(saved.id || "") && /^[A-Fa-f0-9]{64}$/.test(saved.token || "")) return saved;
    const bytes = new Uint8Array(TOKEN_BYTES);
    cryptoImpl.getRandomValues(bytes);
    const created = { id: "jai_" + encodeToken(cryptoImpl.getRandomValues(new Uint8Array(16))), token: encodeToken(bytes) };
    storage.setItem(key, JSON.stringify(created));
    return created;
  }

  async function request(topic, method, payload) {
    const identity = await credentials(topic);
    const response = await fetchImpl(endpoint + "/api/productions/" + identity.id + "/checkpoint", {
      method,
      headers: { Authorization: "Bearer " + identity.token, ...(payload ? { "Content-Type": "application/json" } : {}) },
      ...(payload ? { body: JSON.stringify(payload) } : {})
    });
    if (response.status === 404 && method === "GET") return null;
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      const error = new Error(detail.error || "No se pudo sincronizar el checkpoint remoto (HTTP " + response.status + ").");
      error.status = response.status;
      error.code = detail.diagnosticCode || "REMOTE_CHECKPOINT_FAILED";
      throw error;
    }
    return response.json();
  }

  return Object.freeze({
    async load(topic) {
      const saved = await request(topic, "GET");
      return saved?.checkpoint || null;
    },
    async save(state) {
      if (!state || typeof state !== "object" || !state.context?.topic) {
        throw new TypeError("El checkpoint necesita el tema de la producción.");
      }
      return request(state.context.topic, "PUT", {
        status: ["pending", "running", "completed", "failed", "blocked"].includes(state.status) ? state.status : "running",
        checkpoint: state,
        stages: stageStates(state)
      });
    }
  });
}
