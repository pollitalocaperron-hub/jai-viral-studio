export { ProductionStore } from "./production-store.js";
import generateHandler from "./api/generate.js";
import narrateHandler from "./api/narrate.js";
import directScenesHandler from "./api/direct-scenes.js";

const ROUTES = new Map([
  ["/api/generate", { handler: generateHandler, limit: 6, globalLimit: 60 }],
  ["/api/generate.js", { handler: generateHandler, limit: 6, globalLimit: 60 }],
  ["/api/narrate", { handler: narrateHandler, limit: 8, globalLimit: 60 }],
  ["/api/narrate.js", { handler: narrateHandler, limit: 8, globalLimit: 60 }],
  ["/api/inspect-visual", { proxy: "netlify", limit: 20, globalLimit: 120, globalMonthlyLimit: 600 }],
  ["/api/inspect-visual.js", { proxy: "netlify", limit: 20, globalLimit: 120, globalMonthlyLimit: 600 }],
  ["/api/direct-scenes", { handler: directScenesHandler, limit: 8, globalLimit: 60 }],
  ["/api/direct-scenes.js", { handler: directScenesHandler, limit: 8, globalLimit: 60 }]
]);

const GENERAL_BODY_BYTES = 2 * 1024 * 1024;
const INSPECTION_BODY_BYTES = 1280 * 1024;
const RATE_WINDOW_MS = 10 * 60 * 1000;

function allowedRequestOrigin(origin, env) {
  const allowed = String(env.ALLOWED_ORIGIN || "https://pollitalocaperron-hub.github.io")
    .split(",").map(value => value.trim()).filter(Boolean);
  return !!origin && allowed.includes(origin);
}

function corsHeaders(request, env) {
  const headers = new Headers({ "Vary": "Origin" });
  const origin = request.headers.get("Origin") || "";
  if (allowedRequestOrigin(origin, env)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type");
    headers.set("Access-Control-Max-Age", "600");
  }
  return headers;
}

function jsonError(request, env, status, message, diagnosticCode, extra = {}) {
  const headers = corsHeaders(request, env);
  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify({ error: message, ...(diagnosticCode ? { diagnosticCode } : {}), ...extra }), { status, headers });
}

async function readBoundedJson(request, maxBytes) {
  if (!request.body) return {};
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let total = 0, raw = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel("request body limit exceeded").catch(() => {});
        const error = new Error("REQUEST_TOO_LARGE");
        error.code = "REQUEST_TOO_LARGE";
        throw error;
      }
      raw += decoder.decode(value, { stream: true });
    }
    raw += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  if (!raw) return {};
  try { return JSON.parse(raw); }
  catch {
    const error = new Error("INVALID_JSON");
    error.code = "INVALID_JSON";
    throw error;
  }
}

function createVercelResponse() {
  let statusCode = 200;
  const responseHeaders = new Headers();
  let response = null;
  const res = {
    get statusCode() { return statusCode; },
    set statusCode(value) { statusCode = Number(value) || 200; },
    status(value) { statusCode = Number(value) || 200; return res; },
    setHeader(name, value) { responseHeaders.set(name, String(value)); return res; },
    json(value) {
      if (!responseHeaders.has("Content-Type")) responseHeaders.set("Content-Type", "application/json; charset=utf-8");
      response = new Response(JSON.stringify(value), { status: statusCode, headers: responseHeaders });
      return response;
    },
    end(value) {
      response = new Response(value == null ? null : String(value), { status: statusCode, headers: responseHeaders });
      return response;
    },
    get response() { return response; }
  };
  return res;
}

async function enforceSharedLimit(request, env, route, limit, globalLimit, globalMonthlyLimit = 0) {
  const clientIp = request.headers.get("CF-Connecting-IP");
  if (!clientIp || !env.ABUSE_GUARD) {
    return jsonError(request, env, 503, "La protección compartida del backend no está disponible; la solicitud se rechazó de forma segura.", "ABUSE_GUARD_UNAVAILABLE");
  }
  try {
    const id = env.ABUSE_GUARD.idFromName(route);
    const stub = env.ABUSE_GUARD.get(id);
    const result = await stub.fetch("https://abuse-guard.internal/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ route, clientIp, limit, windowMs: RATE_WINDOW_MS, globalLimitPerMinute: globalLimit, globalLimitPerMonth: globalMonthlyLimit })
    });
    if (!result.ok) throw new Error("rate limiter returned " + result.status);
    const decision = await result.json();
    if (!decision.allowed) {
      const headers = corsHeaders(request, env);
      headers.set("Content-Type", "application/json; charset=utf-8");
      headers.set("Retry-After", String(Math.max(1, Math.ceil(decision.retryAfterMs / 1000))));
      const message = decision.scope === "monthly"
        ? "Se alcanzó el límite mensual de inspecciones configurado para proteger el plan gratuito. Se restablecerá al iniciar el próximo mes."
        : "Se alcanzó el límite temporal de solicitudes para esta operación. Espera y vuelve a intentarlo.";
      return new Response(JSON.stringify({ error: message, diagnosticCode: decision.scope === "monthly" ? "MONTHLY_INSPECTION_LIMIT" : "RATE_LIMITED", scope: decision.scope, retryAfterMs: decision.retryAfterMs }), { status: 429, headers });
    }
    return null;
  } catch (error) {
    console.error("[JAI][Abuse guard] unavailable:", error?.message || "unknown");
    return jsonError(request, env, 503, "No se pudo verificar el límite compartido; la solicitud se rechazó de forma segura.", "ABUSE_GUARD_UNAVAILABLE");
  }
}

async function proxyNetlifyInspection(request, env, maxBytes) {
  const target = String(env.NETLIFY_INSPECT_URL || "");
  const secret = String(env.NETLIFY_INSPECT_SECRET || "");
  if (!target || secret.length < 32) {
    return jsonError(request, env, 503, "El servicio privado de inspección no está configurado; la solicitud se rechazó de forma segura.", "INSPECTOR_PROXY_UNAVAILABLE");
  }
  let targetUrl;
  try {
    targetUrl = new URL(target);
    if (targetUrl.protocol !== "https:" || targetUrl.username || targetUrl.password) throw new Error("invalid upstream");
  } catch {
    return jsonError(request, env, 503, "La dirección privada del inspector no es válida.", "INSPECTOR_PROXY_UNAVAILABLE");
  }
  let total = 0, exceededLimit = false;
  const boundedBody = request.body ? request.body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      total += chunk.byteLength;
      if (total > maxBytes) {
        exceededLimit = true;
        controller.error(new Error("JAI_INSPECTION_BODY_LIMIT"));
        return;
      }
      controller.enqueue(chunk);
    }
  })) : undefined;
  try {
    const upstream = await fetch(targetUrl.toString(), {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": request.headers.get("Content-Type") || "application/json",
        "x-jai-proxy-secret": secret
      },
      body: boundedBody
    });
    if (upstream.status >= 300 && upstream.status < 400) {
      return jsonError(request, env, 502, "El servicio privado de inspección respondió con una redirección no permitida.", "INSPECTOR_PROXY_REDIRECT");
    }
    const headers = corsHeaders(request, env);
    const contentType = upstream.headers.get("Content-Type");
    const retryAfter = upstream.headers.get("Retry-After");
    if (contentType) headers.set("Content-Type", contentType);
    if (retryAfter) headers.set("Retry-After", retryAfter);
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch (error) {
    if (exceededLimit) return jsonError(request, env, 413, "La auditoría supera el límite seguro de tamaño.", "REQUEST_TOO_LARGE");
    console.error("[JAI][Inspector proxy] upstream unavailable:", error?.name || "Error");
    return jsonError(request, env, 502, "No se pudo conectar con el inspector privado.", "INSPECTOR_PROXY_FAILED");
  }
}

export async function handleRequest(request, env = {}) {
  const url = new URL(request.url);
  if (url.pathname === "/healthz" && request.method === "GET") {
    return Response.json({ status: "ok", service: "jai-viral-studio-api" }, { headers: corsHeaders(request, env) });
  }

  if (url.pathname === "/api/productions/trigger") {
    const origin = request.headers.get("Origin") || "";
    if (origin && !allowedRequestOrigin(origin, env)) return jsonError(request, env, 403, "Origen no autorizado.", "ORIGIN_NOT_ALLOWED");
    const headers = corsHeaders(request, env);
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return jsonError(request, env, 405, "Método no permitido.", "METHOD_NOT_ALLOWED");
    const supplied = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") || "";
    if (!/^[A-Za-z0-9_-]{32,160}$/.test(supplied)) {
      return jsonError(request, env, 401, "La producción no está autorizada para activar el runner.", "AUTOMATION_TRIGGER_UNAUTHORIZED");
    }
    const githubToken = String(env.GITHUB_ACTIONS_TOKEN || "");
    const runnerSecret = String(env.JAI_RUNNER_CALLBACK_SECRET || "");
    if (githubToken.length < 40 || !/^[A-Za-z0-9_-]{64}$/.test(runnerSecret)) {
      return jsonError(request, env, 503, "Faltan las credenciales protegidas para activar y autorizar el runner.", "AUTOMATION_TRIGGER_UNAVAILABLE");
    }
    if (!env.PRODUCTION_STORE) return jsonError(request, env, 503, "El almacenamiento remoto no está enlazado.", "PRODUCTION_STORE_UNAVAILABLE");
    let body;
    try { body = await readBoundedJson(request, 4096); }
    catch { return jsonError(request, env, 400, "Solicitud JSON no válida o demasiado grande.", "INVALID_TRIGGER_REQUEST"); }
    const topic = typeof body?.topic === "string" ? body.topic.trim() : "";
    const productionId = String(body?.productionId || "");
    if (!topic || topic.length > 300 || !/^[A-Za-z0-9_-]{8,100}$/.test(productionId)) {
      return jsonError(request, env, 400, "Tema o identificador de producción no válido.", "INVALID_PRODUCTION_TRIGGER");
    }
    try {
      const stub = env.PRODUCTION_STORE.get(env.PRODUCTION_STORE.idFromName(productionId));
      const authorized = await stub.fetch("https://production-store.internal/" + productionId + "/checkpoint", {
        headers: { Authorization: "Bearer " + supplied }
      });
      const storedProduction = authorized.ok ? await authorized.json() : null;
      if (!storedProduction?.checkpoint) {
        return jsonError(request, env, 403, "La credencial no corresponde a una producción guardada.", "PRODUCTION_TRIGGER_FORBIDDEN");
      }
      if (storedProduction.checkpoint.context?.topic !== topic) {
        return jsonError(request, env, 409, "El tema no coincide con la producción autorizada.", "PRODUCTION_TOPIC_MISMATCH");
      }
      const queueFile = ".jai-runner-queue/" + productionId + "-" + Date.now() + ".json";
      const payload = JSON.stringify({ topic, productionId });
      const payloadBytes = new TextEncoder().encode(payload);
      let binary = "";
      for (const byte of payloadBytes) binary += String.fromCharCode(byte);
      const response = await fetch("https://api.github.com/repos/pollitalocaperron-hub/jai-viral-studio/contents/" + queueFile, {
        method: "PUT",
        headers: {
          "Accept": "application/vnd.github+json",
          "Authorization": "Bearer " + githubToken,
          "X-GitHub-Api-Version": "2022-11-28",
          "Content-Type": "application/json",
          "User-Agent": "JAI-Autonomous-Production-Worker"
        },
        body: JSON.stringify({
          message: "[JAI-AUTONOMOUS-RUNNER] " + queueFile,
          content: btoa(binary),
          branch: "jai/build-production-checkpoint-recovery"
        })
      });
      if (response.status !== 201 && response.status !== 200) {
        console.error("[JAI][Automation trigger] GitHub queue commit rejected:", response.status);
        return jsonError(request, env, 502, "GitHub rechazó la creación de la cola del runner.", "GITHUB_QUEUE_COMMIT_FAILED", { upstreamStatus: response.status });
      }
      const committed = await response.json();
      return new Response(JSON.stringify({
        accepted: true, workflow: "autonomous-production-runner.yml",
        topic, productionId, queueFile, commit: committed.commit?.sha || null
      }), {
        status: 202, headers: new Headers([...headers, ["Content-Type", "application/json; charset=utf-8"], ["Cache-Control", "no-store"]])
      });
    } catch (error) {
      console.error("[JAI][Automation trigger] dispatch failed:", error?.name || "Error");
      return jsonError(request, env, 502, "No se pudo validar o activar GitHub Actions.", "GITHUB_DISPATCH_UNAVAILABLE");
    }
  }

  const productionMatch = url.pathname.match(/^\/api\/productions\/([a-zA-Z0-9_-]{8,100})\/(checkpoint|artifacts)$/);
  if (productionMatch) {
    const origin = request.headers.get("Origin") || "";
    if (origin && !allowedRequestOrigin(origin, env)) return jsonError(request, env, 403, "Origen no autorizado.", "ORIGIN_NOT_ALLOWED");
    if (request.method === "OPTIONS") {
      const headers = corsHeaders(request, env);
      headers.set("Access-Control-Allow-Methods", "GET, PUT, OPTIONS");
      headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
      return new Response(null, { status: 204, headers });
    }
    if (!["GET", "PUT"].includes(request.method)) {
      const response = jsonError(request, env, 405, "Método no permitido.", "METHOD_NOT_ALLOWED");
      response.headers.set("Allow", "GET, PUT, OPTIONS");
      return response;
    }
    if (!env.PRODUCTION_STORE) return jsonError(request, env, 503, "El almacenamiento remoto no está enlazado.", "PRODUCTION_STORE_UNAVAILABLE");
    const declaredLength = Number(request.headers.get("Content-Length") || 0);
    if (declaredLength > 6 * 1024 * 1024) return jsonError(request, env, 413, "La solicitud supera 6 MB.", "REQUEST_TOO_LARGE");
    const stub = env.PRODUCTION_STORE.get(env.PRODUCTION_STORE.idFromName(productionMatch[1]));
    let forwarded = new Request("https://production-store.internal/" + productionMatch[1] + "/" + productionMatch[2] + url.search, request);
    const bearer = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") || "";
    const internalHeaders = new Headers(forwarded.headers);
    internalHeaders.delete("X-JAI-Worker-Internal");
    if (env.JAI_RUNNER_CALLBACK_SECRET && bearer === env.JAI_RUNNER_CALLBACK_SECRET) {
      internalHeaders.set("X-JAI-Worker-Internal", String(env.JAI_RUNNER_CALLBACK_SECRET));
    }
    forwarded = new Request(forwarded, { headers: internalHeaders });
    const stored = await stub.fetch(forwarded);
    const headers = new Headers(stored.headers);
    for (const [key, value] of corsHeaders(request, env)) headers.set(key, value);
    return new Response(stored.body, { status: stored.status, headers });
  }

  const route = ROUTES.get(url.pathname);
  if (!route) return jsonError(request, env, 404, "Ruta no encontrada.", "ROUTE_NOT_FOUND");

  const origin = request.headers.get("Origin") || "";
  if (origin && !allowedRequestOrigin(origin, env)) return jsonError(request, env, 403, "Origen no autorizado.", "ORIGIN_NOT_ALLOWED");
  if (request.method === "OPTIONS") {
    const headers = corsHeaders(request, env);
    headers.set("Content-Length", "0");
    return new Response(null, { status: 204, headers });
  }
  if (request.method !== "POST") {
    const response = jsonError(request, env, 405, "Método no permitido.", "METHOD_NOT_ALLOWED");
    response.headers.set("Allow", "POST, OPTIONS");
    return response;
  }

  // Reject abusive traffic before buffering or parsing user-controlled bodies.
  const blocked = await enforceSharedLimit(request, env, url.pathname.replace(/\.js$/, ""), route.limit, route.globalLimit, route.globalMonthlyLimit || 0);
  if (blocked) return blocked;

  const maxBytes = url.pathname.includes("inspect-visual") ? INSPECTION_BODY_BYTES : GENERAL_BODY_BYTES;
  const declaredLength = Number(request.headers.get("Content-Length") || 0);
  if (declaredLength > maxBytes) return jsonError(request, env, 413, "La solicitud supera el límite seguro de tamaño.", "REQUEST_TOO_LARGE");
  if (route.proxy === "netlify") return proxyNetlifyInspection(request, env, maxBytes);

  let body;
  try { body = await readBoundedJson(request, maxBytes); }
  catch (error) {
    if (error?.code === "REQUEST_TOO_LARGE") return jsonError(request, env, 413, "La solicitud supera el límite seguro de tamaño.", "REQUEST_TOO_LARGE");
    return jsonError(request, env, 400, "El cuerpo debe ser JSON válido.", "INVALID_JSON");
  }

  if (typeof process === "undefined" || !process.env) {
    return jsonError(request, env, 500, "El runtime no habilitó la compatibilidad Node.js.", "NODE_COMPAT_REQUIRED");
  }
  // nodejs_compat_populate_process_env exposes encrypted Worker secrets to the legacy handlers.
  // Do not mutate process.env per request: it is isolate-global and must remain deployment-scoped.

  const req = { method: request.method, headers: Object.fromEntries(request.headers.entries()), body };
  const res = createVercelResponse();
  try {
    await route.handler(req, res);
    return res.response || new Response(null, { status: res.statusCode });
  } catch (error) {
    console.error("[JAI][Worker adapter]", error?.name || "Error", error?.message || "Unhandled API error");
    return jsonError(request, env, 500, "Error interno del backend. No se expusieron detalles sensibles.", "WORKER_ADAPTER_ERROR");
  }
}

/**
 * One SQLite-backed Durable Object per API route shares counters across all
 * client IPs, Worker isolates and edge locations. Client IPs are hashed before
 * storage; the raw IP is never persisted.
 */
export class AbuseGuard {
  constructor(ctx) {
    this.ctx = ctx;
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS rate_windows (bucket TEXT PRIMARY KEY, window_start INTEGER NOT NULL, request_count INTEGER NOT NULL)");
  }

  async fetch(request) {
    if (request.method !== "POST" || new URL(request.url).pathname !== "/check") {
      return Response.json({ error: "not found" }, { status: 404 });
    }
    let input;
    try { input = await request.json(); } catch { return Response.json({ error: "invalid request" }, { status: 400 }); }
    const route = String(input?.route || "");
    const clientIp = String(input?.clientIp || "");
    const limit = Number(input?.limit);
    const windowMs = Number(input?.windowMs);
    const globalLimit = Number(input?.globalLimitPerMinute);
    const monthlyLimit = Number(input?.globalLimitPerMonth || 0);
    if (!["/api/generate", "/api/narrate", "/api/inspect-visual", "/api/direct-scenes"].includes(route) ||
        !clientIp || clientIp.length > 80 ||
        !Number.isInteger(limit) || limit < 1 || limit > 30 ||
        !Number.isInteger(windowMs) || windowMs < 60000 || windowMs > 3600000 ||
        !Number.isInteger(globalLimit) || globalLimit < 1 || globalLimit > 300 ||
        !Number.isInteger(monthlyLimit) || monthlyLimit < 0 || monthlyLimit > 10000) {
      return Response.json({ error: "invalid limiter policy" }, { status: 400 });
    }
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(clientIp));
    const clientHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    const now = Date.now();
    const clientWindowStart = Math.floor(now / windowMs) * windowMs;
    const globalWindowStart = Math.floor(now / 60000) * 60000;
    const increment = (bucket, windowStart) => this.sql.exec(
      "INSERT INTO rate_windows (bucket, window_start, request_count) VALUES (?, ?, 1) " +
      "ON CONFLICT(bucket) DO UPDATE SET " +
      "request_count = CASE WHEN rate_windows.window_start = excluded.window_start THEN rate_windows.request_count + 1 ELSE 1 END, " +
      "window_start = excluded.window_start RETURNING request_count",
      bucket, windowStart
    ).toArray();
    const clientCount = Number(increment(route + ":ip:" + clientHash, clientWindowStart)[0]?.request_count || 0);
    if (clientCount > limit) {
      return Response.json({ allowed: false, scope: "client", retryAfterMs: Math.max(0, clientWindowStart + windowMs - now), remaining: 0 });
    }
    const globalCount = Number(increment(route + ":global", globalWindowStart)[0]?.request_count || 0);
    // Bound SQLite growth from rotating client hashes and old fixed windows.
    // Keep the current and previous monthly buckets for reset/diagnostics.
    if (globalCount % 100 === 0) {
      this.sql.exec("DELETE FROM rate_windows WHERE window_start < ?", now - 62 * 24 * 60 * 60 * 1000);
    }
    if (globalCount > globalLimit) {
      return Response.json({ allowed: false, scope: "global", retryAfterMs: Math.max(0, globalWindowStart + 60000 - now), remaining: 0 });
    }
    let monthlyCount = 0, monthlyRetryAfterMs = 0;
    if (monthlyLimit > 0) {
      const date = new Date(now);
      const monthStart = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
      monthlyCount = Number(increment(route + ":month", monthStart)[0]?.request_count || 0);
      monthlyRetryAfterMs = Math.max(0, Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1) - now);
      if (monthlyCount > monthlyLimit) {
        return Response.json({ allowed: false, scope: "monthly", retryAfterMs: monthlyRetryAfterMs, remaining: 0 });
      }
    }
    return Response.json({ allowed: true, scope: "ok", retryAfterMs: 0, remaining: Math.min(limit - clientCount, globalLimit - globalCount, monthlyLimit > 0 ? monthlyLimit - monthlyCount : Infinity) });
  }
}

export default { fetch: handleRequest };
