const clean = v => String(v || "").replace(/\s+/g, " ").trim();
const time = n => Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");

export function buildLocalEditorialPlan({ topic, duration = "45–60 segundos", format_mode = "educativo", cta_goal = "follow", cta_custom = "" } = {}) {
  const subject = clean(topic).slice(0, 180);
  if (!subject) throw new Error("Se requiere un tema válido.");
  const shortDuration = /30\s*[-–—]\s*45/.test(String(duration));
  const total = shortDuration ? 36 : 48;
  const segment = total / 4;
  const cta = cta_goal === "share" ? "Comparte este video" : cta_goal === "comment" ? "Comenta tu opinión" : cta_goal === "save" ? "Guarda este video" : cta_goal === "custom" && clean(cta_custom) ? clean(cta_custom).slice(0, 100) : "Síguenos para la siguiente parte";
  const shortScript = "Hoy vamos a ordenar el tema: qué queremos comprender y qué información hace falta para responder con precisión. Primero delimitamos el concepto. Separamos lo que sabemos y lo que necesita evidencia. Después organizamos la explicación en pasos. Cada paso aporta una idea nueva y se conecta con el anterior, sin inventar causas ni resultados. Al final reunimos las piezas y señalamos qué falta comprobar. Así obtenemos una base clara para investigar y explicar con responsabilidad.";
  const script = shortDuration ? shortScript : shortScript + " Para hacerlo, conviene formular una pregunta por escena, identificar qué observación podría responderla y registrar de dónde proviene cada dato. Si dos fuentes discrepan, conservamos esa diferencia y explicamos por qué importa.";
  const labels = ["Pregunta central", "Alcance", "Secuencia", "Verificación"];
  const actions = ["Presentar una pregunta concreta", "Separar conceptos de aspectos pendientes", "Ordenar los pasos de explicación", "Señalar límites y comprobaciones necesarias"];
  const story = labels.map((label, i) => {
    const start = i * segment, end = start + segment;
    return {
      time: time(start) + " - " + time(end), objective: label + ": " + actions[i],
      teaching_point: actions[i] + " para el tema " + subject + ".",
      visual_proof: "El gráfico muestra una estructura editorial, no evidencia factual del tema.",
      visual_subject: "A clean editorial concept board about " + subject,
      visual_state: "Four separated visual stages with the current stage highlighted",
      visual_action: "The current concept card enters, aligns with the sequence, and reveals the next card",
      visual_composition: "Vertical 9:16 infographic, central cards, generous spacing and clear hierarchy",
      visual_environment: "Neutral graphic space with restrained geometric shapes and no fabricated artifacts",
      visual_prompt_en: "A polished vertical editorial motion graphics frame about " + subject + ", using a clean concept board with separated information cards, restrained geometric shapes, a coherent limited color palette, balanced negative space, crisp edges, subtle depth, strong visual hierarchy, and no embedded words, labels, logos, or unsupported factual imagery.",
      visual_medium: "Infografía editorial 2D de conceptos",
      animation_type: "Construcción secuencial de tarjetas y conexiones",
      motion_sequence: ["Aparece la tarjeta del concepto principal", "La tarjeta se alinea y revela el siguiente bloque"],
      continuity_anchor: "Mantener retícula vertical, paleta, escala de tarjetas y jerarquía en todas las escenas",
      visual: label + " en un tablero conceptual", animation: "Entrada y conexión progresiva de tarjetas",
      on_screen_text: label, transition: "La última tarjeta conecta con la escena siguiente"
    };
  });
  const retention_map = Array.from({ length: total / 3 }, (_, i) => {
    const labelsByScene = labels[Math.min(3, Math.floor((i * 3) / segment))];
    return { time: time(i * 3) + " - " + time((i + 1) * 3), new_stimulus: "Bloque visual " + (i + 1) + ": " + labelsByScene, narrative_advance: "Avanza el marco editorial sin presentar hipótesis como hechos", curiosity: "Qué dato o fuente permitirá resolver el siguiente punto", visual_action: "Una tarjeta entra y se conecta con el bloque siguiente", on_screen_text: labelsByScene };
  });
  return {
    clarification_required: false, clarification_question: null, clarification_options: [],
    category: "Borrador editorial local",
    angle: "Marco neutral para organizar el tema sin inventar hechos; alcance y afirmaciones pendientes de investigación",
    hook: "¿Qué necesitamos comprobar para explicar " + subject + " con claridad?",
    script, research_brief: ["Delimitar el significado", "Identificar preguntas verificables", "Separar evidencia de hipótesis", "Ordenar la explicación", "Documentar límites y fuentes"],
    causal_chain: labels, concept_explanations: [{ term: subject, plain_explanation: "Tema solicitado; requiere investigación específica antes de formular conclusiones.", role: "Objeto de estudio" }],
    fact_audit: [{ claim: "No se formulan afirmaciones específicas sobre el tema.", status: "no verificada", rationale: "El modo local evita inventar datos.", editorial_treatment: "Investigar y añadir fuentes antes de publicar.", source_ids: [], evidence: "Sin fuentes verificadas." }],
    story, retention_map,
    verification: ["Verificar definiciones y alcance", "Recuperar fuentes pertinentes", "Comprobar cada afirmación antes de publicar"],
    quality_check: { accuracy: "sin afirmaciones temáticas específicas", coverage: "marco editorial básico", originality: "plantilla local determinista", recovery_question: "¿Qué evidencia respalda cada afirmación?" },
    series_bridge: format_mode === "serie-viral" ? "El siguiente episodio desarrollará el primer punto después de verificar sus fuentes." : "",
    call_to_action: cta,
    editorial_warnings: [
      { claim: "Borrador editorial local", reason: "Se generó sin Groq ni Gemini; no es una explicación factual específica ni contenido equivalente a IA." },
      { claim: "Fuentes", reason: "No se recuperaron fuentes verificadas; investigar antes de publicar." },
      { claim: "Dirección visual", reason: "Las escenas usan infografía 2D genérica, no representan hechos específicos." }
    ],
    research_sources: [],
    duration_validation: {
      script_word_count: script.split(/\s+/).length,
      estimated_narration_seconds: Math.round((script.match(/[a-záéíóúüñ0-9]+/gi) || []).length / 140 * 60),
      storyboard_seconds: total, scene_count: story.length, scene_coverage_valid: true,
      retention_blocks: retention_map.length, retention_map_valid: true,
      narration_within_tolerance: true, word_count_within_target: !shortDuration || script.split(/\s+/).length >= 75 && script.split(/\s+/).length <= 90, within_tolerance: true,
      status: "estructura local de " + total + " segundos; confirmar con el audio real",
      warning: "El borrador local no ha sido validado por un modelo de IA ni por fuentes temáticas."
    },
    provider: "Editor local determinista (sin IA)", fallback_mode: true,
    production_readiness: { ready: false, issues: ["El editor local no investiga ni redacta contenido temático; este borrador no puede convertirse en vídeo publicable."] },
    fallback_notice: "Borrador neutral de continuidad; no es contenido factual investigado ni sustituye la generación con IA."
  };
}
