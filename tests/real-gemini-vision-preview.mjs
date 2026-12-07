const base = (process.env.JAI_PREVIEW_URL || "").replace(/\/$/, "");
if (!base) throw new Error("JAI_PREVIEW_URL is required");
const { renderRealShotFrame, visionFixtureShot } = await import("./real-rendered-frame.mjs");
const renderedFrame = await renderRealShotFrame(visionFixtureShot);
const response = await fetch(base + "/api/inspect-visual", {
  method: "POST",
  headers: {
    "content-type": "application/json",
    ...(process.env.VERCEL_AUTOMATION_BYPASS_SECRET ? { "x-vercel-protection-bypass": process.env.VERCEL_AUTOMATION_BYPASS_SECRET } : {})
  },
  body: JSON.stringify({
    topic: "El ciclo del agua: evaporación, condensación y precipitación",
    script: "El agua se evapora con el calor del sol, se condensa en nubes y cae como precipitación.",
    images: [{
      image_base64: renderedFrame,
      subject: visionFixtureShot.subject,
      state: visionFixtureShot.visual_state,
      action: visionFixtureShot.visual_action,
      proof: visionFixtureShot.visual_prompt_en
    }]
  }),
  signal: AbortSignal.timeout(65000)
});
const raw = await response.text();
let data;
try { data = JSON.parse(raw); } catch { throw new Error("Gemini Vision devolvió contenido no JSON; HTTP " + response.status); }
if (!response.ok) {
  const message = String(data.error || "request failed");
  if (response.status === 429 || /billing|payment required|paid plan|upgrade to a paid|charges may apply/i.test(message)) {
    throw new Error("STOP: free quota/billing guard HTTP " + response.status + ": " + message);
  }
  throw new Error("Gemini Vision HTTP " + response.status + ": " + message + (data.diagnosticCode ? " [" + data.diagnosticCode + "]" : ""));
}
if (!Array.isArray(data.results) || data.results.length !== 1 || data.results[0]?.status !== "pass" || Number(data.results[0]?.score) < 80 || !String(data.results[0]?.reason || "").trim() || (data.results[0]?.issues || []).length !== 0) {
  throw new Error("Gemini Vision no devolvió una inspección estructurada válida.");
}
console.log("PASS Gemini Vision semantic inspection of real 720x1280 J.A.I. renderer output: score " + data.results[0].score + ", model " + data.model);
console.log("GEMINI VISION VALIDATION PASSED: real provider response received through Preview.");
