const STAGES = Object.freeze(["plan", "director", "visuals", "inspection", "narration", "timeline", "render"]);
const CREDENTIAL_PREFIX = "jai.remote-production.v1:";
const TOKEN_BYTES = 32;
const MEDIA_CHUNK_BYTES = 3 * 1024 * 1024;

function encodeToken(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}
function safeTopicKey(topic) { return String(topic || "").trim().slice(0, 500); }
function stageStates(state) {
  const completed = new Set(Array.isArray(state?.completed) ? state.completed : []);
  return STAGES.map(name => ({
    name,
    status: completed.has(name) ? "completed"
      : state?.currentStage === name && state?.status === "running" ? "running"
      : state?.error?.stage === name ? (state.status === "waiting_retry" ? "blocked" : "failed")
      : "pending",
    attempts: Math.max(0, Math.min(100, Number(state?.attempts?.[name]) || 0))
  }));
}
function bytesToBase64(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}
function base64ToBytes(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export function createRemoteProductionRecovery({
  baseUrl,
  storage = globalThis.localStorage,
  fetchImpl = globalThis.fetch,
  cryptoImpl = globalThis.crypto,
  requestTimeoutMs = 15000
} = {}) {
  const endpoint = String(baseUrl || "").replace(/\/+$/, "");
  const timeoutMs = Math.max(1000, Math.min(60000, Number(requestTimeoutMs) || 15000));
  if (!endpoint || !/^https:\/\//i.test(endpoint)) throw new TypeError("Se requiere una URL HTTPS del Worker.");
  if (!storage || typeof storage.getItem !== "function" || typeof storage.setItem !== "function") {
    throw new TypeError("El almacenamiento local de credenciales no está disponible.");
  }
  if (typeof fetchImpl !== "function" || !cryptoImpl?.getRandomValues || typeof cryptoImpl?.subtle?.digest !== "function") {
    throw new TypeError("El runtime no admite fetch o verificación criptográfica SHA-256.");
  }

  async function sha256Hex(value) {
    const digest = await cryptoImpl.subtle.digest("SHA-256", new TextEncoder().encode(String(value)));
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  }

  async function credentials(topic) {
    const key = CREDENTIAL_PREFIX + safeTopicKey(topic);
    let saved = null;
    try { saved = JSON.parse(storage.getItem(key) || "null"); } catch {}
    if (saved && /^[A-Za-z0-9_-]{8,100}$/.test(saved.id || "") && /^[A-Za-z0-9_-]{64}$/.test(saved.token || "")) return saved;
    const bytes = new Uint8Array(TOKEN_BYTES);
    cryptoImpl.getRandomValues(bytes);
    const created = { id: "jai_" + encodeToken(cryptoImpl.getRandomValues(new Uint8Array(16))), token: encodeToken(bytes) };
    storage.setItem(key, JSON.stringify(created));
    return created;
  }

  async function request(topic, path, method, payload) {
    const identity = await credentials(topic);
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    let timeout = null;
    let response;
    try {
      if (controller) timeout = setTimeout(() => controller.abort(), timeoutMs);
      response = await fetchImpl(endpoint + "/api/productions/" + identity.id + "/" + path, {
        method,
        headers: { Authorization: "Bearer " + identity.token, ...(payload ? { "Content-Type": "application/json" } : {}) },
        ...(payload ? { body: JSON.stringify(payload) } : {}),
        ...(controller ? { signal: controller.signal } : {})
      });
    } catch (cause) {
      if (controller?.signal.aborted) {
        throw Object.assign(new Error("La sincronización remota excedió el límite de " + timeoutMs + " ms."), {
          name: "TimeoutError", code: "REMOTE_REQUEST_TIMEOUT", cause
        });
      }
      throw cause;
    } finally {
      if (timeout !== null) clearTimeout(timeout);
    }
    if (response.status === 404 && method === "GET" && path === "checkpoint") return null;
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      const error = new Error(detail.error || "No se pudo sincronizar el almacenamiento remoto (HTTP " + response.status + ").");
      error.status = response.status;
      error.code = detail.diagnosticCode || (path === "checkpoint" ? "REMOTE_CHECKPOINT_FAILED" : "REMOTE_ARTIFACT_FAILED");
      throw error;
    }
    return response.json();
  }

  async function saveMedia(topic, mediaId, blob) {
    if (!blob || typeof blob.arrayBuffer !== "function" || !Number.isFinite(blob.size) || blob.size < 1) {
      throw new TypeError("El recurso multimedia debe ser un Blob no vacío.");
    }
    if (!/^[A-Za-z0-9_-]{1,60}$/.test(String(mediaId || ""))) throw new TypeError("Identificador multimedia no válido.");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const chunks = [];
    for (let offset = 0, index = 0; offset < bytes.length; offset += MEDIA_CHUNK_BYTES, index++) {
      const chunk = bytes.subarray(offset, Math.min(bytes.length, offset + MEDIA_CHUNK_BYTES));
      const artifactId = "media-" + mediaId + "-" + index;
      await request(topic, "artifacts", "PUT", {
        artifactId, mimeType: blob.type || "application/octet-stream", dataBase64: bytesToBase64(chunk)
      });
      chunks.push({ artifactId, byteLength: chunk.byteLength });
    }
    return Object.freeze({ mediaId, mimeType: blob.type || "application/octet-stream", byteLength: blob.size, chunks });
  }

  async function loadMedia(topic, manifest) {
    if (!manifest || !/^[A-Za-z0-9_-]{1,60}$/.test(String(manifest.mediaId || "")) ||
        !Array.isArray(manifest.chunks) || !manifest.chunks.length ||
        manifest.chunks.some((chunk, index) => !/^[A-Za-z0-9_-]{1,100}$/.test(chunk?.artifactId || "") ||
          !Number.isInteger(chunk.byteLength) || chunk.byteLength < 1 || chunk.byteLength > MEDIA_CHUNK_BYTES || chunk.artifactId !== "media-" + manifest.mediaId + "-" + index)) {
      throw new TypeError("Manifiesto multimedia remoto no válido.");
    }
    const parts = [];
    let total = 0;
    for (const chunk of manifest.chunks) {
      const row = await request(topic, "artifacts?artifactId=" + encodeURIComponent(chunk.artifactId), "GET");
      const encoded = String(row.data_base64 || "");
      if (!/^[a-f0-9]{64}$/i.test(String(row.sha256 || "")) || await sha256Hex(encoded) !== String(row.sha256).toLowerCase()) {
        throw new Error("La suma de verificación SHA-256 del artefacto remoto no coincide.");
      }
      const bytes = base64ToBytes(encoded);
      if (bytes.byteLength !== chunk.byteLength || row.byte_length !== chunk.byteLength) {
        throw new Error("El tamaño del fragmento multimedia remoto no coincide.");
      }
      total += bytes.byteLength;
      parts.push(bytes);
    }
    if (total !== manifest.byteLength) throw new Error("El tamaño total del recurso multimedia remoto no coincide.");
    return new Blob(parts, { type: manifest.mimeType || "application/octet-stream" });
  }

  async function saveProject(topic, snapshot) {
    if (!snapshot || typeof snapshot !== "object" || !snapshot.topic) throw new TypeError("El proyecto remoto necesita un tema.");
    const images = [];
    for (let index = 0; index < (snapshot.images || []).length; index++) {
      const item = snapshot.images[index];
      if (!item?.src) { images.push(item || null); continue; }
      let response, blob;
      try {
        response = await fetchImpl(item.src);
        if (!response.ok) throw new Error("HTTP " + response.status);
        blob = await response.blob();
      } catch {
        throw new Error("No se pudo leer la imagen " + index + " para guardarla remotamente.");
      }
      if (!blob.size) throw new Error("La imagen " + index + " está vacía; no se guardó un checkpoint incompleto.");
      const manifest = await saveMedia(topic, "image-" + index, blob);
      images.push({ ...item, src: null, remoteMedia: manifest });
    }
    const audio = snapshot.audio ? await saveMedia(topic, "narration-audio", snapshot.audio) : null;
    return { ...snapshot, images, audio: null, remoteMedia: { version: 1, images, audio } };
  }

  async function loadProject(topic, snapshot) {
    if (!snapshot || typeof snapshot !== "object") return null;
    const images = [];
    for (let index = 0; index < (snapshot.images || []).length; index++) {
      const item = snapshot.images[index];
      if (!item?.remoteMedia) { images.push(item || null); continue; }
      const blob = await loadMedia(topic, item.remoteMedia);
      images.push({ ...item, src: "data:" + blob.type + ";base64," + bytesToBase64(new Uint8Array(await blob.arrayBuffer())) });
    }
    const audio = snapshot.remoteMedia?.audio ? await loadMedia(topic, snapshot.remoteMedia.audio) : null;
    return { ...snapshot, images, audio };
  }

  return Object.freeze({
    async load(topic) {
      const saved = await request(topic, "checkpoint", "GET");
      return saved?.checkpoint || null;
    },
    async save(state) {
      if (!state || typeof state !== "object" || !state.context?.topic) {
        throw new TypeError("El checkpoint necesita el tema de la producción.");
      }
      return request(state.context.topic, "checkpoint", "PUT", {
        status: ["pending", "running", "completed", "failed", "blocked"].includes(state.status) ? state.status : "running",
        checkpoint: state,
        stages: stageStates(state)
      });
    },
    async trigger(topic, snapshot = null) {
      const cleanTopic = safeTopicKey(topic);
      if (!cleanTopic) throw new TypeError("Se requiere un tema para activar la producción autónoma.");
      const existing = await request(cleanTopic, "checkpoint", "GET");
      let checkpoint = existing?.checkpoint || {
        version: 1, runId: "jai-remote-" + Date.now(), status: "pending",
        currentStage: null, completed: [], outputs: {}, attempts: {}, error: null,
        context: { topic: cleanTopic }, updatedAt: new Date().toISOString()
      };
      if (snapshot && snapshot.topic === cleanTopic) {
        const projectSnapshot = await saveProject(cleanTopic, snapshot);
        checkpoint = { ...checkpoint, projectSnapshot, context: { ...(checkpoint.context || {}), topic: cleanTopic } };
      }
      await request(cleanTopic, "checkpoint", "PUT", {
        status: checkpoint.status === "completed" ? "completed" : "pending",
        checkpoint, stages: stageStates(checkpoint)
      });
      const identity = await credentials(cleanTopic);
      const response = await fetchImpl(endpoint + "/api/productions/trigger", {
        method: "POST",
        headers: { Authorization: "Bearer " + identity.token, "Content-Type": "application/json" },
        body: JSON.stringify({ productionId: identity.id, topic: cleanTopic })
      });
      if (!response.ok) {
        const detail = await response.json().catch(() => ({}));
        const error = new Error(detail.error || "No se pudo activar el runner autónomo (HTTP " + response.status + ").");
        error.status = response.status;
        error.code = detail.diagnosticCode || "AUTOMATION_TRIGGER_FAILED";
        throw error;
      }
      return response.json();
    },
    saveMedia, loadMedia, saveProject, loadProject
  });
}
