import fs from "node:fs";
import directScenesHandler from "../api/direct-scenes.js";
function apiResponse() {
  return {
    statusCode: 200, body: null, headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    end() { return this; }
  };
}
const topic = "Cómo preparar una hamburguesa jugosa en sartén";
const narration = "El chef prepara la cocina y coloca la carne sobre la tabla. Sazona la carne y la lleva a una sartén caliente. La voltea cuando aparece una costra dorada y añade queso para que se derrita. Finalmente monta la hamburguesa con pan, vegetales y la presenta lista para comer.";
const story = [
  {
    "time": "00:00–00:09",
    "objective": "Presentar al mismo chef y preparar los ingredientes",
    "teaching_point": "El chef organiza ingredientes y utensilios",
    "visual_proof": "Chef, tabla, carne y cocina reconocibles",
    "visual_subject": "Chef cartoon preparando carne",
    "visual_state": "Ingredientes y utensilios listos",
    "visual_action": "El chef toma la carne y la coloca sobre la tabla",
    "visual_composition": "Plano vertical medio de cocina",
    "continuity_anchor": "Mismo chef con gorro blanco, chaqueta crema y pañuelo rojo"
  },
  {
    "time": "00:09–00:18",
    "objective": "Sazonar la carne y calentar la sartén",
    "teaching_point": "La carne se sazona antes de cocinar",
    "visual_proof": "La mano del chef añade especias a la carne",
    "visual_subject": "Chef sazonando una hamburguesa",
    "visual_state": "Carne cruda con especias",
    "visual_action": "El chef espolvorea especias y acerca la sartén",
    "visual_composition": "Plano medio con detalle de manos",
    "continuity_anchor": "Mismo rostro, gorro, chaqueta, pañuelo, cocina y tabla"
  },
  {
    "time": "00:18–00:27",
    "objective": "Cocinar y voltear la carne para dorarla",
    "teaching_point": "El calor forma una costra dorada",
    "visual_proof": "La espátula voltea la carne en la sartén",
    "visual_subject": "Chef cocinando carne en sartén",
    "visual_state": "Carne dorada sobre superficie caliente",
    "visual_action": "El chef desliza la espátula y voltea la carne",
    "visual_composition": "Detalle dinámico de sartén y chef",
    "continuity_anchor": "Conservar el mismo chef y la misma sartén con la carne en progreso"
  },
  {
    "time": "00:27–00:36",
    "objective": "Añadir queso y presentar la hamburguesa terminada",
    "teaching_point": "El queso se derrite y se monta el pan",
    "visual_proof": "Queso fundido y hamburguesa completa",
    "visual_subject": "Chef montando hamburguesa terminada",
    "visual_state": "Hamburguesa caliente lista para servir",
    "visual_action": "El chef coloca queso, monta el pan y presenta el plato",
    "visual_composition": "Plano final vertical de presentación",
    "continuity_anchor": "Mismo chef, vestuario, cocina y utensilios; resultado coherente con la carne cocinada"
  }
]
let responseStatus = 200;
let data = {};
if (process.env.JAI_WORKER_API_URL) {
  const workerResponse = await fetch(process.env.JAI_WORKER_API_URL.replace(/\/+$/, "") + "/api/direct-scenes", {
    method: "POST",
    headers: { "content-type": "application/json", "origin": "https://pollitalocaperron-hub.github.io" },
    body: JSON.stringify({ topic, script: narration, story, retention_map: [], style_profile_id: "cinematic-cartoon-story", provider_preference: "gemini" }),
    signal: AbortSignal.timeout(65000)
  });
  responseStatus = workerResponse.status;
  const raw = await workerResponse.text();
  try { data = JSON.parse(raw); } catch { throw new Error("Dev Worker scene direction returned non-JSON HTTP " + responseStatus + ": " + raw.slice(0, 300)); }
} else {
  const response = apiResponse();
  await directScenesHandler({
    method: "POST", headers: {},
    body: { topic, script: narration, story, retention_map: [], style_profile_id: "cinematic-cartoon-story", provider_preference: "gemini" }
  }, response);
  responseStatus = response.statusCode;
  data = response.body || {};
}
if (responseStatus < 200 || responseStatus >= 300) {
  const message = String(data.error || "request failed");
  if (responseStatus === 429 || data.diagnosticCode === "FREE_QUOTA_EXHAUSTED" || /cuota|rate.?limit/i.test(message)) {
    throw new Error("STOP: free provider quota limit HTTP " + responseStatus + ": " + message + "; provider_failures=" + JSON.stringify(data.providerFailures || []));
  }
  throw new Error("Scene direction failed HTTP " + responseStatus + ": " + message + "; providerDiagnostics=" + JSON.stringify({provider:data.provider,fallbackReason:data.fallbackReason,providerFailures:data.providerFailures,groq:data.groqResponseMeta,gemini:data.geminiResponseMeta,validationError:data.validationError,directorOutputSummary:data.directorOutputSummary,parseDiagnostics:data.parseDiagnostics,outputLength:data.outputLength,outputPreview:data.outputPreview,outputTail:data.outputTail}) + "; sceneDiagnostics=" + JSON.stringify(data.sceneDiagnostics || []));
}
if (data.fallback_mode || !/^(Groq|Gemini)/.test(String(data.provider || ""))) {
  throw new Error("SCENE DIRECTOR NOT VALIDATED: provider=" + (data.provider || "unknown") + ", fallback=" + Boolean(data.fallback_mode) + ", diagnostics=" + JSON.stringify({providerFailures:data.providerFailures,groq:data.groqResponseMeta,gemini:data.geminiResponseMeta,directorOutputSummary:data.directorOutputSummary,parseDiagnostics:data.parseDiagnostics,outputPreview:data.outputPreview,outputTail:data.outputTail,validationError:data.validationError,fallbackReason:data.fallbackReason}));
}
if (data.vector_preview_ready !== true || !Array.isArray(data.shots) || data.shots.length !== story.length) {
  throw new Error("The real provider must return exactly one complete animated shot per conceptual scene for the four-shot visual audit.");
}
const sceneRange = (time, index) => {
  const matches = [...String(time || "").matchAll(/(\d{2}):(\d{2})/g)];
  if (matches.length < 2) return { start: index * 9, end: (index + 1) * 9 };
  const seconds = matches.map(match => Number(match[1]) * 60 + Number(match[2]));
  return { start: seconds[0], end: seconds[1] };
};
const shotsByScene = new Map();
for (const shot of data.shots) {
  const sceneIndex = Number(shot.scene_index);
  if (!Number.isInteger(sceneIndex) || sceneIndex < 0 || sceneIndex >= story.length) {
    throw new Error("Every shot must reference a valid conceptual scene index.");
  }
  if (!shotsByScene.has(sceneIndex)) shotsByScene.set(sceneIndex, []);
  shotsByScene.get(sceneIndex).push(shot);
}
const sceneSpecificRoles = new Set(["subject", "main_subject", "primary_subject", "detail", "prop", "object", "tool", "ingredient", "appliance", "appliance_component", "effect", "evidence"]);
const characterIds = new Set();
const geometryByScene = new Map();
for (let sceneIndex = 0; sceneIndex < story.length; sceneIndex++) {
  const range = sceneRange(story[sceneIndex].time, sceneIndex);
  const sceneShots = (shotsByScene.get(sceneIndex) || []).sort((a, b) => Number(a.start_seconds) - Number(b.start_seconds));
  if (sceneShots.length < 1 || sceneShots.length > 2) throw new Error("Each conceptual scene must contain one or two directed shots.");
  if (Math.abs(Number(sceneShots[0].start_seconds) - range.start) > 0.25 ||
      Math.abs(Number(sceneShots.at(-1).end_seconds) - range.end) > 0.25) {
    throw new Error("Directed shots must cover the complete conceptual scene duration.");
  }
  let cursor = range.start;
  for (const shot of sceneShots) {
    if (Math.abs(Number(shot.start_seconds) - cursor) > 0.25) throw new Error("Consecutive shots within a scene must not contain gaps or overlaps.");
    cursor = Number(shot.end_seconds);
    if (!Array.isArray(shot.narration_sync) || shot.narration_sync.length < 2) {
      throw new Error("Each shot must synchronize both physical animation actions.");
    }
    const layerArray = Array.isArray(shot.layers) ? shot.layers : [];
    const layers = new Map(layerArray.map(layer => [String(layer.id), layer]));
    if (layerArray.length !== 6 || layers.size !== 6) throw new Error("Every provider shot must contain exactly six independent visual layers.");
    if (!layerArray.some(layer => ["subject", "main_subject", "primary_subject"].includes(String(layer.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_")))) {
      throw new Error("Every shot must identify one dominant semantic subject layer.");
    }
    const targets = new Set((shot.animation_steps || []).map(step => String(step.target_id)));
    if (!Array.isArray(shot.animation_steps) || shot.animation_steps.length < 2 || shot.animation_steps.length > 3 || targets.size < 2) {
      throw new Error("Each shot must animate at least two distinct functional scene layers.");
    }
    for (const step of shot.animation_steps || []) {
      if (!layers.has(String(step.target_id))) throw new Error("Every physical action must target one of the six scene layers.");
      if (typeof step.action !== "string" || step.action.trim().length < 8) throw new Error("Every physical animation step must include a meaningful action description.");
      const from = step.from_transform || {}, to = step.to_transform || {};
      const delta = Math.max(Math.abs(Number(to.x) - Number(from.x)), Math.abs(Number(to.y) - Number(from.y)),
        Math.abs(Number(to.rotation) - Number(from.rotation)) * 1.5, Math.abs(Number(to.scale) - Number(from.scale)) * 100);
      if (!Number.isFinite(delta) || delta < 48) throw new Error("Every physical action must move its target by at least 48 px equivalents.");
    }
    for (const layer of layerArray) {
      const role = String(layer.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
      if (typeof layer.path_d !== "string" || !/[zZ]$/.test(layer.path_d) || /<svg|<path/i.test(layer.path_d)) {
        throw new Error("Every exported scene layer must contain normalized, closed SVG path data.");
      }
      const effect = role === "effect", minLength = effect ? 20 : 60, minCurves = effect ? 1 : 2, minLines = effect ? 3 : 6;
      if (!["environment", "context", "background"].includes(role) &&
          (layer.path_d.length < minLength || ((layer.path_d.match(/[CcQq]/g) || []).length < minCurves && (layer.path_d.match(/[LlHhVv]/g) || []).length < minLines))) {
        throw new Error("The provider scene layer " + layer.id + " is not sufficiently detailed for its semantic role.");
      }
      if (!/^#[0-9a-fA-F]{6}$/.test(layer.fill) || !/^#[0-9a-fA-F]{6}$/.test(layer.stroke)) {
        throw new Error("Every scene layer must retain a valid illustrated fill and stroke.");
      }
      if (layer.character_id || layer.part_id || layer.parent_part_id) {
        if (!layer.character_id || !layer.part_id) throw new Error("Character rig metadata must only appear on complete articulated character layers.");
        characterIds.add(String(layer.character_id));
      }
    }
    const characterParts = new Map(layerArray.filter(layer => layer.character_id && layer.part_id)
      .map(layer => [String(layer.part_id), layer]));
    for (const layer of layerArray.filter(item => item.character_id && item.part_id)) {
      if (layer.parent_part_id && (!characterParts.has(String(layer.parent_part_id)) || layer.parent_part_id === layer.part_id)) {
        throw new Error("A character part references an invalid articulated parent.");
      }
    }
  }
  if (Math.abs(cursor - range.end) > 0.05) throw new Error("The directed shots do not cover the full conceptual scene.");
  const firstShot = sceneShots[0];
  const sceneLayers = firstShot.layers.filter(layer => sceneSpecificRoles.has(String(layer.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_")));
  geometryByScene.set(sceneIndex, sceneLayers.map(layer => String(layer.path_d || "").replace(/\s+/g, " ").trim()).sort().join("|"));
}
if (geometryByScene.size !== story.length || new Set([...geometryByScene.values()]).size !== story.length) {
  throw new Error("The director reused the same scene-specific object geometry across conceptual scenes.");
}
if (characterIds.size) {
  if (!Array.isArray(data.character_bible) || ![...characterIds].every(id => data.character_bible.some(character => character.character_id === id))) {
    throw new Error("Explicit character layers must have matching reusable character bible entries.");
  }
  if (!Array.isArray(data.reusable_rigs) || ![...characterIds].every(id => data.reusable_rigs.some(rig => rig.character_id === id && rig.bones?.length >= 1))) {
    throw new Error("Explicit articulated characters must have matching reusable rigs.");
  }
} else if ((data.character_bible || []).length || (data.reusable_rigs || []).length) {
  throw new Error("Object-only scenes must not receive synthetic character rigs.");
}
fs.mkdirSync("artifacts", { recursive: true });
fs.writeFileSync("artifacts/jai-real-scene-plan.json", JSON.stringify(data, null, 2));

console.log("PASS production scene director: " + data.provider + "; " + data.shots.length + " validated vector shots; fallback=false");
