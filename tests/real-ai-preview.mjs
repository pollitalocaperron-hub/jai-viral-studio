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
    body: JSON.stringify({ topic, script: narration, story, retention_map: [], style_profile_id: "cinematic-cartoon-story" }),
    signal: AbortSignal.timeout(65000)
  });
  responseStatus = workerResponse.status;
  const raw = await workerResponse.text();
  try { data = JSON.parse(raw); } catch { throw new Error("Dev Worker scene direction returned non-JSON HTTP " + responseStatus + ": " + raw.slice(0, 300)); }
} else {
  const response = apiResponse();
  await directScenesHandler({
    method: "POST", headers: {},
    body: { topic, script: narration, story, retention_map: [], style_profile_id: "cinematic-cartoon-story" }
  }, response);
  responseStatus = response.statusCode;
  data = response.body || {};
}
if (responseStatus < 200 || responseStatus >= 300) {
  const message = String(data.error || "request failed");
  if (responseStatus === 429 || data.diagnosticCode === "FREE_QUOTA_EXHAUSTED" || /cuota|rate.?limit/i.test(message)) {
    throw new Error("STOP: free provider quota limit HTTP " + responseStatus + ": " + message + "; provider_failures=" + JSON.stringify(data.providerFailures || []));
  }
  throw new Error("Scene direction failed HTTP " + responseStatus + ": " + message + "; providerDiagnostics=" + JSON.stringify({provider:data.provider,fallbackReason:data.fallbackReason,providerFailures:data.providerFailures,groq:data.groqResponseMeta,gemini:data.geminiResponseMeta,validationError:data.validationError,directorOutputSummary:data.directorOutputSummary}) + "; sceneDiagnostics=" + JSON.stringify(data.sceneDiagnostics || []));
}
if (data.fallback_mode || !/^(Groq|Gemini)/.test(String(data.provider || ""))) {
  throw new Error("SCENE DIRECTOR NOT VALIDATED: provider=" + (data.provider || "unknown") + ", fallback=" + Boolean(data.fallback_mode) + ", diagnostics=" + JSON.stringify({providerFailures:data.providerFailures,groq:data.groqResponseMeta,gemini:data.geminiResponseMeta,directorOutputSummary:data.directorOutputSummary,parseDiagnostics:data.parseDiagnostics,outputPreview:data.outputPreview,outputTail:data.outputTail,validationError:data.validationError,fallbackReason:data.fallbackReason}));
}
if (data.vector_preview_ready !== true || !Array.isArray(data.shots) || data.shots.length < story.length || data.shots.length > story.length * 2) {
  throw new Error("The real provider must return one or two complete animated shots per conceptual scene.");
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
const requiredLayers = ["subject", "head", "arm", "context", "detail", "prop"];
const characterIds = new Set();
for (let sceneIndex = 0; sceneIndex < story.length; sceneIndex++) {
  const range = sceneRange(story[sceneIndex].time, sceneIndex);
  const sceneShots = (shotsByScene.get(sceneIndex) || []).sort((a, b) => Number(a.start_seconds) - Number(b.start_seconds));
  if (sceneShots.length < 1 || sceneShots.length > 2) throw new Error("Each conceptual scene must contain one or two directed shots.");
  if (Math.abs(Number(sceneShots[0].start_seconds) - range.start) > 0.25 ||
      Math.abs(Number(sceneShots[sceneShots.length - 1].end_seconds) - range.end) > 0.25) {
    throw new Error("The directed shots must cover the complete approved scene interval.");
  }
  for (let shotIndex = 0; shotIndex < sceneShots.length; shotIndex++) {
    const shot = sceneShots[shotIndex];
    const duration = Number(shot.end_seconds) - Number(shot.start_seconds);
    if (duration < 3 || duration > 9.25 || Number(shot.start_seconds) < range.start - 0.25 || Number(shot.end_seconds) > range.end + 0.25) {
      throw new Error("Each directed shot must last 3–9 seconds and remain inside its approved scene.");
    }
    if (shotIndex > 0 && Math.abs(Number(sceneShots[shotIndex - 1].end_seconds) - Number(shot.start_seconds)) > 0.25) {
      throw new Error("Consecutive shots within a scene must not contain gaps or overlaps.");
    }
    if (!Array.isArray(shot.narration_sync) || shot.narration_sync.length < 2) {
      throw new Error("Each shot must synchronize both physical animation actions.");
    }
    const layers = new Map((shot.layers || []).map(layer => [layer.id, layer]));
  if (requiredLayers.some(id => !layers.has(id))) throw new Error("A provider shot is missing a required narrative layer.");
  const torso = layers.get("subject"), head = layers.get("head"), arm = layers.get("arm");
  if (!torso.character_id || torso.part_id !== "torso" || head.character_id !== torso.character_id ||
      head.part_id !== "head" || head.parent_part_id !== "torso" ||
      arm.character_id !== torso.character_id || arm.part_id !== "arm" || arm.parent_part_id !== "torso") {
    throw new Error("The protagonist character rig is missing or inconsistent.");
  }
  characterIds.add(torso.character_id);
  const targets = new Set((shot.animation_steps || []).map(step => step.target_id));
  if (!targets.has("arm") || !targets.has("prop")) throw new Error("The shot does not animate the character arm and manipulated prop.");
  for (const step of shot.animation_steps || []) {
    const from = step.from_transform || {}, to = step.to_transform || {};
    const delta = Math.max(Math.abs(Number(to.x) - Number(from.x)), Math.abs(Number(to.y) - Number(from.y)),
      Math.abs(Number(to.rotation) - Number(from.rotation)) * 1.5, Math.abs(Number(to.scale) - Number(from.scale)) * 100,
      Math.abs(Number(to.opacity) - Number(from.opacity)) * 100);
    if (delta < 48) throw new Error("The provider animation is too subtle to read: each physical arm/prop action must move at least 48 px equivalents.");
  }
  for (const layer of shot.layers) {
    if (typeof layer.path_d !== "string" || !/[zZ]$/.test(layer.path_d) || /<svg|<path/i.test(layer.path_d)) {
      throw new Error("Every exported scene layer must contain normalized, closed SVG path data.");
    }
    if (["subject", "head", "arm", "detail", "prop"].includes(layer.id) &&
        (layer.path_d.length < 180 || layer.path_d.length > 900 || (layer.path_d.match(/[CcQq]/g) || []).length < 3)) {
      throw new Error("The provider scene layer " + layer.id + " is not sufficiently detailed (180–900 SVG characters and at least three curves required).");
    }
    if (!/^#[0-9a-fA-F]{6}$/.test(layer.fill) || !/^#[0-9a-fA-F]{6}$/.test(layer.stroke)) {
      throw new Error("Every scene layer must retain a valid illustrated fill and stroke.");
    }
  }
  if (shot.layers.filter(layer => ["context", "detail", "prop"].includes(layer.id)).some(layer => layer.character_id || layer.part_id || layer.parent_part_id)) {
    throw new Error("Environment and props must remain separate from the protagonist's articulated rig.");
  }
  }
}
const geometryByScene = new Map();
for (const shot of data.shots) {
  const sceneIndex = Number(shot.scene_index);
  if (!geometryByScene.has(sceneIndex)) geometryByScene.set(sceneIndex, shot);
}
for (const id of ["detail", "prop"]) {
  const signatures = new Set([...geometryByScene.values()].map(shot => {
    const layer = (shot.layers || []).find(item => item.id === id);
    return String(layer?.path_d || "").replace(/\s+/g, " ").trim();
  }));
  if (signatures.size !== geometryByScene.size) throw new Error("The director reused " + id + " geometry across scenes instead of drawing the specific action and physical state.");
}
if (characterIds.size !== 1) throw new Error("The protagonist identity changes between shots.");
const characterId = [...characterIds][0];
if (!Array.isArray(data.character_bible) || !data.character_bible.some(character => character.character_id === characterId)) {
  throw new Error("The director did not return a reusable character bible.");
}
if (!Array.isArray(data.reusable_rigs) || !data.reusable_rigs.some(rig => rig.character_id === characterId && rig.bones?.length >= 3)) {
  throw new Error("The director did not return a reusable character rig.");
}
fs.mkdirSync("artifacts", { recursive: true });
fs.writeFileSync("artifacts/jai-real-scene-plan.json", JSON.stringify(data, null, 2));

console.log("PASS production scene director: " + data.provider + "; " + data.shots.length + " validated vector shots; fallback=false");
