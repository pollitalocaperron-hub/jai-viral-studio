import fs from "node:fs";
const base = (process.env.JAI_PREVIEW_URL || "").replace(/\/$/, "");
if (!base) throw new Error("JAI_PREVIEW_URL is required");
const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
if (!bypass) throw new Error("VERCEL_AUTOMATION_BYPASS_SECRET is required to reach the protected Preview.");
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
const response = await fetch(base + "/api/direct-scenes", {
  method: "POST",
  headers: { "content-type": "application/json", "x-vercel-protection-bypass": bypass },
  body: JSON.stringify({ topic, script: narration, story, retention_map: [], style_profile_id: "paper-craft-explainer" }),
  signal: AbortSignal.timeout(65000)
});
const raw = await response.text();
let data;
try { data = JSON.parse(raw); } catch { throw new Error("Groq scene direction returned non-JSON HTTP " + response.status + ": " + raw.slice(0, 300)); }
if (!response.ok) {
  const message = String(data.error || "request failed");
  if (response.status === 429 || data.diagnosticCode === "FREE_QUOTA_EXHAUSTED" || /cuota|rate.?limit/i.test(message)) {
    throw new Error("STOP: Groq free quota limit HTTP " + response.status + ": " + message + "; provider_failures=" + JSON.stringify(data.providerFailures || []));
  }
  throw new Error("Scene direction failed HTTP " + response.status + ": " + message + "; providerDiagnostics=" + JSON.stringify({provider:data.provider,fallbackReason:data.fallbackReason,providerFailures:data.providerFailures,groq:data.groqResponseMeta,gemini:data.geminiResponseMeta,outputLength:data.outputLength,outputPreview:data.outputPreview,outputTail:data.outputTail,directorOutputSummary:data.directorOutputSummary}) + "; sceneDiagnostics=" + JSON.stringify(data.sceneDiagnostics || []));
}
if (data.fallback_mode || !/^(Groq|Gemini)/.test(String(data.provider || ""))) {
  throw new Error("SCENE DIRECTOR NOT VALIDATED: provider=" + (data.provider || "unknown") + ", fallback=" + Boolean(data.fallback_mode) + ", diagnostics=" + JSON.stringify({providerFailures:data.providerFailures,groq:data.groqResponseMeta,gemini:data.geminiResponseMeta,directorOutputSummary:data.directorOutputSummary,validationError:data.validationError,fallbackReason:data.fallbackReason}));
}
if (data.vector_preview_ready !== true || !Array.isArray(data.shots) || data.shots.length !== story.length) {
  throw new Error("The real provider did not return the complete eight-shot plan.");
}
const requiredLayers = ["subject", "head", "arm", "context", "detail", "prop"];
const characterIds = new Set();
for (const shot of data.shots) {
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
