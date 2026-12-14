/**
 * Durable production checkpoint storage.
 * Each production gets one SQLite-backed Durable Object. Artifacts are bounded
 * binary payloads stored as base64 JSON; large media should move to R2 before
 * enabling production uploads. No public deployment is performed by this change.
 */
const MAX_CHECKPOINT_BYTES = 512 * 1024;
const MAX_ARTIFACT_BYTES = 4 * 1024 * 1024;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,160}$/;
const STAGES = new Set(["plan", "director", "visuals", "inspection", "narration", "timeline", "render"]);
const STATUSES = new Set(["pending", "running", "completed", "failed", "blocked"]);

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}
function json(data, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}
function safeId(value) { return typeof value === "string" && /^[a-zA-Z0-9_-]{8,100}$/.test(value); }

export class ProductionStore {
  constructor(ctx, env = {}) {
    this.ctx = ctx;
    this.env = env;
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS production (
      id TEXT PRIMARY KEY, token_hash TEXT NOT NULL, status TEXT NOT NULL,
      checkpoint_json TEXT NOT NULL, revision INTEGER NOT NULL,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
    )`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS production_stages (
      production_id TEXT NOT NULL, stage TEXT NOT NULL, status TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL,
      detail_json TEXT NOT NULL DEFAULT '{}', PRIMARY KEY(production_id, stage)
    )`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS production_artifacts (
      production_id TEXT NOT NULL, artifact_id TEXT NOT NULL, mime_type TEXT NOT NULL,
      data_base64 TEXT NOT NULL, byte_length INTEGER NOT NULL, sha256 TEXT NOT NULL,
      created_at INTEGER NOT NULL, PRIMARY KEY(production_id, artifact_id)
    )`);
  }

  async fetch(request) {
    const url = new URL(request.url);
    const pathParts = url.pathname.split("/").filter(Boolean);
    const id = pathParts.at(-2) || "";
    if (!safeId(id)) return json({ error: "Identificador de producción no válido." }, 400);
    const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") || "";
    const internalToken = request.headers.get("X-JAI-Worker-Internal") || "";
    const runnerAuthorized = !!this.env.JAI_RUNNER_CALLBACK_SECRET &&
      internalToken.length === String(this.env.JAI_RUNNER_CALLBACK_SECRET).length &&
      internalToken === this.env.JAI_RUNNER_CALLBACK_SECRET;
    if (!runnerAuthorized && !TOKEN_PATTERN.test(token)) return json({ error: "Autorización requerida." }, 401);
    const tokenHash = runnerAuthorized ? null : await sha256(token);
    const existing = this.sql.exec("SELECT token_hash FROM production WHERE id = ?", id).toArray()[0];
    if (runnerAuthorized && !existing) return json({ error: "La producción remota debe existir antes de que el runner pueda acceder." }, 404);

    if (request.method === "PUT" && url.pathname.endsWith("/checkpoint")) {
      let body;
      try { body = await request.json(); } catch { return json({ error: "JSON no válido." }, 400); }
      const checkpoint = body?.checkpoint;
      if (!checkpoint || typeof checkpoint !== "object" || Array.isArray(checkpoint)) return json({ error: "Checkpoint no válido." }, 400);
      const serialized = JSON.stringify(checkpoint);
      if (new TextEncoder().encode(serialized).byteLength > MAX_CHECKPOINT_BYTES) return json({ error: "Checkpoint supera 512 KB." }, 413);
      const stages = body?.stages;
      if (!Array.isArray(stages) || stages.length > STAGES.size || stages.some(s => !STAGES.has(s?.name) || !STATUSES.has(s?.status))) {
        return json({ error: "Estado de etapas no válido." }, 400);
      }
      const status = STATUSES.has(body.status) ? body.status : "pending";
      const now = Date.now();
      if (existing && !runnerAuthorized && existing.token_hash !== tokenHash) return json({ error: "No autorizado para esta producción." }, 403);
      if (!existing) {
        this.sql.exec("INSERT INTO production (id, token_hash, status, checkpoint_json, revision, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)", id, tokenHash, status, serialized, now, now);
      } else {
        this.sql.exec("UPDATE production SET status = ?, checkpoint_json = ?, revision = revision + 1, updated_at = ? WHERE id = ?", status, serialized, now, id);
      }
      for (const stage of stages) {
        this.sql.exec("INSERT INTO production_stages (production_id, stage, status, attempts, updated_at, detail_json) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(production_id, stage) DO UPDATE SET status=excluded.status, attempts=MAX(production_stages.attempts, excluded.attempts), updated_at=excluded.updated_at, detail_json=excluded.detail_json",
          id, stage.name, stage.status, Math.max(0, Math.min(100, Number(stage.attempts) || 0)), now, JSON.stringify(stage.detail || {}));
      }
      return json({ id, status, revision: Number(existing ? this.sql.exec("SELECT revision FROM production WHERE id = ?", id).toArray()[0]?.revision : 1), updatedAt: now });
    }

    if (!existing && request.method === "GET" && url.pathname.endsWith("/checkpoint")) {
      // An empty checkpoint is the normal first-load state, not a missing route.
      // Returning an explicit empty record avoids a noisy HTTP 404 during recovery.
      return json({ id, status: "pending", revision: 0, checkpoint: null, stages: [] });
    }
    if (!existing) return json({ error: "Producción no encontrada." }, 404);
    if (!runnerAuthorized && existing.token_hash !== tokenHash) return json({ error: "No autorizado para esta producción." }, 403);

    if (request.method === "GET" && url.pathname.endsWith("/checkpoint")) {
      const row = this.sql.exec("SELECT id, status, checkpoint_json, revision, created_at, updated_at FROM production WHERE id = ?", id).toArray()[0];
      const stages = this.sql.exec("SELECT stage, status, attempts, updated_at, detail_json FROM production_stages WHERE production_id = ? ORDER BY stage", id).toArray();
      return json({ ...row, checkpoint: JSON.parse(row.checkpoint_json), stages: stages.map(s => ({ name: s.stage, status: s.status, attempts: s.attempts, updatedAt: s.updated_at, detail: JSON.parse(s.detail_json) })) });
    }

    if (request.method === "PUT" && url.pathname.endsWith("/artifacts")) {
      let body;
      try { body = await request.json(); } catch { return json({ error: "JSON no válido." }, 400); }
      const artifactId = String(body?.artifactId || "");
      const data = String(body?.dataBase64 || "");
      const mimeType = String(body?.mimeType || "application/octet-stream").slice(0, 120);
      if (!/^[a-zA-Z0-9_-]{1,100}$/.test(artifactId) || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) return json({ error: "Artefacto no válido." }, 400);
      const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
      if (!bytes.length || bytes.byteLength > MAX_ARTIFACT_BYTES) return json({ error: "El artefacto debe ocupar entre 1 byte y 4 MB." }, 413);
      const digest = await sha256(data);
      this.sql.exec("INSERT INTO production_artifacts (production_id, artifact_id, mime_type, data_base64, byte_length, sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(production_id, artifact_id) DO UPDATE SET mime_type=excluded.mime_type, data_base64=excluded.data_base64, byte_length=excluded.byte_length, sha256=excluded.sha256, created_at=excluded.created_at",
        id, artifactId, mimeType, data, bytes.byteLength, digest, Date.now());
      return json({ id, artifactId, byteLength: bytes.byteLength, sha256: digest });
    }

    if (request.method === "GET" && url.pathname.endsWith("/artifacts")) {
      const artifactId = url.searchParams.get("artifactId") || "";
      const row = this.sql.exec("SELECT artifact_id, mime_type, data_base64, byte_length, sha256 FROM production_artifacts WHERE production_id = ? AND artifact_id = ?", id, artifactId).toArray()[0];
      return row ? json(row) : json({ error: "Artefacto no encontrado." }, 404);
    }
    return json({ error: "Ruta no encontrada." }, 404);
  }
}
