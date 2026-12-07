const base = (process.env.JAI_PREVIEW_URL || "").replace(/\/$/, "");
if (!base) throw new Error("JAI_PREVIEW_URL is required");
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
      image_base64: "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPwF//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPwF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9oADAMBAAIAAwAAABD/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/EB//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/EB//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAwE/EB//2Q==",
      subject: "Una gota de agua",
      state: "Gota de agua visible",
      action: "La gota permanece visible para inspección",
      proof: "El fotograma contiene una imagen JPEG para analizar"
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
if (!Array.isArray(data.results) || data.results.length !== 1 || !["pass", "revise"].includes(data.results[0]?.status)) {
  throw new Error("Gemini Vision no devolvió una inspección estructurada válida.");
}
console.log("PASS Gemini Vision: status " + data.results[0].status + ", score " + data.results[0].score + ", model " + data.model);
console.log("GEMINI VISION VALIDATION PASSED: real provider response received through Preview.");
