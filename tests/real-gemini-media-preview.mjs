const base = (process.env.JAI_PREVIEW_URL || "").replace(/\/$/, "");
if (!base) throw new Error("JAI_PREVIEW_URL is required");
const post = async (path, body) => {
  const response = await fetch(base + path, {
    method: "POST",
    headers: { "content-type": "application/json", ...(process.env.VERCEL_AUTOMATION_BYPASS_SECRET ? { "x-vercel-protection-bypass": process.env.VERCEL_AUTOMATION_BYPASS_SECRET } : {}) },
    body: JSON.stringify(body), signal: AbortSignal.timeout(65000)
  });
  const raw = await response.text();
  let data; try { data = JSON.parse(raw); } catch { throw new Error(path + " returned non-JSON HTTP " + response.status); }
  if (!response.ok) {
    const message = String(data.error || "request failed");
    const detail = [data.diagnosticCode, data.providerFailure, data.providerStatus].filter(Boolean).join(" | ");
    if (response.status === 429 || /billing|payment required|paid plan|upgrade to a paid|charges may apply/i.test(message + " " + detail)) throw new Error("STOP: free quota/billing guard at " + path + " HTTP " + response.status + ": " + message + (detail ? " [" + detail + "]" : ""));
    throw new Error(path + " failed HTTP " + response.status + ": " + message + (detail ? " [" + detail + "]" : ""));
  }
  return data;
};
const narrationText = "El agua de los océanos se calienta con el sol y se evapora. El vapor asciende, se enfría y forma pequeñas gotas que se agrupan en las nubes. Cuando las gotas crecen y pesan más, caen como lluvia. Así continúa el ciclo del agua.";
console.log("Gemini media validation: Preview only; no Groq calls.");
let ttsFailure = null;
try {
  const voice = await post("/api/narrate", { text: narrationText, voice: "Kore" });
  if (typeof voice.audioBase64 !== "string" || voice.audioBase64.length < 1000) throw new Error("Gemini TTS returned no usable audio.");
  console.log("PASS Gemini TTS: " + voice.audioBase64.length + " base64 characters; " + voice.mimeType + "; provider=" + (voice.provider || "not reported"));
} catch (error) {
  const message = String(error?.message || error);
  if (/STOP:|HTTP 429|billing|payment required|paid plan|charges may apply/i.test(message)) throw error;
  ttsFailure = message;
  console.error("FAIL Gemini TTS (continuing to test Vision independently): " + message);
}
const pixelJpeg = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPwF//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPwF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9oADAMBAAIAAwAAABD/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/EB//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/EB//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAwE/EB//2Q==";
const visualRequest = {
  topic: "El ciclo del agua: evaporación, condensación y precipitación", script: narrationText,
  images: [{ image_base64: pixelJpeg, subject: "Una gota de agua", state: "Gota de agua visible", action: "La gota permanece visible para inspección", proof: "El fotograma contiene una imagen JPEG para analizar" }]
};
let visual;
try {
  visual = await post("/api/inspect-visual", visualRequest);
} catch (error) {
  if (!/HTTP 503/.test(String(error?.message || error))) throw error;
  console.warn("Gemini Vision returned HTTP 503; retrying once after a short cooldown (no retry on quota errors).");
  await new Promise(resolve => setTimeout(resolve, 1000));
  visual = await post("/api/inspect-visual", visualRequest);
}
if (!Array.isArray(visual.results) || visual.results.length !== 1 || visual.results[0]?.status !== "pass" || Number(visual.results[0]?.score) < 80 || !String(visual.results[0]?.reason || "").trim() || (visual.results[0]?.issues || []).length !== 0) throw new Error("GEMINI VISION NOT APPROVED: expected semantic pass with score >=80 and no issues; received " + JSON.stringify(visual.results?.[0] || null));
console.log("PASS Gemini Vision semantic inspection: score " + visual.results[0].score + ", model " + visual.model);
if (ttsFailure) throw new Error("Gemini Vision passed, but Gemini TTS remains unvalidated: " + ttsFailure);
console.log("GEMINI MEDIA VALIDATION PASSED: TTS and Vision reached real Gemini endpoints through Preview.");
