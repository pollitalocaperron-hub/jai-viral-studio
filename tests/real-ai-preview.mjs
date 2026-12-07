const base = (process.env.JAI_PREVIEW_URL || "").replace(/\/$/, "");
if (!base) throw new Error("JAI_PREVIEW_URL is required");
const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
if (!bypass) throw new Error("VERCEL_AUTOMATION_BYPASS_SECRET is required to reach the protected Preview.");
const topic = "El ciclo del agua: evaporación, condensación y precipitación";
const narration = "El sol calienta el agua de los océanos y provoca su evaporación. El vapor asciende, se enfría y se condensa formando nubes. Cuando las gotas se unen y pesan más, caen como lluvia y regresan a ríos y océanos.";
const story = [
  { time: "00:00–00:08", objective: "Mostrar el agua del océano calentada por el sol", teaching_point: "El calor solar inicia la evaporación", visual_proof: "El agua pasa a vapor", visual_subject: "Océano y sol", visual_state: "Agua líquida calentándose", visual_action: "El vapor asciende desde el mar", visual_composition: "Plano vertical amplio", continuity_anchor: "Mantener la misma masa de agua y paleta" },
  { time: "00:08–00:16", objective: "Explicar el ascenso y enfriamiento del vapor", teaching_point: "El vapor se enfría al ascender", visual_proof: "Vapor que llega a una zona fría", visual_subject: "Vapor de agua ascendente", visual_state: "Vapor elevándose", visual_action: "El vapor asciende y se enfría", visual_composition: "Seguimiento vertical", continuity_anchor: "Conservar el origen oceánico del vapor" },
  { time: "00:16–00:23", objective: "Mostrar la condensación en nubes", teaching_point: "El vapor forma pequeñas gotas", visual_proof: "Nube con gotas visibles", visual_subject: "Nube de gotas de agua", visual_state: "Gotas agrupadas", visual_action: "Las gotas se condensan y forman nubes", visual_composition: "Detalle de la nube", continuity_anchor: "Mantener la continuidad del agua" },
  { time: "00:23–00:30", objective: "Mostrar la precipitación y el retorno del agua", teaching_point: "La lluvia devuelve el agua a la superficie", visual_proof: "Gotas de lluvia que llegan a tierra y ríos", visual_subject: "Lluvia y río", visual_state: "Agua precipitando", visual_action: "La lluvia cae y fluye hacia el océano", visual_composition: "Plano vertical de ciclo", continuity_anchor: "Cerrar el ciclo hacia el océano inicial" }
];
const response = await fetch(base + "/api/direct-scenes", {
  method: "POST",
  headers: { "content-type": "application/json", "x-vercel-protection-bypass": bypass },
  body: JSON.stringify({ topic, script: narration, story, retention_map: [], style_profile_id: "paper-craft-explainer", preview_provider_test: "groq" }),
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
  throw new Error("Groq scene direction failed HTTP " + response.status + ": " + message);
}
if (data.fallback_mode || !String(data.provider || "").startsWith("Groq")) {
  throw new Error("GROQ SCENE DIRECTION NOT VALIDATED: provider=" + (data.provider || "unknown") + ", fallback=" + Boolean(data.fallback_mode) + ", reason=" + (data.fallback_reason || "none") + ", provider_failures=" + JSON.stringify(data.provider_failures || []));
}
if (data.vector_preview_ready !== true || !Array.isArray(data.shots) || data.shots.length < story.length * 2) {
  throw new Error("Groq did not return a complete validated vector scene plan.");
}
console.log("PASS independent Groq scene direction: " + data.provider + "; " + data.shots.length + " validated vector shots; fallback=false");
