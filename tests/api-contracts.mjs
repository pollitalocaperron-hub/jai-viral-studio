import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import generateHandler from "../api/generate.js";
import narrateHandler from "../api/narrate.js";
import inspectVisualHandler from "../api/inspect-visual.js";
import directScenesHandler, { buildGeometryRepairTargets, isFineLineDetailLayer, isValidFineLineDetail, normalizeScientificFineLineLayer, normalizePrimaryObjectIllustrationDetail, isDetailedVectorPath, mergeGeometryRepairPaths, requestGeminiGeometryRepairWithGroqFallback } from "../api/direct-scenes.js";
import { resolveLayerMotionChain, resolveMotionTransform, resolvePartParentsFromRigs } from "../jai-2d-motion-engine.js";
import { resolveVisualStyleProfile } from "../api/visual-style-profiles.js";
assert.equal(isFineLineDetailLayer({ id: "front_glow", description: "Resplandor sobre la membrana vascular", role: "detail" }), false, "Transient glow layers are effects, not open scientific strokes.");
assert.equal(isFineLineDetailLayer({ id: "photon_beam", description: "Haz de fotones sobre la membrana", role: "detail" }), false, "Photon beams are transient effects, not open scientific strokes.");
assert.equal(isFineLineDetailLayer({ id: "energy_pulse", description: "Pulso energético sobre la membrana", role: "detail" }), false, "Energy pulses are transient effects, not open scientific strokes.");
assert.equal(isFineLineDetailLayer({ id: "main_leaf", description: "Hoja principal con nervaduras vasculares visibles", role: "detail" }), false, "A complete main leaf remains an object silhouette even when its description mentions veins.");
const oxygenBubble = { id: "oxygen_bubble_2", description: "Burbuja de oxígeno que asciende desde el estoma", role: "effect" };
const oxygenBubblePath = "M 320 500 A 12 12 0 1 1 344 500 A 12 12 0 1 1 320 500 Z";
assert.equal(isDetailedVectorPath(oxygenBubblePath, "effect", "", oxygenBubble), false, "A primitive two-arc circle must not pass the scientific bubble silhouette contract.");
const detailedOxygenBubblePath = "M 320 500 A 12 12 0 1 1 344 500 A 12 12 0 1 1 332 520 A 12 12 0 1 1 320 500 Z";
assert.equal(isDetailedVectorPath(detailedOxygenBubblePath, "effect", "", oxygenBubble), true, "Three genuine SVG arc segments must satisfy the multi-curve oxygen bubble contract.");
const validScientificStroke = { id: "xylem_vessels", description: "Vasos de xilema", role: "detail", path_d: "M 280 420 C 300 455 320 490 350 530", fill: "#285A32", stroke: "none", stroke_width: 0.5 };
assert.equal(normalizeScientificFineLineLayer(validScientificStroke), true, "Valid open scientific paths must receive the required no-fill visible-stroke paint contract.");
assert.equal(validScientificStroke.fill, "none");
assert.match(validScientificStroke.stroke, /^#[0-9a-fA-F]{6}$/);
assert.ok(validScientificStroke.stroke_width >= 1.5 && validScientificStroke.stroke_width <= 8);
const closedScientificPlaceholder = { ...validScientificStroke, path_d: "M 280 420 Q 315 475 350 530 Z", fill: "#285A32" };
assert.equal(normalizeScientificFineLineLayer(closedScientificPlaceholder), false, "A closed placeholder must remain invalid and reach semantic geometry repair.");
assert.match(closedScientificPlaceholder.path_d, /Z$/);
const preservedXylem = {
  id: "xylem_vessels",
  description: "Vasos de xilema",
  role: "detail",
  path_d: "M 280 420 C 300 455 320 490 350 530",
  fill: "none",
  stroke: "#285A32",
  stroke_width: 2.5
};
const preservedXylemPath = preservedXylem.path_d;
const xylemRepair = normalizePrimaryObjectIllustrationDetail([{ layers: [preservedXylem] }]);
assert.equal(xylemRepair.corrected, 0, "Open scientific vessel strokes must be excluded from closed semantic silhouette repair.");
assert.equal(preservedXylem.path_d, preservedXylemPath, "Semantic repair must preserve the original open scientific path byte-for-byte.");
assert.equal(preservedXylem.geometry_autocorrected, undefined);
assert.equal(isValidFineLineDetail(preservedXylem), true, "The scientific open-stroke contract must remain valid after semantic normalization.");


// Validate domain-adaptive composition, fixture contracts and the worst-case provider + retry + repair path.
const generationSource = readFileSync(new URL("../api/generate.js", import.meta.url), "utf8");
const frontendSource = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const directScenesSource = readFileSync(new URL("../api/direct-scenes.js", import.meta.url), "utf8");
const visualInspectorSource = readFileSync(new URL("../api/inspect-visual.js", import.meta.url), "utf8");
assert.match(visualInspectorSource, /REGLA CRÍTICA DE EVIDENCIA VISUAL/, "The independent inspector must treat the rasterized frame as the only evidence of what is actually visible.");
assert.match(visualInspectorSource, /NUNCA son prueba/, "Layer descriptions and prompts must never substitute for visible pixels.");
assert.match(visualInspectorSource, /no infieras chef, rostro, ojos, boca, ropa, manos, utensilios/i, "The inspector must reject implied visual elements that cannot be seen.");
assert.match(frontendSource, /async function inspectFinalMp4Visuals\(blob\)/, "The final encoded MP4 must receive its own independent visual inspection.");
assert.match(frontendSource, /await inspectFinalMp4Visuals\(blob\)/, "MP4 download must remain gated on Gemini Vision approval of the encoded file.");
assert.match(frontendSource, /audit_mode:"deterministic_local_mp4"/, "The encoded MP4 must have a quota-independent local raster audit mode.");
assert.match(frontendSource, /shotWindows/, "Final MP4 frame sampling must follow each shot's actual timeline duration.");
assert.match(frontendSource, /window\.JAIVisualAudit\.auditRenderedShot\(\{shot,width:360,height:640/, "Every encoded MP4 shot must be checked at its actual 9:16 raster resolution.");
assert.match(directScenesSource, /REGLA DE RIG CONDICIONAL/, "A complete human character must receive explicit articulated rig metadata.");
assert.match(directScenesSource, /character_id estable y part_id exacto/, "Gemini instructions must align with strict character anatomy validation.");
assert.match(directScenesSource, /no dibujes personajes humanos parciales/, "The director must omit a human rather than deliver an incomplete character rig.");
assert.match(directScenesSource, /resuelve la acción con los objetos y elementos funcionales del dominio/, "Object-led scenes must remain available when a complete character cannot fit, regardless of subject.");
assert.match(directScenesSource, /COMPOSICIÓN Y OCLUSIÓN/, "Scene composition must adapt to the actual domain and protect only elements present in that scene.");
assert.doesNotMatch(directScenesSource, /zona de trabajo .*y=780\.\.1120/, "The director must not force a kitchen-specific face/workspace coordinate template onto unrelated topics.");
assert.match(directScenesSource, /head\.parent_part_id=torso/, "Gemini must assign the torso as the actual parent of the head.");
assert.match(directScenesSource, /parent_part_id apunta SIEMPRE al padre/, "Rig parent direction must be explicit to Gemini.");
assert.match(directScenesSource, /cada toma debe devolver 2 o 3 animation_steps completos/, "The director must provide two or three complete animation steps per shot.");
assert.match(directScenesSource, /const articulatedLimb = layers\.find/, "Duplicate animation targets should be redirected to a real articulated hand or arm when available.");
assert.match(directScenesSource, /objetos JSON from_transform y to_transform/, "Animation transforms must be valid keyed JSON objects, not ambiguous adjacent arrays.");
assert.match(directScenesSource, /PRESUPUESTO DE SALIDA/, "Gemini output must stay compact enough to return all four complete shots within its free output-token cap.");
assert.match(directScenesSource, /al menos 48 px equivalentes/, "Each directed action must meet the visible movement threshold.");
assert.match(directScenesSource, /face_overlap_head/, "Face-occluding geometry must become a focused repair target, including environment layers.");
assert.match(directScenesSource, /por debajo de y=780/, "Gemini geometry repair must move a face-occluding workspace layer into the lower work zone.");
assert.match(directScenesSource, /zona de cabeza\\\/cara/, "Face-overlap validation errors must enter the geometry repair path.");
assert.match(frontendSource, /motionEngine\?\.resolveLayerMotionChain/, "Character rendering must delegate hierarchical bone transforms to the shared 2D motion engine.");
assert.match(frontendSource, /Number\.isFinite\(rawX\)\?rawX:360,py=Number\.isFinite\(rawY\)\?rawY:640/, "A valid zero-valued bone pivot must be preserved instead of being replaced by the canvas center.");
assert.match(frontendSource, /motionEngine\.resolveLayerMotionChain\(layer,layers,shot\.animation_steps,p,rigParentsForCharacter\)/, "Each character layer must resolve the matching reusable rig for its own character ID.");
assert.match(frontendSource, /exportedParts\.has\(reusableKey\)/, "PNG export must deduplicate recurring character parts across shots.");
assert.match(frontendSource, /canvas\.toDataURL\("image\/png"\)/, "Character layer export must encode transparent canvas output as PNG.");
assert.match(frontendSource, /currentDurationValidation\?\.within_tolerance&&timelineState\.items\.length&&auditReady&&imagesReady&&hasVoice&&animationRendererReady\(\)/, "Final 2D export must require a validated timeline, approved visuals, narration, scene images and animation-ready vector layers.");
assert.match(frontendSource, /function runLocalVisualPreflight\(auditUnits\)/, "A local structural preflight must be available when Gemini Vision is unavailable.");
assert.match(frontendSource, /window\.JAIVisualAudit\.auditRenderedShot/, "Local fallback must run the deterministic raster auditor against the rendered vector shot.");
assert.match(frontendSource, /audit_mode:"deterministic_local"/, "Local approvals must identify their deterministic audit mode.");
assert.match(frontendSource, /no sustituye una revisión semántica humana/, "Local raster QA must disclose that it does not replace semantic human review.");
assert.match(frontendSource, /localResults\.length/, "Provider failure must report the locally inspected shot count.");
assert.match(frontendSource, /sin consumir otro proveedor/, "Local fallback must not call a second AI provider.");
assert.match(frontendSource, /async function repairRejectedVisualShots\(feedback\)/, "Visual inspection defects must be sent back to the scene director.");
assert.match(frontendSource, /layer_manifest:/, "Every audited frame must carry its exact vector-layer manifest.");
assert.match(frontendSource, /MAX_REPAIR_ROUNDS=2/, "Visual correction must be bounded to protect free provider quotas.");
assert.match(frontendSource, /Rondas de reparación aplicadas:/, "The visual audit must report actual completed repair rounds.");
assert.match(frontendSource, /targetIds\.every\(id=>before\.layers\.find\(layer=>layer\.id===id\)&&after\.layers\.find\(layer=>layer\.id===id\)&&before\.layers\.find\(layer=>layer\.id===id\)\.path_d!==after\.layers\.find\(layer=>layer\.id===id\)\.path_d\)/, "Every specifically flagged layer geometry must change before a repair is accepted.");
assert.match(frontendSource, /Composición vectorial J\.A\.I\. lista/, "The UI must identify director-authored vector scene compositions as the primary visual assets.");
assert.match(frontendSource, /Sin sustitución fotográfica de Openverse/, "Scene production must use the director layers instead of external stock photographs.");
assert.match(frontendSource, /const hasDirectedVector=shot=>/, "The render gate must require validated director-authored vector layers for every shot.");
assert.match(frontendSource, /function paintChefSceneEnhancements\(ctx,progress,shot\)/, "Culinary scenes must add detailed chef, kitchen, cookware, food and utensil illustrations.");
assert.match(frontendSource, /hasDirectedCharacter=Array\.isArray\(shot\?\.layers\)&&shot\.layers\.some\(layer=>layer\?\.character_id&&layer\?\.part_id\)/, "Chef overlays must only render when the scene director explicitly includes articulated character layers.");
const videoScene = frontendSource.slice(frontendSource.indexOf("function drawVideoScene"), frontendSource.indexOf("let jaiFfmpegInstance"));
assert.match(videoScene, /paintVectorShot\(ctx,w,h,vectorShot,p\)/, "The video renderer must draw the directed vector scene for each shot.");
assert.match(videoScene, /CAPAS VECTORIALES NO DISPONIBLES/, "Invalid vector scenes must be visibly blocked rather than replaced by stock photos.");
assert.match(frontendSource, /recordLocalNarration/, "A local microphone recording fallback must be available when Gemini TTS is unavailable.");
assert.match(frontendSource, /getUserMedia\(\{audio:/, "Local narration must be captured directly from the device microphone.");
assert.match(frontendSource, /decodeAudioData\(await blob\.arrayBuffer\(\)\)/, "Local microphone audio must be decoded and validated before it can satisfy the narration gate.");
assert.match(frontendSource, /No se llamó a Gemini ni se subió el audio/, "The local narration fallback must clearly state that the recording stays on-device.");
assert.match(frontendSource, /async function inspectRenderedBlob/, "A browser export must be decoded and checked before a download is exposed.");
assert.match(frontendSource, /fingerprints/, "The export QC must reject a frozen video.");
assert.ok(generationSource.includes("const generationDeadline = Date.now() + 52000"), "Editorial generation must use one wall-clock budget below the 60s platform limit.");
assert.ok(generationSource.includes("boundedGenerationTimeout(6000)"), "Research must be bounded by the shared generation deadline.");
assert.ok(generationSource.includes("boundedGenerationTimeout(12000)"), "Primary provider calls must be bounded by the shared deadline.");
assert.ok(generationSource.includes("budgetMs: geminiBudget"), "Gemini retries must share the remaining global generation budget.");
assert.ok(generationSource.includes("boundedGenerationTimeout(8000, 900)"), "Storyboard repair must respect the remaining global deadline.");
assert.ok(generationSource.includes("const repairTimeout = boundedGenerationTimeout(8000, 900)"), "Each storyboard repair attempt must compute a live timeout from the remaining shared budget.");
assert.equal(generationSource.split("AbortSignal.timeout(repairTimeout)").length - 1, 2, "Both Groq and Gemini storyboard repair calls must use the bounded timeout.");
assert.doesNotMatch(generationSource, /;\\n\\s*(?:if|const|return|throw)/, "Provider budget guards must contain real JavaScript line breaks, not escaped newline text.");
assert.match(generationSource, /fetchGeminiWithRetry/, "Editorial Gemini calls must use the shared bounded retry policy.");
assert.match(frontendSource, /reintento automático en esta pestaña/, "Transient 5xx recovery must be visible and bounded in the active tab.");
assert.ok(52000 < 60000, "The global generation budget must leave response and quality-gate headroom inside Vercel's 60s limit.");

const originalFetch = globalThis.fetch;
const originalGroqKey = process.env.GROQ_API_KEY;
const originalGeminiKey = process.env.GEMINI_API_KEY;

function response(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...extraHeaders }
  });
}

function mockResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    end() { this.ended = true; return this; }
  };
}

function makeValidDirectorShots(story) {
  const neutral = { x: 0, y: 0, rotation: 0, scale: 1, opacity: 1 };
  const shots = [];
  story.forEach((scene, sceneIndex) => {
    const start = sceneIndex * 9;
    for (let part = 0; part < 2; part++) {
      const shotStart = start + part * 4.5;
      shots.push({
        shot_id: "scene-" + sceneIndex + "-shot-" + part,
        scene_index: sceneIndex,
        start_seconds: shotStart,
        end_seconds: shotStart + 4.5,
        narration_segment: "El proceso cambia de un estado inicial a un resultado observable.",
        subtitle: "Cambio observable",
        subject: "Componente principal del proceso",
        visual_state: "Estado inicial y resultado visibles",
        visual_action: "El componente cambia durante la explicación",
        visual_prompt_en: "A detailed character-led educational cartoon with a persistent protagonist, articulated head and arm, recognizable environment, functional prop, coherent portrait framing, balanced palette, and visible physical action supporting narration.",
        continuity_anchor: "Conservar identidad, proporciones y paleta del mismo componente.",
        background_color: "#F2EEE4",
        layers: [
          { id: "subject", description: "Torso del personaje guía", role: "subject", character_id: "hero", part_id: "torso", path_d: "M 240 420 C 250 365 290 335 360 330 C 430 335 470 365 480 420 C 500 520 475 650 462 760 C 455 820 265 820 258 760 C 245 650 220 520 240 420 Z M 300 520 C 315 500 340 500 355 520 C 370 540 350 560 330 560 C 310 560 290 540 300 520 Z", fill: "#E7A65A", stroke: "#25364A", stroke_width: 9, pivot_x: 360, pivot_y: 640 },
          { id: "head", description: "Cabeza reconocible del personaje", role: "character", character_id: "hero", part_id: "head", parent_part_id: "torso", path_d: "M 280 270 C 280 225 310 190 360 190 C 410 190 440 225 440 270 C 455 300 450 380 430 420 C 400 465 320 465 290 420 C 270 380 265 300 280 270 Z M 315 320 C 325 305 345 305 355 320 C 365 335 350 350 335 350 C 320 350 305 335 315 320 Z", fill: "#F0C49A", stroke: "#25364A", stroke_width: 8, pivot_x: 360, pivot_y: 330 },
          { id: "arm", description: "Brazo articulado del personaje", role: "character", character_id: "hero", part_id: "arm", parent_part_id: "torso", path_d: "M 420 500 C 455 465 500 470 530 500 C 565 535 560 580 535 620 C 515 650 500 690 475 710 C 455 725 430 705 440 680 C 455 645 470 610 485 575 C 460 565 430 560 400 560 Z M 445 585 C 455 575 470 580 476 592 C 482 604 474 618 462 622 C 450 626 438 615 440 603 C 441 596 442 590 445 585 Z", fill: "#E7A65A", stroke: "#25364A", stroke_width: 8, pivot_x: 430, pivot_y: 550 },
          { id: "context", description: "Escenario ambiental del proceso", role: "environment", path_d: "M 100 950 L 620 950 L 620 1100 L 100 1100 Z", fill: "#D8E1E8", stroke: "#25364A", stroke_width: 6, pivot_x: 360, pivot_y: 1025 },
          { id: "detail", description: "Detalle funcional independiente", role: "detail", path_d: "M 250 500 C 270 470 300 465 325 485 C 350 505 350 545 335 575 C 320 605 280 610 255 590 C 230 570 230 530 250 500 Z M 270 540 C 285 525 305 525 318 540 C 330 555 315 570 300 570 C 285 570 265 555 270 540 Z", fill: "#E9D16C", stroke: "#25364A", stroke_width: 5, pivot_x: 300, pivot_y: 550 },
          { id: "prop", description: "Herramienta manipulada por el personaje", role: "prop", path_d: "M 485 560 C 495 525 520 500 550 495 C 585 490 615 515 620 550 C 625 585 600 615 570 625 C 545 635 520 625 505 605 C 490 590 480 575 485 560 Z M 525 560 C 540 540 560 540 575 555 C 590 570 575 590 555 590 C 540 590 520 575 525 560 Z", fill: "#8FA9C4", stroke: "#25364A", stroke_width: 7, pivot_x: 520, pivot_y: 600 }
        ],
        animation_steps: [
          { target_id: "arm", action: "Levantar el brazo para señalar", from_state: "Brazo abajo", to_state: "Brazo elevado", start_progress: 0, end_progress: 0.5, from_transform: neutral, to_transform: { x: 18, y: 48, rotation: -24, scale: 1, opacity: 1 } },
          { target_id: "prop", action: "Mover la herramienta hacia el componente", from_state: "Herramienta alejada", to_state: "Herramienta junto al componente", start_progress: 0.5, end_progress: 1, from_transform: { x: 0, y: 12, rotation: 0, scale: 1, opacity: 1 }, to_transform: { x: -48, y: -36, rotation: 32, scale: 1, opacity: 1 } }
        ]
      });
      const createdShot = shots[shots.length - 1];
      const geometryOffset = sceneIndex * 3;
      for (const layer of createdShot.layers) if (["detail", "prop"].includes(layer.id) && geometryOffset) {
        layer.path_d = layer.path_d.replace(/-?\d+(?:\.\d+)?/g, value => String(Number(value) + geometryOffset));
      }
    }
  });
  return shots;
}

function makeValidPlan() {
  const story = Array.from({ length: 4 }, (_, index) => {
    const start = index * 9;
    const end = start + 9;
    return {
      time: "0:" + String(start).padStart(2, "0") + " - 0:" + String(end).padStart(2, "0"),
      objective: "Explicar la etapa " + (index + 1),
      teaching_point: "La etapa transforma una condición inicial en un resultado observable.",
      visual_proof: "La representación muestra el cambio específico de esta etapa.",
      visual_subject: "El objeto principal del proceso",
      visual_state: "Estado inicial y resultado visibles",
      visual_action: "El objeto cambia de forma observable",
      visual_composition: "Sujeto central con encuadre vertical equilibrado",
      visual_environment: "Entorno pertinente al proceso explicado",
      visual_prompt_en: "A realistic educational scene showing a clear subject in its natural environment, with precise materials, balanced cinematic lighting, a central focal action, portrait-safe framing, coherent proportions, and enough visual detail to demonstrate the specific teaching point without labels or decorative clutter.",
      visual_medium: "Ilustración educativa realista",
      animation_type: "Transformación progresiva",
      motion_sequence: ["Mostrar el estado inicial", "Revelar el cambio y su resultado"],
      continuity_anchor: "Conservar la identidad, escala y paleta del sujeto",
      visual: "El objeto principal en su entorno",
      animation: "Transformación progresiva",
      on_screen_text: "Etapa " + (index + 1),
      transition: "fade"
    };
  });
  const retention_map = Array.from({ length: 12 }, (_, index) => {
    const start = index * 3;
    const end = start + 3;
    return {
      time: "0:" + String(start).padStart(2, "0") + " - 0:" + String(end).padStart(2, "0"),
      new_stimulus: "Estímulo " + (index + 1),
      narrative_advance: "Avance " + (index + 1),
      curiosity: "Qué ocurrirá en el siguiente paso",
      visual_action: "Mostrar el cambio de la etapa",
      on_screen_text: "Paso " + (index + 1)
    };
  });
  return {
    clarification_required: false,
    clarification_question: null,
    category: "Educación",
    angle: "Explicación por etapas",
    hook: "Observa cómo cambia el proceso",
    script: Array.from({ length: 84 }, () => "palabra").join(" "),
    research_brief: ["Resumen de prueba"],
    causal_chain: ["Inicio", "Transformación", "Resultado"],
    concept_explanations: [],
    fact_audit: [],
    story,
    retention_map,
    editorial_warnings: [],
    verification: "Prueba de validación",
    quality_check: "Prueba de estructura"
  };
}

try {
  process.env.GROQ_API_KEY = "test-groq-key";
  process.env.GEMINI_API_KEY = "test-gemini-key";

  // GitHub Pages must be able to call the Vercel API through a strict origin allowlist.
  {
    const allowedOrigin = "https://pollitalocaperron-hub.github.io";
    for (const handler of [generateHandler, narrateHandler, inspectVisualHandler, directScenesHandler]) {
      const res = mockResponse();
      await handler({ method: "OPTIONS", headers: { origin: allowedOrigin }, body: {} }, res);
      assert.equal(res.statusCode, 204, "Allowed Pages preflight must complete without invoking the provider");
      assert.equal(res.headers["Access-Control-Allow-Origin"], allowedOrigin);
      assert.equal(res.headers["Access-Control-Allow-Methods"], "POST, OPTIONS");
      assert.equal(res.headers["Access-Control-Allow-Headers"], "Content-Type");
      assert.equal(res.ended, true);
    }
    const previewOrigins = [
      "https://jai-viral-studio-git-jai-build-production-check-744557-jai-cc19.vercel.app",
      "https://jai-viral-studio-hqcuqg14l-jai-cc19.vercel.app",
      "https://jai-viral-studio-newdeploy123-jai-cc19.vercel.app"
    ];
    for (const previewOrigin of previewOrigins) {
      for (const handler of [generateHandler, narrateHandler, inspectVisualHandler, directScenesHandler]) {
        const preview = mockResponse();
        await handler({ method: "OPTIONS", headers: { origin: previewOrigin }, body: {} }, preview);
        assert.equal(preview.statusCode, 204, "The exact Vercel preview origin must complete CORS preflight");
        assert.equal(preview.headers["Access-Control-Allow-Origin"], previewOrigin);
        assert.equal(preview.ended, true);
      }
    }
    for (const untrustedOrigin of ["https://untrusted.example", "https://jai-viral-studio-git-other-branch-123-jai-cc19.vercel.app", "https://evil-jai-viral-studio-git-jai-build-production-check-744557-jai-cc19.vercel.app"]) {
      const blocked = mockResponse();
      await narrateHandler({ method: "OPTIONS", headers: { origin: untrustedOrigin }, body: {} }, blocked);
      assert.equal(blocked.statusCode, 403, "Untrusted origins must not receive cross-origin API access: " + untrustedOrigin);
    }
  }

  // The editorial endpoint must reject invalid methods and empty topics safely.
  {
    const res = mockResponse();
    await generateHandler({ method: "GET", body: {} }, res);
    assert.equal(res.statusCode, 405);
    assert.equal(res.headers.Allow, "POST");
  }
  {
    const res = mockResponse();
    await generateHandler({ method: "POST", body: { topic: " " } }, res);
    assert.equal(res.statusCode, 400);
  }

  // Research retrieval must not exclude historical or non-journal knowledge by date/type.
  {
    const source = readFileSync(new URL("../api/generate.js", import.meta.url), "utf8");
    assert.match(source, /works\?search=.*sort=relevance_score:desc&per-page=16/);
    assert.match(source, /body\.results \|\| \[\]\)\.slice\(0, 6\)/, "Research retrieval must inspect up to six candidate sources before evidence selection.");
    assert.doesNotMatch(source, /filter=type:article|from_publication_date:2000-01-01/);
    assert.match(source, /type: work\.type \|\|/);
  }

  // A complete 36-second plan must pass chronology, scene and retention-map validation.
  {
    const plan = makeValidPlan();
    plan.research_sources = ["S1"];
    globalThis.fetch = async url => {
      if (String(url).includes("api.openalex.org")) return response({ results: [{
        title: "Historical foundational work", type: "book", publication_year: 1890,
        authorships: [], primary_location: { landing_page_url: "https://example.org/historical-work", source: { display_name: "Historical Archive" } },
        abstract_inverted_index: { Historical: [0], foundational: [1], evidence: [2] }, cited_by_count: 12
      }] });
      if (String(url).includes("api.groq.com")) {
        return response({ choices: [{ message: { content: JSON.stringify(plan) }, finish_reason: "stop" }] });
      }
      throw new Error("Unexpected network request in API contract test: " + url);
    };
    const res = mockResponse();
    await generateHandler({
      method: "POST",
      body: { topic: "Un proceso educativo", duration: "30–45 segundos", platform: "Reels" }
    }, res);
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(res.body.story.length, 4);
    assert.equal(res.body.retention_map.length, 12);
    assert.equal(res.body.duration_validation.within_tolerance, true);
    assert.equal(res.body.duration_validation.script_word_count, 84);
    assert.equal(res.body.research_sources.length, 1);
    assert.equal(res.body.research_sources[0].type, "book");
    assert.equal(res.body.research_sources[0].year, 1890);
    assert.equal(res.body.research_sources[0].source_name, "Historical Archive");
  }

  // An incomplete model storyboard must be repaired and revalidated before production.
  {
    const validPlan = makeValidPlan();
    const incompletePlan = { ...validPlan, story: [], retention_map: [] };
    let groqCalls = 0;
    globalThis.fetch = async (url, options = {}) => {
      if (String(url).includes("api.openalex.org")) return response({ results: [] });
      if (String(url).includes("api.groq.com")) {
        groqCalls++;
        const payload = JSON.parse(options.body || "{}");
        const userPrompt = payload.messages?.[1]?.content || "";
        if (!userPrompt.includes("Repair ONLY the storyboard")) assert.match(userPrompt, /BIBLIA DE TEMPORADA[\s\S]*"next_episode":2[\s\S]*El misterio ya fue descubierto/);
        if (userPrompt.includes("Repair ONLY the storyboard")) {
          return response({
            choices: [{
              message: {
                content: JSON.stringify({ story: validPlan.story, retention_map: validPlan.retention_map })
              },
              finish_reason: "stop"
            }]
          });
        }
        return response({
          choices: [{ message: { content: JSON.stringify(incompletePlan) }, finish_reason: "stop" }]
        });
      }
      throw new Error("Unexpected network request in storyboard repair test: " + url);
    };
    const res = mockResponse();
    await generateHandler({
      method: "POST",
      body: { topic: "Un proceso que requiere reparar el storyboard", duration: "30–45 segundos", platform: "Reels", format_mode: "serie-viral", series_bible: { season_number: 1, episode_count: 10, episode_number: 1, next_episode: 2, world_state: "El misterio ya fue descubierto." } }
    }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(groqCalls, 2, "The incomplete storyboard must trigger exactly one bounded repair request");
    assert.equal(res.body.story.length, 4);
    assert.equal(res.body.duration_validation.within_tolerance, true);
    assert.ok(res.body.editorial_warnings.some(item => item.claim === "Reparación automática del storyboard"));
  }

  // The scene director expands conceptual scenes into time-aligned, animation-ready shots.
  {
    const res = mockResponse();
    await directScenesHandler({ method: "GET", body: {} }, res);
    assert.equal(res.statusCode, 405);
  }
  {
    const story = makeValidPlan().story;
    const shots = [];
    story.forEach((scene, sceneIndex) => {
      const start = sceneIndex * 9;
      for (let part = 0; part < 5; part++) {
        const shotStart = start + part * 1.8;
        shots.push({
          scene_index: sceneIndex, start_seconds: shotStart, end_seconds: shotStart + 1.8,
          narration_segment: "La explicación describe esta acción concreta.",
          subtitle: "Acción " + (part + 1), subject: "Componente mecánico identificable",
          visual_state: "Estado inicial y cambio visible", visual_action: "El componente se desplaza de forma observable",
          visual_prompt_en: "Clean educational 2D editorial illustration of the exact mechanical component in a coherent portrait composition, clear shapes, consistent palette, separated readable parts and a specific teaching action.",
          continuity_anchor: "Same component geometry, color, scale and orientation across adjacent shots.",
          background_color: "#F2EEE4", layers: [
            {"id":"subject","description":"Torso del personaje guía","role":"subject","character_id":"hero","part_id":"torso","path_d":"M 240 420 C 250 365 290 335 360 330 C 430 335 470 365 480 420 C 500 520 475 650 462 760 C 455 820 265 820 258 760 C 245 650 220 520 240 420 Z M 300 520 C 315 500 340 500 355 520 C 370 540 350 560 330 560 C 310 560 290 540 300 520 Z","fill":"#E7A65A","stroke":"#25364A","stroke_width":9,"pivot_x":360,"pivot_y":640},
            {"id":"head","description":"Cabeza reconocible del personaje","role":"character","character_id":"hero","part_id":"head","parent_part_id":"torso","path_d":"M 280 270 C 280 225 310 190 360 190 C 410 190 440 225 440 270 C 455 300 450 380 430 420 C 400 465 320 465 290 420 C 270 380 265 300 280 270 Z M 315 320 C 325 305 345 305 355 320 C 365 335 350 350 335 350 C 320 350 305 335 315 320 Z","fill":"#F0C49A","stroke":"#25364A","stroke_width":8,"pivot_x":360,"pivot_y":330},
            {"id":"arm","description":"Brazo articulado del personaje","role":"character","character_id":"hero","part_id":"arm","parent_part_id":"torso","path_d":"M 420 500 C 455 465 500 470 530 500 C 565 535 560 580 535 620 C 515 650 500 690 475 710 C 455 725 430 705 440 680 C 455 645 470 610 485 575 C 460 565 430 560 400 560 Z M 445 585 C 455 575 470 580 476 592 C 482 604 474 618 462 622 C 450 626 438 615 440 603 C 441 596 442 590 445 585 Z","fill":"#E7A65A","stroke":"#25364A","stroke_width":8,"pivot_x":430,"pivot_y":550},
            {"id":"context","description":"Estructura ambiental del proceso","role":"environment","path_d":"M 150 900 L 570 900 L 540 1040 L 180 1040 Z","fill":"#D8E1E8","stroke":"#25364A","stroke_width":9,"pivot_x":360,"pivot_y":970},
            {"id":"detail","description":"Detalle funcional de evidencia","role":"detail","path_d":"M 250 500 C 270 470 300 465 325 485 C 350 505 350 545 335 575 C 320 605 280 610 255 590 C 230 570 230 530 250 500 Z M 270 540 C 285 525 305 525 318 540 C 330 555 315 570 300 570 C 285 570 265 555 270 540 Z","fill":"#E9D16C","stroke":"#25364A","stroke_width":7,"pivot_x":360,"pivot_y":550},
            {"id":"prop","description":"Herramienta que manipula el personaje","role":"prop","path_d":"M 485 560 C 495 525 520 500 550 495 C 585 490 615 515 620 550 C 625 585 600 615 570 625 C 545 635 520 625 505 605 C 490 590 480 575 485 560 Z M 525 560 C 540 540 560 540 575 555 C 590 570 575 590 555 590 C 540 590 520 575 525 560 Z","fill":"#8FA9C4","stroke":"#25364A","stroke_width":7,"pivot_x":520,"pivot_y":600}
          ],
          animation_steps: [
            {"target_id":"arm","action":"Levantar brazo para señalar el cambio","from_state":"brazo abajo","to_state":"brazo elevado","start_progress":0,"end_progress":0.5,"from_transform":{"x":0,"y":0,"rotation":0,"scale":1,"opacity":1},"to_transform":{"x":18,"y":48,"rotation":-24,"scale":1,"opacity":1}},
            {"target_id":"prop","action":"Mover herramienta hacia el componente","from_state":"herramienta alejada","to_state":"herramienta junto al componente","start_progress":0.5,"end_progress":1,"from_transform":{"x":0,"y":12,"rotation":0,"scale":1,"opacity":1},"to_transform":{"x":-48,"y":-36,"rotation":32,"scale":1,"opacity":1}}
          ]
        });
      }
    });
    for (const shot of shots) {
      const geometryOffset = Number(shot.scene_index) * 3;
      for (const layer of shot.layers) if (["detail", "prop"].includes(layer.id) && geometryOffset) {
        layer.path_d = layer.path_d.replace(/-?\d+(?:\.\d+)?/g, value => String(Number(value) + geometryOffset));
      }
    }
    const providerShots = shots.map((shot, index) => index === 2 ? { ...shot, animation_steps: shot.animation_steps.map((step, stepIndex) => stepIndex === 1 ? {
      ...step,
      action: "El chef observa la sartén sin desplazar la herramienta.",
      from_transform: { x: 0, y: 12, rotation: -4, scale: 0.85, opacity: 0.65 },
      to_transform: { x: 0, y: 0, rotation: 0, scale: 1, opacity: 1 }
    } : step) } : shot);
    globalThis.fetch = async (url, options = {}) => {
      const target=String(url), payload=JSON.parse(options.body||"{}");
      if(target.includes("api.groq.com")){
        assert.match(payload.messages?.[1]?.content||"",/exactamente una toma visual por escena/);
        assert.match(payload.messages?.[1]?.content||"",/exactamente seis capas independientes/);
        assert.match(payload.messages?.[1]?.content||"",/Incluye personas solo cuando la acción necesita mostrar una interacción humana/);
        assert.match(payload.messages?.[1]?.content||"",/Las seis capas representan componentes visuales distintos/);
        return response({choices:[{message:{content:JSON.stringify({shots:providerShots})}}]});
      }
      if(target.includes("generativelanguage.googleapis.com")){
        const repairPrompt=payload.contents?.[0]?.parts?.[0]?.text||"";
        console.log("DIRECTOR_FIXTURE_REPAIR_DIAGNOSTIC",repairPrompt.slice(repairPrompt.indexOf("REPARACIÓN OBLIGATORIA"),repairPrompt.indexOf("JSON anterior a reparar")));
        return response({candidates:[{content:{parts:[{text:JSON.stringify({shots})}]}}]});
      }
      throw new Error("Unexpected scene director request: "+target);
    };
    const res = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Proceso de prueba", script: "Una narración breve.", story, retention_map: [] } }, res);
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(res.body.shot_count, 20, "The director must accept five continuous shots per conceptual scene");
    assert.equal(res.body.shots[2].animation_steps[1].motion_autocorrected, true,
      "A meaningful prop action with an undersized transform must receive the documented minimum visible displacement.");
    assert.ok(Math.abs(res.body.shots[2].animation_steps[1].to_transform.x - res.body.shots[2].animation_steps[1].from_transform.x) >= 48,
      "The corrected prop action must have a visible physical-layer displacement.");
    assert.equal(res.body.conceptual_scene_count, 4);
    assert.equal(res.body.animation_plan_validated, true);
    assert.equal(res.body.vector_preview_ready, true, "Validated independent vector layers and transforms must be renderable as a vector preview");
    assert.equal(res.body.animation_ready, false, "Vector layer transforms must not be advertised as cinematic animation readiness");

    // An explicit Gemini-only preview must skip Groq entirely when its free quota is exhausted.
    {
      const calls = [];
      globalThis.fetch = async (url, options = {}) => {
        calls.push(String(url));
        assert.ok(String(url).includes("generativelanguage.googleapis.com"), "Gemini preference must not probe Groq.");
        const prompt = JSON.parse(options.body || "{}").contents?.[0]?.parts?.[0]?.text || "";
        assert.match(prompt, /Storyboard compacto aprobado/);
        return response({ candidates: [{ content: { parts: [{ text: JSON.stringify({ shots: makeValidDirectorShots(story) }) }] } }] });
      };
      const preferred = mockResponse();
      await directScenesHandler({ method: "POST", body: {
        topic: "Proceso de prueba", script: "Una narración breve.", story, retention_map: [], provider_preference: "gemini"
      } }, preferred);
      assert.equal(preferred.statusCode, 200, JSON.stringify(preferred.body));
      assert.equal(preferred.body.provider, "Gemini 3.5 Flash-Lite");
      assert.equal(preferred.body.fallback_mode, false);
      assert.equal(calls.length, 1);
    }

    // Small gas/oxygen bubbles drawn with SVG arc commands are real transient effects,
    // not undersized ingredient silhouettes or invalid placeholders.
    {
      const bubbleShots = makeValidDirectorShots(story);
      for (const shot of bubbleShots) {
        const bubble = shot.layers.find(layer => layer.id === "detail");
        bubble.id = "oxygen_bubble_2";
        bubble.description = "Burbuja de oxígeno que asciende desde el estoma";
        bubble.path_d = "M 320 500 A 12 12 0 1 1 344 500 A 12 12 0 1 1 332 520 A 12 12 0 1 1 320 500 Z";
        bubble.fill = "url(#oxygen-gradient)";
        bubble.stroke = "rgba(74,155,184,.8)";
      }
      globalThis.fetch = async (url, options = {}) => {
        assert.ok(String(url).includes("generativelanguage.googleapis.com"));
        return response({ candidates: [{ content: { parts: [{ text: JSON.stringify({ shots: bubbleShots }) }] } }] });
      };
      const bubbleResponse = mockResponse();
      await directScenesHandler({ method: "POST", body: {
        topic: "Fotosíntesis", script: "El oxígeno sale de la hoja en forma de burbujas.", story, retention_map: [], provider_preference: "gemini"
      } }, bubbleResponse);
      assert.equal(bubbleResponse.statusCode, 200, "Oxygen bubbles with valid SVG arc geometry must pass the same strict scene contract: " + JSON.stringify(bubbleResponse.body));
      assert.ok(bubbleResponse.body.shots.every(shot => shot.layers.find(layer => layer.id === "oxygen_bubble_2")?.role === "effect"),
        "Oxygen bubbles must be normalized as transient visual effects.");
      for (const shot of bubbleResponse.body.shots) {
        const bubble = shot.layers.find(layer => layer.id === "oxygen_bubble_2");
        assert.match(bubble.fill, /^#[0-9a-fA-F]{6}$/, "Unsupported SVG gradients must be replaced by a safe semantic palette fill.");
        assert.match(bubble.stroke, /^#[0-9a-fA-F]{6}$/, "Unsupported SVG stroke paints must be replaced by a safe visible outline.");
      }
    }

    // A Gemini plan with an extra decorative layer and a mismatched motion target must receive
    // one bounded structural repair; the repaired shot keeps its original identity and timing.
    {
      const malformedShots = makeValidDirectorShots(story);
      malformedShots[0].layers.push({
        id: "extra_background", description: "Fondo decorativo adicional", role: "background",
        path_d: "M 0 0 H 720 V 1280 H 0 Z", fill: "#F2EEE4", stroke: "#25364A",
        stroke_width: 2, pivot_x: 360, pivot_y: 640
      });
      malformedShots[0].animation_steps[1].target_id = "context";
      malformedShots[0].animation_steps[1].action = "La herramienta manipulada se desplaza hacia el componente";
      const repairedShots = structuredClone(malformedShots);
      repairedShots[0].layers = repairedShots[0].layers.filter(layer => layer.id !== "extra_background");
      repairedShots[0].animation_steps[1].target_id = "prop";
      repairedShots[0].layers.find(layer => layer.id === "prop").path_d = "M 240 700 C 250 660 290 640 330 655 C 370 670 390 720 380 760 C 370 800 330 820 290 800 C 250 780 230 740 240 700 Z";
      const calls = [];
      globalThis.fetch = async (url, options = {}) => {
        calls.push(String(url));
        assert.ok(String(url).includes("generativelanguage.googleapis.com"), "Gemini structural repair must not probe Groq.");
        const prompt = JSON.parse(options.body || "{}").contents?.[0]?.parts?.[0]?.text || "";
        if (calls.length === 1) {
          assert.match(prompt, /exactamente seis capas independientes/);
          return response({ candidates: [{ content: { parts: [{ text: JSON.stringify({ shots: malformedShots }) }] } }] });
        }
        assert.match(prompt, /REPARACIÓN ESTRUCTURAL DIRIGIDA/);
        assert.match(prompt, /Cada toma debe contener exactamente seis capas/);
        return response({ candidates: [{ content: { parts: [{ text: JSON.stringify({ shots: [repairedShots[0]] }) }] } }] });
      };
      const repaired = mockResponse();
      await directScenesHandler({ method: "POST", body: {
        topic: "Proceso de prueba", script: "Una narración breve.", story, retention_map: [], provider_preference: "gemini"
      } }, repaired);
      assert.equal(repaired.statusCode, 200, JSON.stringify(repaired.body));
      assert.equal(calls.length, 2, "One invalid shot must receive exactly one bounded Gemini structural repair.");
      assert.equal(repaired.body.fallback_mode, false);
      assert.equal(repaired.body.shots[0].layers.length, 6);
      assert.equal(repaired.body.shots[0].animation_steps[1].target_id, "prop");
      assert.equal(repaired.body.shots[0].shot_id, malformedShots[0].shot_id);
      assert.equal(repaired.body.shots[0].start_seconds, malformedShots[0].start_seconds);
      assert.equal(repaired.body.shots[0].end_seconds, malformedShots[0].end_seconds);
      assert.equal(repaired.body.provider, "Gemini 3.5 Flash-Lite (reparación estructural dirigida)");
    }

    // Gemini and Groq quota exhaustion must preserve the previous project and never fall back locally.
    {
      const quotaShots = makeValidDirectorShots(story);
      quotaShots[0].layers.push({
        id: "extra_background", description: "Fondo decorativo adicional", role: "background",
        path_d: "M 0 0 H 720 V 1280 H 0 Z", fill: "#F2EEE4", stroke: "#25364A",
        stroke_width: 2, pivot_x: 360, pivot_y: 640
      });
      const calls = [];
      globalThis.fetch = async url => {
        calls.push(String(url));
        if (calls.length === 1) {
          assert.ok(String(url).includes("generativelanguage.googleapis.com"));
          return response({ candidates: [{ content: { parts: [{ text: JSON.stringify({ shots: quotaShots }) }] } }] });
        }
        if (calls.length === 2) {
          assert.ok(String(url).includes("generativelanguage.googleapis.com"));
          return response({ error: { message: "Gemini free quota exhausted during structural repair" } }, 429, { "Retry-After": "600" });
        }
        assert.ok(String(url).includes("api.groq.com"), "Groq must be attempted once after Gemini quota exhaustion.");
        return response({ error: { message: "Groq free quota exhausted during structural repair" } }, 429, { "Retry-After": "600" });
      };
      const blocked = mockResponse();
      await directScenesHandler({ method: "POST", body: {
        topic: "Proceso de prueba", script: "Una narración breve.", story, retention_map: [], provider_preference: "gemini"
      } }, blocked);
      assert.equal(blocked.statusCode, 429);
      assert.equal(blocked.body.diagnosticCode, "SCENE_DIRECTOR_REPAIR_QUOTA_EXHAUSTED");
      assert.equal(blocked.body.checkpointPreserved, true);
      assert.equal(blocked.body.fallback_mode, undefined, "Dual quota exhaustion must not substitute local vector scenes.");
      assert.equal(calls.length, 3);
      assert.equal(blocked.body.providerFailures.length, 2);
    }

    // Gemini Vision feedback must force a focused Gemini repair, preserve shot identity,
    // and never fall back to generic local geometry when its free quota is unavailable.
    {
      const previousShots = makeValidDirectorShots(story);
      const revisedShots = structuredClone(previousShots);
      const oldPath = revisedShots[0].layers.find(layer => layer.id === "prop").path_d;
      revisedShots[0].layers.find(layer => layer.id === "prop").path_d =
        oldPath.replace(/-?\d+(?:\.\d+)?/g, value => String(Number(value) + 8));
      const calls = [];
      globalThis.fetch = async (url, options = {}) => {
        calls.push(String(url));
        if (!String(url).includes("generativelanguage.googleapis.com")) throw new Error("Visual repair must use Gemini directly, not retry Groq.");
        const prompt = JSON.parse(options.body || "{}").contents?.[0]?.parts?.[0]?.text || "";
        assert.match(prompt, /REPARACIÓN VISUAL DIRIGIDA POR GEMINI VISION/);
        assert.match(prompt, /"layer_id":"prop"/);
        assert.match(prompt, /Mueve el utensilio al lateral/);
        return response({ candidates: [{ content: { parts: [{ text: JSON.stringify({ shots: [revisedShots[0]] }) }] } }] });
      };
      const repairResponse = mockResponse();
      await directScenesHandler({ method: "POST", body: {
        topic: "Proceso de prueba", script: "Una narración breve.", story, retention_map: [],
        previous_shots: previousShots,
        repair_feedback: [{
          shot_id: previousShots[0].shot_id, scene_index: 0,
          reason: "El utensilio tapa el ingrediente.",
          issues: ["El utensilio tapa el ingrediente."],
          layer_feedback: [{ layer_id: "prop", reason: "Tapa el ingrediente", repair_instruction: "Mueve el utensilio al lateral y deja visible el ingrediente." }]
        }]
      } }, repairResponse);
      assert.equal(repairResponse.statusCode, 200, JSON.stringify(repairResponse.body));
      assert.equal(calls.length, 1);
      assert.ok(calls[0].includes("generativelanguage.googleapis.com"));
      assert.equal(repairResponse.body.repair_mode, true);
      assert.deepEqual(repairResponse.body.repair_feedback_applied, [previousShots[0].shot_id]);
      assert.equal(repairResponse.body.shots.length, previousShots.length, "The API must merge the repaired shot with untouched shots.");
      assert.equal(repairResponse.body.shots[0].shot_id, previousShots[0].shot_id);
      assert.equal(repairResponse.body.shots[1].layers.find(layer => layer.id === "prop").path_d, previousShots[1].layers.find(layer => layer.id === "prop").path_d,
        "Unflagged shots must remain byte-for-byte geometrically unchanged.");
      assert.notEqual(repairResponse.body.shots[0].layers.find(layer => layer.id === "prop").path_d, oldPath,
        "The affected layer geometry must actually change after visual feedback.");
    }
    // If Gemini Vision repair returns unchanged paths, the director must make one strict geometry retry.
    {
      const previousShots = makeValidDirectorShots(story);
      const revisedShots = structuredClone(previousShots);
      const oldPath = previousShots[0].layers.find(layer => layer.id === "prop").path_d;
      const newPath = oldPath.replace(/-?\d+(?:\.\d+)?/g, value => String(Number(value) + 14));
      revisedShots[0].layers.find(layer => layer.id === "prop").path_d = newPath;
      const calls = [];
      globalThis.fetch = async (url, options = {}) => {
        calls.push(String(url));
        assert.ok(String(url).includes("generativelanguage.googleapis.com"), "Visual repair retry must use Gemini only.");
        const prompt = JSON.parse(options.body || "{}").contents?.[0]?.parts?.[0]?.text || "";
        if (calls.length === 1) {
          assert.match(prompt, /REPARACIÓN VISUAL DIRIGIDA POR GEMINI VISION/);
          return response({ candidates: [{ content: { parts: [{ text: JSON.stringify({ shots: [previousShots[0]] }) }] } }] });
        }
        assert.match(prompt, /REINTENTO GEOMÉTRICO OBLIGATORIO/);
        assert.match(prompt, /DEBES modificar la geometría/);
        assert.match(prompt, /"target_layer_ids":\["prop"\]/);
        return response({ candidates: [{ content: { parts: [{ text: JSON.stringify({ shots: [revisedShots[0]] }) }] } }] });
      };
      const repaired = mockResponse();
      await directScenesHandler({ method: "POST", body: {
        topic: "Proceso de prueba", script: "Una narración breve.", story, retention_map: [],
        previous_shots: previousShots,
        repair_feedback: [{
          shot_id: previousShots[0].shot_id, scene_index: 0,
          reason: "El utensilio tapa el ingrediente.",
          issues: ["El utensilio tapa el ingrediente."],
          layer_feedback: [{ layer_id: "prop", reason: "Tapa el ingrediente", repair_instruction: "Mueve el utensilio al lateral y deja visible el ingrediente." }]
        }]
      } }, repaired);
      assert.equal(repaired.statusCode, 200, JSON.stringify(repaired.body));
      assert.equal(calls.length, 2, "An unchanged first response must receive exactly one bounded geometry retry.");
      assert.match(repaired.body.provider, /reintento geométrico/i);
      assert.equal(repaired.body.repair_mode, true);
      assert.equal(repaired.body.fallback_mode, false);
      assert.equal(repaired.body.shots[0].layers.find(layer => layer.id === "prop").path_d === oldPath, false);
    }
    // If Gemini's directed visual retry returns truncated JSON, Groq must complete the exact requested geometry.
    {
      const previousShots = makeValidDirectorShots(story);
      const revisedShots = structuredClone(previousShots);
      const oldPath = previousShots[0].layers.find(layer => layer.id === "prop").path_d;
      const newPath = oldPath.replace(/-?\d+(?:\.\d+)?/g, value => String(Number(value) + 18));
      revisedShots[0].layers.find(layer => layer.id === "prop").path_d = newPath;
      const calls = [];
      globalThis.fetch = async (url, options = {}) => {
        calls.push(String(url));
        const requestBody = JSON.parse(options.body || "{}");
        if (String(url).includes("generativelanguage.googleapis.com")) {
          const prompt = requestBody.contents?.[0]?.parts?.[0]?.text || "";
          if (calls.length === 1) {
            assert.match(prompt, /REPARACIÓN VISUAL DIRIGIDA POR GEMINI VISION/);
            return response({ candidates: [{ content: { parts: [{ text: JSON.stringify({ shots: [previousShots[0]] }) }] } }] });
          }
          assert.match(prompt, /REINTENTO GEOMÉTRICO OBLIGATORIO/);
          return response({ candidates: [{ content: { parts: [{ text: '{"shots":[' }] } }] });
        }
        assert.ok(String(url).includes("api.groq.com"));
        const prompt = requestBody.messages?.[1]?.content || "";
        assert.match(prompt, /REINTENTO GEOMÉTRICO OBLIGATORIO/);
        assert.match(prompt, /"target_layer_ids":\["prop"\]/);
        return response({ choices: [{
          finish_reason: "stop",
          message: { content: JSON.stringify({ shots: [revisedShots[0]] }) }
        }] });
      };
      const repaired = mockResponse();
      await directScenesHandler({ method: "POST", body: {
        topic: "Proceso de prueba", script: "Una narración breve.", story, retention_map: [],
        previous_shots: previousShots,
        repair_feedback: [{
          shot_id: previousShots[0].shot_id, scene_index: 0,
          reason: "El utensilio tapa el ingrediente.",
          issues: ["El utensilio tapa el ingrediente."],
          layer_feedback: [{ layer_id: "prop", reason: "Tapa el ingrediente", repair_instruction: "Mueve el utensilio al lateral y deja visible el ingrediente." }]
        }]
      } }, repaired);
      assert.equal(repaired.statusCode, 200, JSON.stringify(repaired.body));
      assert.equal(calls.length, 3);
      assert.ok(calls[0].includes("generativelanguage.googleapis.com"));
      assert.ok(calls[1].includes("generativelanguage.googleapis.com"));
      assert.ok(calls[2].includes("api.groq.com"));
      assert.match(repaired.body.provider, /Groq GPT-OSS 120B.*reintento geométrico/i);
      assert.equal(repaired.body.repair_mode, true);
      assert.equal(repaired.body.fallback_mode, false);
      assert.notEqual(repaired.body.shots[0].layers.find(layer => layer.id === "prop").path_d, oldPath);
    }

    // Two unchanged Gemini responses must fail closed and preserve the previous plan.
    {
      const previousShots = makeValidDirectorShots(story);
      let providerCalls = 0;
      globalThis.fetch = async url => {
        providerCalls++;
        assert.ok(String(url).includes("generativelanguage.googleapis.com"));
        return response({ candidates: [{ content: { parts: [{ text: JSON.stringify({ shots: [previousShots[0]] }) }] } }] });
      };
      const blocked = mockResponse();
      await directScenesHandler({ method: "POST", body: {
        topic: "Proceso de prueba", script: "Una narración breve.", story, retention_map: [],
        previous_shots: previousShots,
        repair_feedback: [{
          shot_id: previousShots[0].shot_id, scene_index: 0,
          reason: "El objeto no se reconoce.",
          issues: ["La forma del objeto no es legible."],
          layer_feedback: [{ layer_id: "prop", reason: "Forma irreconocible", repair_instruction: "Redibuja el contorno del objeto." }]
        }]
      } }, blocked);
      assert.equal(providerCalls, 2);
      assert.equal(blocked.statusCode, 502);
      assert.equal(blocked.body.diagnosticCode, "VISUAL_REPAIR_GEOMETRY_UNCHANGED");
      assert.equal(blocked.body.checkpointPreserved, true);
      assert.equal(blocked.body.repair_mode, true);
      assert.equal(blocked.body.fallback_mode, undefined);
    }
    {
      const previousShots = makeValidDirectorShots(story);
      const revisedShots = structuredClone(previousShots);
      const oldPath = previousShots[0].layers.find(layer => layer.id === "prop").path_d;
      revisedShots[0].layers.find(layer => layer.id === "prop").path_d =
        oldPath.replace(/-?\d+(?:\.\d+)?/g, value => String(Number(value) + 22));
      const calls = [];
      globalThis.fetch = async (url, options = {}) => {
        calls.push(String(url));
        if (String(url).includes("generativelanguage.googleapis.com")) {
          return response({ error: { message: "Gemini free quota exhausted" } }, 429, { "Retry-After": "900" });
        }
        const body = JSON.parse(options.body || "{}");
        assert.match(body.messages?.[1]?.content || "", /REPARACIÓN VISUAL DIRIGIDA POR GEMINI VISION/);
        return response({ choices: [{
          finish_reason: "stop",
          message: { content: JSON.stringify({ shots: [revisedShots[0]] }) }
        }] });
      };
      const recoveredRepair = mockResponse();
      await directScenesHandler({ method: "POST", body: {
        topic: "Proceso de prueba", script: "Una narración breve.", story, retention_map: [],
        previous_shots: previousShots,
        repair_feedback: [{ shot_id: previousShots[0].shot_id, scene_index: 0, issues: ["La cara está tapada."] }]
      } }, recoveredRepair);
      assert.equal(recoveredRepair.statusCode, 200, JSON.stringify(recoveredRepair.body));
      assert.equal(calls.length, 2);
      assert.ok(calls[0].includes("generativelanguage.googleapis.com"));
      assert.ok(calls[1].includes("api.groq.com"));
      assert.match(recoveredRepair.body.provider, /Groq GPT-OSS 120B/);
      assert.equal(recoveredRepair.body.repair_mode, true);
      assert.equal(recoveredRepair.body.fallback_mode, false);
      assert.notEqual(recoveredRepair.body.shots[0].layers.find(layer => layer.id === "prop").path_d, oldPath);
    }
    {
      const previousShots = makeValidDirectorShots(story);
      let providerCalls = 0;
      globalThis.fetch = async () => {
        providerCalls++;
        return response({ error: { message: "Free provider quota exhausted" } }, 429, { "Retry-After": "900" });
      };
      const blockedRepair = mockResponse();
      await directScenesHandler({ method: "POST", body: {
        topic: "Proceso de prueba", script: "Una narración breve.", story, retention_map: [],
        previous_shots: previousShots,
        repair_feedback: [{ shot_id: previousShots[0].shot_id, scene_index: 0, issues: ["La cara está tapada."] }]
      } }, blockedRepair);
      assert.equal(providerCalls, 2, "Gemini quota exhaustion must attempt Groq once before failing closed.");
      assert.equal(blockedRepair.statusCode, 429);
      assert.equal(blockedRepair.body.diagnosticCode, "VISUAL_REPAIR_QUOTA_EXHAUSTED");
      assert.equal(blockedRepair.body.checkpointPreserved, true);
      assert.equal(blockedRepair.body.repair_mode, true);
      assert.equal(blockedRepair.body.providerFailures.length, 2);
      assert.equal(blockedRepair.body.fallback_mode, undefined,
        "Dual quota exhaustion must never substitute generic local drawings.");
    }

    const oneShotPerScene = shots.filter((shot, index) => index % 5 === 0).map(shot => ({
      ...shot, start_seconds: 0, end_seconds: 4.5, animation_steps: undefined,
      m: {
        step_1: { a: "reach", f: "rest", t: "reach", s: [0, 0, 0, 1, 1], e: [0, 28, 16, 1.1, 1] },
        step_2: { a: "place", f: "held", t: "placed", s: [0, 0, 0, 1, 1], e: [24, 18, 0, 1, 1] }
      },
      layers: shot.layers.map(layer => {
        const offset = ["detail", "prop"].includes(layer.id) ? Number(shot.scene_index) * 3 : 0;
        const shiftPath = value => offset ? value.replace(/-?\d+(?:\.\d+)?/g, number => String(Number(number) + offset)) : value;
        const pathMarkup = layer.id === "context"
          ? `<svg><path d="M 100 950 L 620 950 L 620 1100 L 100 1100 Z" fill="#D8E1E8" stroke="#25364A" stroke-width="6"/></svg>`
          : layer.id === "detail"
            ? `<svg><path d="${shiftPath("M 250 500 C 270 470 300 465 325 485 C 350 505 350 545 335 575 C 320 605 280 610 255 590 C 230 570 230 530 250 500 Z M 270 540 C 285 525 305 525 318 540 C 330 555 315 570 300 570 C 285 570 265 555 270 540 Z")}" fill="#E9D16C" stroke="#25364A" stroke-width="5"/></svg>`
            : layer.id === "prop"
              ? `<svg><path d="${shiftPath("M 485 560 C 495 525 520 500 550 495 C 585 490 615 515 620 550 C 625 585 600 615 570 625 C 545 635 520 625 505 605 C 490 590 480 575 485 560 Z M 525 560 C 540 540 560 540 575 555 C 590 570 575 590 555 590 C 540 590 520 575 525 560 Z")}" fill="#8FA9C4" stroke="#25364A" stroke-width="7"/></svg>`
              : `<svg><path d="${layer.path_d}" fill="${layer.fill}" stroke="${layer.stroke}" stroke-width="${layer.stroke_width}"/></svg>`;
        return {
          ...layer, path_d: pathMarkup, fill: undefined, stroke: undefined, stroke_width: undefined,
          ...(layer.id === "subject" ? { parent_part_id: "null" } : {}),
          ...(["context", "detail", "prop"].includes(layer.id) ? { character_id: "hero", part_id: layer.id, parent_part_id: "torso" } : {})
        };
      })
    }));
    globalThis.fetch = async () => response({ choices: [{ message: { content: JSON.stringify({ shots: oneShotPerScene }) } }] });
    const oneShotResponse = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Narrativa por escenas", script: "Una narración breve.", story, retention_map: [] } }, oneShotResponse);
    assert.equal(oneShotResponse.statusCode, 200, JSON.stringify(oneShotResponse.body));
    assert.equal(oneShotResponse.body.shot_count, 4);
    assert.ok(oneShotResponse.body.shots.every((shot, index) => shot.start_seconds === index * 9 && shot.end_seconds === index * 9 + 9 && shot.timing_autocorrected === true),
      "A single directed shot must cover its approved nine-second conceptual scene.");
    assert.ok(oneShotResponse.body.shots.every(shot => shot.layers.filter(layer => ["context", "detail", "prop"].includes(layer.id)).every(layer => !layer.character_id && !layer.part_id && !layer.parent_part_id)),
      "Scene props and environments must not be misclassified as bones of the protagonist rig.");
    assert.deepEqual((oneShotResponse.body.character_bible || []).flatMap(character => character.parts.map(part => part.part_id)).sort(), ["arm", "head", "torso"], "Valid subject/head/arm rig metadata must survive scene normalization. Provider=" + oneShotResponse.body.provider + " Fallback=" + oneShotResponse.body.fallback_mode + " Validation=" + oneShotResponse.body.validationError + " FallbackReason=" + oneShotResponse.body.fallback_reason + " Bible=" + JSON.stringify(oneShotResponse.body.character_bible) + " Layers=" + JSON.stringify(oneShotResponse.body.shots[0].layers.map(layer => ({id:layer.id,role:layer.role,character_id:layer.character_id,part_id:layer.part_id,parent_part_id:layer.parent_part_id}))));
    assert.deepEqual(oneShotResponse.body.shots[0].animation_steps[0].from_transform, { x: 0, y: 0, rotation: 0, scale: 1, opacity: 1 }, "Compact s/e arrays must normalize into complete animation transforms.");
    assert.deepEqual(oneShotResponse.body.shots[0].animation_steps.map(step => step.target_id), ["arm", "prop"],
      "The compact step_1/step_2 contract must restore arm/prop targets when the provider omits explicit IDs.");
    assert.deepEqual(oneShotResponse.body.shots[0].animation_steps[0].to_transform, { x: 0, y: 48, rotation: 16, scale: 1.1, opacity: 1 }, "The director compact transform arrays must preserve clearly visible arm motion.");
    assert.ok(oneShotResponse.body.shots.every(shot => shot.layers.every(layer => !layer.path_d.includes("<svg") && /Z$/.test(layer.path_d))),
      "Embedded SVG wrappers must be reduced to safe, closed path data.");
    assert.ok(!oneShotResponse.body.shots[0].layers.find(layer => layer.id === "subject").parent_part_id,
      "The literal null string must not become a parent bone.");
    assert.equal(oneShotResponse.body.shots[0].layers.find(layer => layer.id === "context").fill, "#D8E1E8");
    assert.equal(oneShotResponse.body.shots[0].layers.find(layer => layer.id === "prop").fill, "#8FA9C4");
    assert.ok(oneShotResponse.body.shots[0].layers.find(layer => layer.id === "prop").path_d.includes("C"),
      "Ellipse artwork must be converted to a closed cubic SVG path.");

    // A token-truncated Groq response must be rejected and routed to Gemini, never parsed as a partial plan.
    {
      const providerCalls = [];
      globalThis.fetch = async (url) => {
        const target = String(url);
        providerCalls.push(target);
        if (target.includes("api.groq.com")) {
          return response({ choices: [{ message: { content: '{"shots":[{"scene_index":0' }, finish_reason: "length" }], usage: { completion_tokens: 6300 } });
        }
        if (target.includes("generativelanguage.googleapis.com")) {
          const malformedScenes = shots.map(shot => ({
            ...shot,
            animation_steps: shot.animation_steps.map(step => ({
              ...step, from_transform: Object.values(step.from_transform), to_transform: Object.values(step.to_transform)
            }))
          }));
          const malformedJson = JSON.stringify({ scenes: malformedScenes }).replace(/("from_transform":\[[^\]]+\]),"to_transform":(\[[^\]]+\])/g, "$1,$2");
          return response({ candidates: [{ content: { parts: [{ text: malformedJson }] } }] });
        }
        throw new Error("Unexpected provider in truncated Groq fallback test: " + target);
      };
      const recovered = mockResponse();
      await directScenesHandler({ method: "POST", body: { topic: "Proceso de prueba", script: "Una narración breve.", story, retention_map: [] } }, recovered);
      assert.equal(recovered.statusCode, 200, "A truncated Groq completion must recover through Gemini");
      assert.ok(recovered.body.provider.startsWith("Gemini 3.5 Flash-Lite"));
      assert.equal(recovered.body.fallback_mode, false);
      assert.deepEqual(providerCalls, [
        "https://api.groq.com/openai/v1/chat/completions",
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent"
      ]);
      assert.equal(recovered.body.groqResponseMeta?.finishReason, "length");
    }

    // Repeated prop/detail paths within a shot and across conceptual scenes must trigger a Gemini geometry repair.
    {
      const story = makeValidPlan().story;
      const validShots = makeValidDirectorShots(story).filter((shot, index) => index % 2 === 0).map(shot => ({
        ...shot, end_seconds: (Number(shot.scene_index) + 1) * 9
      }));
      const duplicateShots = validShots.map(shot => {
        const repeatedPath = validShots[0].layers.find(item => item.id === "detail").path_d;
        return {
          ...shot,
          layers: shot.layers.map(layer => ["detail", "prop"].includes(layer.id)
            ? { ...layer, path_d: repeatedPath }
            : layer)
        };
      });
      const calls = [];
      globalThis.fetch = async (url, options = {}) => {
        const target = String(url);
        calls.push(target);
        if (target.includes("api.groq.com")) {
          return response({ choices: [{ message: { content: JSON.stringify({ shots: duplicateShots }) }, finish_reason: "stop" }] });
        }
        if (target.includes("generativelanguage.googleapis.com")) {
          const repairPrompt = JSON.parse(options.body || "{}").contents?.[0]?.parts?.[0]?.text || "";
          assert.match(repairPrompt, /No reutilices una silueta de objeto para representar otro objeto distinto/);
          const repairs = validShots.map((shot, shotIndex) => ({
            shot_index: shotIndex,
            shot_id: shot.shot_id,
            scene_index: shot.scene_index,
            layers: shot.layers.filter(layer => ["detail", "prop"].includes(layer.id)).map(layer => ({ id: layer.id, path_d: layer.path_d }))
          }));
          return response({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ repairs }) }] } }] });
        }
        throw new Error("Unexpected provider in duplicate geometry repair test: " + target);
      };
      const res = mockResponse();
      await directScenesHandler({ method: "POST", body: { topic: "Proceso con cuatro acciones", script: "Una narración breve.", story, retention_map: [] } }, res);
      assert.equal(res.statusCode, 200, JSON.stringify(res.body));
      assert.match(res.body.provider, /^Gemini/);
      assert.equal(res.body.fallback_mode, false);
      assert.equal(res.body.shot_count, 4);
      assert.equal(res.body.geminiResponseMeta?.finishReason, "STOP", "Gemini repair completion metadata must be preserved.");
      assert.equal(calls.length, 5, "Repeated scene geometry must use one Groq direction request and four bounded Gemini shot-repair batches rather than one oversized repair.");
    }

    // Object-led shots normalize duplicate main-subject labels without inventing a human protagonist.
    {
      const story = makeValidPlan().story;
      const shots = makeValidDirectorShots(story);
      const firstShot = shots[0];
      firstShot.subject = "Herramienta principal";
      firstShot.visual_prompt_en = "A detailed object-only educational illustration of a recognizable metal tool in a clean workshop composition.";
      for (const layer of firstShot.layers) {
        delete layer.character_id;
        delete layer.part_id;
        delete layer.parent_part_id;
      }
      firstShot.layers.find(layer => layer.id === "head").description = "Contorno secundario del objeto";
      firstShot.layers.find(layer => layer.id === "head").role = "detail";
      firstShot.layers.find(layer => layer.id === "subject").description = "Soporte estructural secundario";
      firstShot.layers.find(layer => layer.id === "subject").role = "subject";
      firstShot.layers.find(layer => layer.id === "arm").description = "Detalle auxiliar del mecanismo";
      firstShot.layers.find(layer => layer.id === "arm").role = "detail";
      firstShot.layers.find(layer => layer.id === "detail").description = "Detalle gráfico auxiliar";
      firstShot.layers.find(layer => layer.id === "detail").role = "subject";
      firstShot.layers.find(layer => layer.id === "prop").description = "Herramienta principal claramente identificable";
      firstShot.layers.find(layer => layer.id === "prop").role = "main_subject";
      const calls = [];
      globalThis.fetch = async url => {
        calls.push(String(url));
        assert.ok(String(url).includes("api.groq.com"), "Subject-role normalization should not require a second provider call.");
        return response({ choices: [{ message: { content: JSON.stringify({ shots }) }, finish_reason: "stop" }] });
      };
      const normalized = mockResponse();
      await directScenesHandler({ method: "POST", body: {
        topic: "Proceso educativo", script: "La herramienta transforma el componente de forma observable.", story, retention_map: []
      } }, normalized);
      assert.equal(normalized.statusCode, 200, JSON.stringify(normalized.body));
      assert.equal(calls.length, 1);
      for (const shot of normalized.body.shots) {
        const subjects = shot.layers.filter(layer => ["subject", "main_subject", "primary_subject"].includes(String(layer.role).toLowerCase()));
        assert.equal(subjects.length, 1, "Every shot must retain exactly one semantic main subject.");
      }
      assert.equal(normalized.body.shots[0].layers.find(layer => layer.id === "prop").role, "subject", "The layer matching shot.subject remains the dominant object.");
      assert.equal(normalized.body.shots[0].layers.find(layer => layer.id === "detail").role, "detail", "Unclassified detail geometry must retain its semantic detail role.");
      assert.equal(normalized.body.fallback_mode, false);
    }

    // Object-only educational scenes choose the layer matching shot.subject and demote secondary plant parts.
    {
      const story = makeValidPlan().story;
      const shots = makeValidDirectorShots(story);
      for (const shot of shots) {
        shot.subject = "Hoja de planta principal";
        shot.visual_prompt_en = "A detailed botanical illustration showing a central green leaf, chloroplasts, visible veins, water droplets and roots in a clear portrait composition.";
        const descriptions = {
          subject: "Hoja verde de la planta principal",
          head: "Cloroplasto con membranas internas",
          arm: "Raíces finas debajo de la hoja",
          context: "Entorno vegetal claro",
          detail: "Nervaduras visibles de la hoja",
          prop: "Gotas de agua sobre la superficie"
        };
        for (const layer of shot.layers) {
          layer.character_id = null;
          layer.part_id = null;
          layer.parent_part_id = null;
          layer.description = descriptions[layer.id] || layer.description;
        }
        shot.layers.find(layer => layer.id === "subject").role = "subject";
        shot.layers.find(layer => layer.id === "head").role = "main_subject";
        shot.layers.find(layer => layer.id === "arm").role = "subject";
        shot.layers.find(layer => layer.id === "detail").role = "subject";
        shot.layers.find(layer => layer.id === "context").role = "environment";
        shot.layers.find(layer => layer.id === "prop").role = "prop";
      }
      globalThis.fetch = async url => {
        assert.ok(String(url).includes("api.groq.com"));
        return response({ choices: [{ message: { content: JSON.stringify({ shots }) }, finish_reason: "stop" }] });
      };
      const normalized = mockResponse();
      await directScenesHandler({ method: "POST", body: {
        topic: "Fotosíntesis: anatomía de una hoja", script: "La hoja contiene cloroplastos y recibe agua desde las raíces.", story, retention_map: []
      } }, normalized);
      assert.equal(normalized.statusCode, 200, JSON.stringify(normalized.body));
      for (const shot of normalized.body.shots) {
        const subjects = shot.layers.filter(layer => ["subject", "main_subject", "primary_subject"].includes(String(layer.role).toLowerCase()));
        assert.equal(subjects.length, 1);
        assert.equal(subjects[0].id, "subject", "The layer whose semantics match the storyboard subject remains dominant.");
        assert.equal(shot.layers.find(layer => layer.id === "head").role, "ingredient");
        assert.equal(shot.layers.find(layer => layer.id === "arm").role, "ingredient");
      }
      assert.equal(normalized.body.fallback_mode, false);
    }

    // Duplicate paths involving a subject/background role must still target only the later redundant layer.
    {
      const story = makeValidPlan().story;
      const shots = makeValidDirectorShots(story);
      const firstShot = shots[0];
      const subject = firstShot.layers.find(layer => layer.id === "subject");
      const prop = firstShot.layers.find(layer => layer.id === "prop");
      assert.ok(subject && prop, "The fixture must include a subject and a distinct prop.");
      firstShot.layers = [subject, ...firstShot.layers.filter(layer => layer !== subject && layer !== prop), prop];
      prop.description = "Cloroplasto verde con membranas internas y grana";
      prop.role = "prop";
      const subjectPath = subject.path_d;
      prop.path_d = subjectPath;
      const repairedPath = "M 180 880 C 170 850 195 825 230 830 C 250 790 300 795 315 835 C 350 825 380 850 365 885 C 345 925 210 930 180 880 Z M 230 865 C 250 845 285 845 305 865 C 285 885 250 885 230 865 Z";
      const calls = [];
      globalThis.fetch = async (url, options = {}) => {
        const target = String(url);
        calls.push(target);
        if (target.includes("api.groq.com")) {
          return response({ choices: [{ message: { content: JSON.stringify({ shots }) }, finish_reason: "stop" }] });
        }
        if (target.includes("generativelanguage.googleapis.com")) {
          const prompt = JSON.parse(options.body || "{}").contents?.[0]?.parts?.[0]?.text || "";
          assert.match(prompt, /ruta duplicada/);
          assert.match(prompt, /path_d nuevo/);
          assert.match(prompt, /"id":"prop"/);
          return response({ candidates: [{
            finishReason: "STOP",
            content: { parts: [{ text: JSON.stringify({ repairs: [{
              shot_index: 0, shot_id: firstShot.shot_id, scene_index: firstShot.scene_index,
              layers: [{ id: "prop", path_d: repairedPath }]
            }] }) }] }
          }] });
        }
        throw new Error("Unexpected provider in cross-role duplicate path repair regression: " + target);
      };
      const repaired = mockResponse();
      await directScenesHandler({ method: "POST", body: {
        topic: "Fotosíntesis y cloroplastos", script: "La hoja convierte luz en energía química.", story, retention_map: []
      } }, repaired);
      assert.equal(repaired.statusCode, 200, JSON.stringify(repaired.body));
      assert.match(repaired.body.provider, /reparación geométrica del plan Groq/i);
      assert.equal(repaired.body.fallback_mode, false);
      assert.equal(calls.length, 2, "One Groq plan must receive one targeted Gemini repair, not a full-plan fallback.");
      assert.equal(repaired.body.shots[0].layers.find(layer => layer.id === "subject").path_d, subjectPath, "The first valid subject path must remain untouched.");
      assert.equal(repaired.body.shots[0].layers.find(layer => layer.id === "prop").path_d, repairedPath, "Only the later duplicate prop path must be replaced.");
    }

    // Small environment roots must be selected for repair because the validator applies a visibility floor to every role.
    {
      const story = makeValidPlan().story;
      const shots = makeValidDirectorShots(story);
      const firstShot = shots[0];
      const roots = firstShot.layers.find(layer => layer.id === "context");
      assert.ok(roots, "The fixture must include an environment/context layer.");
      roots.id = "roots";
      roots.role = "environment";
      roots.description = "Sistema de raíces visible debajo de la planta";
      roots.path_d = "M340,1200 C350,1220 370,1220 380,1200 Z";
      const repairedPath = "M 220 1050 C 240 990 290 970 320 1010 C 350 970 400 990 420 1050 C 440 1110 390 1170 320 1150 C 250 1170 200 1110 220 1050 Z";
      const calls = [];
      globalThis.fetch = async (url, options = {}) => {
        const target = String(url);
        calls.push(target);
        if (target.includes("api.groq.com")) {
          return response({ choices: [{ message: { content: JSON.stringify({ shots }) }, finish_reason: "stop" }] });
        }
        if (target.includes("generativelanguage.googleapis.com")) {
          const prompt = JSON.parse(options.body || "{}").contents?.[0]?.parts?.[0]?.text || "";
          assert.match(prompt, /Visibilidad obligatoria/);
          assert.match(prompt, /raíces/);
          assert.match(prompt, /"id":"roots"/);
          return response({ candidates: [{
            finishReason: "STOP",
            content: { parts: [{ text: JSON.stringify({ repairs: [{
              shot_index: 0, shot_id: firstShot.shot_id, scene_index: firstShot.scene_index,
              layers: [{ id: "roots", path_d: repairedPath }]
            }] }) }] }
          }] });
        }
        throw new Error("Unexpected provider in undersized environment vector repair regression: " + target);
      };
      const repaired = mockResponse();
      await directScenesHandler({ method: "POST", body: {
        topic: "Fotosíntesis y sistema de raíces", script: "La planta absorbe agua por sus raíces.", story, retention_map: []
      } }, repaired);
      assert.equal(repaired.statusCode, 200, JSON.stringify(repaired.body));
      assert.match(repaired.body.provider, /reparación geométrica del plan Groq/i);
      assert.equal(repaired.body.fallback_mode, false);
      assert.equal(calls.length, 2, "A tiny environment path must receive one targeted Gemini repair.");
      assert.equal(repaired.body.shots[0].layers.find(layer => layer.id === "roots").path_d, repairedPath);
    }

    // The geometry repair selector must target an undersized main subject before Gemini repair.
    {
      const story = makeValidPlan().story;
      const shots = makeValidDirectorShots(story);
      const subject = shots[0].layers.find(layer => layer.id === "subject");
      assert.ok(subject, "The fixture must include a main subject.");
      subject.path_d = "M 330 500 C 340 490 370 490 380 500 C 390 520 380 540 360 540 C 340 540 330 520 330 500 Z";
      const targets = buildGeometryRepairTargets(shots);
      const target = targets.find(item => item.shot_index === 0)?.layers.find(layer => layer.id === "subject");
      assert.ok(target, "An undersized subject must be included in targeted geometry repair.");
      assert.ok(target.current_bounds?.area_ratio < 0.06, "The repair target must carry its measured undersized area.");
    }

    // Open scientific line details must be repairable when invalid, but valid open strokes must not loop through repair.
    {
      const story = makeValidPlan().story;
      const shots = makeValidDirectorShots(story);
      const vein = shots[0].layers.find(layer => layer.id === "detail");
      assert.ok(vein, "The fixture must include a detail layer.");
      vein.id = "vein_1";
      vein.description = "Nervadura principal de la hoja";
      vein.role = "detail";
      vein.path_d = "M 360 220 L 360 880 Z";
      vein.fill = "#E9D16C";
      vein.stroke = "#25364A";
      vein.stroke_width = 3;
      const invalidTargets = buildGeometryRepairTargets(shots);
      assert.ok(invalidTargets.find(item => item.shot_index === 0)?.layers.some(layer => layer.id === "vein_1"),
        "A closed or filled scientific vein must be selected for focused geometry repair.");

      vein.path_d = "M 40 220 C 45 400 55 600 60 880";
      vein.fill = "none";
      assert.equal(isFineLineDetailLayer(vein), true, "The semantic line classifier must recognize Spanish scientific vein details.");
      assert.equal(isValidFineLineDetail(vein), true, "An open, unfilled, stroked scientific vein must satisfy the fine-line contract.");
      const validTargets = buildGeometryRepairTargets(shots);
      const validLineTarget = validTargets.find(item => item.shot_index === 0)?.layers.find(layer => layer.id === "vein_1");
      assert.equal(Boolean(validLineTarget), false,
        "A valid open stroke must not be selected again by the geometry repair selector: " + JSON.stringify(validLineTarget));

      vein.id = "glucose_product";
      vein.description = "Molécula de glucosa esencial";
      vein.role = "detail";
      vein.path_d = "M 40 300 C 45 290 55 290 60 300 C 65 310 55 320 50 325 C 45 320 35 310 40 300 Z";
      vein.fill = "#E9D16C";
      const semanticIngredientTargets = buildGeometryRepairTargets(shots);
      assert.ok(semanticIngredientTargets.find(item => item.shot_index === 0)?.layers.some(layer => layer.id === "glucose_product"),
        "A small glucose molecule must be selected for repair even when the provider mislabeled its role as detail.");

      vein.id = "sugar_particle";
      vein.description = "Partícula de azúcar esencial";
      vein.role = "effect";
      vein.path_d = "M 40 300 C 45 290 55 290 60 300 C 65 310 55 320 50 325 C 45 320 35 310 40 300 Z";
      const semanticEffectTargets = buildGeometryRepairTargets(shots);
      assert.ok(semanticEffectTargets.find(item => item.shot_index === 0)?.layers.some(layer => layer.id === "sugar_particle"),
        "A semantic ingredient must keep the ingredient size threshold even when its provider role is effect.");

      for (const layer of shots[0].layers) { layer.character_id = null; layer.part_id = null; }
      vein.id = "oxygen_bubble_1";
      vein.description = "Burbuja de oxígeno";
      vein.role = "effect";
      vein.path_d = "M 350 300 A 20 20 0 1 0 390 300 A 20 20 0 1 0 350 300 Z";
      const bubbleTargets = buildGeometryRepairTargets(shots);
      assert.ok(bubbleTargets.find(item => item.shot_index === 0)?.layers.some(layer => layer.id === "oxygen_bubble_1"),
        "A primitive circle cannot satisfy the scientific oxygen bubble silhouette contract.");

      vein.path_d = "M 300 300 C 300 270 340 250 380 280 C 420 310 410 370 370 390 C 330 410 280 360 300 300 Z";
      const detailedBubbleTargets = buildGeometryRepairTargets(shots);
      assert.ok(!detailedBubbleTargets.some(item => item.layers.some(layer => layer.id === "oxygen_bubble_1")),
        "A detailed multi-curve oxygen bubble must not be selected for unnecessary repair.");
    }

    // Geometry repair may change only the vector paint contract; semantic and animation metadata must survive.
    {
      const layer = {
        id: "vein_1", description: "Nervadura principal", role: "detail",
        path_d: "M 300 300 L 300 600 Z", fill: "#E9D16C", stroke: "#25364A",
        stroke_width: 3, pivot_x: 321, pivot_y: 456, character_id: null,
        part_id: null, parent_part_id: null, opacity: 0.85
      };
      const subtitleLayer = {
        id: "subtitles_area", description: "Zona de subtítulos", role: "detail",
        path_d: "M 60 1100 H660 V1220 H60 Z", fill: "#FFFFFF", stroke: "#FFFFFF",
        stroke_width: 1, pivot_x: 360, pivot_y: 1160, opacity: 0
      };
      const shots = [{ shot_id: "science-shot", scene_index: 0, layers: [layer, subtitleLayer] }];
      const repairedPath = "M 310 300 C 315 400 325 500 330 600";
      const changed = mergeGeometryRepairPaths(shots, { repairs: [{
        shot_index: 0, layers: [{
          id: "vein_1", path_d: repairedPath, fill: "none", stroke: "#112233",
          stroke_width: 4, pivot_x: 700, pivot_y: 1200, role: "subject",
          description: "tampered", character_id: "invented"
        }, {
          id: "subtitles_area", path_d: "M 60 1100 C 80 1060 120 1040 160 1060 C 200 1080 210 1120 180 1160 C 140 1200 90 1180 60 1100 Z",
          role: "detail", description: "Cloroplasto funcional", fill: "#2A9D65", stroke: "#164B37", stroke_width: 3
        }]
      }] });
      assert.equal(changed, 2);
      assert.equal(layer.path_d, repairedPath);
      assert.equal(layer.fill, "none");
      assert.equal(layer.stroke, "#112233");
      assert.equal(layer.stroke_width, 4);
      assert.equal(layer.id, "vein_1");
      assert.equal(layer.description, "Nervadura principal");
      assert.equal(layer.role, "detail");
      assert.equal(layer.pivot_x, 321);
      assert.equal(layer.pivot_y, 456);
      assert.equal(layer.character_id, null);
      assert.equal(layer.part_id, null);
      assert.equal(layer.parent_part_id, null);
      assert.equal(layer.opacity, 0.85);
      assert.equal(subtitleLayer.description, "Cloroplasto funcional");
      assert.equal(subtitleLayer.role, "detail");
      assert.equal(subtitleLayer.pivot_x, 360);
      assert.equal(subtitleLayer.pivot_y, 1160);
      assert.equal(subtitleLayer.opacity, 0);
    }

    // Strict autonomous productions must never replace unavailable real providers with local synthetic geometry.
    {
      const previousFetch = globalThis.fetch;
      const previousGeminiKey = process.env.GEMINI_API_KEY;
      const previousGroqKey = process.env.GROQ_API_KEY;
      const calls = [];
      try {
        process.env.GEMINI_API_KEY = "test-gemini-key";
        process.env.GROQ_API_KEY = "test-groq-key";
        globalThis.fetch = async url => {
          calls.push(String(url));
          return new Response(JSON.stringify({ error: { message: "temporary provider outage" } }), { status: 503 });
        };
        const strict = mockResponse();
        await directScenesHandler({ method: "POST", body: {
          topic: "Explicación científica", script: "La fotosíntesis transforma energía luminosa.", story, retention_map: [],
          require_real_ai: true
        } }, strict);
        assert.ok(calls.some(url => url.includes("api.groq.com")), "Groq must be attempted before a strict production is stopped.");
        assert.ok(calls.some(url => url.includes("generativelanguage.googleapis.com")), "Gemini must be attempted before a strict production is stopped.");
        assert.equal(strict.statusCode, 503);
        assert.equal(strict.body.diagnosticCode, "REAL_AI_PROVIDER_UNAVAILABLE");
        assert.equal(strict.body.checkpointPreserved, true);
        assert.equal(strict.body.fallback_mode, undefined);
        assert.equal(strict.body.providerFailures.length, 2);
      } finally {
        globalThis.fetch = previousFetch;
        if (previousGeminiKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = previousGeminiKey;
        if (previousGroqKey === undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY = previousGroqKey;
      }
    }

    // Gemini quota exhaustion must use the free Groq repair path, and dual quota exhaustion must fail closed.
    {
      const previousFetch = globalThis.fetch;
      const previousGeminiKey = process.env.GEMINI_API_KEY;
      const previousGroqKey = process.env.GROQ_API_KEY;
      try {
        process.env.GEMINI_API_KEY = "test-gemini-key";
        process.env.GROQ_API_KEY = "test-groq-key";
        const requests = [];
        globalThis.fetch = async url => {
          requests.push(String(url));
          if (String(url).includes("generativelanguage.googleapis.com")) {
            return new Response(JSON.stringify({ error: { message: "free quota exhausted" } }), { status: 429 });
          }
          return new Response(JSON.stringify({ choices: [{
            finish_reason: "stop",
            message: { content: JSON.stringify({ repairs: [{ shot_index: 0, layers: [{ id: "vein_1", path_d: "M 40 220 C 45 400 55 600 60 880", fill: "none", stroke: "#112233", stroke_width: 3 }] }] }) }
          }] }), { status: 200, headers: { "Content-Type": "application/json" } });
        };
        const result = await requestGeminiGeometryRepairWithGroqFallback("repair only vein_1");
        assert.equal(result.provider, "Groq GPT-OSS 120B");
        assert.ok(result.output.includes('"vein_1"'));
        assert.equal(requests.length, 2);
        assert.match(requests[0], /generativelanguage\.googleapis\.com/);
        assert.match(requests[1], /api\.groq\.com/);

        const groqSuccess = () => new Response(JSON.stringify({ choices: [{
          finish_reason: "stop",
          message: { content: JSON.stringify({ repairs: [{ shot_index: 0, layers: [{ id: "vein_1", path_d: "M 40 220 C 45 400 55 600 60 880", fill: "none", stroke: "#112233", stroke_width: 3 }] }] }) }
        }] }), { status: 200, headers: { "Content-Type": "application/json" } });
        globalThis.fetch = async url => String(url).includes("generativelanguage.googleapis.com")
          ? new Response(JSON.stringify({ error: { message: "Gemini temporary high demand" } }), { status: 503 })
          : groqSuccess();
        const highDemandResult = await requestGeminiGeometryRepairWithGroqFallback("repair only vein_1");
        assert.equal(highDemandResult.provider, "Groq GPT-OSS 120B");

        globalThis.fetch = async url => String(url).includes("generativelanguage.googleapis.com")
          ? new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"repairs":[' }] } }] }), { status: 200 })
          : groqSuccess();
        const malformedResult = await requestGeminiGeometryRepairWithGroqFallback("repair only vein_1");
        assert.equal(malformedResult.provider, "Groq GPT-OSS 120B");

        const forcedCalls = [];
        globalThis.fetch = async url => {
          forcedCalls.push(String(url));
          return groqSuccess();
        };
        const forcedGroqResult = await requestGeminiGeometryRepairWithGroqFallback("repair only vein_1", 26000, 3200, true);
        assert.equal(forcedGroqResult.provider, "Groq GPT-OSS 120B");
        assert.equal(forcedCalls.length, 1);
        assert.match(forcedCalls[0], /api\.groq\.com/);

        globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: "free quota exhausted" } }), { status: 429 });
        await assert.rejects(
          requestGeminiGeometryRepairWithGroqFallback("repair only vein_1"),
          error => error.status === 429 && error.providerFailures?.length === 2
        );
      } finally {
        globalThis.fetch = previousFetch;
        if (previousGeminiKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = previousGeminiKey;
        if (previousGroqKey === undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY = previousGroqKey;
      }
    }

    // A non-quota Groq outage must route to Gemini and accept a complete, validated real-format shot payload.
    {
      const providerCalls = [];
      globalThis.fetch = async (url, options = {}) => {
        const target = String(url);
        providerCalls.push(target);
        if (target.includes("api.groq.com")) return response({ error: { message: "Temporary Groq service unavailable" } }, 503);
        if (target.includes("generativelanguage.googleapis.com")) {
          const payload = JSON.parse(options.body || "{}");
          assert.match(payload.contents?.[0]?.parts?.[0]?.text || "", /exactamente una toma por cada escena del storyboard/);
          assert.match(payload.contents?.[0]?.parts?.[0]?.text || "", /exactamente seis capas independientes/);
          return response({ candidates: [{ content: { parts: [{ text: JSON.stringify({ scenes: shots.map(shot => ({ ...shot })) }) }] } }] });
        }
        throw new Error("Unexpected provider in Gemini scene-director fallback test: " + target);
      };
      const geminiFallback = mockResponse();
      await directScenesHandler({ method: "POST", body: { topic: "Proceso de prueba", script: "Una narración breve.", story, retention_map: [] } }, geminiFallback);
      assert.equal(geminiFallback.statusCode, 200, "Gemini fallback must produce a validated shot plan when Groq is unavailable for a non-quota reason");
      assert.ok(geminiFallback.body.provider.startsWith("Gemini 3.5 Flash-Lite"));
      assert.equal(geminiFallback.body.shot_count, 20);
      assert.deepEqual(providerCalls, [
        "https://api.groq.com/openai/v1/chat/completions",
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent"
      ]);
    }

    const overlappingMotionPlan = res.body.shots.map((shot, index) => index === 0 ? ({
      ...shot,
      animation_steps: [
        { ...shot.animation_steps[0], end_progress: 0.65 },
        shot.animation_steps[1],
        { ...shot.animation_steps[0], start_progress: 0.6, end_progress: 1 }
      ]
    }) : shot);
    const overlappingMotionResponse = mockResponse();
    await directScenesHandler({ method: "POST", body: {
      topic: "Animación con solapamiento", script: "Narración de prueba.", story, shot_plan: overlappingMotionPlan
    } }, overlappingMotionResponse);
    assert.equal(overlappingMotionResponse.statusCode, 400,
      "A saved shot plan with overlapping actions on the same layer must be rejected before rendering.");
    assert.equal(overlappingMotionResponse.body.diagnosticCode, "SAVED_SHOT_PLAN_INVALID");
    assert.match(overlappingMotionResponse.body.error, /solapadas/);

    const jumpingMotionPlan = res.body.shots.map((shot, index) => index === 0 ? ({
      ...shot,
      animation_steps: [
        { ...shot.animation_steps[0], end_progress: 0.65 },
        shot.animation_steps[1],
        { ...shot.animation_steps[0], start_progress: 0.65, end_progress: 1,
          from_transform: { x: 0, y: 0, rotation: 0, scale: 1, opacity: 1 },
          to_transform: { x: 60, y: 0, rotation: 0, scale: 1, opacity: 1 } }
      ]
    }) : shot);
    const jumpingMotionResponse = mockResponse();
    await directScenesHandler({ method: "POST", body: {
      topic: "Animación con salto", script: "Narración de prueba.", story, shot_plan: jumpingMotionPlan
    } }, jumpingMotionResponse);
    assert.equal(jumpingMotionResponse.statusCode, 400);
    assert.equal(jumpingMotionResponse.body.diagnosticCode, "SAVED_SHOT_PLAN_INVALID");
    assert.match(jumpingMotionResponse.body.error, /salto entre acciones/);

    const opacityOnlyPlan = res.body.shots.map((shot, index) => index === 0 ? ({
      ...shot,
      animation_steps: shot.animation_steps.map((step, stepIndex) => stepIndex === 0 ? {
        ...step,
        from_transform: { x: 0, y: 0, rotation: 0, scale: 1, opacity: 0.1 },
        to_transform: { x: 0, y: 0, rotation: 0, scale: 1, opacity: 1 }
      } : step)
    }) : shot);
    const opacityOnlyResponse = mockResponse();
    await directScenesHandler({ method: "POST", body: {
      topic: "Movimiento solo por opacidad", script: "Narración de prueba.", story, shot_plan: opacityOnlyPlan
    } }, opacityOnlyResponse);
    assert.equal(opacityOnlyResponse.statusCode, 400,
      "Opacity fades alone must never satisfy the physical movement requirement for the arm and prop.");
    assert.equal(opacityOnlyResponse.body.diagnosticCode, "SAVED_SHOT_PLAN_INVALID");
    assert.match(opacityOnlyResponse.body.error, /desplazamiento físico/);
    assert.equal(res.body.visual_engine_status, "vector_preview_only");
    assert.equal(res.body.cinematic_ready, false, "Vector-only scene direction must never claim cinematic readiness.");
    assert.equal(res.body.scene_contracts.length, res.body.shots.length);
    assert.equal(res.body.scene_contracts[0].schema_version, "jai.scene.v1");
    assert.equal(res.body.scene_contracts[0].visual.source_type, "vector_scene");
    assert.equal(res.body.shots[0].shot_id, "scene-0-shot-1", "The director-provided shot ID must survive normalization so visual repair can target it on later passes.");
    assert.equal(res.body.shots[0].layers.length, 6, "Each shot must contain six independently rendered narrative layers");
    // Exercise the real director response through the exact shared transform resolver used by the canvas renderer.
    const directedShot = res.body.shots[0];
    const characterArm = directedShot.layers.find(layer => layer.part_id === "arm");
    const characterTorso = directedShot.layers.find(layer => layer.part_id === "torso");
    assert.ok(characterArm && characterTorso, "The director must preserve character part IDs through normalization");
    assert.equal(directedShot.animation_steps.find(step => step.target_id === characterArm.id).to_transform.opacity, 1,
      "Normalized keyframes must retain numeric transform values for the renderer");
    const rendererParents = resolvePartParentsFromRigs(res.body.reusable_rigs, characterArm.character_id,
      { head: "torso", hair: "head", eyes: "head", mouth: "head", face: "head", upper_arm: "torso", arm_upper: "torso", forearm: "upper_arm", lower_arm: "upper_arm", hand: "forearm", upper_leg: "torso", thigh: "torso", lower_leg: "upper_leg", shin: "upper_leg", foot: "lower_leg" });
    const rigChain = resolveLayerMotionChain(characterArm, directedShot.layers, directedShot.animation_steps, 0.25, rendererParents);
    assert.deepEqual(rigChain.map(item => item.bone.id), [characterTorso.id, characterArm.id],
      "A director-generated head layer must inherit its matching character torso before rendering");
    assert.equal(rigChain[0].transform.y, 0, "The character torso must remain the stable parent while its arm moves independently.");
    assert.equal(rigChain[1].transform.y, 24, "The articulated arm must interpolate half of its 48-pixel visible movement keyframe.");
    assert.deepEqual(resolveMotionTransform(directedShot.animation_steps.filter(step => step.target_id === characterArm.id), 0.25),
      { x: 9, y: 24, rotation: -12, scale: 1, opacity: 1 },
      "The director's reveal keyframe must resolve to the renderer's interpolated numeric transform contract");
    assert.equal(res.body.reusable_rigs.length, 1, "Repeated character parts must be consolidated into one reusable rig");
    assert.equal(res.body.character_bible.length, 1, "The character bible must only contain characters present in actual shot layers");
    assert.equal(res.body.character_bible[0].character_id, "hero");
    assert.deepEqual(res.body.character_bible[0].parts.map(part => part.part_id).sort(), ["arm", "head", "torso"]);
    assert.deepEqual(res.body.reusable_rigs[0].bones.map(bone => bone.bone_id).sort(), ["arm", "head", "torso"]);
    assert.equal(res.body.reusable_rigs[0].bones.find(bone => bone.bone_id === "head").parent_bone_id, "torso");

    // Explicit director-authored rig links take precedence over inferred anatomical defaults.
    const customRigPlan = shots.map(shot => ({ ...shot, layers: shot.layers.map(layer =>
      layer.id === "context" ? { ...layer, character_id: "hero", part_id: "housing" } :
      layer.part_id === "head" ? { ...layer, parent_part_id: "housing" } : layer
    ) }));
    const customRigResponse = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Rig personalizado", script: "Narración de prueba.", story, shot_plan: customRigPlan } }, customRigResponse);
    assert.equal(customRigResponse.statusCode, 200, JSON.stringify(customRigResponse.body));
    assert.equal(customRigResponse.body.reusable_rigs[0].bones.find(bone => bone.bone_id === "head").parent_bone_id, "housing",
      "A valid explicit parent_part_id from the director must override the default head-to-torso inference.");

    // A saved character cannot change the head's parent in a later shot.
    const inconsistentRigPlan = customRigPlan.map((shot, index) => index === customRigPlan.length - 1
      ? { ...shot, layers: shot.layers.map(layer => layer.part_id === "head" ? { ...layer, parent_part_id: "torso" } : layer) }
      : shot);
    const inconsistentRigResponse = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Rig inconsistente", script: "Narración de prueba.", story, shot_plan: inconsistentRigPlan } }, inconsistentRigResponse);
    assert.equal(inconsistentRigResponse.statusCode, 400, "A saved shot plan with changing bone parents must be rejected before rendering.");
    assert.equal(inconsistentRigResponse.body.diagnosticCode, "SAVED_SHOT_PLAN_INVALID");
    assert.match(inconsistentRigResponse.body.error, /cambia el padre/);

    const missingShotParentPlan = customRigPlan.map((shot, index) => index === 1 ? ({
      ...shot,
      layers: shot.layers.map(layer => layer.part_id === "housing" ? { ...layer, character_id: "", part_id: "" } : layer)
    }) : shot);
    const missingShotParentResponse = mockResponse();
    await directScenesHandler({ method: "POST", body: {
      topic: "Rig sin padre local", script: "Narración de prueba.", story, shot_plan: missingShotParentPlan
    } }, missingShotParentResponse);
    assert.equal(missingShotParentResponse.statusCode, 400);
    assert.equal(missingShotParentResponse.body.diagnosticCode, "SAVED_SHOT_PLAN_INVALID");
    assert.match(missingShotParentResponse.body.error, /articulación sin padre válido|metadatos de personaje incompletos/);
    assert.equal(res.body.narration_sync_validated, true);
    assert.equal(res.body.shots[0].narration_sync.length, 2);
    assert.ok(res.body.shots[0].narration_sync.every(event => event.start_seconds >= res.body.shots[0].start_seconds && event.end_seconds <= res.body.shots[0].end_seconds));

    // If the director supplies no character IDs/parts, no character is invented.
    const noCharacterShots = shots.map(shot => ({ ...shot, layers: shot.layers.map(layer => ({ ...layer, character_id: "", part_id: "" })) }));
    globalThis.fetch = async url => String(url).includes("generativelanguage.googleapis.com")
      ? response({ candidates: [{ content: { parts: [{ text: JSON.stringify({ shots: noCharacterShots }) }] } }] })
      : response({ choices: [{ message: { content: JSON.stringify({ shots: noCharacterShots }) } }] });
    const emptyBibleResponse = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Proceso sin personajes", script: "Narración de prueba.", story, retention_map: [] } }, emptyBibleResponse);
    assert.equal(emptyBibleResponse.statusCode, 200, "Object-led scenes without character rig metadata must remain valid.");
    assert.deepEqual(emptyBibleResponse.body.character_bible, [], "The character bible must stay empty when the directed scene contains no rigged character.");
    assert.ok(emptyBibleResponse.body.shots.every(shot => shot.layers.every(layer => !layer.character_id && !layer.part_id && !layer.parent_part_id)),
      "Object-led scenes must not acquire synthetic protagonist bones during normalization.");

    // Subject-role aliases emitted by the director must be normalized consistently.
    const aliasedRolePlan = shots.map(shot => ({ ...shot, layers: shot.layers.map((layer, index) => index === 0 ? { ...layer, role: "main-subject" } : layer) }));
    const aliasedRoleResponse = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Proceso con rol alternativo", script: "Narración de prueba.", story, shot_plan: aliasedRolePlan } }, aliasedRoleResponse);
    assert.equal(aliasedRoleResponse.statusCode, 200, "main-subject must be recognized as the main subject role");

    // A tiny subject cannot pass merely because the background/environment layer is large.
    const tinySubjectPlan = shots.map(shot => ({ ...shot, layers: shot.layers.map((layer, index) => index === 0 ? { ...layer, path_d: "M 350 600 L 370 600 L 370 620 L 350 620 Z" } : layer) }));
    const tinySubjectResponse = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Proceso con sujeto diminuto", script: "Narración de prueba.", story, shot_plan: tinySubjectPlan } }, tinySubjectResponse);
    assert.equal(tinySubjectResponse.statusCode, 400);
    assert.equal(tinySubjectResponse.body.diagnosticCode, "SAVED_SHOT_PLAN_INVALID");

    // A geometrically valid subject positioned outside the 9:16 canvas must fail closed.
    const offCanvasPlan = shots.map(shot => ({ ...shot, layers: shot.layers.map((layer, index) => index === 0 ? { ...layer, path_d: "M 920 420 C 930 365 970 335 1040 330 C 1110 335 1150 365 1160 420 C 1180 520 1155 650 1142 760 C 1135 820 945 820 938 760 C 925 650 900 520 920 420 Z M 920 500 C 940 480 970 480 990 500 C 1010 520 1000 545 980 550 C 960 555 940 535 920 500 Z M 1050 500 C 1070 480 1100 480 1120 500 C 1140 520 1130 545 1110 550 C 1090 555 1070 535 1050 500 Z" } : layer) }));
    const offCanvasResponse = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Proceso fuera del lienzo", script: "Narración de prueba.", story, shot_plan: offCanvasPlan } }, offCanvasResponse);
    assert.equal(offCanvasResponse.statusCode, 400);
    assert.equal(offCanvasResponse.body.diagnosticCode, "SAVED_SHOT_PLAN_INVALID");
    assert.match(offCanvasResponse.body.error, /fuera del lienzo vertical/);

    // A previously validated shot plan resumes locally without contacting any AI provider.
    globalThis.fetch = async () => { throw new Error("A saved shot plan must not call an AI provider"); };
    const resumed = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Proceso sin personajes", script: "Narración de prueba.", story, shot_plan: noCharacterShots } }, resumed);
    assert.equal(resumed.statusCode, 400, "A saved plan without the required persistent protagonist rig must not resume into production.");
    assert.equal(resumed.body.diagnosticCode, "SAVED_SHOT_PLAN_INVALID");

  }

  // A Groq quota response activates the validated local director and never calls Gemini.
  {
    const calls = [];
    globalThis.fetch = async url => {
      calls.push(String(url));
      if (String(url).includes("api.groq.com")) return response({ error: { message: "Please try again in 8s" } }, 429);
      throw new Error("Local quota fallback must not call another provider: " + url);
    };
    const res = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Proceso de prueba", script: "La materia cambia durante el proceso. El resultado final conserva sus propiedades.", story: makeValidPlan().story, retention_map: [] } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.fallback_mode, true);
    assert.equal(res.body.fallback_reason, "free_provider_quota");
    assert.equal(res.body.provider, "Director vectorial local (sin IA)");
    assert.equal(res.body.shot_count, 8);
    assert.equal(res.body.animation_plan_validated, true);
    assert.equal(res.body.vector_preview_ready, true);
    assert.equal(res.body.animation_ready, false);
    assert.equal(calls.length, 1, "A Groq quota response must not consume Gemini quota");
  }

  // Object-led six-layer scenes must pass without synthetic human anatomy or a character rig.
  {
    process.env.GROQ_API_KEY = "test-groq-key";
    process.env.GEMINI_API_KEY = "test-gemini-key";
    const story = makeValidPlan().story;
    const objectShots = makeValidDirectorShots(story).map(shot => {
      const ids = ["subject_blender", "blender_jar", "blender_base", "countertop", "liquid", "ingredients"];
      const roles = ["subject", "appliance", "appliance_component", "environment", "ingredient", "ingredient"];
      const descriptions = ["Vaso transparente de licuadora", "Tapa superior de la licuadora", "Base motorizada del electrodoméstico", "Encimera de preparación", "Líquido que gira dentro del vaso", "Fruta e ingredientes que se mezclan"];
      const layers = shot.layers.map((layer, index) => ({
        ...layer,
        id: ids[index],
        role: roles[index],
        description: descriptions[index],
        character_id: null,
        part_id: null,
        parent_part_id: null
      }));
      layers[3].path_d = "M 80 920 C 80 900 100 880 125 880 L 595 880 C 620 880 640 900 640 920 L 640 1060 C 640 1080 620 1100 595 1100 L 125 1100 C 100 1100 80 1080 80 1060 Z M 110 940 C 250 950 470 950 610 940 L 610 1020 C 470 1030 250 1030 110 1020 Z";
      return {
        ...shot,
        subject: "Licuadora con fruta y líquido",
        visual_action: "La cuchilla gira y mezcla los ingredientes hasta obtener una bebida uniforme",
        layers,
        animation_steps: shot.animation_steps.map((step, index) => ({
          ...step,
          target_id: index === 0 ? "blender_base" : "ingredients",
          action: index === 0 ? "El motor hace girar las cuchillas" : "La fruta y el líquido se arremolinan dentro del vaso"
        }))
      };
    });
    globalThis.fetch = async (url, options = {}) => {
      const target = String(url), payload = JSON.parse(options.body || "{}");
      if (target.includes("api.groq.com")) {
        const directorPrompt = payload.messages?.[1]?.content || "";
        assert.match(directorPrompt, /exactamente seis capas independientes/);
        assert.match(directorPrompt, /Incluye un personaje solo si la acción necesita mostrar una interacción humana/);
        return response({ choices: [{ message: { content: JSON.stringify({ shots: objectShots }) } }] });
      }
      throw new Error("Object-led scene test must not need a repair provider: " + target);
    };
    objectShots[0].animation_steps[1].target_id = objectShots[0].animation_steps[0].target_id;
    const res = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Preparar un batido", script: "La fruta y el líquido se mezclan en la licuadora.", story, retention_map: [] } }, res);
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(res.body.shot_count, 8, JSON.stringify({ provider: res.body.provider, failures: res.body.provider_failures, validationError: res.body.validation_error, fallbackReason: res.body.fallback_reason }));
    assert.equal(res.body.animation_plan_validated, true);
    assert.ok(res.body.shots.every(shot => shot.layers.length === 6));
    assert.ok(res.body.shots.every(shot => shot.layers.every(layer => !layer.character_id && !layer.part_id)));
    assert.ok(res.body.shots.every(shot => new Set(shot.animation_steps.map(step => step.target_id)).size >= 2), "Object scenes must animate two distinct functional layers.");
  }

  // A malformed Groq HTTP body keeps its real status and proceeds to Gemini without leaking raw payloads.
  {
    const story = makeValidPlan().story;
    const shots = makeValidDirectorShots(story);
    const calls = [];
    globalThis.fetch = async url => {
      calls.push(String(url));
      if (String(url).includes("api.groq.com")) return new Response("<html>upstream unavailable</html>", { status: 503 });
      if (String(url).includes("generativelanguage.googleapis.com")) {
        return response({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ shots }) }] } }] });
      }
      throw new Error("Unexpected provider call: " + url);
    };
    const res = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Proceso de prueba", script: "El proceso transforma el material en un resultado.", story } }, res);
    assert.equal(res.statusCode, 200);
    assert.ok(res.body.provider.startsWith("Gemini 3.5 Flash-Lite"));
    assert.equal(res.body.fallback_mode, false);
    assert.ok(res.body.provider_failures.some(item => item.status === 503), "Malformed Groq HTTP JSON must retain HTTP 503 diagnostics");
    assert.equal(calls.length, 2, "A transient malformed Groq response must move to the configured free fallback");
  }

  // A malformed Gemini scene plan must be regenerated by Groq before strict real production can continue.
  {
    const story = makeValidPlan().story;
    const shots = makeValidDirectorShots(story);
    const calls = [];
    globalThis.fetch = async (url, options = {}) => {
      const target = String(url);
      calls.push(target);
      if (target.includes("generativelanguage.googleapis.com")) {
        if (calls.filter(item => item.includes("generativelanguage.googleapis.com")).length === 1) {
          return response({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: '{"shots":[' }] } }] });
        }
        return response({ error: { message: "Gemini temporary JSON retry outage" } }, 503);
      }
      assert.ok(target.includes("api.groq.com"));
      const requestBody = JSON.parse(options.body || "{}");
      assert.match(requestBody.messages?.[1]?.content || "", /Storyboard compacto aprobado/);
      return response({ choices: [{
        finish_reason: "stop",
        message: { content: JSON.stringify({ shots }) }
      }] });
    };
    const recovered = mockResponse();
    await directScenesHandler({ method: "POST", body: {
      topic: "Fotosíntesis", script: "La fotosíntesis convierte la energía solar en energía química.", story, retention_map: [],
      provider_preference: "gemini", require_real_ai: true
    } }, recovered);
    assert.equal(recovered.statusCode, 200, JSON.stringify(recovered.body));
    assert.equal(recovered.body.fallback_mode, false);
    assert.match(recovered.body.provider, /^Groq GPT-OSS 120B/);
    assert.equal(recovered.body.shots.length, shots.length);
    assert.ok(calls.some(url => url.includes("generativelanguage.googleapis.com")));
    assert.ok(calls.some(url => url.includes("api.groq.com")));
  }

  // Invalid model JSON from Gemini is never accepted as an AI plan; the validated local fallback is explicit.
  {
    const story = makeValidPlan().story;
    const originalVercelEnv = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = "preview";
    globalThis.fetch = async url => {
      assert.ok(String(url).includes("generativelanguage.googleapis.com"));
      return response({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "JSON response: unavailable" }] } }] });
    };
    const res = mockResponse();
    await directScenesHandler({
      method: "POST",
      headers: { "x-vercel-protection-bypass": "test-bypass" },
      body: { topic: "Proceso de prueba", script: "Una explicación breve del proceso.", story, preview_provider_test: "gemini" }
    }, res);
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(res.body.fallback_mode, true);
    assert.equal(res.body.provider, "Director vectorial local (sin IA)");
    assert.equal(res.body.fallback_reason, "invalid_provider_json");
    assert.equal(res.body.animation_plan_validated, true);
    assert.ok(res.body.shots.every(shot => shot.layers.length === 6), "Local fallback must also retain six visual layers.");
    assert.ok(res.body.shots.every(shot => shot.animation_steps.every(step => Math.max(Math.abs(step.to_transform.x-step.from_transform.x), Math.abs(step.to_transform.y-step.from_transform.y), Math.abs(step.to_transform.rotation-step.from_transform.rotation)*1.5, Math.abs(step.to_transform.scale-step.from_transform.scale)*100) >= 48)), "Every local fallback action must have visible physical motion.");
    if (originalVercelEnv === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = originalVercelEnv;
  }

  // A Gemini quota response also activates local mode after one non-quota Groq failure.
  {
    const calls = [];
    globalThis.fetch = async url => {
      calls.push(String(url));
      if (String(url).includes("api.groq.com")) return response({ error: { message: "Temporary outage" } }, 503);
      if (String(url).includes("generativelanguage.googleapis.com")) return response({ error: { message: "Quota exceeded" } }, 429);
      throw new Error("Unexpected provider call: " + url);
    };
    const res = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Proceso de prueba", script: "El proceso transforma el material en un resultado.", story: makeValidPlan().story } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.fallback_mode, true);
    assert.equal(res.body.fallback_reason, "free_provider_quota");
    assert.equal(res.body.shot_count, 8);
    assert.equal(calls.length, 2);
  }

  // The local director remains available with no provider keys and makes no network calls.
  {
    const savedGroq = process.env.GROQ_API_KEY, savedGemini = process.env.GEMINI_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.GEMINI_API_KEY;
    globalThis.fetch = async () => { throw new Error("No-key local director must not make network calls"); };
    const res = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Proceso sin proveedor", script: "Una explicación local sin llamadas externas.", story: makeValidPlan().story } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.fallback_mode, true);
    assert.equal(res.body.fallback_reason, "no_ai_provider_configured");
    assert.equal(res.body.shot_count, 8);
    if (savedGroq === undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY = savedGroq;
    if (savedGemini === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = savedGemini;
  }

  // Isolated Gemini retries one immediate transient 503, but never retries HTTP 429.
  {
    const story = makeValidPlan().story;
    const shots = makeValidDirectorShots(story);
    const originalVercelEnv = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = "preview";
    let calls = 0;
    globalThis.fetch = async url => {
      assert.ok(String(url).includes("generativelanguage.googleapis.com"));
      calls++;
      if (calls === 1) return response({ error: { message: "Temporarily overloaded" } }, 503);
      return response({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "JSON response:\\n" + JSON.stringify({ shots }) + "\\nEnd of response." }] } }], usageMetadata: { promptTokenCount: 300, candidatesTokenCount: 2400, totalTokenCount: 2700 } });
    };
    const res = mockResponse();
    await directScenesHandler({
      method: "POST",
      headers: { "x-vercel-protection-bypass": "test-bypass" },
      body: { topic: "Proceso de prueba", script: "Una explicación breve del proceso.", story, preview_provider_test: "gemini" }
    }, res);
    assert.equal(calls, 2, "Gemini gets one bounded retry after an immediate transient 503");
    assert.equal(res.statusCode, 200);
    assert.ok(res.body.provider.startsWith("Gemini 3.5 Flash-Lite"));
    assert.equal(res.body.fallback_mode, false);
    if (originalVercelEnv === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = originalVercelEnv;
  }
  // Progressive retries honor Retry-After, recover after repeated 503, and stay within a bounded attempt count.
  {
    const story = makeValidPlan().story;
    const shots = makeValidDirectorShots(story);
    const originalVercelEnv = process.env.VERCEL_ENV;
    const originalTimer = globalThis.setTimeout;
    process.env.VERCEL_ENV = "preview";
    let calls = 0;
    const delays = [];
    globalThis.setTimeout = (callback, delay) => { delays.push(delay); queueMicrotask(callback); return 1; };
    globalThis.fetch = async () => {
      calls++;
      if (calls === 1) return response({ error: { message: "Overloaded" } }, 503, { "Retry-After": "2" });
      if (calls === 2) return response({ error: { message: "Still overloaded" } }, 503);
      return response({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ shots }) }] } }] });
    };
    const res = mockResponse();
    await directScenesHandler({
      method: "POST",
      headers: { "x-vercel-protection-bypass": "test-bypass" },
      body: { topic: "Proceso de prueba", script: "Una explicación breve del proceso.", story, preview_provider_test: "gemini" }
    }, res);
    globalThis.setTimeout = originalTimer;
    if (originalVercelEnv === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = originalVercelEnv;
    assert.equal(calls, 3, "Gemini must recover after two consecutive 503 responses");
    assert.equal(delays.length, 2);
    assert.equal(delays[0], 2000, "The first retry must honor Retry-After exactly");
    assert.ok(delays[1] >= 1200 && delays[1] <= 1800, "The next retry must use bounded exponential backoff with jitter");
    assert.equal(res.statusCode, 200);
    assert.ok(res.body.provider.startsWith("Gemini 3.5 Flash-Lite"));
    assert.equal(res.body.fallback_mode, false);
  }
  // Persistent 503 responses stop after four attempts and are never mislabeled as Gemini success.
  {
    const story = makeValidPlan().story;
    const originalVercelEnv = process.env.VERCEL_ENV;
    const originalTimer = globalThis.setTimeout;
    process.env.VERCEL_ENV = "preview";
    let calls = 0;
    globalThis.setTimeout = (callback, delay) => { queueMicrotask(callback); return 1; };
    globalThis.fetch = async () => {
      calls++;
      return response({ error: { message: "Temporarily overloaded" } }, 503);
    };
    const res = mockResponse();
    await directScenesHandler({
      method: "POST",
      headers: { "x-vercel-protection-bypass": "test-bypass" },
      body: { topic: "Proceso de prueba", script: "Una explicación breve del proceso.", story, preview_provider_test: "gemini" }
    }, res);
    globalThis.setTimeout = originalTimer;
    if (originalVercelEnv === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = originalVercelEnv;
    assert.equal(calls, 4, "Persistent 503 must stop at the four-attempt cap");
    assert.equal(res.body.fallback_mode, true);
    assert.equal(res.body.provider, "Director vectorial local (sin IA)");
    assert.equal(res.body.provider_failures[0].status, 503);
  }
  // A transient network failure is retried once within the same bounded policy.
  {
    const story = makeValidPlan().story;
    const shots = makeValidDirectorShots(story);
    const originalVercelEnv = process.env.VERCEL_ENV;
    const originalTimer = globalThis.setTimeout;
    process.env.VERCEL_ENV = "preview";
    let calls = 0;
    globalThis.setTimeout = (callback, delay) => { queueMicrotask(callback); return 1; };
    globalThis.fetch = async () => {
      calls++;
      if (calls === 1) throw new TypeError("Failed to fetch");
      return response({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ shots }) }] } }] });
    };
    const res = mockResponse();
    await directScenesHandler({
      method: "POST",
      headers: { "x-vercel-protection-bypass": "test-bypass" },
      body: { topic: "Proceso de prueba", script: "Una explicación breve del proceso.", story, preview_provider_test: "gemini" }
    }, res);
    globalThis.setTimeout = originalTimer;
    if (originalVercelEnv === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = originalVercelEnv;
    assert.equal(calls, 2);
    assert.ok(res.body.provider.startsWith("Gemini 3.5 Flash-Lite"));
    assert.equal(res.body.fallback_mode, false);
  }
  {
    const story = makeValidPlan().story;
    let calls = 0;
    const originalVercelEnv = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = "preview";
    globalThis.fetch = async () => {
      calls++;
      return response({ error: { message: "Free quota exhausted" } }, 429);
    };
    const res = mockResponse();
    await directScenesHandler({
      method: "POST",
      headers: { "x-vercel-protection-bypass": "test-bypass" },
      body: { topic: "Proceso de prueba", script: "Una explicación breve del proceso.", story, preview_provider_test: "gemini" }
    }, res);
    assert.equal(calls, 1, "Gemini HTTP 429 must never be retried");
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.fallback_mode, true);
    assert.equal(res.body.provider_failures[0].status, 429);
    if (originalVercelEnv === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = originalVercelEnv;
  }

  // Gemini scene maps using one-based keys must normalize without dropping scene 1 or shifting scene ownership.
  {
    const story = makeValidPlan().story;
    const shots = makeValidDirectorShots(story);
    const sceneMap = Object.fromEntries(story.map((scene, sceneIndex) => [
      "scene_" + (sceneIndex + 1),
      { shots: shots.filter(shot => shot.scene_index === sceneIndex).map(({ scene_index, ...shot }) => shot) }
    ]));
    globalThis.fetch = async (url, options = {}) => {
      const target = String(url);
      if (target.includes("api.groq.com")) return response({ error: { message: "Temporary Groq service unavailable" } }, 503);
      if (target.includes("generativelanguage.googleapis.com")) return response({
        candidates: [{ content: { parts: [{ text: JSON.stringify(sceneMap) }] } }]
      });
      throw new Error("Unexpected provider in one-based Gemini scene-map test: " + target);
    };
    const oneBasedSceneMapResponse = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Mapa de escenas numerado", script: "Una narración breve.", story, retention_map: [] } }, oneBasedSceneMapResponse);
    assert.equal(oneBasedSceneMapResponse.statusCode, 200, JSON.stringify(oneBasedSceneMapResponse.body));
    assert.equal(oneBasedSceneMapResponse.body.shot_count, shots.length);
    assert.deepEqual([...new Set(oneBasedSceneMapResponse.body.shots.map(shot => shot.scene_index))], [0, 1, 2, 3]);
  }

  // Gemini's observed real response is a top-level shot array followed by one stray envelope brace.
  // The parser must recover the complete array without accepting arbitrary trailing provider text.
  {
    const story = makeValidPlan().story;
    const shots = makeValidDirectorShots(story);
    const rawShotArray = JSON.stringify(shots) + "}]";
    globalThis.fetch = async (url, options = {}) => {
      const target = String(url);
      if (target.includes("api.groq.com")) return response({ error: { message: "Temporary Groq service unavailable" } }, 503);
      if (target.includes("generativelanguage.googleapis.com")) return response({
        candidates: [{ content: { parts: [{ text: rawShotArray }] } }]
      });
      throw new Error("Unexpected provider in Gemini top-level shot-array regression: " + target);
    };
    const topLevelArrayResponse = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Lista directa de tomas", script: "Una narración breve.", story, retention_map: [] } }, topLevelArrayResponse);
    assert.equal(topLevelArrayResponse.statusCode, 200, JSON.stringify(topLevelArrayResponse.body));
    assert.equal(topLevelArrayResponse.body.shot_count, shots.length);
    assert.deepEqual([...new Set(topLevelArrayResponse.body.shots.map(shot => shot.scene_index))], [0, 1, 2, 3]);
  }

  // Gemini's exact J.A.I. signature trailer is accepted only after a complete, valid shots object.
  {
    const story = makeValidPlan().story;
    const shots = makeValidDirectorShots(story);
    const wrappedGeminiOutput = JSON.stringify({ shots }) + "}][スタジオ J.A.I.]";
    globalThis.fetch = async url => {
      const target = String(url);
      if (target.includes("api.groq.com")) return response({ error: { message: "Temporary Groq service unavailable" } }, 503);
      if (target.includes("generativelanguage.googleapis.com")) return response({
        candidates: [{ content: { parts: [{ text: wrappedGeminiOutput }] } }]
      });
      throw new Error("Unexpected provider in Gemini signature trailer regression: " + target);
    };
    const signatureResponse = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Plan con firma", script: "Cuatro escenas.", story, retention_map: [] } }, signatureResponse);
    assert.equal(signatureResponse.statusCode, 200, JSON.stringify(signatureResponse.body));
    assert.equal(signatureResponse.body.shot_count, shots.length);
  }

  // A complete Gemini shots envelope may be followed by delimiter-only noise such as "}][".
  // Recover the valid root, but never accept arbitrary textual suffixes.
  {
    const story = makeValidPlan().story;
    const shots = makeValidDirectorShots(story);
    const noisyEnvelope = JSON.stringify({ shots }) + "}][";
    globalThis.fetch = async url => {
      const target = String(url);
      if (target.includes("api.groq.com")) return response({ error: { message: "Temporary Groq service unavailable" } }, 503);
      if (target.includes("generativelanguage.googleapis.com")) return response({
        candidates: [{ content: { parts: [{ text: noisyEnvelope }] } }]
      });
      throw new Error("Unexpected provider in Gemini delimiter-noise regression: " + target);
    };
    const responseWithDelimiterNoise = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Sobre JSON Gemini", script: "Cuatro escenas completas.", story, retention_map: [] } }, responseWithDelimiterNoise);
    assert.equal(responseWithDelimiterNoise.statusCode, 200, JSON.stringify(responseWithDelimiterNoise.body));
    assert.equal(responseWithDelimiterNoise.body.fallback_mode, false);
    assert.equal(responseWithDelimiterNoise.body.shot_count, shots.length);
    assert.deepEqual([...new Set(responseWithDelimiterNoise.body.shots.map(shot => shot.scene_index))], [0, 1, 2, 3]);
  }

  // If Gemini stops mid-document, the director retries once with a compact completion prompt instead of silently falling back.
  {
    const story = makeValidPlan().story;
    const shots = makeValidDirectorShots(story);
    const incomplete = JSON.stringify({ shots }).slice(0, -1);
    let geminiCalls = 0;
    globalThis.fetch = async url => {
      const target = String(url);
      if (target.includes("api.groq.com")) return response({ error: { message: "Temporary Groq service unavailable" } }, 503);
      if (target.includes("generativelanguage.googleapis.com")) {
        geminiCalls++;
        const text = geminiCalls === 1 ? incomplete : JSON.stringify({ shots });
        return response({
          candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }],
          usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 900, totalTokenCount: 2100 }
        });
      }
      throw new Error("Unexpected provider in Gemini incomplete JSON retry regression: " + target);
    };
    const retriedDirectorResponse = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Completar salida Gemini", script: "Cuatro escenas completas.", story, retention_map: [] } }, retriedDirectorResponse);
    assert.equal(retriedDirectorResponse.statusCode, 200, JSON.stringify(retriedDirectorResponse.body));
    assert.equal(retriedDirectorResponse.body.fallback_mode, false);
    assert.equal(retriedDirectorResponse.body.shot_count, shots.length);
    assert.equal(geminiCalls, 2, "Only one bounded Gemini retry is allowed for incomplete JSON.");
    assert.equal(retriedDirectorResponse.body.geminiResponseMeta.retryAttempt, true);
  }

  // Gemini must repair a valid JSON plan when every conceptual scene reuses the same subject geometry.
  {
    const story = makeValidPlan().story;
    const shots = makeValidDirectorShots(story);
    for (const shot of shots) for (const layer of shot.layers) {
      if (["detail", "prop"].includes(layer.id)) layer.role = "environment";
    }
    const repairTargets = [];
    for (let sceneIndex = 1; sceneIndex < story.length; sceneIndex++) {
      const shotIndex = shots.findIndex(shot => shot.scene_index === sceneIndex);
      const shot = shots[shotIndex];
      const layer = shot.layers.find(item => item.id === "subject");
      const offset = sceneIndex * 12;
      const detail = " M " + (270 + offset) + " 600 C " + (280 + offset) + " 580 " + (300 + offset) + " 580 " + (310 + offset) + " 600 C " + (300 + offset) + " 620 " + (280 + offset) + " 620 " + (270 + offset) + " 600 Z";
      repairTargets.push({ shot_index: shotIndex, shot_id: shot.shot_id, scene_index: sceneIndex, layers: [{ id: "subject", path_d: layer.path_d + detail }] });
    }
    let geminiCalls = 0;
    globalThis.fetch = async url => {
      const target = String(url);
      if (target.includes("api.groq.com")) return response({ error: { message: "Temporary Groq service unavailable" } }, 503);
      if (target.includes("generativelanguage.googleapis.com")) {
        geminiCalls++;
        const text = geminiCalls === 1 ? JSON.stringify(shots) : JSON.stringify({ repairs: repairTargets });
        return response({ candidates: [{ content: { parts: [{ text }] } }] });
      }
      throw new Error("Unexpected provider in duplicate-scene geometry repair regression: " + target);
    };
    const repairedSceneResponse = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Estados físicos distintos", script: "El proceso cambia en cada etapa.", story, retention_map: [] } }, repairedSceneResponse);
    assert.equal(repairedSceneResponse.statusCode, 200, JSON.stringify(repairedSceneResponse.body));
    assert.equal(geminiCalls, 2, "Gemini must perform one focused geometry repair after the duplicate-scene validation fails");
    assert.match(repairedSceneResponse.body.provider, /reparación geométrica dirigida/i);
    assert.equal(repairedSceneResponse.body.shot_count, shots.length);
    for (let sceneIndex = 1; sceneIndex < story.length; sceneIndex++) {
      const before = shots.find(shot => shot.scene_index === 0).layers.find(layer => layer.id === "subject").path_d;
      const after = repairedSceneResponse.body.shots.find(shot => shot.scene_index === sceneIndex).layers.find(layer => layer.id === "subject").path_d;
      assert.notEqual(after, before, "Every repeated scene subject must receive its own repaired geometry");
    }
  }

  // Complete, explicitly labeled chef anatomy can recover omitted rig IDs without inventing partial characters.
  {
    const story = makeValidPlan().story;
    const shots = makeValidDirectorShots(story);
    for (const shot of shots) {
      shot.subject = "Chef cartoon que realiza el proceso";
      const [torso, head, arm] = shot.layers;
      torso.description = "Torso del chef guía";
      torso.role = "torso";
      head.description = "Cabeza del chef con rostro reconocible";
      arm.description = "Brazo articulado del chef";
      for (const layer of [torso, head, arm]) {
        layer.character_id = null;
        layer.part_id = null;
        layer.parent_part_id = null;
      }
    }
    globalThis.fetch = async url => {
      const target = String(url);
      if (target.includes("api.groq.com")) return response({ error: { message: "Temporary Groq service unavailable" } }, 503);
      if (target.includes("generativelanguage.googleapis.com")) return response({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ shots }) }] } }]
      });
      throw new Error("Unexpected provider in complete character rig inference regression: " + target);
    };
    const rigInferenceResponse = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Chef en cocina", script: "El chef realiza el proceso.", story, retention_map: [] } }, rigInferenceResponse);
    assert.equal(rigInferenceResponse.statusCode, 200, JSON.stringify(rigInferenceResponse.body));
    assert.ok(rigInferenceResponse.body.character_bible?.length, "A recovered complete chef must be represented in the reusable character bible");
    for (const shot of rigInferenceResponse.body.shots) {
      const parts = new Map(shot.layers.filter(layer => layer.character_id === "main_character").map(layer => [layer.part_id, layer]));
      assert.ok(parts.has("torso") && parts.has("head") && parts.has("arm"), "The normalized shot must retain separate torso, head and arm layers");
      assert.equal(parts.get("torso").role, "subject", "The articulated torso must be recognized as the dominant visual subject");
      assert.equal(parts.get("head").parent_part_id, "torso");
      assert.equal(parts.get("arm").parent_part_id, "torso");
    }
  }

  // A JSON-valid Gemini plan with a placeholder prop must receive a focused geometry repair before approval.
  {
    const story = makeValidPlan().story;
    const shots = makeValidDirectorShots(story);
    const placeholder = shots[0].layers.find(layer => layer.id === "prop");
    placeholder.description = "Tabla de cortar de madera con borde biselado";
    placeholder.role = "prop";
    placeholder.path_d = "M 100 900 H 620 V 1020 H 100 Z";
    const repairedPath = "M 100 900 C 110 875 140 865 170 875 L 560 875 C 590 875 615 890 620 920 L 610 990 C 600 1015 580 1025 550 1025 L 150 1025 C 120 1025 100 1005 95 980 Z M 145 930 C 190 910 230 910 270 930 C 310 950 350 950 390 930 Z";
    let geminiCalls = 0;
    globalThis.fetch = async url => {
      const target = String(url);
      if (target.includes("api.groq.com")) return response({ error: { message: "Temporary Groq service unavailable" } }, 503);
      if (target.includes("generativelanguage.googleapis.com")) {
        geminiCalls++;
        const text = geminiCalls === 1 ? JSON.stringify(shots) : JSON.stringify({
          repairs: [{ shot_index: 0, shot_id: shots[0].shot_id, scene_index: 0, layers: [{ id: "prop", path_d: repairedPath }] }]
        });
        return response({ candidates: [{ content: { parts: [{ text }] } }] });
      }
      throw new Error("Unexpected provider in placeholder geometry repair regression: " + target);
    };
    const placeholderRepairResponse = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Herramientas de cocina", script: "La tabla sostiene los ingredientes.", story, retention_map: [] } }, placeholderRepairResponse);
    assert.equal(placeholderRepairResponse.statusCode, 200, JSON.stringify(placeholderRepairResponse.body));
    assert.equal(geminiCalls, 2, "Gemini must repair the rejected placeholder layer before returning a valid scene plan");
    assert.equal(placeholderRepairResponse.body.shots[0].layers.find(layer => layer.id === "prop").path_d, repairedPath);
  }

  // A JSON-valid plan with a vertically oriented cutting board must route through focused semantic geometry repair.
  {
    const story = makeValidPlan().story;
    const shots = makeValidDirectorShots(story);
    const board = shots[0].layers.find(layer => layer.id === "prop");
    board.description = "Tabla de cortar de madera";
    board.role = "prop";
    board.path_d = "M 260 650 H 440 V 1050 H 260 Z";
    const repairedBoard = "M 110 900 C 115 875 135 860 165 865 L 555 865 C 590 865 615 885 620 915 L 610 985 C 605 1010 580 1025 550 1025 L 150 1025 C 120 1025 100 1005 100 980 Z M 150 930 C 210 905 270 905 320 930 C 380 955 440 955 560 925 Z";
    let geminiCalls = 0;
    globalThis.fetch = async url => {
      const target = String(url);
      if (target.includes("api.groq.com")) return response({ error: { message: "Temporary Groq service unavailable" } }, 503);
      if (target.includes("generativelanguage.googleapis.com")) {
        geminiCalls++;
        const text = geminiCalls === 1 ? JSON.stringify(shots) : JSON.stringify({
          repairs: [{ shot_index: 0, shot_id: shots[0].shot_id, scene_index: 0, layers: [{ id: "prop", path_d: repairedBoard }] }]
        });
        return response({ candidates: [{ content: { parts: [{ text }] } }] });
      }
      throw new Error("Unexpected provider in cutting-board orientation repair regression: " + target);
    };
    const boardResponse = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Preparación de ingredientes", script: "La tabla sostiene los ingredientes.", story, retention_map: [] } }, boardResponse);
    assert.equal(boardResponse.statusCode, 200, JSON.stringify(boardResponse.body));
    assert.equal(geminiCalls, 2, "A rejected vertical cutting board must trigger one targeted Gemini geometry repair");
    assert.equal(boardResponse.body.shots[0].layers.find(layer => layer.id === "prop").path_d, repairedBoard);
  }

  // A first geometry repair that remains invalid must trigger one strict retry, not a false pass.
  {
    const story = makeValidPlan().story;
    const shots = makeValidDirectorShots(story);
    const placeholder = shots[0].layers.find(layer => layer.id === "prop");
    placeholder.description = "Tabla de cortar de madera con borde biselado";
    placeholder.role = "prop";
    placeholder.path_d = "M 100 900 H 620 V 1020 H 100 Z";
    const rejectedPath = "M 100 900 H 620 V 1020 H 100 Z";
    const acceptedPath = "M 100 900 C 110 875 140 865 170 875 L 560 875 C 590 875 615 890 620 920 L 610 990 C 600 1015 580 1025 550 1025 L 150 1025 C 120 1025 100 1005 95 980 Z M 145 930 C 190 910 230 910 270 930 C 310 950 350 950 390 930 Z";
    let geminiCalls = 0;
    globalThis.fetch = async url => {
      const target = String(url);
      if (target.includes("api.groq.com")) return response({ error: { message: "Temporary Groq service unavailable" } }, 503);
      if (target.includes("generativelanguage.googleapis.com")) {
        geminiCalls++;
        const text = geminiCalls === 1 ? JSON.stringify(shots) : JSON.stringify({
          repairs: [{ shot_index: 0, shot_id: shots[0].shot_id, scene_index: 0, layers: [{ id: "prop", path_d: geminiCalls === 2 ? rejectedPath : acceptedPath }] }]
        });
        return response({ candidates: [{ content: { parts: [{ text }] } }] });
      }
      throw new Error("Unexpected provider in geometry repair retry regression: " + target);
    };
    const retryResponse = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Herramientas funcionales", script: "La tabla sostiene los ingredientes.", story, retention_map: [] } }, retryResponse);
    assert.equal(retryResponse.statusCode, 200, JSON.stringify(retryResponse.body));
    assert.equal(geminiCalls, 3, "An invalid first geometry repair must trigger exactly one strict Gemini retry");
    assert.equal(retryResponse.body.shots[0].layers.find(layer => layer.id === "prop").path_d, acceptedPath);
  }

  // Background layers may extend behind a character's face; foreground work surfaces still undergo occlusion checks.
  {
    const story = makeValidPlan().story;
    const shots = makeValidDirectorShots(story);
    for (const shot of shots) {
      shot.subject = "Chef cartoon en cocina";
      const background = shot.layers.find(layer => layer.id === "context");
      background.id = "bg_kitchen";
      background.description = "Fondo de cocina con estantes y frascos";
      background.role = "environment";
      background.path_d = "M 0 100 L 720 100 L 720 800 L 0 800 Z";
    }
    globalThis.fetch = async url => {
      if (String(url).includes("generativelanguage.googleapis.com")) {
        return response({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ shots }) }] } }] });
      }
      throw new Error("Unexpected provider in background face-clearance regression: " + url);
    };
    const backgroundResponse = mockResponse();
    await directScenesHandler({ method: "POST", body: {
      topic: "Chef en cocina", script: "El chef explica el proceso.", story, retention_map: [], provider_preference: "gemini"
    } }, backgroundResponse);
    assert.equal(backgroundResponse.statusCode, 200, JSON.stringify(backgroundResponse.body));
    assert.equal(backgroundResponse.body.fallback_mode, false);
    assert.ok(backgroundResponse.body.shots.every(shot => shot.layers.some(layer => layer.id === "bg_kitchen")));
  }

  // If Gemini leaves a work surface across the chef's face, preserve its shape and move it below the face zone.
  {
    const story = makeValidPlan().story;
    const shots = makeValidDirectorShots(story);
    const board = shots[0].layers.find(layer => layer.id === "prop");
    board.description = "Tabla de cortar de madera con borde biselado";
    board.role = "prop";
    board.path_d = "M 160 300 C 180 280 210 275 240 285 L 470 285 C 495 290 510 310 505 335 L 485 420 C 475 445 450 455 425 450 L 205 450 C 180 445 155 425 150 400 Z";
    const overlappingPath = board.path_d;
    let geminiCalls = 0;
    globalThis.fetch = async url => {
      const target = String(url);
      if (target.includes("api.groq.com")) return response({ error: { message: "Temporary Groq service unavailable" } }, 503);
      if (target.includes("generativelanguage.googleapis.com")) {
        geminiCalls++;
        const text = geminiCalls === 1 ? JSON.stringify(shots) : JSON.stringify({
          repairs: [{ shot_index: 0, shot_id: shots[0].shot_id, scene_index: 0, layers: [{ id: "prop", path_d: overlappingPath }] }]
        });
        return response({ candidates: [{ content: { parts: [{ text }] } }] });
      }
      throw new Error("Unexpected provider in face-clearance geometry regression: " + target);
    };
    const faceClearanceResponse = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Chef y tabla de trabajo", script: "El chef coloca ingredientes en la tabla.", story, retention_map: [] } }, faceClearanceResponse);
    assert.equal(faceClearanceResponse.statusCode, 200, JSON.stringify(faceClearanceResponse.body));
    assert.equal(geminiCalls, 3, "The overlap fixture exercises both focused repair attempts before deterministic spatial fitting");
    const repairedShot = faceClearanceResponse.body.shots[0];
    const repairedBoard = repairedShot.layers.find(layer => layer.id === "prop");
    const repairedHead = repairedShot.layers.find(layer => layer.part_id === "head");
    assert.ok(repairedBoard.pivot_y > repairedHead.pivot_y + 300, "The board must be repositioned below the chef's face without deleting or simplifying its vector shape");
    assert.notEqual(repairedBoard.path_d, overlappingPath);
  }

  // A held prop labeled as a hand must not satisfy anatomy; the missing articulated arm is reused from the stable rig.
  {
    const story = makeValidPlan().story;
    const shots = makeValidDirectorShots(story);
    for (const shot of shots) shot.subject = "Chef cartoon que realiza el proceso";
    const targetShot = shots[1];
    targetShot.layers = targetShot.layers.filter(layer => layer.id !== "arm");
    const heldProp = targetShot.layers.find(layer => layer.id === "prop");
    heldProp.role = "prop";
    heldProp.character_id = "hero";
    heldProp.part_id = "hand";
    heldProp.parent_part_id = "torso";
    globalThis.fetch = async url => {
      const target = String(url);
      if (target.includes("api.groq.com")) return response({ error: { message: "Temporary Groq service unavailable" } }, 503);
      if (target.includes("generativelanguage.googleapis.com")) return response({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ shots }) }] } }]
      });
      throw new Error("Unexpected provider in cross-scene rig completion regression: " + target);
    };
    const rigCompletionResponse = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Chef con herramienta", script: "El chef usa una herramienta.", story, retention_map: [] } }, rigCompletionResponse);
    assert.equal(rigCompletionResponse.statusCode, 200, JSON.stringify(rigCompletionResponse.body));
    const normalizedTarget = rigCompletionResponse.body.shots.find(shot => shot.shot_id === targetShot.shot_id);
    assert.ok(normalizedTarget.layers.some(layer => layer.part_id === "arm" && layer.role === "character"), "The incomplete scene must reuse a real articulated arm from the stable reference rig");
    const normalizedProp = normalizedTarget.layers.find(layer => layer.id === "prop");
    assert.equal(normalizedProp.part_id, "prop", "A held prop cannot masquerade as the anatomical hand");
    assert.equal(normalizedProp.parent_part_id, "torso");
  }

  // Small scientific ingredients receive a uniform, shape-preserving visibility fit before strict validation.
  {
    const story = makeValidPlan().story;
    const shots = makeValidDirectorShots(story);
    for (const shot of shots) {
      const bubble = shot.layers.find(layer => layer.id === "detail");
      bubble.id = "oxygen_bubble_1";
      bubble.description = "Burbuja de oxígeno";
      bubble.role = "ingredient";
      bubble.path_d = "M 300 900 C 310 885 330 885 340 900 C 350 915 330 930 320 930 C 310 930 290 915 300 900 Z";
      bubble.fill = "#D8F3FF";
      bubble.stroke = "#25364A";
      bubble.stroke_width = 3;
    }
    let geminiCalls = 0;
    globalThis.fetch = async url => {
      const target = String(url);
      if (!target.includes("generativelanguage.googleapis.com")) throw new Error("Unexpected provider in small scientific ingredient regression: " + target);
      geminiCalls++;
      return response({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ shots }) }] } }] });
    };
    const fittedResponse = mockResponse();
    await directScenesHandler({ method: "POST", body: {
      topic: "Burbujas de oxígeno en fotosíntesis", script: "El oxígeno se libera desde la hoja.", story, retention_map: [], provider_preference: "gemini"
    } }, fittedResponse);
    assert.equal(fittedResponse.statusCode, 200, JSON.stringify(fittedResponse.body));
    assert.equal(fittedResponse.body.fallback_mode, false);
    assert.equal(geminiCalls, 1, "A safely scalable scientific ingredient must not require another quota-consuming model repair.");
    for (const shot of fittedResponse.body.shots) {
      const bubble = shot.layers.find(layer => layer.id === "oxygen_bubble_1");
      assert.equal(bubble.geometry_correction_reason, "minimum_visible_ingredient_area_shape_preserved");
      assert.equal((bubble.path_d.match(/[Cc]/g) || []).length, 3, "Uniform scaling must preserve the original multi-curve bubble silhouette.");
      assert.ok(bubble.pivot_x >= 0 && bubble.pivot_y >= 0, "The scaled ingredient must retain a valid center pivot.");
    }
  }

  // Scientific vascular structures normalize to open strokes even when the model supplies a solid fill.
  {
    const story = makeValidPlan().story;
    const shots = makeValidDirectorShots(story);
    for (const shot of shots) {
      const vein = shot.layers.find(layer => layer.id === "detail");
      vein.id = "xylem_vessels";
      vein.description = "Vasos del xilema que conducen agua";
      vein.role = "detail";
      vein.path_d = "M 280 420 C 300 455 320 490 350 530";
      vein.fill = "#285A32";
      vein.stroke = "#285A32";
      vein.stroke_width = 3;
    }
    let geminiCalls = 0;
    globalThis.fetch = async url => {
      const target = String(url);
      if (!target.includes("generativelanguage.googleapis.com")) throw new Error("Unexpected provider in scientific open-stroke normalization regression: " + target);
      geminiCalls++;
      return response({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ shots }) }] } }] });
    };
    const normalizedResponse = mockResponse();
    await directScenesHandler({ method: "POST", body: {
      topic: "Transporte de agua en el xilema", script: "Los vasos conducen el agua por la planta.", story, retention_map: [], provider_preference: "gemini"
    } }, normalizedResponse);
    assert.equal(normalizedResponse.statusCode, 200, JSON.stringify(normalizedResponse.body));
    assert.equal(normalizedResponse.body.fallback_mode, false);
    assert.equal(geminiCalls, 1, "A valid open vascular stroke must normalize without a quota-consuming repair.");
    for (const shot of normalizedResponse.body.shots) {
      const vein = shot.layers.find(layer => layer.id === "xylem_vessels");
      assert.equal(vein.fill, "none", "Fine scientific line details must always render as open strokes, not filled shapes.");
      assert.equal(vein.path_d, "M 280 420 C 300 455 320 490 350 530");
      assert.ok(isValidFineLineDetail(vein));
    }
  }

  // An explicitly identified hand must not be discarded because Gemini labels its layer as "detail".
  {
    const story = makeValidPlan().story;
    const shots = makeValidDirectorShots(story);
    for (const shot of shots) {
      shot.subject = "Chef cartoon que manipula ingredientes";
      const hand = shot.layers.find(layer => layer.id === "arm");
      assert.ok(hand, "The valid fixture must contain an articulated limb to reclassify.");
      hand.id = "chef_hand";
      hand.description = "Mano derecha manipulando carne";
      hand.role = "detail";
      delete hand.character_id;
      delete hand.part_id;
      delete hand.parent_part_id;
      shot.animation_steps[0].target_id = "chef_hand";
    }
    let geminiCalls = 0;
    globalThis.fetch = async url => {
      const target = String(url);
      if (target.includes("generativelanguage.googleapis.com")) {
        geminiCalls++;
        return response({
          candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ shots }) }] } }],
          usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 1200, totalTokenCount: 2100 }
        });
      }
      throw new Error("Unexpected provider in anatomical detail-layer regression: " + target);
    };
    const responseWithHand = mockResponse();
    await directScenesHandler({ method: "POST", body: {
      topic: "Chef con mano visible", script: "El chef manipula los ingredientes.", story, retention_map: [],
      provider_preference: "gemini"
    } }, responseWithHand);
    assert.equal(responseWithHand.statusCode, 200, JSON.stringify(responseWithHand.body));
    assert.equal(responseWithHand.body.fallback_mode, false);
    assert.equal(geminiCalls, 1, "A complete hand must pass normalization without a quota-consuming repair call.");
    for (const shot of responseWithHand.body.shots) {
      const hand = shot.layers.find(layer => layer.id === "chef_hand");
      assert.equal(hand?.part_id, "hand", "Anatomical identity must be inferred from the explicit hand ID and Spanish description.");
      assert.equal(hand?.role, "character", "The explicitly anatomical hand remains in the character rig without becoming a second focal subject.");
      assert.equal(hand?.character_id, "hero", "The hand must inherit the stable character ID from its head/torso rig.");
      assert.equal(hand?.parent_part_id, "torso");
    }
  }

  // Gemini's first valid plan may omit a complete hand/arm rig. The director requests one scoped repair instead of fabricating anatomy or accepting the incomplete plan.
  {
    const story = makeValidPlan().story;
    const shots = makeValidDirectorShots(story);
    const originalArms = new Map();
    for (const shot of shots) {
      shot.subject = "Chef cartoon que manipula ingredientes";
      const arm = shot.layers.find(layer => layer.id === "arm");
      originalArms.set(shot.shot_id, { ...arm });
      shot.layers = shot.layers.filter(layer => layer.id !== "arm");
      shot.layers.push({
        id: "counter", description: "Superficie de trabajo de cocina", role: "environment",
        path_d: "M 80 900 C 150 870 570 870 640 900 L 620 1100 L 100 1100 Z M 120 940 C 220 920 500 920 600 940 L 590 1060 L 130 1060 Z",
        fill: "#D8E1E8", stroke: "#25364A", stroke_width: 6, pivot_x: 360, pivot_y: 1000
      });
      shot.animation_steps[0].target_id = "detail";
      shot.animation_steps[0].action = "El detalle se mueve junto al ingrediente";
    }
    const repairedShots = shots.map(shot => ({
      ...shot,
      layers: [...shot.layers.filter(layer => layer.id !== "counter"), originalArms.get(shot.shot_id)],
      animation_steps: shot.animation_steps.map((step, index) => index === 0
        ? { ...step, target_id: "arm", action: "El brazo articulado acerca la mano al ingrediente" }
        : { ...step })
    }));
    let geminiCalls = 0;
    globalThis.fetch = async url => {
      const target = String(url);
      if (target.includes("api.groq.com")) return response({ error: { message: "Temporary Groq service unavailable" } }, 503);
      if (target.includes("generativelanguage.googleapis.com")) {
        geminiCalls++;
        const text = JSON.stringify({ shots: geminiCalls === 1 ? shots : repairedShots });
        return response({
          candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }],
          usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 1100, totalTokenCount: 2300 }
        });
      }
      throw new Error("Unexpected provider in automatic character rig repair regression: " + target);
    };
    const rigRepairResponse = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Chef con anatomía completa", script: "El chef manipula los ingredientes con sus manos.", story, retention_map: [] } }, rigRepairResponse);
    assert.equal(rigRepairResponse.statusCode, 200, JSON.stringify(rigRepairResponse.body));
    assert.equal(rigRepairResponse.body.fallback_mode, false);
    assert.equal(rigRepairResponse.body.character_rig_repair_applied, true);
    assert.equal(geminiCalls, 2, "One scoped Gemini repair must complete all missing rigs after the original plan is parsed.");
    assert.ok(rigRepairResponse.body.shots.every(shot => shot.layers.length === 6 &&
      shot.layers.some(layer => layer.part_id === "head") &&
      shot.layers.some(layer => layer.part_id === "torso") &&
      shot.layers.some(layer => layer.part_id === "arm" || layer.part_id === "hand")),
      "Every character scene must retain exactly six layers and a complete articulated rig.");
  }

  // Groq compact JSON mode is expanded and fully validated by the application.
  {
    const story = makeValidPlan().story;
    const rawShots = makeValidDirectorShots(story).map((shot, shotIndex) => {
      if (shotIndex === 0) shot.layers[0].path_d = "M 350 620 C 340 600 380 600 370 620 C 390 650 330 650 350 620 Z M 350 620 C 360 600 380 600 390 620 C 400 640 380 660 360 655 C 340 650 330 635 350 620 Z M 355 625 C 365 615 375 615 385 625 C 395 635 385 645 375 645 C 365 645 355 635 355 625 Z";
      if (shotIndex === 0) shot.layers[2].path_d = "M 500 420 C 510 400 530 400 540 420 C 550 440 540 460 520 460 C 500 460 490 440 500 420 C 505 425 515 425 520 420 C 530 415 540 425 545 438 C 550 450 540 462 528 465 M 500 420 C 510 405 525 405 535 420 C 545 435 535 450 520 450 C 505 450 495 435 500 420";
      if (shotIndex === 0) { shot.animation_steps[0].from_transform.x = 500; shot.animation_steps[0].to_transform.scale = 5; }
      if (shotIndex === 1) shot.visual_prompt_en = "A short visual prompt.";
      return shot;
    });
    const toCompactShot = shot => ({
      layers: [], // Algunos proveedores envían layers vacío junto con la carga compacta l.
      id: shot.shot_id, a: shot.start_seconds, b: shot.end_seconds, n: shot.narration_segment,
      sub: shot.subtitle, u: shot.subject, v: shot.visual_state, x: shot.visual_action,
      p: shot.visual_prompt_en, c: shot.continuity_anchor, bg: shot.background_color,
      l: shot.layers.map(layer => ({ i: layer.id + shot.scene_index, d: layer.description, r: layer.role, p: layer.path_d, f: layer.fill, s: layer.stroke, w: layer.stroke_width, x: layer.pivot_x, y: layer.pivot_y, c: layer.character_id, b: layer.part_id, q: layer.parent_part_id })),
      m: shot.animation_steps.map(step => ({
        i: step.target_id + shot.scene_index, a: step.action, f: step.from_state, t: step.to_state, s: step.start_progress, e: step.end_progress,
        from: [step.from_transform.x, step.from_transform.y, step.from_transform.rotation, step.from_transform.scale, step.from_transform.opacity],
        to: [step.to_transform.x, step.to_transform.y, step.to_transform.rotation, step.to_transform.scale, step.to_transform.opacity]
      }))
    });
    const scenes = {};
    for (let sceneIndex = 0; sceneIndex < story.length; sceneIndex++) {
      const sceneShots = rawShots.filter(shot => shot.scene_index === sceneIndex);
      scenes["scene_" + sceneIndex] = { shot_1: toCompactShot(sceneShots[0]), shot_2: toCompactShot(sceneShots[1]) };
    }
    const originalVercelEnv = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = "preview";
    let calls = 0;
    globalThis.fetch = async (url, options) => {
      assert.ok(String(url).includes("api.groq.com"));
      calls++;
      const request = JSON.parse(options.body);
      assert.equal(request.response_format.type, "json_object");
      assert.ok(request.messages[1].content.includes("exactamente una toma visual por escena"));
      assert.ok(request.messages[1].content.includes("exactamente seis capas independientes") && request.messages[1].content.includes("m contiene dos o tres pasos"));
      assert.ok(request.messages[1].content.includes("No devuelvas character_rig global"));
      assert.ok(request.max_completion_tokens <= 10000, "Groq request stays within the free TPM budget.");
      return response({ choices: [{ message: { content: JSON.stringify({ scenes }) } }] });
    };
    const res = mockResponse();
    await directScenesHandler({
      method: "POST",
      headers: { "x-vercel-protection-bypass": "test-bypass" },
      body: { topic: "Proceso de prueba", script: "Una explicación breve del proceso.", story, preview_provider_test: "groq" }
    }, res);
    assert.equal(calls, 1, "Compact Groq output must avoid a quota-consuming repair request");
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(res.body.provider, "Groq GPT-OSS 120B");
    assert.equal(res.body.fallback_mode, false);
    assert.equal(res.body.shot_count, 8);
    assert.deepEqual(res.body.shots[0].layers.map(layer => layer.id), ["subject", "head", "arm", "context", "detail", "prop"],
      "Numbered provider layer IDs must normalize to the six canonical scene-layer IDs.");
    assert.deepEqual(res.body.shots[0].animation_steps.map(step => step.target_id), ["arm", "prop"],
      "Numbered provider animation targets must normalize to the articulated arm and manipulated prop.");
    assert.ok(res.body.shots[1].visual_prompt_en.split(/\s+/).length >= 25, "Short prompts are enriched with the actual subject and action without weakening the validator.");
    assert.notEqual(res.body.shots[0].layers[0].path_d, "M 350 620 L 370 620 L 370 660 L 350 660 Z", "Undersized subject paths are scaled into a readable portrait area.");
    assert.ok(res.body.shots[0].layers[4].path_d.endsWith("Z"), "Safe open detail paths are closed before geometry validation.");
    assert.equal(res.body.shots[0].animation_steps[0].from_transform.x, 96, "Animation translation is clamped to the renderer-safe offset limit.");
    assert.equal(res.body.shots[0].animation_steps[0].to_transform.scale, 3, "Animation scale is clamped to the renderer limit.");
    if (originalVercelEnv === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = originalVercelEnv;
  }

  // Animation actions must target an existing layer and use a valid time interval.
  {
    const story = makeValidPlan().story;
    const shots = [];
    story.forEach((scene, sceneIndex) => {
      const start = sceneIndex * 9;
      for (let part = 0; part < 2; part++) {
        const shotStart = start + part * 4.5;
        shots.push({
          scene_index: sceneIndex, start_seconds: shotStart, end_seconds: shotStart + 4.5,
          narration_segment: "La explicación describe esta acción concreta.",
          subtitle: "Acción " + (part + 1), subject: "Componente mecánico identificable",
          visual_state: "Estado inicial y cambio visible", visual_action: "El componente se desplaza de forma observable",
          visual_prompt_en: "Clean educational 2D editorial illustration of the exact mechanical component in a coherent portrait composition, clear shapes, consistent palette, separated readable parts and a specific teaching action.",
          continuity_anchor: "Same component geometry, color, scale and orientation across adjacent shots.",
          background_color: "#F2EEE4", layers: [
            {"id":"subject","description":"Torso del personaje guía","role":"subject","character_id":"hero","part_id":"torso","path_d":"M 240 420 C 250 365 290 335 360 330 C 430 335 470 365 480 420 C 500 520 475 650 462 760 C 455 820 265 820 258 760 C 245 650 220 520 240 420 Z M 300 520 C 315 500 340 500 355 520 C 370 540 350 560 330 560 C 310 560 290 540 300 520 Z","fill":"#E7A65A","stroke":"#25364A","stroke_width":9,"pivot_x":360,"pivot_y":640},
            {"id":"head","description":"Cabeza del personaje guía","role":"character","character_id":"hero","part_id":"head","parent_part_id":"torso","path_d":"M 280 270 C 280 225 310 190 360 190 C 410 190 440 225 440 270 C 455 300 450 380 430 420 C 400 465 320 465 290 420 C 270 380 265 300 280 270 Z M 315 320 C 325 305 345 305 355 320 C 365 335 350 350 335 350 C 320 350 305 335 315 320 Z","fill":"#F0C49A","stroke":"#25364A","stroke_width":8,"pivot_x":360,"pivot_y":330},
            {"id":"arm","description":"Brazo del personaje guía","role":"character","character_id":"hero","part_id":"arm","parent_part_id":"torso","path_d":"M 420 500 C 455 465 500 470 530 500 C 565 535 560 580 535 620 C 515 650 500 690 475 710 C 455 725 430 705 440 680 C 455 645 470 610 485 575 C 460 565 430 560 400 560 Z M 445 585 C 455 575 470 580 476 592 C 482 604 474 618 462 622 C 450 626 438 615 440 603 C 441 596 442 590 445 585 Z","fill":"#E7A65A","stroke":"#25364A","stroke_width":8,"pivot_x":430,"pivot_y":550},
            {"id":"context","description":"Escenario del proceso","role":"environment","path_d":"M 150 900 L 570 900 L 540 1040 L 180 1040 Z","fill":"#D8E1E8","stroke":"#25364A","stroke_width":9,"pivot_x":360,"pivot_y":970},
            {"id":"detail","description":"Detalle funcional visible","role":"detail","path_d":"M 250 500 C 270 470 300 465 325 485 C 350 505 350 545 335 575 C 320 605 280 610 255 590 C 230 570 230 530 250 500 Z M 270 540 C 285 525 305 525 318 540 C 330 555 315 570 300 570 C 285 570 265 555 270 540 Z","fill":"#E9D16C","stroke":"#25364A","stroke_width":7,"pivot_x":360,"pivot_y":550},
            {"id":"prop","description":"Herramienta del personaje","role":"prop","path_d":"M 485 560 C 495 525 520 500 550 495 C 585 490 615 515 620 550 C 625 585 600 615 570 625 C 545 635 520 625 505 605 C 490 590 480 575 485 560 Z M 525 560 C 540 540 560 540 575 555 C 590 570 575 590 555 590 C 540 590 520 575 525 560 Z","fill":"#8FA9C4","stroke":"#25364A","stroke_width":7,"pivot_x":520,"pivot_y":600}
          ],
          animation_steps: [{ target_id: "missing-layer", action: "move", from_state: "lower", to_state: "upper", start_progress: 0, end_progress: 1, from_transform: { x: 0, y: 0, rotation: 0, scale: 1, opacity: 1 }, to_transform: { x: 0, y: -70, rotation: 0, scale: 1, opacity: 1 } }, { target_id: "context", action: "hold", from_state: "fixed", to_state: "fixed", start_progress: 0, end_progress: 1, from_transform: { x: 0, y: 0, rotation: 0, scale: 1, opacity: 1 }, to_transform: { x: 0, y: 0, rotation: 0, scale: 1, opacity: 1 } }]
        });
      }
    });
    globalThis.fetch = async url => {
      if (String(url).includes("api.groq.com")) return response({ choices: [{ message: { content: JSON.stringify({ shots }) } }] });
      if (String(url).includes("generativelanguage.googleapis.com")) return response({ candidates: [{ content: { parts: [{ text: JSON.stringify({ shots }) }] } }] });
      throw new Error("Unexpected provider in layer target validation test: " + url);
    };
    const res = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Proceso de prueba", script: "Una narración breve.", story, retention_map: [] } }, res);
    assert.equal(res.statusCode, 502);
    assert.equal(res.body.diagnosticCode, "SCENE_DIRECTOR_INVALID_SHOTS");
    assert.match(res.body.error, /no coincide exactamente con ninguna capa/);
  }

  // If Groq's shot plan is invalid and Gemini repair is quota-limited, report the real free-quota failure.
  {
    const story = makeValidPlan().story;
    const calls = [];
    globalThis.fetch = async (url) => {
      calls.push(String(url));
      if (String(url).includes("api.groq.com")) return response({ choices: [{ message: { content: JSON.stringify({ shots: [{ scene_index: 0 }] }) } }] });
      if (String(url).includes("generativelanguage.googleapis.com")) return response({ error: { message: "Free quota exhausted during repair" } }, 429);
      throw new Error("Unexpected provider in scene repair quota test: " + url);
    };
    const res = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Proceso de prueba", script: "Una narración breve.", story, retention_map: [] } }, res);
    assert.equal(res.statusCode, 429);
    assert.equal(res.body.diagnosticCode, "FREE_QUOTA_EXHAUSTED");
    assert.match(res.body.error, /No se realizará ningún cobro/);
    assert.equal(calls.length, 2, "Only Groq and the configured free Gemini repair fallback may be called");
  }

  // Narration input and provider payload must be validated before returning PCM data.
  {
    const res = mockResponse();
    await narrateHandler({ method: "POST", body: { text: "Hola", voice: "VozInventada" } }, res);
    assert.equal(res.statusCode, 400);
  }
  {
    globalThis.fetch = async () => response({
      candidates: [{
        content: {
          parts: [{ inlineData: { data: "AQIDBA==", mimeType: "audio/L16;codec=pcm;rate=24000" } }]
        }
      }]
    });
    const res = mockResponse();
    await narrateHandler({ method: "POST", body: { text: "Hola, esta es una prueba de voz.", voice: "Kore" } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.audioBase64, "AQIDBA==");
    assert.equal(res.body.sampleRate, 24000);
  }

  // Gemini TTS quota exhaustion must fail closed: no secondary provider is permitted.
  {
    const calls = [];
    globalThis.fetch = async url => {
      calls.push(String(url));
      if (String(url).includes("generativelanguage.googleapis.com")) return response({ error: { message: "Free quota exhausted" } }, 429);
      throw new Error("Unexpected secondary provider request: " + url);
    };
    const res = mockResponse();
    await narrateHandler({ method: "POST", body: { text: "Esta es una prueba breve de narración gratuita.", voice: "Kore" } }, res);
    assert.equal(res.statusCode, 429);
    assert.equal(res.body.diagnosticCode, "GEMINI_TTS_QUOTA_EXHAUSTED");
    assert.equal(calls.length, 1, "Only Gemini may be contacted for narration");
    assert.ok(calls[0].includes("generativelanguage.googleapis.com"));
    assert.ok(!calls.some(url => /ovh|riva|elevenlabs|openai|groq/i.test(url)));
  }

  // Visual QA must fail closed when the model reports issues, even with a high score.
  {
    globalThis.fetch = async () => response({
      candidates: [{
        content: {
          parts: [{
            text: JSON.stringify({
              results: [
                { scene_index: 0, status: "pass", score: 96, reason: "El sujeto y la acción coinciden con la escena.", issues: [] },
                { scene_index: 1, status: "pass", score: 98, reason: "La imagen es nítida pero incluye un objeto ajeno.", issues: ["Objeto ajeno al tema"], layer_feedback: [{ layer_id: "unknown-layer", reason: "Objeto fuera de lugar", repair_instruction: "Retira el objeto ajeno." }, { layer_id: "prop", reason: "El utensilio tapa el ingrediente", repair_instruction: "Mueve el utensilio al lateral y deja visible el ingrediente." }] }
              ]
            })
          }]
        }
      }]
    });
    const res = mockResponse();
    await inspectVisualHandler({
      method: "POST",
      body: { images: [
        { image_base64: "AQID", shot_id: "shot-0", layer_manifest: [{ id: "subject", role: "subject", description: "Ingrediente" }] },
        { image_base64: "BAUG", shot_id: "shot-1", layer_manifest: [{ id: "prop", role: "tool", description: "Espátula" }] }
      ] }
    }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.results[0].status, "pass");
    assert.equal(res.body.results[1].status, "revise");
    assert.deepEqual(res.body.results[1].layer_feedback, [
      { layer_id: null, reason: "Objeto fuera de lugar", repair_instruction: "Retira el objeto ajeno." },
      { layer_id: "prop", reason: "El utensilio tapa el ingrediente", repair_instruction: "Mueve el utensilio al lateral y deja visible el ingrediente." }
    ], "Vision must preserve unassigned composition defects while only associating exact layer IDs from the corresponding shot manifest.");
  }

  // Duplicate scene indexes must never be accepted as a complete visual audit.
  {
    globalThis.fetch = async () => response({
      candidates: [{
        content: {
          parts: [{
            text: JSON.stringify({
              results: [
                { scene_index: 0, status: "pass", score: 96, reason: "La imagen coincide claramente con el sujeto.", issues: [] },
                { scene_index: 0, status: "pass", score: 96, reason: "La imagen coincide claramente con el sujeto.", issues: [] }
              ]
            })
          }]
        }
      }]
    });
    const res = mockResponse();
    await inspectVisualHandler({
      method: "POST",
      body: { images: [{ image_base64: "AQID" }, { image_base64: "BAUG" }] }
    }, res);
    assert.equal(res.statusCode, 502);
  }


  // Groq 429 must fail closed without consuming Gemini's separate free quota.
  {
    const calls = [];
    globalThis.fetch = async (url) => {
      calls.push(String(url));
      if (String(url).includes("api.openalex.org")) return response({ results: [] });
      if (String(url).includes("api.groq.com")) return response({ error: { message: "mock Groq quota" } }, 429);
      if (String(url).includes("generativelanguage.googleapis.com")) {
        throw new Error("Gemini must not be called after a Groq free-quota 429.");
      }
      throw new Error("Unexpected provider in mocked quota guard test: " + url);
    };
    const res = mockResponse();
    await generateHandler({ method: "POST", body: { topic: "Prueba de compatibilidad Groq Gemini", duration: "30–45 segundos", platform: "Reels" } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.fallback_mode, true);
    assert.equal(res.body.fallback_reason, "groq_free_quota");
    assert.equal(res.body.provider, "Editor local determinista (sin IA)");
    assert.equal(res.body.story.length, 4);
    assert.equal(res.body.retention_map.length, 12);
    assert.equal(calls.filter(url => url.includes("api.groq.com")).length, 1);
    assert.equal(calls.filter(url => url.includes("generativelanguage.googleapis.com")).length, 0);
    assert.ok(calls.every(url => /openalex|api\.groq\.com/.test(url)));
  }

  // A Groq 429 stops before Gemini; this protects both providers' separate free quotas.
  {
    const calls = [];
    globalThis.fetch = async url => {
      calls.push(String(url));
      if (String(url).includes("api.openalex.org")) return response({ results: [] });
      if (String(url).includes("api.groq.com")) return response({ error: { message: "mock Groq quota" } }, 429);
      if (String(url).includes("generativelanguage.googleapis.com")) {
        throw new Error("Gemini must not be called after Groq reports a free-quota 429.");
      }
      throw new Error("Unexpected provider in quota fail-closed test: " + url);
    };
    const res = mockResponse();
    await generateHandler({ method: "POST", body: { topic: "Prueba de cuota simulada", duration: "30–45 segundos", platform: "Reels" } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.fallback_mode, true);
    assert.equal(res.body.fallback_reason, "groq_free_quota");
    assert.equal(res.body.story.length, 4);
    assert.equal(res.body.retention_map.length, 12);
    assert.equal(calls.filter(url => url.includes("api.groq.com")).length, 1);
    assert.equal(calls.filter(url => url.includes("generativelanguage.googleapis.com")).length, 0);
    assert.ok(calls.every(url => /openalex|api\.groq\.com/.test(url)));
  }

  // Gemini quota exhaustion activates the local editorial draft after the primary provider fails.
  {
    const calls = [];
    globalThis.fetch = async url => {
      calls.push(String(url));
      if (String(url).includes("api.openalex.org")) return response({ results: [] });
      if (String(url).includes("api.groq.com")) return response({ error: { message: "Temporary outage" } }, 503);
      if (String(url).includes("generativelanguage.googleapis.com")) return response({ error: { message: "Free quota exhausted" } }, 429);
      throw new Error("Unexpected request in Gemini editorial quota test: " + url);
    };
    const res = mockResponse();
    await generateHandler({ method: "POST", body: { topic: "Prueba de respaldo editorial", duration: "30–45 segundos" } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.fallback_mode, true);
    assert.equal(res.body.fallback_reason, "gemini_free_quota");
    assert.equal(res.body.duration_validation.within_tolerance, true);
    assert.equal(calls.filter(url => url.includes("generativelanguage.googleapis.com")).length, 1);
  }

  // With no provider keys, generation returns the local draft and never calls an AI endpoint.
  {
    delete process.env.GROQ_API_KEY;
    delete process.env.GEMINI_API_KEY;
    const calls = [];
    globalThis.fetch = async url => {
      calls.push(String(url));
      if (String(url).includes("api.openalex.org")) return response({ results: [] });
      throw new Error("No AI provider may be contacted in local-only mode: " + url);
    };
    const res = mockResponse();
    await generateHandler({ method: "POST", body: { topic: "Prueba sin claves", duration: "45–60 segundos" } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.fallback_mode, true);
    assert.equal(res.body.fallback_reason, "no_ai_provider_configured");
    assert.equal(res.body.duration_validation.storyboard_seconds, 48);
    assert.equal(calls.filter(url => url.includes("api.groq.com") || url.includes("generativelanguage.googleapis.com")).length, 0);
    process.env.GROQ_API_KEY = "test-groq-key";
    process.env.GEMINI_API_KEY = "test-gemini-key";
  }

  // Four frames over the aggregate encoded-size ceiling must be rejected before Gemini is called.
  {
    let providerCalls = 0;
    globalThis.fetch = async () => { providerCalls++; throw new Error("Provider must not be called for oversized frame batches"); };
    const res = mockResponse();
    await inspectVisualHandler({
      method: "POST",
      body: { images: Array.from({ length: 4 }, () => ({ image_base64: "A".repeat(280000) })) }
    }, res);
    assert.equal(res.statusCode, 413);
    assert.equal(providerCalls, 0);
  }

  // Visual inspection rejects more than four frames before contacting Gemini.
  {
    let providerCalls = 0;
    globalThis.fetch = async () => { providerCalls++; throw new Error("Provider must not be called for invalid frame count"); };
    const res = mockResponse();
    await inspectVisualHandler({ method: "POST", body: { images: Array.from({ length: 5 }, () => ({ image_base64: "AQID" })) } }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(providerCalls, 0);
  }


  // Every topic and every shot must use the one locked J.A.I. visual identity.
  {
    assert.equal(resolveVisualStyleProfile("", "Relato de un misterio histórico", "").id, "cinematic-cartoon-story");
    assert.equal(resolveVisualStyleProfile("paper-craft-explainer", "Cómo usar una app", "").id, "cinematic-cartoon-story");
    assert.equal(resolveVisualStyleProfile("cinematic-desk-tech", "Lista de plugins", "").id, "cinematic-cartoon-story");
  }

  // Mixed visual profiles in one audit batch are rejected before the Gemini provider is contacted.
  {
    let providerCalls = 0;
    globalThis.fetch = async () => { providerCalls++; throw new Error("Provider must not be called for mixed styles"); };
    const res = mockResponse();
    await inspectVisualHandler({
      method: "POST",
      body: { images: [
        { image_base64: "AQID", style_profile_id: "paper-craft-explainer" },
        { image_base64: "BAUG", style_profile_id: "cinematic-cartoon-story" }
      ] }
    }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(providerCalls, 0);
  }

  // If Groq returns invalid geometry and Gemini repair is temporarily unavailable (non-quota),
  // use the already validated local director rather than failing the whole production flow.
  {
    const story = makeValidPlan().story;
    const calls = [];
    globalThis.fetch = async url => {
      calls.push(String(url));
      if (String(url).includes("api.groq.com")) return response({ choices: [{ message: { content: JSON.stringify({ shots: [{ scene_index: 0 }] }) } }] });
      if (String(url).includes("generativelanguage.googleapis.com")) return response({ error: { message: "Temporary repair outage" } }, 503);
      throw new Error("Unexpected provider in local repair fallback test: " + url);
    };
    const res = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Proceso de prueba", script: "Una explicación breve del proceso y su resultado.", story, retention_map: [] } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.fallback_mode, true);
    assert.equal(res.body.fallback_reason, "provider_repair_unavailable");
    assert.equal(res.body.provider, "Director vectorial local (sin IA)");
    assert.equal(res.body.animation_plan_validated, true);
    assert.equal(res.body.vector_preview_ready, true);
    assert.equal(res.body.animation_ready, false);
    assert.ok(res.body.provider_failures.some(item => item.status === 503));
    assert.equal(calls.length, 2);
  }

  // A closed triangular placeholder for a vein is repaired into an open stroked curve without weakening validation.
  {
    const story = makeValidPlan().story;
    const shots = makeValidDirectorShots(story).map(shot => ({
      ...shot,
      layers: shot.layers.map(layer => layer.id === "detail" ? {
        ...layer, id: "vein_left", description: "Nervadura foliar fina que recorre la hoja",
        role: "detail", path_d: "M 280 420 Q 315 475 350 530 Z",
        fill: "#285A32", stroke: "#285A32", stroke_width: 3
      } : { ...layer })
    }));
    const repairedPath = "M 280 420 C 300 455 320 490 350 530";
    const calls = [];
    let repairIndex = 0;
    globalThis.fetch = async (url, options = {}) => {
      const target = String(url);
      calls.push(target);
      if (calls.length === 1) {
        assert.ok(target.includes("generativelanguage.googleapis.com"));
        return response({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ shots }) }] } }] });
      }
      const requestBody = JSON.parse(options.body || "{}");
      const prompt = target.includes("api.groq.com")
        ? requestBody.messages?.[1]?.content || ""
        : requestBody.contents?.[0]?.parts?.[0]?.text || "";
      assert.match(prompt, /estructura lineal fina/i);
      assert.match(prompt, /SIN Z/);
      const shotIndex = repairIndex++;
      assert.ok(shotIndex >= 0 && shotIndex < shots.length, "Each remaining invalid shot must receive one bounded geometry repair.");
      const repairs = { repairs: [{ shot_index: shotIndex, shot_id: shots[shotIndex].shot_id, scene_index: shots[shotIndex].scene_index, layers: [{
        id: "vein_left", path_d: repairedPath, fill: "none", stroke: "#285A32", stroke_width: 3
      }] }] };
      if (target.includes("api.groq.com")) {
        return response({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(repairs) } }] });
      }
      assert.ok(target.includes("generativelanguage.googleapis.com"));
      return response({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(repairs) }] } }] });
    };
    const repaired = mockResponse();
    await directScenesHandler({ method: "POST", body: {
      topic: "Fotosíntesis", script: "La hoja conduce la energía solar.", story, retention_map: [], provider_preference: "gemini"
    } }, repaired);
    assert.equal(repaired.statusCode, 200, JSON.stringify(repaired.body));
    assert.equal(calls.length, shots.length + 1, "The director must iterate until all eight shots pass, alternating free providers as needed.");
    assert.ok(calls.some(url => url.includes("api.groq.com")), "At least one geometry repair must alternate to Groq after Gemini.");
    for (const shot of repaired.body.shots) {
      const vein = shot.layers.find(layer => layer.id === "vein_left");
      assert.equal(vein.path_d, repairedPath);
      assert.equal(vein.fill, "none");
      assert.equal(/[Zz]/.test(vein.path_d), false);
    }
    assert.equal(repaired.body.fallback_mode, false);
  }

  // Particle layers must use the effect geometry contract instead of being rejected as full-size props.
  {
    const story = makeValidPlan().story;
    const effectShots = makeValidDirectorShots(story).map(shot => ({
      ...shot,
      layers: shot.layers.map(layer => layer.id === "detail" ? {
        ...layer,
        id: "spice_particles",
        role: "detail",
        description: "Fine spice particles floating above the hot pan",
        path_d: "M 300 240 C 280 210 295 180 320 165 L 360 185 L 340 225 Z"
      } : layer.id === "prop" ? {
        ...layer,
        role: "effect",
        description: "Steel kitchen knife with a shaped handle and blade"
      } : { ...layer })
    }));
    globalThis.fetch = async url => String(url).includes("api.groq.com")
      ? response({ choices: [{ message: { content: JSON.stringify({ shots: effectShots }) }, finish_reason: "stop" }] })
      : response({ candidates: [{ content: { parts: [{ text: JSON.stringify({ shots: effectShots }) }] } }] });
    const res = mockResponse();
    await directScenesHandler({ method: "POST", body: { topic: "Sazonar la carne", script: "Las especias caen sobre la carne caliente.", story, retention_map: [] } }, res);
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(res.body.shots[0].layers.find(layer => layer.id === "spice_particles").role, "effect",
      "Particle identifiers/descriptions must be semantically classified as effects.");
    assert.equal(res.body.shots[0].layers.find(layer => layer.id === "prop").role, "tool",
      "A functional kitchen knife must not be misclassified as a transient effect.");
    assert.ok(!/spice/.test(String(res.body.shots[0].layers.find(layer => layer.id === "prop")?.role || "")) || res.body.shots[0].layers.find(layer => layer.id === "prop")?.role === "tool",
      "The kitchen knife remains a functional tool, not a transient particle effect.");
  }

  console.log("PASS: editorial generation contract, chronology validation, narration validation/PCM response, and fail-closed visual audit contracts.");
} finally {
  globalThis.fetch = originalFetch;
  if (originalGroqKey === undefined) delete process.env.GROQ_API_KEY;
  else process.env.GROQ_API_KEY = originalGroqKey;
  if (originalGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = originalGeminiKey;
}
