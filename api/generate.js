import { applyApiCors } from "../cors.js";
import { fetchGeminiWithRetry, parseGeminiRetryAfter } from "./gemini-request.js";
import { buildLocalEditorialPlan } from "./local-editorial-fallback.js";
import { assessEditorialProduction } from "./editorial-quality-gate.js";
async function generatePlanHandler(req, res) {
  if (!applyApiCors(req, res)) {
    return res.status(403).json({ error: "Origen no autorizado." });
  }
  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Método no permitido." });
  }

  const { topic, notes = "", duration = "45–60 segundos", platform = "Reels", format_mode = "educativo", cta_goal = "follow", cta_custom = "", learning_memory = "", series_bible = null } = req.body || {};
  if (typeof topic !== "string" || !topic.trim() || topic.length > 500) {
    return res.status(400).json({ error: "Escribe un tema válido (máximo 500 caracteres)." });
  }

  const safeNotes = typeof notes === "string" ? notes.slice(0, 5000) : "";
  const safeLearningMemory = typeof learning_memory === "string" ? learning_memory.slice(0, 2400) : "";
  const safeSeriesBible = series_bible && typeof series_bible === "object" && !Array.isArray(series_bible) ? JSON.stringify(series_bible).slice(0, 9000) : "";
  const safeFormatMode = format_mode === "serie-viral" ? "serie-viral" : "educativo";
  const allowedCtas = new Set(["follow", "share", "comment", "save", "custom"]);
  const safeCtaGoal = allowedCtas.has(cta_goal) ? cta_goal : "follow";
  const safeCtaCustom = typeof cta_custom === "string" ? cta_custom.trim().slice(0, 120) : "";
  const ctaInstruction = safeCtaGoal === "share" ? "Comparte este video" : safeCtaGoal === "comment" ? "Comenta tu opinión" : safeCtaGoal === "save" ? "Guarda este video" : safeCtaGoal === "custom" ? (safeCtaCustom || "Síguenos para la siguiente parte") : "Síguenos para la siguiente parte";
  // One wall-clock budget covers research, providers and storyboard repair.
  // Keep headroom for validation and the HTTP response inside the platform limit.
  const generationDeadline = Date.now() + 52000;
  const remainingGenerationMs = () => Math.max(0, generationDeadline - Date.now());
  const boundedGenerationTimeout = (maximumMs, reserveMs = 1200) => {
    const remaining = remainingGenerationMs() - reserveMs;
    return remaining < 1000 ? 0 : Math.min(maximumMs, remaining);
  };
  // Investigación académica abierta mediante OpenAlex; no requiere clave ni tarjeta.
  async function fetchResearchSources(query) {
    try {
      const url = "https://api.openalex.org/works?search=" + encodeURIComponent(query) + "&sort=relevance_score:desc&per-page=16&select=id,doi,title,type,publication_year,authorships,primary_location,abstract_inverted_index,cited_by_count";
      const researchTimeout = boundedGenerationTimeout(6000);\n      if (!researchTimeout) return [];\n      const response = await fetch(url, { signal: AbortSignal.timeout(researchTimeout), headers: { "Accept": "application/json", "User-Agent": "JAI-Viral-Studio/1.0 (open educational production)" } });
      if (!response.ok) throw new Error("OpenAlex HTTP " + response.status);
      const body = await response.json();
      return (body.results || []).slice(0, 6).map((work, index) => {
        let abstract = "";
        if (work.abstract_inverted_index && typeof work.abstract_inverted_index === "object") {
          const words = [];
          for (const [word, positions] of Object.entries(work.abstract_inverted_index)) for (const position of positions || []) words[position] = word;
          abstract = words.filter(Boolean).join(" ").slice(0, 500);
        }
        const authors = (work.authorships || []).slice(0, 3).map(a => a.author && a.author.display_name).filter(Boolean).join(", ");
        return { id: "S" + (index + 1), title: work.title || "Título no disponible", type: work.type || "tipo no indicado", year: work.publication_year || null, authors, source_name: work.primary_location?.source?.display_name || "", doi: work.doi || "", url: (work.primary_location && work.primary_location.landing_page_url) || work.doi || "", cited_by_count: work.cited_by_count || 0, abstract };
      }).filter(item => item.title && (item.url || item.abstract));
    } catch (error) { console.warn("[JAI][Research] OpenAlex no disponible:", error && error.message); return []; }
  }
  const researchQuery = topic.trim();
  const researchSources = await fetchResearchSources(researchQuery);
  const researchContext = researchSources.length ? researchSources.map(s => "[" + s.id + "] " + s.title + " (" + (s.year || "año no indicado") + "; tipo: " + (s.type || "no indicado") + "; publicación: " + (s.source_name || "no indicada") + "). Autores: " + (s.authors || "no disponibles") + ". DOI/URL: " + (s.url || "no disponible") + ". Resumen: " + (s.abstract || "sin resumen recuperado")).join("\n") : "No se recuperaron fuentes académicas. No afirmes que la investigación fue verificada."
  const prompt = [
    "Eres el equipo editorial y director de producción de J.A.I. Crea un video vertical 9:16. Devuelve SOLO JSON válido.",
    "BIBLIA DE TEMPORADA (continuidad obligatoria; no reinicies personajes, relaciones, hechos ni misterios): " + (safeSeriesBible || "Temporada nueva; crea episodio 1 y establece canon inicial.") + ". Selecciona el episodio siguiente indicado por la biblia y respeta su arco. Devuelve episode_number, episode_summary, episode_events (array), character_updates (array), relationship_updates (array), world_state y open_threads.",
    "MODO DE PRODUCCIÓN: " + safeFormatMode + ". Si es serie-viral, crea una historia serializable: gancho desde el primer segundo, conflicto o misterio concreto, progresión narrativa y revelaciones. Cada bloque de retención de máximo 3 segundos debe aportar un avance real y un estímulo nuevo (acción, encuadre, objeto, reacción, detalle, dato o giro); no repitas planos ni uses movimiento decorativo. Abre preguntas y resuélvelas progresivamente. Termina con recompensa o suspenso honesto y una llamada a la acción breve integrada con esta intención: " + ctaInstruction + ". Devuelve series_bridge (1–2 frases que conecten con un siguiente episodio) y call_to_action (frase final exacta). No sacrifiques veracidad por viralidad. Si es educativo, conserva el enfoque didáctico y añade la CTA al cierre.",
    "",
    "ALCANCE MULTIDISCIPLINARIO:",
    "Antes de escribir, identifica internamente el dominio y subdominio del tema (ciencia, salud, historia, geografía, tecnología, ingeniería, industria, economía, matemáticas, naturaleza, cultura, arte u otro). No limites la aplicación a una lista cerrada: admite cualquier área del conocimiento.",
    "Adapta el método de explicación al dominio: ciencias naturales = mecanismos, variables y evidencia experimental; historia = cronología, contexto, actores y causalidad sin anacronismos; geografía = escala, territorio, procesos espaciales y mapas; ingeniería/industria = entradas, etapas reales, transformaciones, controles y producto; tecnología = arquitectura, flujo de datos/componentes y límites; economía = incentivos, agentes, flujos y supuestos; matemáticas = definiciones, pasos demostrables y ejemplos; arte/cultura = contexto, lenguaje formal, interpretación y distinción entre hechos y lecturas.",
    "No fuerces una cadena molecular o causa-efecto lineal cuando el tema requiera cronología, comparación, sistema, argumento, procedimiento, mapa o interpretación. Elige la estructura didáctica adecuada al objeto de estudio.",
    "La recuperación de fuentes debe corresponder al dominio. Prioriza fuentes primarias y organismos competentes cuando sean pertinentes; distingue artículos académicos, documentos históricos, normas técnicas, estadísticas oficiales, manuales y fuentes institucionales. Una búsqueda académica sin resultados no significa que el tema carezca de evidencia: informa la limitación y no inventes referencias.",
    "La calidad se mide por exactitud, claridad y demostración visual, no por cantidad de términos técnicos, espectacularidad ni uso obligatorio de CGI.",
    "",
    "PRINCIPIOS UNIVERSALES:",
    "1) Investiga el dominio y reconstruye el mecanismo real: condición inicial → receptor/causa → transmisión o transformación → integración → resultado. No saltes pasos esenciales.",
    "2) Distingue detección, transmisión, integración y experiencia consciente; mecanismo y correlación; hecho establecido e incertidumbre.",
    "3) No inventes datos, cifras, fuentes, anatomía, objetos ni mecanismos. Las notas del usuario son pistas, no evidencia. Una fuente temática solo es candidata: úsala como respaldo directo únicamente si título/resumen la apoya claramente.",
    "4) Si no hay respaldo recuperado, etiqueta la afirmación como conocimiento general pendiente de fuente. Nunca finjas una revisión académica.",
    "5) Explica por qué ocurre cada paso y qué consecuencia observable produce. Define términos técnicos en lenguaje cotidiano. La narración debe enseñar sin depender de imágenes.",
    "5a) SEGURIDAD ALIMENTARIA Y MICROONDAS: si el tema menciona vegetales, microondas, sobrecalentamiento o contaminación, nunca afirmes que exceder el tiempo de microondas contamina automáticamente el vegetal. Separa explícitamente el deterioro de calidad (textura, humedad, color, sabor o nutrientes) de los peligros microbiológicos. La contaminación depende de la contaminación inicial, higiene y manipulación, contaminación cruzada, calentamiento desigual o puntos fríos y condiciones/tiempo de almacenamiento; el microondas no esteriliza por defecto ni el exceso de tiempo crea microorganismos espontáneamente. No confundas sobrecocción, deterioro, descomposición y contaminación. No inventes umbrales de tiempo universales: la potencia del equipo, tamaño de porción, distribución, recipiente y condiciones importan. Explica solo los mecanismos respaldados y señala incertidumbre cuando corresponda.",
    "5b) TUTORIALES DE APLICACIONES Y DISPOSITIVOS: si el tema enseña a instalar o usar una aplicación (por ejemplo WhatsApp), identifica primero plataforma y dispositivo cuando cambien los pasos. No inventes nombres de botones, pantallas, permisos, requisitos ni posiciones de controles. Usa pasos simples, secuenciales y comprobables, una acción por instrucción, explica qué debe aparecer después de tocar cada control y adapta el lenguaje a principiantes o personas mayores sin infantilizar. Si no se conoce Android/iPhone o la versión cambia materialmente el procedimiento, solicita una aclaración concreta o separa claramente las variantes. Nunca dibujes una interfaz falsa como si fuera la real.",
    "6) Si el tema excede el tiempo, delimita honestamente el episodio o propone una serie; no comprimas hasta distorsionar.",
    "7) DIRECTOR VISUAL UNIVERSAL: primero identifica el dominio real del tema y elige la representación que mejor lo enseña. Puede ser personaje/acción, anatomía, animal, planta, ecosistema, paisaje, mapa histórico, artefacto, máquina, circuito, molécula, reacción, fluido, planeta, órbita, gráfico, ecuación o diagrama; no fuerces una plantilla. Cada escena incluye una acción o cambio observable pertinente, nunca movimiento decorativo. Distingue visual_medium (tipo de representación), animation_type (técnica de movimiento adecuada), motion_sequence (2–4 pasos temporales concretos y visibles) y continuity_anchor (rasgos que deben mantenerse entre escenas). No inventes objetos, procesos, anatomía, acontecimientos ni movimiento que la evidencia no sostenga. Elige entre animación de objeto, articulación, transformación, simulación física, recorrido de cámara, mapa temporal, diagrama construido por etapas, comparación o personaje actuando según el contenido. No uses 3D/CGI como estilo predeterminado. Decide primero qué lenguaje visual enseña mejor: motion graphics 2D, tipografía cinética, diagramas, ilustración editorial, mapas, líneas temporales, visualización de datos, composición fotográfica/cinematográfica o simulación procedural. Usa 3D/CGI únicamente cuando la profundidad espacial, la estructura física o un proceso tridimensional real aporten comprensión que otros medios no ofrecen. La elección debe justificarse por el concepto, no por espectacularidad. Una imagen fija no cuenta como animación: describe qué cambia durante la toma.",
    "8) Audita consistencia entre afirmación, evidencia, cadena causal, guion, escena, prueba visual y tiempo.",
    "9) Si el tema contiene varios significados o procesos plausibles y el contexto no permite elegir con fundamento, NO adivines ni produzcas un guion/storyboard provisional. Devuelve clarification_required=true, una sola clarification_question concreta y breve, y editorial_warnings con esa misma pregunta. Devuelve story=[], retention_map=[], script vacío y no inventes detalles. Si el contexto sí permite elegir, usa clarification_required=false y declara el alcance en angle.",
    "10) Precisión obligatoria en fotosíntesis: el ciclo de Calvin produce triosas fosfato (principalmente G3P), no una molécula de glucosa lista de forma directa e inmediata. El carbono se utiliza para sintetizar sacarosa y almidón; la sacarosa es la principal forma de transporte de carbohidratos por el floema en la mayoría de las plantas. No describas el floema como una vía que transporta principalmente glucosa libre. Distingue la producción de carbohidratos en la planta de la fabricación/extracción de azúcar de mesa.",

    "",
    "FUENTES RECUPERADAS (OpenAlex):",
    researchContext,
    "Solo usa IDs [S1]...[S6] existentes. No atribuyas respaldo directo por coincidencia de palabras. Copia únicamente las fuentes realmente usadas en research_sources; descarta las irrelevantes.",
    "",
    "ENTREGABLE:",
    "- clarification_required (boolean), clarification_question (string o null) y clarification_options (array de 3–5 opciones breves en español, strings). Si se requiere aclaración, formula una sola pregunta y ofrece opciones concretas, mutuamente distinguibles y pertinentes al tema; incluye una opción amplia tipo Otro solo si hace falta. Si se requiere aclaración, no generes guion ni storyboard: story=[], retention_map=[] y script vacío.",
    "- category, angle, hook.",
    "- script: 75–90 palabras realmente narradas para 30–45 s; excluye etiquetas [HOOK], [PROMESA], [CONTEXTO], [EXPLICACIÓN], [REVELACIÓN], [CIERRE]. Español claro, mecanismo causal, sin relleno.",
    "- research_brief: 4–6 puntos; causal_chain: pasos ordenados; concept_explanations: objetos con term, plain_explanation, role.",
    "- fact_audit: objetos con claim, status, rationale, editorial_treatment, source_ids (array) y evidence. Usa status explícito: respaldo directo, conocimiento general pendiente de fuente o no resuelto.",
    "- story: exactamente 4 escenas conceptuales (5 solo si es imprescindible), intervalos explícitos consecutivos desde 0:00 hasta el final. Cada escena incluye time, objective, teaching_point, visual_proof, visual, animation, on_screen_text, transition, visual_subject, visual_state, visual_action, visual_composition, visual_environment, visual_prompt_en, visual_medium, animation_type, motion_sequence (array de 2–4 acciones ordenadas con timing o fase), y continuity_anchor. Ningún campo vacío.",
    "- Los campos de dirección visual deben ser específicos del tema, no frases genéricas. visual_medium y animation_type identifican explícitamente la representación y técnica adecuadas (por ejemplo, diagrama 2D que se construye por etapas, mapa histórico que cambia, tipografía cinética para una idea abstracta, gráfico de datos animado, ilustración editorial con capas, secuencia fotográfica compuesta, moléculas reaccionando en simulación o CGI 3D cuando sea necesario). motion_sequence debe describir 2–4 cambios consecutivos que se puedan ver, con dirección/orden y qué elemento cambia; no basta decir zoom o movimiento de cámara. continuity_anchor fija color, forma, escala, vestuario, orientación, geografía o componentes que deben conservarse cuando corresponda. visual_prompt_en: 35–80 palabras en inglés, describe el fotograma inicial más útil de una escena animable, sujeto reconocible y entorno pertinente. No fuerces anatomía, partículas, flechas, personajes ni estética científica si el tema no los requiere. Sin texto generado dentro de la imagen.",
    "- retention_map: bloques consecutivos de máximo 3 s que cubran exactamente la duración del storyboard. Cada bloque incluye time, new_stimulus, narrative_advance, curiosity, visual_action, on_screen_text (2–6 palabras). Cada bloque avanza la enseñanza y coincide con la narración.",
    "- En serie-viral, cada bloque de retención debe elevar el interés respecto al anterior mediante un cambio narrativo o visual concreto. Devuelve series_bridge y call_to_action como strings; la CTA debe corresponder a la intención seleccionada y sonar natural.",
    "- verification: afirmaciones que requieren comprobación y evidencia faltante. quality_check: precisión, cobertura, originalidad y pregunta de recuperación.",
    "- No devuelvas storyboard ni mapa incompletos. No inventes escenas para rellenar.",
    "",
    "TEMA: " + topic.trim(),
    "DURACIÓN: " + duration,
    "PLATAFORMA: " + platform,
    "MODO: " + safeFormatMode,
    "OBJETIVO DE INTERACCIÓN: " + ctaInstruction,
    "NOTAS DEL USUARIO: " + safeNotes,
    "MEMORIA EDITORIAL (solo diversidad creativa; nunca evidencia): " + (safeLearningMemory || "Sin historial")
  ].join("\n");

  try {
    // Proveedor principal: Groq GPT-OSS 120B. Gemini queda como respaldo.
    let output = "";
    let finishReason = "unknown";
    let providerUsed = "";
    let groqFailure = "";

    const groqKey = process.env.GROQ_API_KEY;
    if (groqKey) {
      try {
        const groqTimeout = boundedGenerationTimeout(12000);\n        if (!groqTimeout) throw new Error("Se agotó el presupuesto global antes de llamar a Groq.");\n        const groqResponse = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${groqKey}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            model: "openai/gpt-oss-120b",
            messages: [
              { role: "system", content: "Eres el motor editorial y de producción de J.A.I. Devuelve exclusivamente un objeto JSON válido, sin Markdown ni texto fuera del JSON." },
              { role: "user", content: prompt }
            ],
            response_format: { type: "json_object" },
            temperature: 0.55,
            max_completion_tokens: 7000
          }),
          signal: AbortSignal.timeout(groqTimeout)
        });
        const groqBody = await groqResponse.text();
        let groqData;
        try { groqData = JSON.parse(groqBody); }
        catch { throw new Error(`Groq devolvió contenido no JSON (HTTP ${groqResponse.status}).`); }

        if (!groqResponse.ok) {
          const detail = groqData?.error?.message || "Sin detalle del proveedor";
          const error = new Error(`Groq HTTP ${groqResponse.status}: ${detail.slice(0, 350)}`);
          error.status = groqResponse.status;
          throw error;
        }

        output = groqData.choices?.[0]?.message?.content?.trim() || "";
        finishReason = groqData.choices?.[0]?.finish_reason || "unknown";
        if (!output) throw new Error("Groq respondió sin contenido.");
        providerUsed = "Groq GPT-OSS 120B";
      } catch (error) {
        groqFailure = error?.message || "Fallo desconocido de Groq";
        const groqStatus = Number(error?.status || 0);
        console.warn("[JAI][Groq] Falló el proveedor principal:", groqFailure.slice(0, 500));
        if (groqStatus === 429) {
          console.warn("[JAI] Groq agotó cuota; editor local sin llamar Gemini.");
          return res.status(200).json({ ...buildLocalEditorialPlan({ topic, duration, format_mode, cta_goal, cta_custom }), fallback_reason: "groq_free_quota" });
        }
      }
    } else {
      groqFailure = "GROQ_API_KEY no está configurada.";
      console.warn("[JAI][Groq] GROQ_API_KEY no está configurada; se intentará Gemini.");
    }

    // Respaldo Gemini: se usa solo si Groq no está disponible.
    if (!output) {
      const geminiKey = process.env.GEMINI_API_KEY;
      if (!geminiKey) {
        console.error("[JAI] No hay proveedor configurado. Groq:", groqFailure);
        console.warn("[JAI] Sin claves IA; editor local.");
        return res.status(200).json({ ...buildLocalEditorialPlan({ topic, duration, format_mode, cta_goal, cta_custom }), fallback_reason: "no_ai_provider_configured" });
      }

      const geminiModel = "gemini-3.8-flash";
      let geminiResponse;
      try {
        const geminiRequest = timeoutMs => fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${geminiModel}:generateContent`,
          {
            method: "POST",
            headers: {
              "x-goog-api-key": geminiKey,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ text: prompt }] }],
              generationConfig: {
                responseMimeType: "application/json",
                temperature: 0.55,
                maxOutputTokens: 6500
              }
            }),
            signal: AbortSignal.timeout(timeoutMs)
          }
        );
        const geminiBudget = Math.min(15000, Math.max(0, remainingGenerationMs() - 1200));\n        if (geminiBudget < 2000) throw Object.assign(new Error("Se agotó el presupuesto global antes del respaldo Gemini."), { name: "TimeoutError" });\n        const geminiAttempt = await fetchGeminiWithRetry(geminiRequest, { timeoutMs: Math.min(12000, geminiBudget - 1000), budgetMs: geminiBudget, maxAttempts: 2 });
        geminiResponse = geminiAttempt.response;
        var geminiDeferredRetryAfterSeconds = geminiAttempt.deferredRetryAfterSeconds;
      } catch (error) {
        console.error("[JAI][Gemini] Falló también el respaldo:", error?.name || "Error", error?.message || "");
        const transient = ["AbortError", "TimeoutError"].includes(error?.name) ||
          (error?.name === "TypeError" && /fetch|network|connection/i.test(String(error?.message || "")));
        if (transient) return res.status(503).json({ error: "Gemini está temporalmente indisponible. El checkpoint editorial se conserva.", diagnosticCode: "GEMINI_EDITORIAL_TEMPORARILY_UNAVAILABLE", retryAfterSeconds: 10 });
        console.warn("[JAI] Gemini no disponible; editor local.");
        return res.status(200).json({ ...buildLocalEditorialPlan({ topic, duration, format_mode, cta_goal, cta_custom }), fallback_reason: "provider_unavailable" });
      }

      const geminiBody = await geminiResponse.text();
      let geminiData;
      try { geminiData = JSON.parse(geminiBody); }
      catch {
        console.error("[JAI][Gemini] Respuesta no JSON. HTTP", geminiResponse.status, geminiBody.slice(0, 400));
        return res.status(502).json({ error: "El proveedor de respaldo devolvió una respuesta ilegible.", diagnosticCode: "GEMINI_NON_JSON_RESPONSE" });
      }

      if (!geminiResponse.ok) {
        const detail = String(geminiData?.error?.message || "Sin detalle").replace(/[\r\n\t]+/g, " ").slice(0, 240);
        const groqDetail = String(groqFailure || "Groq no disponible").replace(/[\r\n\t]+/g, " ").slice(0, 180);
        console.error("[JAI][Gemini] HTTP", geminiResponse.status, detail.slice(0, 500), "| Groq:", groqDetail);
        if (geminiResponse.status === 429) {
          console.warn("[JAI] Gemini agotó cuota; editor local.");
          return res.status(200).json({ ...buildLocalEditorialPlan({ topic, duration, format_mode, cta_goal, cta_custom }), fallback_reason: "gemini_free_quota" });
        }
        const transient = [408, 500, 502, 503, 504].includes(geminiResponse.status);
        return res.status(transient ? 503 : 502).json({
          error: "Fallaron los dos motores. Groq: " + groqDetail + " | Gemini HTTP " + geminiResponse.status + ": " + detail,
          diagnosticCode: transient ? "GEMINI_EDITORIAL_TEMPORARILY_UNAVAILABLE" : "ALL_AI_PROVIDERS_FAILED",
          providerStatus: geminiResponse.status,
          retryAfterSeconds: parseGeminiRetryAfter(geminiResponse, detail) || geminiDeferredRetryAfterSeconds || (transient ? 10 : null)
        });
      }

      output = geminiData.candidates?.[0]?.content?.parts?.map(part => part.text || "").join("").trim() || "";
      finishReason = geminiData.candidates?.[0]?.finishReason || "unknown";
      if (!output) {
        console.error("[JAI][Gemini] Respuesta sin texto. finishReason:", finishReason);
        return res.status(502).json({ error: "El proveedor de respaldo respondió sin contenido.", diagnosticCode: "EMPTY_GEMINI_RESPONSE" });
      }
      providerUsed = "Gemini 3.8 Flash (respaldo)";
    }

    console.info("[JAI] Proveedor utilizado:", providerUsed);
    let plan;
    try {
      // Primero intenta la respuesta íntegra. Después tolera fences Markdown,
      // texto incidental y comas finales sin alterar el contenido editorial.
      const candidates = [output];
      const unfenced = output
        .replace(/^\uFEFF/, "")
        .replace(/^\s*```(?:json)?\s*/i, "")
        .replace(/\s*```\s*$/, "")
        .trim();
      if (unfenced !== output) candidates.push(unfenced);

      for (const candidate of candidates) {
        try {
          plan = JSON.parse(candidate);
          break;
        } catch {}
        const first = candidate.indexOf("{");
        if (first < 0) continue;
        let depth = 0, inString = false, escaped = false, end = -1;
        for (let i = first; i < candidate.length; i++) {
          const ch = candidate[i];
          if (inString) {
            if (escaped) escaped = false;
            else if (ch === "\\") escaped = true;
            else if (ch === '"') inString = false;
            continue;
          }
          if (ch === '"') inString = true;
          else if (ch === "{") depth++;
          else if (ch === "}") {
            depth--;
            if (depth === 0) { end = i + 1; break; }
          }
        }
        if (end > first) {
          const jsonText = candidate.slice(first, end).replace(/,\s*([}\]])/g, "$1");
          try { plan = JSON.parse(jsonText); break; } catch {}
        }
      }
      if (!plan || typeof plan !== "object" || Array.isArray(plan)) {
        throw new Error("No se encontró un objeto JSON completo.");
      }
    } catch (parseError) {
      console.error("[JAI] No se pudo recuperar el JSON:", parseError.message, "Proveedor:", providerUsed, "finishReason:", finishReason, "Contenido:", output.slice(0, 700));
      const incomplete = finishReason === "MAX_TOKENS";
      return res.status(502).json({
        error: incomplete
          ? "El modelo cortó la respuesta por su límite de longitud. Intenta generar el plan otra vez."
          : "El modelo devolvió un formato que J.A.I. no pudo recuperar. Intenta generar el plan otra vez.",
        diagnosticCode: incomplete ? "INCOMPLETE_MODEL_JSON" : "INVALID_MODEL_JSON",
        finishReason
      });
    }

    if (plan.clarification_required === true) {
      const question = String(plan.clarification_question || "").trim() || "¿Qué interpretación o enfoque quieres que desarrollemos?";
      plan.clarification_required = true;
      plan.clarification_question = question;
      plan.clarification_options = Array.isArray(plan.clarification_options) ? plan.clarification_options.filter(item => typeof item === "string" && item.trim()).slice(0, 5) : [];
      if (!plan.clarification_options.length) plan.clarification_options = ["La interpretación más habitual del tema", "Otra interpretación relacionada", "Quiero explicar otro enfoque"];
      plan.script = "";
      plan.story = [];
      plan.retention_map = [];
      plan.duration_validation = {
        script_word_count: 0, estimated_narration_seconds: 0, storyboard_seconds: 0,
        scene_count: 0, scene_coverage_valid: false, retention_blocks: 0,
        retention_map_valid: false, narration_within_tolerance: false,
        word_count_within_target: false, within_tolerance: false,
        status: "pendiente de aclaración",
        warning: "No se generó un plan porque el tema requiere precisar su interpretación."
      };
      const warnings = Array.isArray(plan.editorial_warnings) ? plan.editorial_warnings : [];
      plan.editorial_warnings = [...warnings, { claim: "Aclaración necesaria", reason: question }];
      console.info("[JAI] Plan detenido para aclaración editorial.");
      return res.status(200).json(plan);
    }

    // Reparación automática del storyboard: nunca se devuelve una producción visual incompleta.
    const parseModelObject = rawText => {
      const textValue = String(rawText || "").replace(/^\uFEFF/, "").replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim();
      try { const value = JSON.parse(textValue); return value && typeof value === "object" && !Array.isArray(value) ? value : null; } catch {}
      const first = textValue.indexOf("{");
      if (first < 0) return null;
      let depth = 0, inString = false, escaped = false;
      for (let i = first; i < textValue.length; i++) {
        const ch = textValue[i];
        if (inString) {
          if (escaped) escaped = false;
          else if (ch === "\\") escaped = true;
          else if (ch === '"') inString = false;
          continue;
        }
        if (ch === '"') inString = true;
        else if (ch === "{") depth++;
        else if (ch === "}" && --depth === 0) {
          try { return JSON.parse(textValue.slice(first, i + 1).replace(/,\s*([}\]])/g, "$1")); } catch { return null; }
        }
      }
      return null;
    };
    const inspectStoryboard = candidate => {
      const scenes = Array.isArray(candidate?.story) ? candidate.story : [];
      const beats = Array.isArray(candidate?.retention_map) ? candidate.retention_map : [];
      const range = value => {
        const match = String(value || "").match(/(\d+):(\d{2})\s*[-–—]\s*(\d+):(\d{2})/);
        if (!match) return null;
        const start = Number(match[1]) * 60 + Number(match[2]);
        const end = Number(match[3]) * 60 + Number(match[4]);
        return end > start ? { start, end } : null;
      };
      if (scenes.length < 4 || scenes.length > 5) return { ok: false, reason: "Se requieren 4 o 5 escenas conceptuales completas; llegaron " + scenes.length + "." };
      let cursor = 0;
      for (let i = 0; i < scenes.length; i++) {
        const scene = scenes[i] && typeof scenes[i] === "object" ? scenes[i] : {};
        const r = range(scene.time);
        if (!r || r.start !== cursor) return { ok: false, reason: "La cronología de escenas está incompleta o tiene huecos en la escena " + (i + 1) + "." };
        cursor = r.end;
        const required = ["objective","teaching_point","visual_proof","visual_subject","visual_state","visual_action","visual_composition","visual_environment","visual_prompt_en","visual_medium","animation_type","continuity_anchor"];
        const missing = required.filter(key => typeof scene[key] !== "string" || !scene[key].trim() || /pendiente|por definir|\.\.\.|\{.*\}/i.test(scene[key]));
        if (missing.length) return { ok: false, reason: "La escena " + (i + 1) + " tiene campos incompletos: " + missing.join(", ") + "." };
        if (!Array.isArray(scene.motion_sequence) || scene.motion_sequence.length < 2 || scene.motion_sequence.length > 4 || scene.motion_sequence.some(step => !(typeof step === "string" ? step.trim() : (step && typeof step === "object" && String(step.action || step.description || "").trim())))) return { ok: false, reason: "La escena " + (i + 1) + " necesita una secuencia de 2 a 4 acciones visuales concretas." };
        const promptWords = scene.visual_prompt_en.trim().split(/\s+/).length;
        if (promptWords < 35 || promptWords > 100) return { ok: false, reason: "El prompt visual de la escena " + (i + 1) + " debe tener entre 35 y 100 palabras." };
      }
      if (!beats.length) return { ok: false, reason: "Falta el mapa de ritmo." };
      let beatCursor = 0;
      for (let i = 0; i < beats.length; i++) {
        const r = range(beats[i]?.time);
        if (!r || r.start !== beatCursor || r.end - r.start > 3) return { ok: false, reason: "El mapa de ritmo tiene huecos o bloques mayores de tres segundos en el bloque " + (i + 1) + "." };
        const fields = ["new_stimulus","narrative_advance","visual_action","on_screen_text"];
        if (fields.some(key => typeof beats[i][key] !== "string" || !beats[i][key].trim())) return { ok: false, reason: "El bloque " + (i + 1) + " no explica un avance visual y narrativo completo." };
        beatCursor = r.end;
      }
      if (beatCursor !== cursor) return { ok: false, reason: "El mapa de ritmo termina en " + beatCursor + " s y el storyboard en " + cursor + " s." };
      return { ok: true, seconds: cursor };
    };
    // Completa prompts visuales demasiado breves con los campos técnicos ya validados de la propia escena.
    // Evita un segundo fallo de reparación cuando el modelo sí describió el sujeto, estado y acción.
    const completeShortVisualPrompts = candidate => {
      if (!Array.isArray(candidate?.story)) return;
      for (const scene of candidate.story) {
        if (!scene || typeof scene !== "object") continue;
        const current = String(scene.visual_prompt_en || "").trim();
        const words = current ? current.split(/\s+/).length : 0;
        if (words >= 35 && words <= 100) continue;
        const groundedFields = [scene.visual_subject, scene.visual_state, scene.visual_action, scene.visual_composition, scene.visual_environment]
          .filter(value => typeof value === "string" && value.trim())
          .map(value => value.trim().replace(/[.\s]+$/g, ""));
        if (groundedFields.length < 5) continue;
        const completion = "Single coherent educational visual, medium and art direction appropriate to the subject, clearly visible subject and teaching action, uncluttered composition, subject fully inside the vertical frame, precise readable forms, intentional lighting and visual hierarchy, no text or watermark.";
        let combined = groundedFields.join(". ") + ". " + completion;
        const tokens = combined.split(/\s+/);
        if (tokens.length > 100) combined = tokens.slice(0, 100).join(" ");
        scene.visual_prompt_en = combined;
      }
    };
    completeShortVisualPrompts(plan);
    let storyboardCheck = inspectStoryboard(plan);
    if (!storyboardCheck.ok) {
      console.warn("[JAI][Storyboard] Respuesta incompleta; se intentará reparar:", storyboardCheck.reason, "Proveedor original:", providerUsed, "finishReason:", finishReason);
      const spokenForRepair = String(plan.script || "").replace(/\[[^\]]+\]/g, " ");
      const repairWords = (spokenForRepair.match(/[a-záéíóúüñ0-9]+/gi) || []).length;
      const estimatedForRepair = Math.round(repairWords / 140 * 60);
      const requestedDuration = /30\s*[-–—]\s*45/.test(String(duration))
        ? Math.max(36, Math.min(42, Math.round((estimatedForRepair || 39) / 3) * 3))
        : Math.max(36, Math.min(90, Math.round((estimatedForRepair || 48) / 3) * 3));
      const repairPrompt = `Repair ONLY the storyboard and retention map for this existing Spanish educational video. Preserve the script's meaning, subject domain and educational scope. Return ONLY valid JSON: {"story":[...],"retention_map":[...]}.
DURATION: exactly ${requestedDuration} seconds, from 0:00 to ${Math.floor(requestedDuration/60)}:${String(requestedDuration%60).padStart(2,"0")}.
STORY: exactly 4 or 5 complete conceptual scenes, with consecutive explicit time ranges "0:00 - 0:08". Every scene must include objective, teaching_point, visual_proof, visual_subject, visual_state, visual_action, visual_composition, visual_environment, visual_prompt_en, visual_medium, animation_type, motion_sequence, continuity_anchor, visual, animation, on_screen_text, transition. All text fields must be nonempty strings. motion_sequence must be an array of 2-4 ordered visible changes. visual_medium and animation_type must select a representation and motion technique specific to this topic, not a universal template. continuity_anchor states what must remain consistent across related shots. visual_subject/state/action/composition/environment are natural English, concrete and topic-specific. visual_prompt_en is 45-80 English words describing ONE recognizable physical subject, its state, an animation-ready initial pose, relevant environment and portrait-safe composition. Never force anatomy, people, machines, molecules or arrows unless the topic requires them. Never use placeholders, ellipses, braces or decorative abstract filler.
RETENTION_MAP: consecutive blocks of maximum 3 seconds, covering exactly the same duration, each with time, new_stimulus, narrative_advance, curiosity, visual_action, on_screen_text. Each block advances the explanation and matches the script.
SCRIPT: ${spokenForRepair}
EXISTING STORYBOARD (may be malformed; do not copy placeholders): ${JSON.stringify(plan.story || []).slice(0,5000)}
EXISTING MAP (may be malformed): ${JSON.stringify(plan.retention_map || []).slice(0,3500)}
TOPIC: ${String(topic).slice(0,500)}
VALIDATION FAILURE THAT MUST BE FIXED: ${storyboardCheck.reason}. Correct the exact failed scene or retention block; do not repeat the same invalid structure. Preserve all valid scenes and map blocks.
NOTES: ${safeNotes.slice(0,3500)}
Return no other keys and no markdown.`;
      let repairedText = "";
      const repairErrors = [];
      const repairOrder = providerUsed.startsWith("Groq") ? ["Groq", "Gemini"] : ["Gemini", "Groq"];
      for (const repairProvider of repairOrder) {
        if (repairedText) break;
        try {
          const repairTimeout = boundedGenerationTimeout(8000, 900);
          if (!repairTimeout) {
            repairErrors.push("Presupuesto global agotado antes de la reparación.");
            break;
          }
          if (repairProvider === "Groq" && groqKey) {
            const repairResponse = await fetch("https://api.groq.com/openai/v1/chat/completions", {
              method: "POST",
              headers: { "Authorization": `Bearer ${groqKey}`, "Content-Type": "application/json" },
              body: JSON.stringify({
                model: "openai/gpt-oss-120b",
                messages: [{ role: "system", content: "Return only complete valid JSON. Follow the requested schema exactly." }, { role: "user", content: repairPrompt }],
                response_format: { type: "json_object" },
                temperature: 0.25,
                max_completion_tokens: 7000
              }),
              signal: AbortSignal.timeout(repairTimeout)
            });
            const repairRaw = await repairResponse.text();
            let repairBody = {};
            try { repairBody = JSON.parse(repairRaw); } catch {}
            if (!repairResponse.ok) throw new Error("Groq HTTP " + repairResponse.status + ": " + String(repairBody?.error?.message || "").replaceAll("\\r", " ").replaceAll("\\n", " ").replaceAll("\\t", " ").slice(0, 160));
            repairedText = repairBody.choices?.[0]?.message?.content || "";
          } else if (repairProvider === "Gemini" && process.env.GEMINI_API_KEY) {
            const repairResponse = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent", {
              method: "POST",
              headers: { "x-goog-api-key": process.env.GEMINI_API_KEY, "Content-Type": "application/json" },
              body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: repairPrompt }] }], generationConfig: { responseMimeType: "application/json", temperature: 0.25, maxOutputTokens: 7000 } }),
              signal: AbortSignal.timeout(repairTimeout)
            });
            const repairRaw = await repairResponse.text();
            let repairBody = {};
            try { repairBody = JSON.parse(repairRaw); } catch {}
            if (!repairResponse.ok) throw new Error("Gemini HTTP " + repairResponse.status + ": " + String(repairBody?.error?.message || "").replaceAll("\\r", " ").replaceAll("\\n", " ").replaceAll("\\t", " ").slice(0, 160));
            repairedText = repairBody.candidates?.[0]?.content?.parts?.map(part => part.text || "").join("") || "";
          }
          if (!repairedText) throw new Error("El proveedor no devolvió el storyboard reparado.");
          const candidateRepair = parseModelObject(repairedText);
          if (!candidateRepair || !Array.isArray(candidateRepair.story) || !Array.isArray(candidateRepair.retention_map)) {
            throw new Error("El proveedor devolvió una reparación JSON incompleta.");
          }
          const candidateCheck = inspectStoryboard({ ...plan, story: candidateRepair.story, retention_map: candidateRepair.retention_map });
          if (!candidateCheck.ok) throw new Error(candidateCheck.reason);
          console.info("[JAI][Storyboard] Reparación válida recibida de", repairProvider);
        } catch (repairError) {
          repairErrors.push(repairProvider + ": " + (repairError?.message || "error desconocido"));
          repairedText = "";
          console.warn("[JAI][Storyboard] Falló reparación con", repairProvider, repairError?.message || repairError);
        }
      }
      const repaired = parseModelObject(repairedText);
        if (repaired && Array.isArray(repaired.story) && Array.isArray(repaired.retention_map)) {
          plan.story = repaired.story;
          plan.retention_map = repaired.retention_map;
          completeShortVisualPrompts(plan);
          storyboardCheck = inspectStoryboard(plan);
        }
      if (!storyboardCheck.ok) {
        console.error("[JAI][Storyboard] Bloqueo de producción:", storyboardCheck.reason, "Errores de reparación:", repairErrors.join(" | "));
        return res.status(502).json({
          error: "J.A.I. detectó un storyboard incompleto y no pudo repararlo automáticamente. No se generarán escenas falsas ni una línea de tiempo incorrecta. Diagnóstico: " + storyboardCheck.reason,
          diagnosticCode: "STORYBOARD_REPAIR_FAILED"
        });
      }
      plan.editorial_warnings = [...(Array.isArray(plan.editorial_warnings) ? plan.editorial_warnings : []), { claim: "Reparación automática del storyboard", reason: "El primer borrador visual estaba incompleto. J.A.I. reconstruyó y volvió a validar escenas y mapa antes de habilitar producción." }];
      console.info("[JAI][Storyboard] Reparación completada:", storyboardCheck.seconds, "s");
    }

    const editorialGate = assessEditorialProduction({ topic, plan });
    plan.production_readiness = { ready: editorialGate.ready, issues: editorialGate.issues, script_word_count: editorialGate.script_word_count, topic_terms_matched: editorialGate.topic_terms_matched };
    if (!editorialGate.ready) {
      plan.editorial_warnings = [...(Array.isArray(plan.editorial_warnings) ? plan.editorial_warnings : []), ...editorialGate.issues.map(reason => ({ claim: "Calidad editorial insuficiente", reason }))];
      console.warn("[JAI][EditorialGate] El plan no puede pasar a producción:", editorialGate.issues);
    }

    const validSourceIds = new Set(researchSources.map(source => source.id));
    const modelSelectedSourceIds = new Set((Array.isArray(plan.research_sources) ? plan.research_sources : [])
      .map(source => typeof source === "string" ? source : source?.id)
      .filter(id => typeof id === "string" && validSourceIds.has(id)));
    const auditStopWords = new Set(["cuando","porque","sobre","durante","entre","despues","proceso","afirmacion","conocimiento","general","temperatura","molecular","cambio","forma"]);
    if (Array.isArray(plan.fact_audit)) plan.fact_audit = plan.fact_audit.map(item => {
      const claimTokens = String(item.claim || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").match(/[a-z]{5,}/g) || [];
      const keyTerms = [...new Set(claimTokens)].filter(word => !auditStopWords.has(word));
      const aliases = { caramelizacion: ["caramelization"], fusion: ["melting","fusion"], calor: ["heat","heating","thermal"], enlaces: ["bonds"], hidrogeno: ["hydrogen"], vibracion: ["vibration"], descomposicion: ["decomposition"], cristalina: ["crystalline","crystal"], moleculas: ["molecules"], humedad: ["moisture","water"], temperatura: ["temperature"] };
      const expandedTerms = keyTerms.flatMap(word => [word, ...(aliases[word] || [])]);
      const ids = (Array.isArray(item.source_ids) ? item.source_ids : []).filter(id => {
        const source = researchSources.find(entry => entry.id === id);
        if (!source) return false;
        const sourceText = (source.title + " " + source.abstract).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        return expandedTerms.filter(word => sourceText.includes(word)).length >= 2;
      });
      const originalStatus = String(item.status || "").toLowerCase();
      const unresolved = /pendient|pending|no resuelt|no verific|provisional|incertid|bajo|moderad/.test(originalStatus);
      return { ...item, source_ids: ids, status: ids.length ? "fuente relacionada recuperada; pertinencia pendiente de revisión" : (unresolved ? "no verificada" : "conocimiento general; sin fuente específica"), evidence: ids.length ? String(item.evidence || "La fuente coincide en términos; revisar el resumen para confirmar que respalda la afirmación.") : "No hay una fuente recuperada cuya ficha coincida con esta afirmación." };
    });
    // Las afirmaciones sin cita específica no son automáticamente falsas.
    // Se muestran como pendientes de documentación, pero no se bloquea el plan por coincidencias léxicas.
    const factAuditSourceIds = new Set((Array.isArray(plan.fact_audit) ? plan.fact_audit : []).flatMap(item => Array.isArray(item.source_ids) ? item.source_ids : []));
    const researchBriefText = JSON.stringify(plan.research_brief || "");
    for (const match of researchBriefText.matchAll(/\[S[1-6]\]/g)) modelSelectedSourceIds.add(match[0].slice(1, -1));
    for (const id of factAuditSourceIds) modelSelectedSourceIds.add(id);
    plan.research_sources = researchSources.filter(source => modelSelectedSourceIds.has(source.id));
    // Re-evaluate after source IDs have been resolved against actual OpenAlex
    // results. Model-invented IDs and unselected search results cannot satisfy
    // the production research gate.
    const verifiedEditorialGate = assessEditorialProduction({ topic, plan });
    plan.production_readiness = {
      ready: verifiedEditorialGate.ready,
      issues: verifiedEditorialGate.issues,
      script_word_count: verifiedEditorialGate.script_word_count,
      topic_terms_matched: verifiedEditorialGate.topic_terms_matched,
      research_brief_count: verifiedEditorialGate.research_brief_count,
      fact_audit_count: verifiedEditorialGate.fact_audit_count,
      source_count: verifiedEditorialGate.source_count,
      cited_source_count: verifiedEditorialGate.cited_source_count
    };
    if (!verifiedEditorialGate.ready) {
      const prior = Array.isArray(plan.editorial_warnings) ? plan.editorial_warnings : [];
      plan.editorial_warnings = [...prior, ...verifiedEditorialGate.issues.map(reason => ({ claim: "Preparación editorial y de investigación insuficiente", reason }))];
    }
    const unverifiedClaimWarnings = (Array.isArray(plan.fact_audit) ? plan.fact_audit : [])
      .filter(item => item.status === "no verificada")
      .map(item => ({ claim: item.claim, reason: "No se vinculó una fuente académica recuperada; requiere revisión antes de publicar como dato especializado." }));
    const priorEditorialWarnings = Array.isArray(plan.editorial_warnings) ? plan.editorial_warnings : [];
    plan.editorial_warnings = [...new Map([...priorEditorialWarnings, ...unverifiedClaimWarnings]
      .map(item => [String(item.claim || "") + "|" + String(item.reason || ""), item])).values()];
    const spokenText = String(plan.script || "").replace(/\[[^\]]+\]/g, " ");
    const wordCount = (spokenText.match(/[a-záéíóúüñ0-9]+/gi) || []).length;
    const estimatedSeconds = Math.round(wordCount / 140 * 60);
    const parseRange = value => {
      const match = String(value || "").match(/(\d+):(\d{2})\s*[-–—]\s*(\d+):(\d{2})/);
      if (!match) return null;
      const start = Number(match[1]) * 60 + Number(match[2]);
      const end = Number(match[3]) * 60 + Number(match[4]);
      return end > start ? { start, end } : null;
    };
    const scenes = Array.isArray(plan.story) ? plan.story : [];
    const sceneRanges = scenes.map(scene => parseRange(scene && scene.time));
    const sceneCoverageValid = sceneRanges.length > 0 &&
      sceneRanges.every((range, index) => range &&
        (index === 0 ? range.start === 0 : range.start === sceneRanges[index - 1].end));
    const storyboardSeconds = sceneCoverageValid ? sceneRanges[sceneRanges.length - 1].end : 0;
    const mapBlocks = Array.isArray(plan.retention_map) ? plan.retention_map : [];
    const mapRanges = mapBlocks.map(beat => parseRange(beat && beat.time));
    const mapCoverageValid = mapRanges.length > 0 &&
      mapRanges.every((range, index) => range && range.end - range.start <= 3 &&
        (index === 0 ? range.start === 0 : range.start === mapRanges[index - 1].end)) &&
      storyboardSeconds > 0 && mapRanges[mapRanges.length - 1].end === storyboardSeconds;
    const narrationDifference = Math.abs(estimatedSeconds - storyboardSeconds);
    const narrationWithinTolerance = storyboardSeconds > 0 &&
      narrationDifference <= Math.max(5, storyboardSeconds * 0.15);
    const targetIs30To45 = /30\s*[-–—]\s*45/.test(String(duration));
    const wordCountWithinTarget = !targetIs30To45 || (wordCount >= 75 && wordCount <= 90);
    const durationConsistent = storyboardSeconds > 0 && sceneCoverageValid &&
      mapCoverageValid && narrationWithinTolerance && wordCountWithinTarget;
    plan.duration_validation = {
      script_word_count: wordCount,
      estimated_narration_seconds: estimatedSeconds,
      storyboard_seconds: storyboardSeconds,
      scene_count: scenes.length,
      scene_coverage_valid: sceneCoverageValid,
      retention_blocks: mapBlocks.length,
      retention_map_valid: mapCoverageValid,
      narration_within_tolerance: narrationWithinTolerance,
      word_count_within_target: wordCountWithinTarget,
      within_tolerance: durationConsistent,
      status: durationConsistent ? "duración y cronología coherentes; confirmar con el audio real" : "requiere ajuste editorial antes de producir",
      warning: durationConsistent ? "" : "El plan necesita corrección: revisa cantidad de palabras, intervalos de escenas, mapa de ritmo y duración estimada antes de producir."
    };
    const warnings = Array.isArray(plan.editorial_warnings) ? plan.editorial_warnings : [];
    const unsupportedClaims = (Array.isArray(plan.fact_audit) ? plan.fact_audit : [])
      .filter(item => !Array.isArray(item.source_ids) || item.source_ids.length === 0)
      .map(item => ({ claim: item.claim, reason: "No hay una fuente recuperada que respalde directamente esta afirmación; se conserva como conocimiento general pendiente de documentación, no como verificación académica." }));
    plan.editorial_warnings = [...new Map([...warnings, ...unsupportedClaims].map(item => [String(item.claim || "") + "|" + String(item.reason || ""), item])).values()];
    if (!sceneCoverageValid) {
      plan.editorial_warnings.push({ claim: "Cronología del storyboard", reason: "Las escenas deben tener intervalos explícitos, consecutivos, comenzar en 0:00 y no contener huecos ni solapamientos." });
    }
    if (!mapCoverageValid) {
      plan.editorial_warnings.push({ claim: "Cronología del mapa de ritmo", reason: "Los bloques deben cubrir el storyboard completo en intervalos consecutivos de máximo 3 segundos." });
    }
    if (!narrationWithinTolerance || !wordCountWithinTarget) {
      plan.editorial_warnings.push({ claim: "Duración de la narración", reason: "La cantidad de palabras y la duración estimada no coinciden con el montaje objetivo; ajustar el guion antes de producir." });
    }
    plan.provider = providerUsed;
    console.info("[JAI] Plan generado y validado con", providerUsed);
    return res.status(200).json(plan);
  } catch (error) {
    console.error("[JAI] Error de conexión:", error?.name || "Error", error?.message || "Sin detalle");
    return res.status(502).json({ error: "No se pudo completar la generación. Revisa Runtime Logs; no compartas claves ni secretos.", diagnosticCode: "AI_GENERATION_ERROR" });
  }
}


export default async function handler(req, res) {
  try {
    return await generatePlanHandler(req, res);
  } catch (error) {
    console.error("[JAI][Fatal] Excepción no controlada en api/generate:", error?.stack || error?.message || error);
    if (res && !res.headersSent) {
      return res.status(500).json({
        error: "J.A.I. encontró un error interno controlado al preparar el plan. El equipo técnico recibió el diagnóstico; inténtalo nuevamente más tarde.",
        diagnosticCode: "PLAN_HANDLER_UNCAUGHT"
      });
    }
  }
}
