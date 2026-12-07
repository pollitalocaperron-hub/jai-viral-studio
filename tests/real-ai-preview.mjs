const base = (process.env.JAI_PREVIEW_URL || "").replace(/\/$/, "");
if (!base) throw new Error("JAI_PREVIEW_URL is required");
const post = async (path, body) => {
  const response = await fetch(base + path, {
    method: "POST",
    headers: { "content-type": "application/json", ...(process.env.VERCEL_AUTOMATION_BYPASS_SECRET ? { "x-vercel-protection-bypass": process.env.VERCEL_AUTOMATION_BYPASS_SECRET } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(65000)
  });
  const raw = await response.text();
  let data;
  try { data = JSON.parse(raw); } catch { throw new Error(path + " returned non-JSON HTTP " + response.status + ": " + raw.slice(0, 300)); }
  if (!response.ok) {
    const message = String(data.error || "request failed");
    if (response.status === 429 || /billing|payment required|paid plan|upgrade to a paid|charges may apply/i.test(message)) {
      throw new Error("STOP: provider quota or billing warning at " + path + " (HTTP " + response.status + "): " + message);
    }
    throw new Error(path + " failed HTTP " + response.status + ": " + message);
  }
  return data;
};
console.log("REAL AI VALIDATION: Preview only; no production URL and no API keys in runner.");
const plan = await post("/api/generate", {
  topic: "El ciclo del agua: evaporación, condensación y precipitación",
  duration: "30–45 segundos",
  platform: "Reels",
  format_mode: "educativo",
  cta_goal: "follow"
});
if (plan.clarification_required) throw new Error("Generation requires clarification instead of producing a complete plan.");
if (typeof plan.script !== "string" || !plan.script.trim() || !Array.isArray(plan.story) || plan.story.length < 4 || !Array.isArray(plan.retention_map)) {
  throw new Error("Generation response is missing a usable script, storyboard, or retention map.");
}
console.log("GENERATION provider: " + (plan.provider || "not reported") + "; fallback=" + Boolean(plan.fallback_mode || plan.fallback_reason));
console.log("PASS generation: script + " + plan.story.length + " scenes + retention map");
const shots = await post("/api/direct-scenes", {
  topic: "El ciclo del agua: evaporación, condensación y precipitación",
  script: plan.script,
  story: plan.story,
  retention_map: plan.retention_map
});
if (shots.vector_preview_ready !== true || !Array.isArray(shots.shots) || shots.shots.length < plan.story.length * 2) {
  throw new Error("Scene director did not return a complete vector shot plan.");
}
if (shots.fallback_mode || !String(shots.provider || "").startsWith("Groq")) {
  throw new Error("GROQ SCENE DIRECTION NOT VALIDATED: expected a real Groq-generated plan; received provider=" + (shots.provider || "unknown") + ", fallback=" + Boolean(shots.fallback_mode) + ", reason=" + (shots.fallback_reason || "none"));
}
console.log("PASS real Groq scene direction: " + shots.provider + "; " + shots.shots.length + " vector shots");
const voice = await post("/api/narrate", { text: plan.script, voice: "Kore" });
if (typeof voice.audioBase64 !== "string" || voice.audioBase64.length < 1000) throw new Error("Gemini TTS returned no usable audio payload.");
console.log("PASS narration: Gemini returned " + voice.audioBase64.length + " base64 characters; model=" + (voice.model || voice.provider || voice.mimeType || "not reported"));
const pixelJpeg = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPwF//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPwF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9oADAMBAAIAAwAAABD/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/EB//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/EB//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAwE/EB//2Q==";
const visual = await post("/api/inspect-visual", {
  topic: "El ciclo del agua: evaporación, condensación y precipitación",
  script: plan.script,
  images: [{
    image_base64: pixelJpeg,
    subject: "Una gota de agua",
    state: "Gota de agua visible",
    action: "La gota permanece visible para inspección de imagen",
    proof: "El fotograma contiene una imagen JPEG que el inspector debe analizar"
  }]
});
if (!Array.isArray(visual.results) || visual.results.length !== 1 || visual.results[0]?.status !== "pass" || Number(visual.results[0]?.score) < 80 || !String(visual.results[0]?.reason || "").trim() || (visual.results[0]?.issues || []).length !== 0) {
  throw new Error("GEMINI VISION NOT APPROVED: expected semantic pass with score >=80 and no issues; received " + JSON.stringify(visual.results?.[0] || null));
}
console.log("PASS Gemini Vision semantic inspection: score " + visual.results[0].score);
console.log("REAL AI VALIDATION PASSED: generation, scene direction, TTS, and visual inspection all called through Vercel Preview.");
