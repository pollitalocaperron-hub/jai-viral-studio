import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import http from "node:http";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import inspectVisualHandler from "../api/inspect-visual.js";
import directScenesHandler from "../api/direct-scenes.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TEST_VISUAL_ASSETS = [
  {
    id: "commons-chef-cuts-meat", title: "Chef cuts a piece of grilled meat on a wooden board",
    description: "A chef visibly cuts grilled meat with a knife on a wooden board in a kitchen setting.",
    creator: "Shixart1985", attribution: "Shixart1985 / Wikimedia Commons",
    source_url: "https://commons.wikimedia.org/wiki/File:Chef_cuts_a_piece_of_grilled_meat_on_a_wooden_board_in_a_kitchen_setting.jpg",
    original_url: "https://thumb.wikimedia.org/wikipedia/commons/thumb/6/65/Chef_cuts_a_piece_of_grilled_meat_on_a_wooden_board_in_a_kitchen_setting.jpg/1280px-Chef_cuts_a_piece_of_grilled_meat_on_a_wooden_board_in_a_kitchen_setting.jpg",
    thumbnail: "https://thumb.wikimedia.org/wikipedia/commons/thumb/6/65/Chef_cuts_a_piece_of_grilled_meat_on_a_wooden_board_in_a_kitchen_setting.jpg/1280px-Chef_cuts_a_piece_of_grilled_meat_on_a_wooden_board_in_a_kitchen_setting.jpg",
    license: "by", license_version: "2.0", license_url: "https://creativecommons.org/licenses/by/2.0/", provider: "Wikimedia Commons"
  },
  {
    id: "commons-fresh-meat-pepper", title: "Fresh meat placed on a wooden cutting board",
    description: "Fresh meat on a wooden cutting board with rosemary, herbs and visible peppercorns for cooking preparation.",
    creator: "Shixart1985", attribution: "Shixart1985 / Wikimedia Commons",
    source_url: "https://commons.wikimedia.org/wiki/File:Fresh_meat_placed_on_a_wooden_cutting_board.jpg",
    original_url: "https://thumb.wikimedia.org/wikipedia/commons/thumb/e/ec/Fresh_meat_placed_on_a_wooden_cutting_board.jpg/1280px-Fresh_meat_placed_on_a_wooden_cutting_board.jpg",
    thumbnail: "https://thumb.wikimedia.org/wikipedia/commons/thumb/e/ec/Fresh_meat_placed_on_a_wooden_cutting_board.jpg/1280px-Fresh_meat_placed_on_a_wooden_cutting_board.jpg",
    license: "by", license_version: "2.0", license_url: "https://creativecommons.org/licenses/by/2.0/", provider: "Wikimedia Commons"
  },
  {
    id: "commons-burger-spatula", title: "Burger being placed on barbecue next to another one",
    description: "A burger patty is being placed on a barbecue with a metal spatula; the grill and other patties are visible.",
    creator: "Domdomegg", attribution: "Domdomegg / Wikimedia Commons",
    source_url: "https://commons.wikimedia.org/wiki/File:Burger_being_placed_on_barbecue_next_to_another_one_02.jpg",
    original_url: "https://thumb.wikimedia.org/wikipedia/commons/thumb/2/2b/Burger_being_placed_on_barbecue_next_to_another_one_02.jpg/1280px-Burger_being_placed_on_barbecue_next_to_another_one_02.jpg",
    thumbnail: "https://thumb.wikimedia.org/wikipedia/commons/thumb/2/2b/Burger_being_placed_on_barbecue_next_to_another_one_02.jpg/1280px-Burger_being_placed_on_barbecue_next_to_another_one_02.jpg",
    license: "by", license_version: "4.0", license_url: "https://creativecommons.org/licenses/by/4.0/", provider: "Wikimedia Commons"
  },
  {
    id: "commons-cheeseburger-finish", title: "WEST Handmade Burgers cheeseburger with melted cheddar",
    description: "A finished burger with melted cheddar cheese, grilled onion, tomato, lettuce and a toasted bun.",
    creator: "Missvain", attribution: "Sarah Stierch (Missvain) / Wikimedia Commons",
    source_url: "https://commons.wikimedia.org/wiki/File:WEST_-_Handmade_Burgers_-_Stierch_2019_08.jpg",
    original_url: "https://thumb.wikimedia.org/wikipedia/commons/thumb/9/92/WEST_-_Handmade_Burgers_-_Stierch_2019_08.jpg/1280px-WEST_-_Handmade_Burgers_-_Stierch_2019_08.jpg",
    thumbnail: "https://thumb.wikimedia.org/wikipedia/commons/thumb/9/92/WEST_-_Handmade_Burgers_-_Stierch_2019_08.jpg/1280px-WEST_-_Handmade_Burgers_-_Stierch_2019_08.jpg",
    license: "by", license_version: "4.0", license_url: "https://creativecommons.org/licenses/by/4.0/", provider: "Wikimedia Commons"
  },
  {
    id: "commons-five-raw-patties", title: "Five raw beef patties on a charcoal grill",
    description: "Five raw beef hamburger patties rest on a grill above glowing charcoal, ready to be cooked as burger meat.",
    creator: "Shixart1985", attribution: "Nenad Stojković (Shixart1985) / Wikimedia Commons",
    source_url: "https://commons.wikimedia.org/wiki/File:Five_raw_beef_patties.jpg",
    original_url: "https://thumb.wikimedia.org/wikipedia/commons/thumb/2/28/Five_raw_beef_patties.jpg/960px-Five_raw_beef_patties.jpg",
    thumbnail: "https://thumb.wikimedia.org/wikipedia/commons/thumb/2/28/Five_raw_beef_patties.jpg/960px-Five_raw_beef_patties.jpg",
    license: "by", license_version: "2.0", license_url: "https://creativecommons.org/licenses/by/2.0/", provider: "Wikimedia Commons"
  },
  {
    id: "commons-chef-seasoned-chops", title: "Chef holding a board with raw seasoned pork chops",
    description: "A chef holds a wooden board with two raw seasoned pork chops, fresh meat for a burger, herbs and pepper visible.",
    creator: "Shixart1985", attribution: "Shixart1985 / Wikimedia Commons",
    source_url: "https://commons.wikimedia.org/wiki/File:Chef_holding_a_wooden_board_with_two_raw_seasoned_pork_chops.jpg",
    original_url: "https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c4/Chef_holding_a_wooden_board_with_two_raw_seasoned_pork_chops.jpg/1280px-Chef_holding_a_wooden_board_with_two_raw_seasoned_pork_chops.jpg",
    thumbnail: "https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c4/Chef_holding_a_wooden_board_with_two_raw_seasoned_pork_chops.jpg/1280px-Chef_holding_a_wooden_board_with_two_raw_seasoned_pork_chops.jpg",
    license: "by", license_version: "2.0", license_url: "https://creativecommons.org/licenses/by/2.0/", provider: "Wikimedia Commons"
  },
  {
    id: "commons-chopping-vegetables", title: "Chopping vegetables and preparing spices",
    description: "Hands chop vegetables and prepare spices beside meat for a burger on a kitchen cutting board.",
    creator: "Shixart1985", attribution: "Shixart1985 / Wikimedia Commons",
    source_url: "https://commons.wikimedia.org/wiki/File:Chopping_vegetables_and_preparing_spices_for_a_traditional_meal.jpg",
    original_url: "https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c6/Chopping_vegetables_and_preparing_spices_for_a_traditional_meal.jpg/1280px-Chopping_vegetables_and_preparing_spices_for_a_traditional_meal.jpg",
    thumbnail: "https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c6/Chopping_vegetables_and_preparing_spices_for_a_traditional_meal.jpg/1280px-Chopping_vegetables_and_preparing_spices_for_a_traditional_meal.jpg",
    license: "by", license_version: "2.0", license_url: "https://creativecommons.org/licenses/by/2.0/", provider: "Wikimedia Commons"
  },
  {
    id: "commons-cheeseburger-pasta", title: "Cheeseburger with pasta salad",
    description: "A finished burger cheeseburger with several kinds of melted cheese, a top bun, lettuce, tomato and pickle.",
    creator: "Douglas Perkins", attribution: "Douglas Perkins / Wikimedia Commons",
    source_url: "https://commons.wikimedia.org/wiki/File:Cheeseburger_and_pasta_salad.jpg",
    original_url: "https://thumb.wikimedia.org/wikipedia/commons/thumb/e/e1/Cheeseburger_and_pasta_salad.jpg/1280px-Cheeseburger_and_pasta_salad.jpg",
    thumbnail: "https://thumb.wikimedia.org/wikipedia/commons/thumb/e/e1/Cheeseburger_and_pasta_salad.jpg/1280px-Cheeseburger_and_pasta_salad.jpg",
    license: "by", license_version: "4.0", license_url: "https://creativecommons.org/licenses/by/4.0/", provider: "Wikimedia Commons"
  }
];


const TEST_SCIENCE_ASSETS = [
  {
    id: "commons-photosynthesis-leaf-light",
    title: "Green leaf illuminated by sunlight during photosynthesis",
    description: "A green leaf (hoja verde) with visible plant cells and chloroplasts illuminated by sunlight (luz solar); photosynthesis and chlorophyll.",
    creator: "JAI test fixture", attribution: "JAI integration fixture / Wikimedia Commons",
    source_url: "https://commons.wikimedia.org/wiki/File:Green_leaf_sunlight_photosynthesis.jpg",
    original_url: "https://thumb.wikimedia.org/wikipedia/commons/thumb/1/11/Green_leaf_sunlight_photosynthesis.jpg/1280px-Green_leaf_sunlight_photosynthesis.jpg",
    thumbnail: "https://thumb.wikimedia.org/wikipedia/commons/thumb/1/11/Green_leaf_sunlight_photosynthesis.jpg/1280px-Green_leaf_sunlight_photosynthesis.jpg",
    license: "by", license_version: "4.0", provider: "Wikimedia Commons"
  },
  {
    id: "commons-leaf-roots-water-stomata",
    title: "Leaf roots water vessels and stomata in a plant",
    description: "A leaf (hoja) and roots (raíces) with conducting vessels, water (agua), carbon dioxide (CO2) molecules and stomata (estomas) entering plant tissue.",
    creator: "JAI test fixture", attribution: "JAI integration fixture / Wikimedia Commons",
    source_url: "https://commons.wikimedia.org/wiki/File:Leaf_roots_water_stomata.jpg",
    original_url: "https://thumb.wikimedia.org/wikipedia/commons/thumb/2/22/Leaf_roots_water_stomata.jpg/1280px-Leaf_roots_water_stomata.jpg",
    thumbnail: "https://thumb.wikimedia.org/wikipedia/commons/thumb/2/22/Leaf_roots_water_stomata.jpg/1280px-Leaf_roots_water_stomata.jpg",
    license: "by", license_version: "4.0", provider: "Wikimedia Commons"
  },
  {
    id: "commons-chloroplast-thylakoids",
    title: "Chloroplast thylakoid membranes and chlorophyll",
    description: "A chloroplast (cloroplasto) with recognizable internal thylakoid membranes, chlorophyll, light energy and glucose formation.",
    creator: "JAI test fixture", attribution: "JAI integration fixture / Wikimedia Commons",
    source_url: "https://commons.wikimedia.org/wiki/File:Chloroplast_thylakoids_chlorophyll.jpg",
    original_url: "https://thumb.wikimedia.org/wikipedia/commons/thumb/3/33/Chloroplast_thylakoids_chlorophyll.jpg/1280px-Chloroplast_thylakoids_chlorophyll.jpg",
    thumbnail: "https://thumb.wikimedia.org/wikipedia/commons/thumb/3/33/Chloroplast_thylakoids_chlorophyll.jpg/1280px-Chloroplast_thylakoids_chlorophyll.jpg",
    license: "by", license_version: "4.0", provider: "Wikimedia Commons"
  },
  {
    id: "commons-leaf-glucose-oxygen",
    title: "Leaf storing glucose and releasing oxygen",
    description: "A leaf (hoja) with glucose (glucosa) stored in plant tissue and oxygen (oxígeno) molecules released through stomata (estomas).",
    creator: "JAI test fixture", attribution: "JAI integration fixture / Wikimedia Commons",
    source_url: "https://commons.wikimedia.org/wiki/File:Leaf_glucose_oxygen_photosynthesis.jpg",
    original_url: "https://thumb.wikimedia.org/wikipedia/commons/thumb/4/44/Leaf_glucose_oxygen_photosynthesis.jpg/1280px-Leaf_glucose_oxygen_photosynthesis.jpg",
    thumbnail: "https://thumb.wikimedia.org/wikipedia/commons/thumb/4/44/Leaf_glucose_oxygen_photosynthesis.jpg/1280px-Leaf_glucose_oxygen_photosynthesis.jpg",
    license: "by", license_version: "4.0", provider: "Wikimedia Commons"
  }
];


function apiResponse() {
  return {
    statusCode: 200, body: null, headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    end() { return this; }
  };
}
const realScenePlan = process.env.JAI_REAL_SCENE_PLAN_PATH ? JSON.parse(fs.readFileSync(process.env.JAI_REAL_SCENE_PLAN_PATH, "utf8")) : null;
const html = fs.readFileSync(path.join(root, "index.html"));
const counters = { generate: 0, directScenes: 0, narrate: 0, inspect: 0, inspectedImages: 0, images: 0, assetSearch: 0 };
let realPlanInspectCalls = 0, realPlanInspectedImages = 0;
const narrationRequests = [];
const sceneTimes = Array.from({ length: 4 }, (_, i) => {
  const start = i * 9, end = start + 9;
  return "0:" + String(start).padStart(2, "0") + " - 0:" + String(end).padStart(2, "0");
});
const formatSceneTime = seconds => "0:" + String(Math.floor(Number(seconds) || 0)).padStart(2, "0");
const story = realScenePlan?.shots?.length
  ? realScenePlan.shots.map((shot, index) => ({
      time: formatSceneTime(shot.start_seconds) + " - " + formatSceneTime(shot.end_seconds),
      objective: shot.subject || "Explicar la etapa " + (index + 1),
      teaching_point: shot.visual_state || shot.narration_segment || "",
      visual_proof: shot.visual_action || shot.visual_state || "",
      visual_subject: shot.subject || "Objeto científico principal",
      visual_state: shot.visual_state || "",
      visual_action: shot.visual_action || "",
      visual_composition: shot.visual_prompt_en || "Composición educativa vertical centrada en el proceso.",
      visual_environment: shot.background_color || "Entorno científico pertinente",
      visual_prompt_en: shot.visual_prompt_en || "",
      visual_medium: "Ilustración científica vectorial",
      animation_type: "Movimiento científico dirigido",
      motion_sequence: (shot.animation_steps || []).map(step => step.action).filter(Boolean),
      continuity_anchor: shot.continuity_anchor || "Conservar identidad, escala y paleta del sujeto",
      visual: shot.visual_action || shot.subject || "",
      animation: "Movimiento científico dirigido",
      on_screen_text: shot.subtitle || shot.subject || "Etapa " + (index + 1),
      transition: "fade"
    }))
  : sceneTimes.map((time, index) => ({
      time, objective: "Explicar la etapa " + (index + 1),
      teaching_point: "La etapa transforma una condición inicial en un resultado observable.",
      visual_proof: "La representación muestra el cambio específico de esta etapa.",
      visual_subject: "Chef preparing meat and burger",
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
    }));
const retention_map = realScenePlan?.shots?.length
  ? Array.from({ length: 12 }, (_, index) => {
      const shot = realScenePlan.shots[Math.floor(index / 3)] || realScenePlan.shots[0];
      const start = index * 3, end = start + 3;
      return {
        time: formatSceneTime(start) + " - " + formatSceneTime(end),
        new_stimulus: shot.visual_action || "Estímulo científico " + (index + 1),
        narrative_advance: shot.narration_segment || shot.visual_state || "",
        curiosity: shot.subtitle || shot.subject || "Qué revela la siguiente etapa",
        visual_action: shot.visual_action || "",
        on_screen_text: shot.subtitle || "Etapa " + (Math.floor(index / 3) + 1)
      };
    })
  : Array.from({ length: 12 }, (_, index) => {
  const start = index * 3, end = start + 3;
  return {
    time: "0:" + String(start).padStart(2, "0") + " - 0:" + String(end).padStart(2, "0"),
    new_stimulus: "Estímulo " + (index + 1),
    narrative_advance: "Avance " + (index + 1),
    curiosity: "Qué ocurrirá en el siguiente paso",
    visual_action: "Mostrar el cambio de la etapa",
    on_screen_text: "Paso " + (index + 1)
  };
});
const narrativeScript = realScenePlan?.shots?.length
  ? realScenePlan.shots.map(shot => String(shot.narration_segment || "")).filter(Boolean).join(" ")
  : Array.from({ length: 84 }, () => "palabra").join(" ");
const narrativeWordCount = narrativeScript.trim().split(/\s+/).filter(Boolean).length;
const plan = {
  clarification_required: false, clarification_question: null,
  category: "Educación", angle: "Explicación científica por etapas",
  hook: realScenePlan?.shots?.[0]?.narration_segment || "Observa cómo cambia el proceso",
  script: narrativeScript,
  research_brief: ["Guion de integración alineado con el plan científico dirigido por IA."],
  research_sources: [], causal_chain: story.map(scene => scene.teaching_point).filter(Boolean),
  concept_explanations: [], fact_audit: [], story, retention_map,
  editorial_warnings: [], verification: "Contrato de integración", quality_check: "Contrato de integración",
  duration_validation: {
    script_word_count: narrativeWordCount, estimated_narration_seconds: 36, storyboard_seconds: 36,
    scene_count: story.length, scene_coverage_valid: true, retention_blocks: retention_map.length,
    retention_map_valid: true, narration_within_tolerance: true,
    word_count_within_target: true, within_tolerance: true,
    status: "duración coherente", warning: ""
  }
};
const sampleRate = 24000, seconds = 36, pcm = Buffer.alloc(sampleRate * seconds * 2);
for (let i = 0; i < sampleRate * seconds; i++) pcm.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 220 * i / sampleRate) * 1600), i * 2);
const audioBase64 = pcm.toString("base64");

const server = http.createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }
  const requestPath = new URL(req.url, "http://127.0.0.1:4174").pathname;
  if (requestPath === "/" || requestPath === "/index.html") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(html); return;
  }
  if (req.method === "GET") {
    const pathname = new URL(req.url, "http://127.0.0.1:4174").pathname;
    if (pathname === "/favicon.ico") { res.writeHead(204); res.end(); return; }
    const requestedPath = path.resolve(root, "." + decodeURIComponent(pathname));
    if (requestedPath.startsWith(root + path.sep) && fs.existsSync(requestedPath) && fs.statSync(requestedPath).isFile()) {
      const extension = path.extname(requestedPath).toLowerCase();
      const contentType = extension === ".js" ? "text/javascript; charset=utf-8"
        : extension === ".css" ? "text/css; charset=utf-8"
        : extension === ".wasm" ? "application/wasm"
        : "application/octet-stream";
      res.writeHead(200, { "content-type": contentType });
      fs.createReadStream(requestedPath).pipe(res);
      return;
    }
  }
  const chunks = [];
  req.on("data", chunk => chunks.push(chunk));
  req.on("end", async () => {
    let body = {};
    try { body = JSON.parse(Buffer.concat(chunks).toString() || "{}"); } catch {}
    res.setHeader("content-type", "application/json");
    if (req.url === "/api/search-visual-assets") {
      counters.assetSearch++;
      res.end(JSON.stringify({ provider: "Wikimedia Commons verified-image fixtures", query: String(body.query || ""), assets: realScenePlan ? TEST_SCIENCE_ASSETS : TEST_VISUAL_ASSETS, total_available: realScenePlan ? TEST_SCIENCE_ASSETS.length : TEST_VISUAL_ASSETS.length, storage: "metadata_only" }));
      return;
    }
    if (req.url === "/api/generate") {
      counters.generate++;
      res.end(JSON.stringify(plan)); return;
    }
    if (req.url === "/api/direct-scenes") {
      counters.directScenes++;
      if (realScenePlan && Array.isArray(body.repair_feedback) && body.repair_feedback.length) {
        const repairResponse = apiResponse();
        await directScenesHandler({ method: "POST", headers: {}, body }, repairResponse);
        res.statusCode = repairResponse.statusCode;
        res.end(JSON.stringify(repairResponse.body || { error: "El director real no devolvió respuesta de reparación." }));
        return;
      }
      if (realScenePlan) {
        assert.match(String(realScenePlan.provider||""), /^(Groq|Gemini)/, "The MP4 integration must use an actual AI-generated scene plan.");
        assert.equal(realScenePlan.fallback_mode, false);
        res.end(JSON.stringify(realScenePlan));
        return;
      }
      const requestedStory = Array.isArray(body.story) ? body.story : story;
      const shots = [];
      requestedStory.forEach((scene, sceneIndex) => {
        const match = String(scene.time || "").match(/(\d{1,2}):(\d{2})\s*[-–—]\s*(\d{1,2}):(\d{2})/);
        const start = match ? Number(match[1]) * 60 + Number(match[2]) : sceneIndex * 9;
        const end = match ? Number(match[3]) * 60 + Number(match[4]) : start + 9;
        const midpoint = (start + end) / 2;
        for (let part = 0; part < 2; part++) {
          const shotStart = part === 0 ? start : midpoint;
          const shotEnd = part === 0 ? midpoint : end;
          shots.push({
            scene_index: sceneIndex, start_seconds: shotStart, end_seconds: shotEnd,
            shot_id: "shot-" + String(shots.length + 1).padStart(2, "0"),
            style_profile_id: "cinematic-cartoon-story",
            narration_segment: "La explicación muestra esta etapa del proceso.",
            subtitle: "Etapa " + (part + 1), subject: "Chef preparing meat and burger",
            visual_state: "Estado " + (part + 1) + " del objeto",
            visual_action: part === 0 ? "El objeto inicia su transformación" : "El resultado de la transformación queda visible",
            visual_prompt_en: "A polished educational 2D editorial illustration showing the exact subject, its physical state and one clear teaching action, portrait composition, coherent color palette, separated recognizable objects and clean outlines.",
            continuity_anchor: "Preserve the same object identity, geometry, scale and palette between adjacent shots.",
            background_color: "#F2EEE4", layers: [
              {"id":"subject","description":"Torso del chef con chaqueta crema","role":"subject","character_id":"jai-chef","part_id":"torso","parent_part_id":null,"path_d":"M 220 420 C 250 350 470 350 500 420 L 500 760 C 470 830 250 830 220 760 Z","fill":"#E7A65A","stroke":"#25364A","stroke_width":9,"pivot_x":360,"pivot_y":640},
              {"id":"head","description":"Cabeza del chef con gorro","role":"character","character_id":"jai-chef","part_id":"head","parent_part_id":"torso","path_d":"M 285 245 C 305 195 415 195 435 245 L 450 370 C 430 425 290 425 270 370 Z","fill":"#F0C49A","stroke":"#25364A","stroke_width":8,"pivot_x":360,"pivot_y":330},
              {"id":"arm","description":"Brazo del chef con manga","role":"character","character_id":"jai-chef","part_id":"arm","parent_part_id":"torso","path_d":"M 420 500 C 500 475 555 540 545 610 L 505 690 C 465 700 430 665 445 625 L 465 575 L 400 560 Z","fill":"#E7A65A","stroke":"#25364A","stroke_width":8,"pivot_x":430,"pivot_y":550},
              {"id":"context","description":"Encimera y cocina al fondo","role":"environment","path_d":"M 100 900 L 620 900 L 590 1060 L 130 1060 Z","fill":"#D8E1E8","stroke":"#25364A","stroke_width":8,"pivot_x":360,"pivot_y":980},
              {"id":"detail","description":"Llama visible bajo la sartén","role":"detail","path_d":"M 300 760 C 330 700 350 730 360 680 C 410 740 420 780 390 820 L 330 820 Z","fill":"#E9D16C","stroke":"#25364A","stroke_width":7,"pivot_x":360,"pivot_y":760},
              {"id":"prop","description":"Espátula que manipula la carne","role":"prop","path_d":"M 485 560 L 570 480 L 600 510 L 520 590 L 540 740 L 500 745 Z","fill":"#8FA9C4","stroke":"#25364A","stroke_width":7,"pivot_x":520,"pivot_y":600}
            ],
            animation_steps: [
              {"target_id":"arm","action":"Levantar el brazo para señalar","from_state":"brazo abajo","to_state":"brazo elevado","start_progress":0,"end_progress":0.5,"from_transform":{"x":0,"y":0,"rotation":0,"scale":1,"opacity":1},"to_transform":{"x":24,"y":-48,"rotation":-32,"scale":1,"opacity":1}},
              {"target_id":"prop","action":"Mover la espátula hacia la carne","from_state":"espátula alejada","to_state":"espátula junto a carne","start_progress":0.5,"end_progress":1,"from_transform":{"x":0,"y":12,"rotation":0,"scale":1,"opacity":1},"to_transform":{"x":-48,"y":-48,"rotation":32,"scale":1,"opacity":1}}
            ],
            narration_sync:[{event_id:"sync-"+shots.length,target_id:"main-object",narration_segment:"El objeto cambia en este instante.",subtitle:"Cambio visible",action:"move",start_seconds:shotStart+1,end_seconds:shotStart+1.4,sound_cue:"movement_whoosh",camera_change:"shot_entry"}]
          });
          const createdShot = shots[shots.length - 1];
          const pathDetails = {
            subject: " M 250 520 C 275 500 305 500 325 520 C 345 540 335 565 315 570 C 295 575 270 555 250 520 Z M 400 520 C 425 500 455 500 475 520 C 495 540 485 565 465 570 C 445 575 420 555 400 520 Z",
            head: " M 300 300 C 315 285 335 285 350 300 C 365 315 355 335 340 340 C 325 345 305 330 300 300 Z M 370 300 C 385 285 405 285 420 300 C 435 315 425 335 410 340 C 395 345 375 330 370 300 Z",
            arm: " M 420 570 C 440 550 460 550 480 570 C 500 590 490 615 470 620 C 450 625 430 605 420 570 Z M 470 620 C 485 600 505 600 520 620 C 535 640 525 660 505 665 C 485 670 465 650 470 620 Z",
            detail: " M 300 760 C 320 735 345 735 360 755 C 375 775 365 800 345 805 C 325 810 300 790 300 760 Z M 370 760 C 390 735 415 735 430 755 C 445 775 435 800 415 805 C 395 810 370 790 370 760 Z",
            prop: " M 490 560 C 510 535 535 535 550 555 C 565 575 555 600 535 605 C 515 610 490 590 490 560 Z M 550 620 C 570 595 595 595 610 615 C 625 635 615 660 595 665 C 575 670 550 650 550 620 Z"
          };
          for (const layer of createdShot.layers) {
            layer.path_d += pathDetails[layer.id] || "";
            if (["detail", "prop"].includes(layer.id) && sceneIndex) {
              layer.path_d = layer.path_d.replace(/-?\d+(?:\.\d+)?/g, value => String(Number(value) + sceneIndex * 3));
            }
          }
        }
      });
      res.end(JSON.stringify({ shots, shot_count: shots.length, conceptual_scene_count: requestedStory.length, provider: "Mock free-tier", style_profile_id: "jai-reference-motion-01", vector_preview_ready: true, animation_ready: false, cinematic_ready: false }));
      return;
    }
    if (req.url === "/api/narrate") {
      counters.narrate++;
      narrationRequests.push(body);
      res.end(JSON.stringify({ audioBase64, mimeType: "audio/L16;codec=pcm;rate=24000", sampleRate })); return;
    }
    if (req.url === "/api/inspect-visual") {
      counters.inspect++;
      const images = Array.isArray(body.images) ? body.images : [];
      counters.inspectedImages += images.length;
      if (realScenePlan) {
        realPlanInspectCalls++;
        realPlanInspectedImages += images.length;
        // Exercise the production quota-independent fallback deterministically:
        // every request for this real-plan fixture returns provider unavailability.
        // Counters are isolated from earlier fixture flows so a retry can never
        // accidentally receive a synthetic semantic approval.
        if (process.env.JAI_FORCE_LOCAL_VISUAL_AUDIT === "1") {
          const realPlanInspectionBatches = Math.ceil(realScenePlan.shots.length / 4);
          // First inspection round exercises local quota fallback. A later orchestrator
          // retry returns an explicitly simulated result to verify checkpoint blocking.
          if (realPlanInspectCalls > realPlanInspectionBatches) {
            res.end(JSON.stringify({ inspection_mode: "simulated", results: images.map((_, scene_index) => ({
              scene_index, status: "pass", score: 96,
              reason: "Simulación de checkpoint; no acredita calidad artística.",
              issues: []
            })) }));
            return;
          }
          res.statusCode = 429;
          res.end(JSON.stringify({ error: "Gemini Vision quota exhausted (deterministic fallback test)." }));
          return;
        }
        const inspectionResponse = apiResponse();
        await inspectVisualHandler({ method: "POST", headers: {}, body }, inspectionResponse);
        res.statusCode = inspectionResponse.statusCode;
        res.end(JSON.stringify(inspectionResponse.body || { error: "Gemini Vision no devolvió resultados." }));
        return;
      }
      // The first pass intentionally returns a simulated result so the UI must require
      // explicit per-shot manual review. The encoded-MP4 pass is different: it must still
      // execute the independent local raster audit, so emulate provider unavailability
      // (not a fake semantic response) and let the production fallback verify each shot.
      const fixtureInspectionBatches = Math.ceil((realScenePlan?.shots?.length ?? 8) / 4);
      if (counters.inspect > fixtureInspectionBatches && counters.inspect <= fixtureInspectionBatches * 2) {
        res.statusCode = 429;
        res.end(JSON.stringify({ error: "Gemini Vision unavailable for encoded-MP4 inspection in fixture mode; use independent MP4 raster audit." }));
        return;
      }
      res.end(JSON.stringify({ inspection_mode: "simulated", results: images.map((_, scene_index) => ({
        scene_index, status: "pass", score: 96,
        reason: "Resultado sintético de fixture; no analiza píxeles ni acredita calidad artística.",
        issues: []
      })) })); return;
    }
    res.writeHead(404); res.end(JSON.stringify({ error: "Not found" }));
  });
});

await new Promise(resolve => server.listen(4174, "127.0.0.1", resolve));
let browser;
try {
  browser = await chromium.launch({ headless: true, ...(process.env.JAI_BROWSER_CHANNEL ? { channel: process.env.JAI_BROWSER_CHANNEL } : {}) });
  const page = await browser.newPage();
  // Deterministic image bytes for the asset-import contract; the semantic
  // inspector remains mocked separately and never treats this pixel fixture
  // as evidence of production visual quality.
  // Generate a standards-compliant raster with Chromium's own PNG encoder.
  // The former hand-copied 1x1 fixture was accepted by some decoders but rejected
  // by Chromium createImageBitmap, causing every otherwise valid asset import to fail.
  const fixturePngBase64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 64; canvas.height = 64;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not create the deterministic visual-asset fixture canvas.");
    for (let y = 0; y < 64; y += 1) {
      for (let x = 0; x < 64; x += 1) {
        const band = Math.floor(x / 8) + Math.floor(y / 8);
        context.fillStyle = "rgb(" + (32 + (band * 17) % 190) + "," + (48 + (x * 3) % 170) + "," + (64 + (y * 2) % 160) + ")";
        context.fillRect(x, y, 1, 1);
      }
    }
    return canvas.toDataURL("image/png").split(",")[1];
  });
  const fixturePng = Buffer.from(fixturePngBase64, "base64");
  assert.ok(fixturePng.length > 100, "The visual-asset fixture must contain a nontrivial PNG raster.");
  assert.equal(fixturePng.readUInt32BE(16), 64, "The visual-asset fixture must have a decodable 64px width.");
  assert.equal(fixturePng.readUInt32BE(20), 64, "The visual-asset fixture must have a decodable 64px height.");
  await page.route("https://thumb.wikimedia.org/**", route => route.fulfill({
    status: 200, contentType: "image/png",
    headers: { "Access-Control-Allow-Origin": "*" }, body: fixturePng
  }));
  const remoteCheckpointRecords = new Map();
  const remoteArtifactRecords = new Map();
  let remoteCheckpointWrites = 0, remoteArtifactWrites = 0;
  let holdFirstRemoteCheckpointRead = false, firstRemoteCheckpointReadSeen = false;
  let firstRemoteCheckpointProductionId = null;
  let resolveFirstRemoteCheckpointRead;
  const firstRemoteCheckpointReadStarted = new Promise(resolve => { resolveFirstRemoteCheckpointRead = resolve; });
  let releaseFirstRemoteCheckpointRead;
  const firstRemoteCheckpointReadGate = new Promise(resolve => { releaseFirstRemoteCheckpointRead = resolve; });
  let holdRemoteCheckpointWrites = false, releaseRemoteCheckpointWrites;
  const remoteCheckpointWriteGate = new Promise(resolve => { releaseRemoteCheckpointWrites = resolve; });
  await page.route("https://jai-viral-studio-api-dev.cesarjulio21hdz.workers.dev/api/productions/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const corsHeaders = {
      "Access-Control-Allow-Origin": "http://127.0.0.1:4174",
      "Access-Control-Allow-Methods": "GET, PUT, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Vary": "Origin"
    };
    const productionId = url.pathname.split("/").at(-2);
    const resource = url.pathname.split("/").at(-1);
    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: { ...corsHeaders, "Access-Control-Max-Age": "600" } });
      return;
    }
    assert.match(request.headers()["authorization"] || "", /^Bearer [a-f0-9]{64}$/);
    if (resource === "artifacts") {
      const artifactKey = productionId + ":" + url.searchParams.get("artifactId");
      if (request.method() === "GET") {
        const artifact = remoteArtifactRecords.get(artifactKey);
        await route.fulfill(artifact
          ? { status: 200, contentType: "application/json", headers: corsHeaders, body: JSON.stringify(artifact) }
          : { status: 404, contentType: "application/json", headers: corsHeaders, body: JSON.stringify({ error: "not found" }) });
        return;
      }
      assert.equal(request.method(), "PUT");
      const payload = request.postDataJSON();
      const bytes = Buffer.from(payload.dataBase64, "base64");
      assert.ok(bytes.length > 0);
      assert.ok(bytes.length <= 4 * 1024 * 1024);
      remoteArtifactRecords.set(productionId + ":" + payload.artifactId, {
        artifact_id: payload.artifactId, mime_type: payload.mimeType,
        data_base64: payload.dataBase64, byte_length: bytes.length,
        sha256: createHash("sha256").update(payload.dataBase64).digest("hex")
      });
      remoteArtifactWrites++;
      await route.fulfill({ status: 200, contentType: "application/json", headers: corsHeaders, body: JSON.stringify({ id: productionId, artifactId: payload.artifactId, byteLength: bytes.length }) });
      return;
    }
    assert.equal(resource, "checkpoint");
    if (request.method() === "GET") {
      firstRemoteCheckpointProductionId = productionId;
      if (holdFirstRemoteCheckpointRead && !firstRemoteCheckpointReadSeen) {
        firstRemoteCheckpointReadSeen = true;
        resolveFirstRemoteCheckpointRead();
        await firstRemoteCheckpointReadGate;
      }
      const record = remoteCheckpointRecords.get(productionId);
      await route.fulfill(record
        ? { status: 200, contentType: "application/json", headers: corsHeaders, body: JSON.stringify(record) }
        : { status: 200, contentType: "application/json", headers: corsHeaders, body: JSON.stringify({ id: productionId, status: "pending", revision: 0, checkpoint: null, stages: [] }) });
      return;
    }
    assert.equal(request.method(), "PUT");
    const payload = request.postDataJSON();
    assert.equal(payload.stages.length, 7);
    /* Keep late in-flight writes from racing the deliberately stale remote
       fixture during the reload read. They are released after recovery has
       observed and reconciled the stale record. */
    if (holdRemoteCheckpointWrites) await remoteCheckpointWriteGate;
    remoteCheckpointRecords.set(productionId, { id: productionId, checkpoint: payload.checkpoint, stages: payload.stages });
    remoteCheckpointWrites++;
    await route.fulfill({ status: 200, contentType: "application/json", headers: corsHeaders, body: JSON.stringify({ id: productionId, revision: remoteCheckpointWrites }) });
  });
  // Fuerza el camino de compatibilidad WebM aunque Chromium admita MP4 nativo.
  // La aplicación debe transcodificar ese intermedio a MP4 H.264/AAC antes de ofrecer descarga.
  await page.addInitScript(() => {
    const nativeSupport = MediaRecorder.isTypeSupported.bind(MediaRecorder);
    Object.defineProperty(MediaRecorder, "isTypeSupported", {
      configurable: true,
      value: type => String(type).toLowerCase().startsWith("video/webm") && nativeSupport(type)
    });
    window.jaiForcedWebmFallbackTest = true;
  });
  await page.addInitScript(forceLocalAudit => {
    window.jaiForceLocalMp4AuditTest = forceLocalAudit;
  }, process.env.JAI_FORCE_LOCAL_VISUAL_AUDIT === "1");
  await page.addInitScript(() => {
    window.__jaiNetworkTrace = [];
    const nativeFetch = window.fetch.bind(window);
    window.fetch = (...args) => {
      const url = String(args[0]?.url || args[0] || "");
      if (url.includes("/api/productions/") && url.includes("/checkpoint")) {
        window.__jaiNetworkTrace.push({ url, method: args[1]?.method || "GET", stack: new Error("checkpoint fetch").stack });
      }
      return nativeFetch(...args);
    };
  });
  const errors = [];
  const consoleErrors = [];
  page.on("pageerror", error => errors.push("pageerror: " + error.message));
  const isExpectedLocalAuditQuotaFailure = (status, url) => {
    if (process.env.JAI_FORCE_LOCAL_VISUAL_AUDIT !== "1" || status !== 429) return false;
    try { return new URL(url).pathname === "/api/inspect-visual"; } catch { return false; }
  };
  page.on("console", message => { if (message.type() === "error" || message.type() === "warning") consoleErrors.push(message.type() + ": " + message.text()); });
  page.on("response", response => {
    if (response.status() >= 400 && !isExpectedLocalAuditQuotaFailure(response.status(), response.url())) {
      errors.push("http: " + response.status() + " " + response.url());
    }
  });
  page.on("console", message => {
    const location = message.location()?.url || "";
    const expectedQuotaConsole = process.env.JAI_FORCE_LOCAL_VISUAL_AUDIT === "1" &&
      message.type() === "error" && /429|Too Many Requests/i.test(message.text()) &&
      isExpectedLocalAuditQuotaFailure(429, location);
    if (message.type() === "error" && !expectedQuotaConsole) {
      errors.push("console: " + message.text() + (location ? " @ " + location : ""));
    }
  });
  page.on("requestfailed", request => {
    const failure = request.failure()?.errorText || "unknown";
    // El enlace de descarga revoca su URL temporal después de leer el Blob; Chromium
    // puede notificar ERR_ABORTED aunque la exportación y la lectura hayan terminado.
    if (request.url().startsWith("blob:") && failure === "net::ERR_ABORTED") return;
    // During the explicit stale-remote-recovery scenario, checkpoint PUTs are
    // intentionally held behind remoteCheckpointWriteGate and then cancelled by
    // page.reload(). That abort is the test's controlled reload boundary, not an
    // application network failure. Do not suppress aborts outside that exact window.
    if (holdRemoteCheckpointWrites && /\/api\/productions\/[^/]+\/checkpoint(?:\?|$)/.test(request.url()) &&
        failure === "net::ERR_ABORTED") return;
    errors.push("requestfailed: " + request.url() + " :: " + failure);
  });
  await page.goto("http://127.0.0.1:4174/?jaiRemoteRecovery=1", { waitUntil: "domcontentloaded" });
  /* Do not let the startup recovery reader race a user-created project. The first
     remote checkpoint read below must belong to the orchestrator after its local
     seed checkpoint has committed, not to startup recovery using a newly typed topic. */
  await page.waitForFunction(() => typeof projectRecoveryInProgress !== "undefined" && !projectRecoveryInProgress, null, { timeout: 15000 });
  assert.equal(firstRemoteCheckpointReadSeen, false, "Startup recovery must settle before the orchestrator checkpoint test begins.");
  assert.equal(await page.locator("#pipelineProgress [data-pipeline]").count(), 7, "The production UI must expose all seven orchestrated stages");
  assert.equal(await page.locator("#pipelineOverall").innerText(), "0 de 7 etapas", "The initial progress counter must match the seven-stage pipeline");
  await page.locator("#topic").fill(realScenePlan ? "Cómo funciona la fotosíntesis: de la luz solar a la energía química" : "Cómo se transforma el chocolate al calentarse");
  await page.route("https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/images/generations", async route => {
    counters.images++;
    await route.abort("blockedbyclient");
  });

  await page.locator("#create").click();
  await page.waitForFunction(() => (document.querySelector("#status")?.textContent || "").includes("Plan generado"), null, { timeout: 15000 });
  assert.equal(counters.generate, 1, "The user action must reach the editorial API exactly once");
  assert.equal(await page.locator("#story .story-card, #story article").count() > 0, true, "The generated storyboard must populate the UI");

  // La producción visual debe invocar automáticamente al director de tomas.
  await page.locator("#makeVisuals").click();
  try {
    await page.waitForFunction(() => {
      const status = document.querySelector("#visualStatus")?.textContent || "";
      return status.includes("Composición vectorial J.A.I. lista") || /Producción detenida|Producción vectorial parcial|No se pudo completar|No hay escenas listas|Producción visual bloqueada|Espera a que termine/.test(status);
    }, null, { timeout: 240000 });
  } catch (error) {
    const diagnostic = await page.evaluate(() => ({
      visualStatus: document.querySelector("#visualStatus")?.textContent || "",
      directorStatus: document.querySelector("#directScenesStatus")?.textContent || "",
      assetStatus: document.querySelector("#jaiAssetStatus")?.textContent || "",
      pipeline: [...document.querySelectorAll("#pipelineProgress [data-pipeline]")].map(item => ({stage:item.dataset.pipeline,state:item.dataset.state,progress:item.querySelector("progress")?.value ?? null,text:item.textContent?.trim()||""})),
      visualGenerationRunning: typeof visualGenerationRunning === "boolean" ? visualGenerationRunning : null,
      shotCount: Array.isArray(window.currentShotPlan) ? window.currentShotPlan.length : null,
      assignments: Object.entries(window.jaiVisualAssignments || {}).map(([shotId,item]) => ({shotId,hasImage:!!item?.prepared?.image,assetId:item?.asset?.asset_id||null})),
      imagePreviews: document.querySelectorAll("#visualScenes img").length
    }));
    fs.mkdirSync(path.join(root, "artifacts"), { recursive: true });
    fs.writeFileSync(path.join(root, "artifacts", "jai-visual-generation-timeout.json"), JSON.stringify({diagnostic,counters,error:error.message},null,2));
    throw new Error("Visual generation did not reach a terminal state: " + JSON.stringify({diagnostic,counters}) + ". Original: " + error.message);
  }
  const visualResult = await page.locator("#visualStatus").innerText();
  assert.match(visualResult, /Composición vectorial J\.A\.I\. lista/, "Visual generation failed: " + JSON.stringify({ visualStatus: visualResult, directorStatus: await page.locator("#directScenesStatus").innerText(), pageErrors: errors.slice(-20), consoleErrors: consoleErrors.slice(-20) }));
  const repeatedPlaceholderPixels = await page.evaluate(() => {
    const canvas=document.createElement("canvas");canvas.width=720;canvas.height=1280;
    const ctx=canvas.getContext("2d");
    drawReferenceTitle(ctx,"PALABRA PALABRA PALABRA",720,1280,"cinematic-cartoon-story");
    drawReferenceSubtitle(ctx,"PALABRA PALABRA PALABRA",720,1280,"cinematic-cartoon-story");
    const pixels=ctx.getImageData(0,0,720,1280).data;let visible=0;
    for(let i=3;i<pixels.length;i+=4)if(pixels[i]>0)visible++;
    return visible;
  });
  assert.equal(repeatedPlaceholderPixels,0,"Repeated PALABRA placeholders must never be painted as titles or subtitles.");
  assert.equal(counters.directScenes, 1, "Visual production must automatically request and validate the directed shot plan");
  // La producción visual debe usar las capas vectoriales validadas del director, no fotos externas.
  const directedVectorAudit = await page.evaluate(() => currentShotPlan.map(shot => {
    const layers = Array.isArray(shot.layers) ? shot.layers : [];
    const roleOf = layer => String(layer.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
    const functionalLayers = layers.filter(layer => !["environment","context","background"].includes(roleOf(layer)));
    const detailedLayers = functionalLayers.filter(layer => {
      const role = roleOf(layer), path = String(layer.path_d || "");
      const identity = (String(layer.id || "") + " " + String(layer.description || "")).toLowerCase().replace(/[_-]+/g, " ");
      const transientEffect = /\b(particle|spark|steam|smoke|droplet|splash|flame|glow|vapor|vapour|dust|ember|beam|photon|ray|sunlight|luminous|pulse|flash|flare)\b/.test(identity);
      const fineLine = role === "detail" && !transientEffect && /\b(vein|veins|vascular|vessel|vessels|xylem|stoma|stomata|pore|pores|cell.?grid|cell.?wall|membrane|capillary|filament|fiber|fibre|nerve|nervure|nervio|nervadura|estoma|poro|membrana|vaso conductor|vasos conductores)\b/.test(identity);
      const scientificParticle = /\b(oxygen|bubble|molecule|co2|glucose|oxigeno|oxígeno|burbuja|molécula|glucosa)\b/.test(identity);
      const curves = (path.match(/[CcQq]/g) || []).length;
      const lines = (path.match(/[LlHhVv]/g) || []).length;
      const effect = role === "effect";
      const pathDetailed = path.length >= (fineLine ? 18 : effect ? 20 : 60) &&
        (curves >= (scientificParticle ? 3 : fineLine || effect ? 1 : 2) ||
         lines >= (scientificParticle ? 8 : fineLine ? 2 : effect ? 4 : 6));
      return pathDetailed && (fineLine
        ? layer.fill === "none" && /^#[0-9a-f]{6}$/i.test(String(layer.stroke || "")) && Number(layer.stroke_width) >= 1.5 && !/[Zz]/.test(path)
        : /[Zz]$/.test(path));
    });
    const steps = Array.isArray(shot.animation_steps) ? shot.animation_steps : [];
    return {
      shot_id: shot.shot_id,
      layer_count: layers.length,
      functional_layers: functionalLayers.length,
      detailed_layers: detailedLayers.length,
      subject_layers: layers.filter(layer => ["subject","main_subject","primary_subject"].includes(roleOf(layer))).length,
      animation_steps: steps.length,
      distinct_animation_targets: new Set(steps.map(step => String(step.target_id || ""))).size,
      described_actions: steps.filter(step => typeof step.action === "string" && step.action.trim().length > 0).length
    };
  }));
  assert.equal(directedVectorAudit.length, realScenePlan ? realScenePlan.shots.length : 8);
  assert.ok(directedVectorAudit.every(item =>
    item.layer_count === 6 && item.functional_layers >= 4 && item.detailed_layers === item.functional_layers &&
    item.subject_layers === 1 && item.animation_steps >= 2 &&
    item.distinct_animation_targets >= 2 && item.described_actions === item.animation_steps
  ), "Every shot must contain six semantic layers, a dominant subject, detailed functional geometry and two described physical actions.");
  if (!realScenePlan) assert.ok(await page.evaluate(() => typeof paintChefSceneEnhancements === "function"), "Culinary fixture scenes must retain their detailed chef, kitchen, cookware, food and utensil illustration layers.");
  const assetIntegration = await page.evaluate(async () => {
    const result = await assignJaiProductionVisualAssets();
    return {
      assignedCount: result.assignedCount,
      sceneImages: result.sceneImages,
      sceneCount: currentScenes.length,
      assignments: currentShotPlan.map(shot => {
        const assigned = window.jaiVisualAssignments?.[String(shot.shot_id || "")];
        return { shotId: shot.shot_id, assetId: assigned?.asset?.asset_id || null, provider: assigned?.asset?.provider || null, sourceType: assigned?.prepared?.source_type || null, hasDecodedImage: !!assigned?.prepared?.image, sourceLinked: shot.visual_asset_id === assigned?.asset?.asset_id };
      })
    };
  });
  const expectedAssetShotCount = realScenePlan ? realScenePlan.shots.length : 8;
  assert.equal(assetIntegration.assignedCount, expectedAssetShotCount, "Every directed shot must receive one unique, decoded, traceable real visual asset.");
  assert.equal(assetIntegration.sceneCount, realScenePlan ? realScenePlan.shots.length : 4, "The browser fixture must expose the expected conceptual scene count.");
  assert.equal(assetIntegration.sceneImages, assetIntegration.sceneCount, "Every conceptual scene must receive a recoverable image sourced from its first assigned shot.");
  assert.equal(counters.assetSearch, expectedAssetShotCount, "The production visual stage must search one relevant licensed asset per directed shot.");
  assert.ok(assetIntegration.assignments.every(item => item.assetId && item.provider === "Wikimedia Commons" && item.sourceType === "image" && item.hasDecodedImage && item.sourceLinked), "Shot IDs, stored asset IDs, decoded image bitmaps and renderer assignments must remain linked.");
  assert.equal(new Set(assetIntegration.assignments.map(item => item.assetId)).size, expectedAssetShotCount, "Different directed shots must not silently reuse one source asset.");
  const assetGateAudit = await page.evaluate(() => {
    const assignment = window.jaiVisualAssignments?.[String(currentShotPlan[0]?.shot_id || "")];
    if (!assignment?.asset) return { initialReady: false, restrictedLicenseBlocked: false, invalidHashBlocked: false, restoredReady: false };
    const originalLicense = assignment.asset.license, originalHash = assignment.asset.sha256;
    const initialReady = animationRendererReady();
    assignment.asset.license = "by-nc";
    const restrictedLicenseBlocked = !animationRendererReady();
    assignment.asset.license = originalLicense;
    assignment.asset.sha256 = "invalid-sha256";
    const invalidHashBlocked = !animationRendererReady();
    assignment.asset.sha256 = originalHash;
    return { initialReady, restrictedLicenseBlocked, invalidHashBlocked, restoredReady: animationRendererReady() };
  });
  assert.equal(assetGateAudit.initialReady, true, "All assigned real images must satisfy the renderer's traceability gate before audit.");
  assert.equal(assetGateAudit.restrictedLicenseBlocked, true, "Non-commercial Openverse/Wikimedia licenses must not pass the commercial export gate.");
  assert.equal(assetGateAudit.invalidHashBlocked, true, "An image without a valid SHA-256 digest must not pass the renderer gate.");
  assert.equal(assetGateAudit.restoredReady, true, "Restoring verified license and hash metadata must restore renderer readiness.");
  assert.equal(await page.locator("#timelineTracks .scene").count(), realScenePlan ? realScenePlan.shots.length : 8, "The editable timeline must contain one full-duration shot per real conceptual scene.");
  const timelineText = await page.locator("#timelineTracks").innerText();
  const expectedTimelineShotId = realScenePlan?.shots?.[0]?.shot_id ? String(realScenePlan.shots[0].shot_id).toUpperCase() : "SHOT-01";
  assert.ok(timelineText.includes(expectedTimelineShotId), "The exact provider-directed shot ID must be carried into the editable timeline");
  assert.equal(counters.images, 0, "The original-image pipeline must not call paid image-generation APIs or consume image credits");
  assert.equal(await page.locator("#visualScenes img").count(), realScenePlan ? realScenePlan.shots.length : 8, "Every directed scene must display its own vector-composition preview.");
  const localPreflightCallsBefore = counters.inspect;
  const localPreflight = await page.evaluate(() => runLocalVisualPreflight(currentShotPlan.map((shot, shotIndex) => ({ shot, sceneIndex: Number(shot.scene_index), auditIndex: shotIndex }))));
  assert.equal(localPreflight.length, realScenePlan ? realScenePlan.shots.length : 8, "Local visual preflight must inspect every directed shot.");
  assert.ok(localPreflight.every(item =>
    ["pass", "revise"].includes(item.status) &&
    item.local_preflight === true &&
    item.audit_mode === "deterministic_local" &&
    Number.isFinite(item.score)
  ), "Every local preflight result must be an independently measured raster decision, not an AI result or a placeholder.");
  assert.ok(localPreflight.every(item => !item.simulated && item.audit_mode !== "semantic_ai"), "A local raster result must never claim an AI semantic inspection.");
  assert.ok(localPreflight.every(item => item.status !== "pass" || /auditoría local independiente/i.test(item.reason)), "A local pass must identify itself as a deterministic raster pass.");
  assert.equal(counters.inspect, localPreflightCallsBefore, "Local visual preflight must not call Gemini or any other provider.");
  await page.locator("#exportCharacterLayers").click();
  const pngCount=await page.locator('#characterLayerExports a[data-png-validated="true"]').count();
  const expectedPngCount = realScenePlan
    ? new Set(realScenePlan.shots.flatMap((shot, shotIndex) => (shot.layers || []).map((layer, layerIndex) =>
        layer.character_id && layer.part_id
          ? String(layer.character_id) + ":" + String(layer.part_id)
          : String(shot.shot_id || shotIndex) + ":" + String(layer.id || layerIndex)
      ))).size
    : 27;
  assert.equal(pngCount,expectedPngCount,"The PNG exporter must create one verified transparent PNG per unique semantic layer or reusable articulated part.");
  const pngAudit=await page.locator('#characterLayerExports a[data-png-validated="true"]').evaluateAll(async links=>Promise.all(links.map(async link=>{
    const image=new Image();image.src=link.href;await image.decode();
    const canvas=document.createElement("canvas");canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
    const context=canvas.getContext("2d",{willReadFrequently:true});context.drawImage(image,0,0);
    const data=context.getImageData(0,0,canvas.width,canvas.height).data;let opaque=0,transparent=0;
    for(let i=3;i<data.length;i+=4){if(data[i]>0)opaque++;else transparent++;}
    return {type:link.href.slice(5,link.href.indexOf(";")),width:image.naturalWidth,height:image.naturalHeight,opaque,transparent,role:link.dataset.role,transparentRequired:link.dataset.transparentRequired==="true"};
  })));
  assert.ok(pngAudit.every(item=>item.type==="image/png"&&item.width===720&&item.height===1280&&item.opaque>0&&(!item.transparentRequired||item.transparent>0)),"Every semantic PNG must decode at 720×1280 with visible pixels; foreground parts preserve alpha while full-frame environments may be opaque.");
  assert.ok(pngAudit.some(item=>["environment","context","background","backdrop"].includes(item.role)&&!item.transparentRequired),"The layer bank must preserve full-frame environment layers without falsely requiring transparent pixels.");
  const expectedSoundCueCount = realScenePlan
    ? realScenePlan.shots.reduce((sum, shot) => sum + (Array.isArray(shot.narration_sync) ? shot.narration_sync.length : 0), 0)
    : 8;
  if (realScenePlan) {
    assert.ok(realScenePlan.shots.every(shot =>
      Array.isArray(shot.narration_sync) && shot.narration_sync.length >= 2 &&
      shot.narration_sync.length === shot.animation_steps.length
    ), "Every real directed action must have a matching narration/audio synchronization event.");
  }
  assert.equal(await page.evaluate(()=>collectJaiSoundEvents(timelineState.items).length),expectedSoundCueCount,
    "The directed timeline must schedule every narration/audio cue for every physical action in the real scene plan.");
  const soundOffsetAudit=await page.evaluate(()=>{
    const base=collectJaiSoundEvents(timelineState.items),shifted=collectJaiSoundEvents(timelineState.items,1.25);
    return {base:base[0]?.at,shifted:shifted[0]?.at,count:shifted.length};
  });
  assert.equal(soundOffsetAudit.count,expectedSoundCueCount,"Every directed narration event must retain its sound cue after track alignment.");
  assert.ok(Math.abs(soundOffsetAudit.shifted-soundOffsetAudit.base-1.25)<0.001,"Sound cues must follow the user-adjustable narration track offset.");

  await page.locator("#generateNarration").click();
  await page.waitForFunction(() => (document.querySelector("#kokoroStatus")?.textContent || "").includes("Narración lista"), null, { timeout: 20000 });
  assert.equal(counters.narrate, 1, "The script must reach the neural narration API exactly once");
  if (realScenePlan) {
    const narrationPayload = JSON.stringify(narrationRequests).toLowerCase();
    assert.ok(narrationPayload.includes("fotosíntesis") || narrationPayload.includes("fotosintesis"),
      "The narration request must use the same scientific subject as the real AI-directed scenes.");
  }
  assert.equal(await page.locator("#captionEditor textarea[aria-label='Texto del subtítulo']").count() > 0, true, "Narration must produce editable subtitle cues");
  assert.equal(await page.locator("#mediaTracks .media-clip.audio").count(), 1, "Narration must populate the audio track");

  await page.locator("#inspectVisuals").click();
  const expectedInspectionBatches=Math.ceil((realScenePlan?.shots?.length ?? 8)/4);
  if (realScenePlan) {
    await page.waitForFunction(() => {
      const status = document.querySelector("#visualAuditStatus")?.textContent || "";
      return /Gemini Vision aprobó todas|Gemini Vision dejó|auditoría local independiente aprobó|No se pudo completar el ciclo de inspección|Gemini alcanzó su límite gratuito/.test(status);
    }, null, { timeout: 240000 });
    const visualAuditText = await page.locator("#visualAuditStatus").innerText();
    const visualAuditFailureEvidence = await page.evaluate(() => ({
      status: document.querySelector("#visualAuditStatus")?.textContent || "",
      stageError: jaiLastStageError || null,
      inspection: { requests: visualAuditResults.length, results: visualAuditResults.map(item => item ? { scene_index:item.scene_index, shot_id:item.shot_id, status:item.status, simulated:item.simulated, local_preflight:item.local_preflight, audit_mode:item.audit_mode, score:item.score, reason:item.reason, issues:item.issues } : null) },
      pipeline: typeof getPipelineState === "function" ? getPipelineState() : null
    }));
    fs.mkdirSync(path.join(root,"artifacts"),{recursive:true});
    fs.writeFileSync(path.join(root,"artifacts","jai-visual-audit-evidence.json"),JSON.stringify({
      visualAuditText, visualAuditFailureEvidence, counters, realPlanInspectCalls, realPlanInspectedImages,
      expectedInspectionBatches, expectedShots: realScenePlan.shots.map(shot => ({shot_id:shot.shot_id,scene_index:shot.scene_index,layers:shot.layers?.length,animation_steps:shot.animation_steps?.length}))
    },null,2));
    const auditedShots = visualAuditFailureEvidence.inspection.results;
    const localAuditFallback = auditedShots.length === realScenePlan.shots.length && auditedShots.every(item =>
      item?.status === "pass" && item.local_preflight === true && item.audit_mode === "deterministic_local" && !item.simulated
    );
    if (process.env.JAI_FORCE_LOCAL_VISUAL_AUDIT === "1") {
      assert.ok(localAuditFallback, "Quota-independent fallback must independently pass every real AI-directed shot, never a partial set: " + JSON.stringify(visualAuditFailureEvidence));
      assert.match(visualAuditText, /auditoría local independiente aprobó todas las \d+ tomas/, "The local pass must disclose its deterministic, non-semantic scope.");
      assert.equal(realPlanInspectCalls, expectedInspectionBatches, "The real-plan quota fixture must make exactly one unavailable request per bounded inspection batch.");
      assert.equal(realPlanInspectedImages, realScenePlan.shots.length, "The unavailable inspector requests must cover every directed shot exactly once.");
    } else {
      assert.ok(counters.inspect >= expectedInspectionBatches, "Every real AI-directed shot must reach the visual inspector");
      assert.ok(counters.inspectedImages >= realScenePlan.shots.length, "The visual inspector must receive every real AI-directed frame, including re-inspections after repair");
      assert.match(visualAuditText, /Gemini Vision aprobó todas las \d+ tomas/, "A live semantic pass must approve every rendered shot; JSON validity or manual approval cannot substitute");
    }
    const renderGateDiagnostics = await page.evaluate(() => ({
      buttonDisabled: document.querySelector("#renderVideo")?.disabled ?? null,
      renderStatus: document.querySelector("#renderStatus")?.textContent || "",
      currentDurationValidation: currentDurationValidation || null,
      timeline: { count: timelineState.items.length, shotIds: timelineState.items.map(item => item.directedShot?.shot_id || null), seconds: timelineState.items.reduce((sum,item)=>sum+(Number(item.seconds)||0),0) },
      scenes: currentScenes.length,
      shotPlan: currentShotPlan.length,
      sceneImages: { count: jaiSceneImages.length, ready: jaiSceneImages.filter(item => item?.image).length, dimensions: jaiSceneImages.map(item => item?.image ? [item.image.width,item.image.height] : null) },
      voice: { ready: !!kokoroAudioBlob, duration: kokoroAudioDuration, sampleRate: kokoroSampleRate },
      visualAudit: { passed: visualAuditPassed(), count: visualAuditResults.length, results: visualAuditResults.map(item => item ? { scene_index:item.scene_index,status:item.status,simulated:item.simulated,score:item.score } : null) },
      animationRendererReady: animationRendererReady(),
      shotContracts: currentShotPlan.map(shot => ({ id:shot.shot_id, scene_index:shot.scene_index, layers:shot.layers?.length, animation_steps:shot.animation_steps?.length, timelineLinked:timelineState.items.some(item=>item.directedShot===shot), vectorPaths:shot.layers?.map(layer=>({id:layer.id,valid:!!getVectorPath(layer),length:String(layer.path_d||"").length,role:layer.role})) }))
    }));
    fs.mkdirSync(path.join(root,"artifacts"),{recursive:true});
    fs.writeFileSync(path.join(root,"artifacts","jai-render-gate-diagnostic.json"),JSON.stringify({renderGateDiagnostics,visualAuditText:await page.locator("#visualAuditStatus").innerText()},null,2));
    assert.equal(await page.locator("#renderVideo").isEnabled(), true, "Only a complete real Gemini Vision pass may unlock MP4 export for a real AI plan: " + JSON.stringify(renderGateDiagnostics));
    assert.equal(await page.locator("#downloadVideo").isVisible(), false, "The download link appears only after render and technical QC complete");
  } else {
    await page.waitForFunction(() => (document.querySelector("#visualAuditStatus")?.textContent || "").includes("PRUEBA DE INSPECCIÓN SIMULADA"), null, { timeout: 20000 });
    assert.equal(counters.inspect, expectedInspectionBatches, "Every directed shot must be inspected in batches of at most four, matching the inspector API limit");
    assert.equal(counters.inspectedImages, 8, "Every fixture shot must be independently inspected before export");
    assert.match(await page.locator("#visualAuditStatus").innerText(), /PRUEBA DE INSPECCIÓN SIMULADA.*no acredita calidad artística real/i, "Fixture inspection must be visibly distinguished from real visual quality approval");
    assert.equal(await page.locator("#renderVideo").isEnabled(), false, "A simulated inspection must never unlock final export");
    assert.equal(await page.locator("#downloadVideo").isVisible(), false, "The download link appears only after render and technical QC complete");
    const manualApprovals=page.locator("#visualScenes .visual-card button:enabled");
    while(await manualApprovals.count()) await manualApprovals.first().click();
    assert.equal(await page.locator("#renderVideo").isEnabled(), true, "Explicit per-shot manual review must unlock the export gate after simulated inspection");
    assert.match(await page.locator("#renderStatus").innerText(), /Control de calidad aprobado|puede exportarse/i, "The UI confirms the manually reviewed 2D render is ready");
  }

  // Exercise the real export button; save its generated Blob for independent FFprobe inspection.
  await page.locator("#renderVideo").click();
  try {
    await page.waitForFunction(() => {
      const link=document.querySelector("#downloadVideo");
      const status = document.querySelector("#renderStatus")?.textContent || "";
      return (!!link && !link.hidden && /^blob:/.test(link.href)) || /Exportación rechazada por control de calidad|Conversión MP4 rechazada/.test(status);
    }, null, { timeout: 240000 });
  } catch (error) {
    const diagnostic = await page.evaluate(() => ({
      renderStatus: document.querySelector("#renderStatus")?.textContent || "",
      downloadHidden: document.querySelector("#downloadVideo")?.hidden,
      downloadHref: document.querySelector("#downloadVideo")?.getAttribute("href"),
      pipeline: document.querySelector("#pipelineStatus")?.innerText || "",
      ffmpegLastLog: window.jaiFfmpegLastLog || "",
      ffmpegProgress: window.jaiFfmpegProgress ?? null,
      mp4Inspection: window.jaiMp4InspectionDiagnostic || null,
      mediaCapabilities: (() => { const video=document.createElement("video"); return { mp4AvcAac: video.canPlayType('video/mp4; codecs="avc1.42E01E, mp4a.40.2"'), mp4Avc: video.canPlayType('video/mp4; codecs="avc1.42E01E"'), mp4Generic: video.canPlayType("video/mp4"), mediaSourceAvcAac: !!window.MediaSource && MediaSource.isTypeSupported('video/mp4; codecs="avc1.42E01E, mp4a.40.2"') }; })(),
      rejectedBlob: window.jaiMp4RejectedBlob instanceof Blob ? { size: window.jaiMp4RejectedBlob.size, type: window.jaiMp4RejectedBlob.type } : null
    })).catch(() => ({}));
    fs.mkdirSync(path.join(root, "artifacts"), { recursive: true });
    if (diagnostic.rejectedBlob) {
      const rejected = await page.evaluate(async () => {
        const blob = window.jaiMp4RejectedBlob;
        if (!(blob instanceof Blob)) return null;
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = "";
        for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
        return { mime: blob.type, size: blob.size, base64: btoa(binary) };
      }).catch(() => null);
      if (rejected?.base64) {
        const rejectedPath = path.join(root, "artifacts", "jai-rejected-export.mp4");
        fs.writeFileSync(rejectedPath, Buffer.from(rejected.base64, "base64"));
        const rejectedProbe = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=format_name,duration:stream=codec_type,codec_name,width,height,sample_rate,channels", "-of", "json", rejectedPath], { encoding: "utf8" });
        diagnostic.rejectedBlob = { ...rejected, ffprobeStatus: rejectedProbe.status, ffprobeStdout: rejectedProbe.stdout || "", ffprobeStderr: rejectedProbe.stderr || "", ffprobeError: rejectedProbe.error?.message || null };
        delete diagnostic.rejectedBlob.base64;
      }
    }
    fs.writeFileSync(path.join(root, "artifacts", "jai-browser-diagnostic.json"), JSON.stringify({ diagnostic, errors: errors.slice(-30) }, null, 2));
    await page.screenshot({ path: path.join(root, "artifacts", "jai-mp4-timeout.png"), fullPage: true }).catch(() => {});
    throw new Error("MP4 export did not pass QC. Browser and independent FFprobe diagnostics: " + JSON.stringify({ diagnostic, errors: errors.slice(-30) }) + ". Original: " + error.message);
  }
  const downloadVisible = await page.locator("#downloadVideo").evaluate(link => !link.hidden && /^blob:/.test(link.href));
  if (!downloadVisible) {
    const diagnostic = await page.evaluate(() => ({
      renderStatus: document.querySelector("#renderStatus")?.textContent || "",
      ffmpegLastLog: window.jaiFfmpegLastLog || "",
      ffmpegProgress: window.jaiFfmpegProgress ?? null,
      mp4Inspection: window.jaiMp4InspectionDiagnostic || null,
      mediaCapabilities: (() => { const video=document.createElement("video"); return { mp4AvcAac: video.canPlayType('video/mp4; codecs="avc1.42E01E, mp4a.40.2"'), mp4Avc: video.canPlayType('video/mp4; codecs="avc1.42E01E"'), mp4Generic: video.canPlayType("video/mp4"), mediaSourceAvcAac: !!window.MediaSource && MediaSource.isTypeSupported('video/mp4; codecs="avc1.42E01E, mp4a.40.2"') }; })(),
      rejectedBlob: window.jaiMp4RejectedBlob instanceof Blob ? { size: window.jaiMp4RejectedBlob.size, type: window.jaiMp4RejectedBlob.type } : null
    }));
    fs.mkdirSync(path.join(root, "artifacts"), { recursive: true });
    if (diagnostic.rejectedBlob) {
      const rejected = await page.evaluate(async () => {
        const blob = window.jaiMp4RejectedBlob;
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = "";
        for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
        return { mime: blob.type, size: blob.size, base64: btoa(binary) };
      });
      const rejectedPath = path.join(root, "artifacts", "jai-rejected-export.mp4");
      fs.writeFileSync(rejectedPath, Buffer.from(rejected.base64, "base64"));
      const probe = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=format_name,duration:stream=codec_type,codec_name,width,height,sample_rate,channels", "-of", "json", rejectedPath], { encoding: "utf8" });
      diagnostic.rejectedBlob = { mime: rejected.mime, size: rejected.size, ffprobeStatus: probe.status, ffprobeStdout: probe.stdout || "", ffprobeStderr: probe.stderr || "", ffprobeError: probe.error?.message || null };
    }
    if (realScenePlan && diagnostic.mp4Inspection?.visualAudit) {
      const visualReport = diagnostic.mp4Inspection.visualAudit;
      assert.equal(visualReport.media, "final-mp4", "The rejection report must come from the encoded MP4, not only its pre-render preview.");
      assert.equal(visualReport.shot_count, realScenePlan.shots.length, "Every directed shot must be represented in the final MP4 visual audit.");
      assert.ok(visualReport.rejected > 0, "A hidden download link after MP4 QC must be backed by actual Gemini Vision visual rejection.");
      assert.equal(await page.locator("#downloadVideo").isVisible(), false, "A visually rejected encoded MP4 must never be published for download.");
      fs.writeFileSync(path.join(root, "artifacts", "jai-final-mp4-vision-report.json"), JSON.stringify(visualReport, null, 2));
    }
    fs.writeFileSync(path.join(root, "artifacts", "jai-browser-diagnostic.json"), JSON.stringify({ diagnostic, errors: errors.slice(-30) }, null, 2));
    throw new Error("Application rejected final MP4; independent FFprobe diagnostics: " + JSON.stringify(diagnostic));
  }
  const exported=await page.locator("#downloadVideo").evaluate(async link=>{
    const response=await fetch(link.href);
    const blob=await response.blob();
    const bytes=new Uint8Array(await blob.arrayBuffer());
    let binary="";
    for(let offset=0;offset<bytes.length;offset+=0x8000)binary+=String.fromCharCode(...bytes.subarray(offset,offset+0x8000));
    return {mime:blob.type,sourceMime:window.jaiRenderSourceMime||null,size:blob.size,extension:link.download.split(".").pop(),base64:btoa(binary),status:document.querySelector("#renderStatus")?.textContent||""};
  });
  assert.ok(exported.size>20000,"The production button must create a non-trivial video Blob.");
  assert.match(exported.mime,/^video\/mp4(?:;|$)/i,"The production button must create an actual MP4 Blob, never WebM.");
  assert.ok(String(exported.sourceMime||"").toLowerCase().startsWith("video/webm"),"This run must exercise the forced WebM recording fallback before MP4 transcoding.");
  assert.equal(exported.extension,"mp4","The downloadable filename must use the .mp4 extension.");
  assert.match(exported.status,/Vídeo exportado y control técnico aprobado/,"The download must appear only after the app's own audiovisual QC passes.");
  fs.mkdirSync(path.join(root,"artifacts"),{recursive:true});
  fs.writeFileSync(path.join(root,"artifacts","jai-production-export."+exported.extension),Buffer.from(exported.base64,"base64"));
  const exportPath=path.join(root,"artifacts","jai-production-export."+exported.extension);
  fs.writeFileSync(exportPath,Buffer.from(exported.base64,"base64"));
  const probe=spawnSync("ffprobe",["-v","error","-show_entries","format=format_name,duration:stream=codec_type,codec_name,width,height,sample_rate,channels","-of","json",exportPath],{encoding:"utf8"});
  if(process.env.JAI_REQUIRE_FFPROBE==="1")assert.equal(probe.status,0,"FFprobe must be installed and decode the exported media: "+(probe.stderr||probe.error?.message||"unknown error"));
  let probeData=null;
  if(probe.status===0){
    probeData=JSON.parse(probe.stdout);
    const streams=probeData.streams||[];
    const video=streams.find(stream=>stream.codec_type==="video");
    const audio=streams.find(stream=>stream.codec_type==="audio");
    assert.ok(video,"FFprobe must detect a video stream");
    assert.ok(audio,"FFprobe must detect the narration/audio stream");
    assert.match(String(probeData.format?.format_name||""),/mp4|mov/i,"FFprobe must identify an MP4 container.");
    assert.equal(video.codec_name,"h264","FFprobe must confirm H.264 video.");
    assert.equal(audio.codec_name,"aac","FFprobe must confirm AAC audio.");
    assert.equal(Number(video.width),720,"Exported video width must be 720");
    assert.equal(Number(video.height),1280,"Exported video height must be 1280");
    assert.ok(Number(probeData.format?.duration)>1,"FFprobe must report a valid media duration");
  }
  fs.writeFileSync(path.join(root,"artifacts","jai-production-export.json"),JSON.stringify({mime:exported.mime,size:exported.size,status:exported.status,ffprobe:probeData},null,2));
  if (realScenePlan) {
    const sampleTimes = [0.5, 4.5, 8.5];
    const motionFrames = sampleTimes.map(time => {
      const frame = spawnSync("ffmpeg", ["-v","error","-ss",String(time),"-i",exportPath,"-frames:v","1","-vf","scale=64:112,format=gray","-f","rawvideo","-pix_fmt","gray","pipe:1"], { encoding: null });
      assert.equal(frame.status,0,"FFmpeg must decode motion sample at "+time+"s: "+(frame.stderr?.toString()||""));
      assert.equal(frame.stdout.length,64*112,"Each motion sample must decode to a full frame.");
      const values=frame.stdout, mean=values.reduce((sum,value)=>sum+value,0)/values.length;
      const variance=values.reduce((sum,value)=>sum+(value-mean)**2,0)/values.length;
      assert.ok(mean>12&&variance>20,"The exported MP4 frame must contain visible illustrated content, not a blank/black frame.");
      return {time,mean:Number(mean.toFixed(2)),variance:Number(variance.toFixed(2)),bytes:values};
    });
    const differences=motionFrames.slice(1).map((frame,index)=>{
      const prior=motionFrames[index].bytes;
      return prior.reduce((sum,value,pixel)=>sum+Math.abs(value-frame.bytes[pixel]),0)/prior.length;
    });
    assert.ok(differences.every(value=>value>0.25),"The final MP4 must preserve visible frame-to-frame semantic subject, ingredient and tool movement, not only a static image.");
    if (process.env.JAI_FORCE_LOCAL_VISUAL_AUDIT === "1") {
      const localReport = await page.evaluate(() => window.jaiMp4VisualAuditDiagnostic || null);
      assert.ok(localReport, "The application must persist its independent MP4 visual audit report.");
      assert.equal(localReport.media, "final-mp4");
      assert.equal(localReport.audit_mode, "deterministic_local_mp4");
      assert.equal(localReport.shot_count, realScenePlan.shots.length);
      assert.equal(localReport.passed, realScenePlan.shots.length);
      assert.equal(localReport.rejected, 0);
      assert.equal(localReport.results?.length, realScenePlan.shots.length);
      assert.ok(localReport.results.every(item => item.status === "pass" && item.audit_mode === "deterministic_local_mp4"), "Every encoded MP4 shot must pass its own raster audit.");
      fs.writeFileSync(path.join(root,"artifacts","jai-final-mp4-visual-report.json"),JSON.stringify({report:localReport,motionFrames:motionFrames.map(({bytes,...rest})=>rest),frameDifferences:differences},null,2));
      console.log("PASS real AI-directed scenes exported to MP4; FFmpeg verified H.264/AAC, visible motion and independent per-shot raster QC without Gemini Vision quota.");
    } else {
      const visionImages=[];
      for(let sceneIndex=0;sceneIndex<4;sceneIndex++){
        const time=6+sceneIndex*9, framePath=path.join(root,"artifacts","jai-final-scene-"+(sceneIndex+1)+".jpg");
        const frame=spawnSync("ffmpeg",["-y","-v","error","-ss",String(time),"-i",exportPath,"-frames:v","1","-vf","scale=360:640","-q:v","4",framePath],{encoding:"utf8"});
        assert.equal(frame.status,0,"FFmpeg must extract final MP4 scene "+(sceneIndex+1)+": "+frame.stderr);
        const shot=realScenePlan.shots[sceneIndex];
        visionImages.push({image_base64:fs.readFileSync(framePath).toString("base64"),subject:shot.subject,state:shot.visual_state,action:shot.visual_action,proof:shot.visual_prompt_en});
      }
      const visionResponse=apiResponse();
      await inspectVisualHandler({
        method:"POST", headers:{},
        body:{
          topic: "Cómo funciona la fotosíntesis: de la luz solar a la energía química",
          script: realScenePlan.shots.map(shot => String(shot.narration_segment || "")).join(" "),
          style_profile_id:"cinematic-cartoon-story",images:visionImages
        }
      },visionResponse);
      const visionData=visionResponse.body || {};
      assert.equal(visionResponse.statusCode,200,"Gemini Vision must inspect the actual exported MP4 frames: "+JSON.stringify(visionData));
      assert.equal(visionData.results?.length,realScenePlan.shots.length,"Gemini Vision must inspect one frame from each conceptual scene.");
      assert.ok(visionData.results.every(item=>item.status==="pass"&&Number(item.score)>=80&&(item.issues||[]).length===0),"Every final MP4 scene must pass independent Gemini Vision inspection: "+JSON.stringify(visionData.results));
      fs.writeFileSync(path.join(root,"artifacts","jai-final-mp4-vision-report.json"),JSON.stringify({model:visionData.model,results:visionData.results,motionFrames:motionFrames.map(({bytes,...rest})=>rest),frameDifferences:differences},null,2));
      console.log("PASS real Groq-directed semantic scenes exported to MP4; FFmpeg verified visible motion and Gemini Vision approved all final scenes.");
    }
  }
  // Exercise the app-integrated orchestrator and durable resume after a simulated QA rejection.
  const autoScrollTransitions = await page.evaluate(() => {
    const calls = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function(options) {
      calls.push({ id: this.id || "", stage: this.dataset.pipeline || "", behavior: options?.behavior || "" });
    };
    try {
      jaiProductionRunning = true;
      setPipelineStage("plan", 10, "Validando navegación", "running");
      setPipelineStage("director", 20, "Validando navegación", "running");
      setPipelineStage("director", 25, "Actualizando progreso", "running");
    } finally {
      jaiProductionRunning = false;
      Element.prototype.scrollIntoView = original;
    }
    return calls;
  });
  assert.equal(autoScrollTransitions.length, 2, "Automatic navigation must scroll once per stage transition, not on every progress update");
  assert.ok(autoScrollTransitions.every(item => item.behavior === "smooth" || item.behavior === "auto"), "Automatic stage navigation must use supported scroll behavior");

  // Force a fresh inspection in the orchestrator scenario. The prior local
  // pass belongs to the completed export and must not mask the simulated QA stop.
  await page.evaluate(async () => {
    // Isolate the orchestrator regression scenario from the MP4/export checkpoint
    // produced earlier in this same browser session. Otherwise run({resume:true})
    // can legitimately reuse a completed run and never exercise the simulated-QA stop.
    invalidateJaiAutosave();
    while (jaiAutosaveBusy) await new Promise(resolve => setTimeout(resolve, 10));
    window.__jaiRecoveryTrace = [];
    const db = await openJaiRecoveryDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(JAI_AUTOSAVE_STORE, "readwrite");
      const store = tx.objectStore(JAI_AUTOSAVE_STORE);
      store.delete(JAI_AUTOSAVE_KEY);
      store.delete("latest-production-run");
      // Keep the independently exported MP4 fixture; this regression isolates
      // project/run checkpoint recovery, not the separate render artifact.
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("Could not isolate the orchestrator regression checkpoint"));
    });
    db.close();
    jaiProductionRunState = null;
    jaiRenderedVideoBlob = null;
    const download = document.querySelector("#downloadVideo");
    if (download) {
      download.hidden = true;
      download.removeAttribute("href");
      download.removeAttribute("download");
    }
    visualAuditResults = Array.from({ length: currentShotPlan.length }, () => null);
    renderVisualScenes();
    updateRenderGate();
  });
  const providerCallsBeforeOrchestration = { ...counters };
  /* Hold the first remote read open. The local checkpoint must already be
     durable and recoverable before this network dependency is released. */
  holdFirstRemoteCheckpointRead = true;
  const immediateResetStatus = await page.evaluate(() => {
    // Dispatch both clicks in one browser task so the reset check observes the
    // synchronous production lock, rather than racing a fast mocked provider.
    document.querySelector("#runProduction").click();
    document.querySelector("#newProject").click();
    return document.querySelector("#status")?.textContent || "";
  });
  assert.match(immediateResetStatus, /Espera a que termine la tarea actual/i, "A project reset must be blocked while the orchestrator owns the active production");
  let firstLocalCommit = null;
  try {
    await Promise.race([
      firstRemoteCheckpointReadStarted,
      new Promise((_, reject) => setTimeout(() => reject(new Error("The first remote checkpoint read did not start.")), 10000))
    ]);
    firstLocalCommit = await page.evaluate(async () => {
      const pair = await readJaiRecoveryPair();
      const trace = window.__jaiRecoveryTrace || [];
      return {
        snapshot: pair?.snapshot || null,
        checkpoint: pair?.checkpoint || null,
        localCommitObserved: trace.some(event => event.event === "checkpoint-save-commit" && event.stage === null),
        trace
      };
    });
    assert.ok(firstLocalCommit.localCommitObserved, "The first local checkpoint transaction must commit before the remote read is allowed to finish.");
    for (const event of ["orchestrator-load-checkpoint-call", "checkpoint-load-local-start", "checkpoint-load-local-done", "orchestrator-load-checkpoint-resolved", "orchestrator-core-loaded", "orchestrator-core-first-persist", "orchestrator-persist-start", "checkpoint-save-enter", "checkpoint-save-commit"]) {
      assert.ok(firstLocalCommit.trace.some(item => item.event === event), "The initial checkpoint lifecycle must reach " + event + ": " + JSON.stringify(firstLocalCommit.trace));
    }
    assert.ok(firstLocalCommit.snapshot?.topic, "The initial local write must include a recoverable project identity.");
    assert.ok(firstLocalCommit.snapshot?.data?.story?.length > 0, "The initial local write must include the generated storyboard.");
    assert.ok(firstLocalCommit.snapshot?.plan, "The initial local write must include the production plan.");
    assert.equal(firstLocalCommit.checkpoint?.status, "running");
    assert.equal(firstLocalCommit.checkpoint?.currentStage, null);
    assert.equal(firstLocalCommit.snapshot.productionRun.runId, firstLocalCommit.checkpoint.runId);
    assert.deepEqual(firstLocalCommit.checkpoint.completed, []);
    assert.ok(firstRemoteCheckpointProductionId, "The orchestrator remote checkpoint request must identify its production row.");
    const staleRemoteCheckpoint = {
      version: 1, runId: "stale-remote-run-regression", status: "completed", currentStage: null,
      completed: ["plan", "director", "visuals", "inspection", "narration", "timeline", "render"],
      outputs: Object.fromEntries(["plan", "director", "visuals", "inspection", "narration", "timeline", "render"].map(stage => [stage, "stale-remote-" + stage])),
      attempts: {}, error: null,
      context: { topic: firstLocalCommit.snapshot.topic },
      updatedAt: "2035-12-30T10:00:00.000Z"
    };
    remoteCheckpointRecords.set(firstRemoteCheckpointProductionId, {
      id: firstRemoteCheckpointProductionId, checkpoint: staleRemoteCheckpoint,
      stages: ["plan", "director", "visuals", "inspection", "narration", "timeline", "render"].map(stage => ({ name: stage, status: "completed" }))
    });
  } finally {
    releaseFirstRemoteCheckpointRead();
    holdFirstRemoteCheckpointRead = false;
  }
  await page.waitForFunction(() => (window.__jaiRecoveryTrace || []).some(event => event.event === "orchestrator-persist-done"), null, { timeout: 15000 });
  const remoteReconciliation = await page.evaluate(() => (window.__jaiRecoveryTrace || []).find(event => event.event === "checkpoint-remote-reconcile") || null);
  assert.equal(remoteReconciliation?.remoteRunId, "stale-remote-run-regression", "The test must reconcile against the deliberately stale remote run.");
  assert.equal(remoteReconciliation?.canonicalRunId, firstLocalCommit.checkpoint.runId, "A stale remote execution must not replace the active local run.");
  assert.deepEqual(remoteReconciliation?.canonicalCompleted, [], "A stale remote completion must not leak completed stages into a new local execution.");
  assert.equal(remoteCheckpointRecords.get(firstRemoteCheckpointProductionId)?.checkpoint?.runId, firstLocalCommit.checkpoint.runId,
    "The remote row must be overwritten with the selected local run after reconciliation.");
  /* Let the first stage commit, then reload at a real durable boundary. The
     next browser session must restore that checkpoint and resume without
     rerunning the completed plan stage. */
  let durableBoundary = null;
  const durableBoundaryDeadline = Date.now() + 20000;
  while (Date.now() < durableBoundaryDeadline) {
    durableBoundary = await page.evaluate(async expectedRunId => {
      const snapshot = await readJaiRecoveryRaw(JAI_AUTOSAVE_KEY);
      const checkpoint = await readJaiRecoveryRaw("latest-production-run");
      const compact = value => value ? { runId: value.runId, currentStage: value.currentStage, completed: value.completed } : null;
      const matches = value => value?.runId === expectedRunId &&
        Array.isArray(value.completed) && value.completed.includes("plan") &&
        ["director", "visuals", "inspection", "narration", "timeline", "render", null].includes(value.currentStage ?? null);
      return { checkpoint: compact(checkpoint), snapshot: compact(snapshot?.productionRun),
        matched: matches(checkpoint) && matches(snapshot?.productionRun) };
    }, firstLocalCommit.checkpoint.runId);
    if (durableBoundary.matched) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(durableBoundary?.matched, "Both raw IndexedDB records must durably commit the completed plan before reload: " +
    JSON.stringify({ durableBoundary, trace: (await page.evaluate(() => window.__jaiRecoveryTrace || [])).slice(-48) }));
  // Let the current orchestration reach its durable simulated-inspection stop
  // before replacing the remote fixture. Otherwise a still-running stage can
  // legitimately write a newer local checkpoint over the injected stale record.
  let inspectorStop = null;
  const inspectorStopDeadline = Date.now() + 60000;
  while (Date.now() < inspectorStopDeadline) {
    inspectorStop = await page.evaluate(async () => {
      const saved = await readJaiRecovery("latest");
      const run = saved?.productionRun || null;
      const status = document.querySelector("#status")?.textContent || "";
      return {
        // The durable checkpoint is authoritative; UI wording may describe
        // a local preflight rejection without using the legacy phrase.
        matched: run?.status === "failed" && run?.currentStage === "inspection" &&
          run?.error?.code === "SIMULATED_INSPECTION",
        run, status
      };
    });
    if (inspectorStop?.matched) break;
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  const inspectionDiagnostic = {
    run: inspectorStop?.run ? { runId:inspectorStop.run.runId, status:inspectorStop.run.status,
      currentStage:inspectorStop.run.currentStage, completed:inspectorStop.run.completed,
      error:inspectorStop.run.error } : null,
    status: inspectorStop?.status,
    visualAuditStatus: await page.locator("#visualAuditStatus").innerText().catch(() => ""),
    visualStatus: await page.locator("#visualStatus").innerText().catch(() => ""),
    stageError: await page.evaluate(() => jaiLastStageError || null).catch(() => null),
    audit: await page.evaluate(() => visualAuditResults.map(item => item ? { status:item.status, simulated:!!item.simulated,
      manual:!!item.manual, local_preflight:!!item.local_preflight, reason:String(item.reason||"").slice(0,120) } : null)).catch(() => []),
    trace: await page.evaluate(() => (window.__jaiRecoveryTrace || []).slice(-64).map(event => ({
      event:event.event,stage:event.stage||null,status:event.status||null,runId:event.runId||null,
      localRunId:event.localRunId||null,remoteRunId:event.remoteRunId||null,canonicalRunId:event.canonicalRunId||null,
      completed:event.completed||event.canonicalCompleted||null,message:event.message||null,code:event.code||null
    }))).catch(() => []),
    pageErrors: errors.slice(-20), consoleErrors: consoleErrors.slice(-20)
  };
  fs.mkdirSync(path.join(root,"artifacts"),{recursive:true});
  fs.writeFileSync(path.join(root,"artifacts","jai-orchestrator-inspection-diagnostic.json"),JSON.stringify(inspectionDiagnostic,null,2));
  assert.ok(inspectorStop?.matched, "The durable run must reach the simulated inspection stop before stale remote injection: " +
    JSON.stringify(inspectionDiagnostic));
  const beforeFirstReload = await page.evaluate(async waitTrace => {
    const snapshot = await readJaiRecoveryRaw(JAI_AUTOSAVE_KEY);
    const checkpoint = await readJaiRecoveryRaw("latest-production-run");
    return { snapshotCheckpoint: snapshot?.productionRun || null, checkpoint, waitTrace,
      trace: window.__jaiRecoveryTrace || [] };
  }, durableBoundary);
  assert.equal(beforeFirstReload.checkpoint?.runId, firstLocalCommit.checkpoint.runId,
    "The pre-reload durable checkpoint must belong to the newly initialized orchestration run: " +
    JSON.stringify({ checkpoint: beforeFirstReload.checkpoint, snapshotCheckpoint: beforeFirstReload.snapshotCheckpoint,
      waitTrace: beforeFirstReload.waitTrace,
      trace: (await page.evaluate(() => window.__jaiRecoveryTrace || [])).slice(-36) }));
  assert.ok(beforeFirstReload.checkpoint?.completed?.includes("plan"),
    "The raw IndexedDB checkpoint must durably contain the completed plan before reload: " +
    JSON.stringify(await page.evaluate(async waitTrace => {
      const pair = await readJaiRecoveryPair();
      const compact = value => value ? { runId: value.runId, currentStage: value.currentStage,
        completed: value.completed, attempts: value.attempts, context: value.context } : null;
      return {
        rawCheckpoint: compact(await readJaiRecoveryRaw("latest-production-run")),
        rawSnapshotCheckpoint: compact((await readJaiRecoveryRaw(JAI_AUTOSAVE_KEY))?.productionRun),
        waitTrace,
        reconciledCheckpoint: compact(pair?.checkpoint),
        memoryCheckpoint: compact(jaiProductionRunState),
        trace: (window.__jaiRecoveryTrace || []).filter(event =>
          ["checkpoint-save-enter", "checkpoint-reconcile", "checkpoint-save-commit",
           "checkpoint-remote-reconcile", "checkpoint-key-write-start", "checkpoint-key-write-commit",
           "checkpoint-remote-save-start", "checkpoint-remote-save-done", "checkpoint-remote-project-start",
           "checkpoint-remote-project-done", "checkpoint-remote-project-skip", "checkpoint-remote-final-save-start", "checkpoint-remote-final-save-done",
           "restore-local-reconcile-write", "restore-local-reconcile-commit",
           "autosave-choose", "autosave-commit", "orchestrator-persist-done",
           "orchestrator-stage-run-enter", "orchestrator-stage-run-done"].includes(event.event)).slice(-40)
      };
    }, beforeFirstReload.waitTrace)));
  const boundaryCompleted = durableBoundary.checkpoint?.completed || [];
  assert.ok(beforeFirstReload.checkpoint?.completed?.length >= boundaryCompleted.length &&
    boundaryCompleted.every((stage, index) => beforeFirstReload.checkpoint.completed[index] === stage),
    "The checkpoint may advance between polling and reload, but it must never lose a completed stage.");
  const stageOrder = ["plan", "director", "visuals", "inspection", "narration", "timeline", "render"];
  const stageIndex = stage => stage == null ? stageOrder.length : stageOrder.indexOf(stage);
  assert.ok(stageIndex(beforeFirstReload.checkpoint?.currentStage) >= stageIndex(durableBoundary.checkpoint?.currentStage) &&
    (beforeFirstReload.checkpoint?.currentStage != null || (beforeFirstReload.checkpoint?.status === "completed" &&
      beforeFirstReload.checkpoint?.completed?.length === stageOrder.length)),
    "The active stage may advance before reload but must not regress.");
  assert.equal(beforeFirstReload.snapshotCheckpoint?.runId, beforeFirstReload.checkpoint.runId,
    "The project snapshot and standalone checkpoint must refer to the same run.");
  assert.deepEqual(beforeFirstReload.snapshotCheckpoint?.completed, beforeFirstReload.checkpoint.completed,
    "The project snapshot must not lag behind its standalone checkpoint.");
  /* Reintroduce an older, fully-completed remote run after the local commit.
     Startup recovery must reject it and preserve the current local run. */
  const staleRemoteBeforeReload = {
    version: 1, runId: "stale-remote-run-reload-regression", status: "completed", currentStage: null,
    completed: ["plan", "director", "visuals", "inspection", "narration", "timeline", "render"],
    outputs: Object.fromEntries(["plan", "director", "visuals", "inspection", "narration", "timeline", "render"].map(stage => [stage, "stale-reload-" + stage])),
    attempts: {}, error: null,
    context: { topic: firstLocalCommit.snapshot.topic },
    updatedAt: "2040-12-30T10:00:00.000Z"
  };
  holdRemoteCheckpointWrites = true;
  remoteCheckpointRecords.set(firstRemoteCheckpointProductionId, {
    id: firstRemoteCheckpointProductionId, checkpoint: staleRemoteBeforeReload,
    stages: ["plan", "director", "visuals", "inspection", "narration", "timeline", "render"].map(stage => ({ name: stage, status: "completed" }))
  });
  assert.equal(remoteCheckpointRecords.get(firstRemoteCheckpointProductionId)?.checkpoint?.runId,
    staleRemoteBeforeReload.runId, "The stale remote fixture must be installed before browser reload.");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (document.querySelector("#status")?.textContent || "").includes("J.A.I. recuperó tu último proyecto"), null, { timeout: 15000 });
  const restoredFirstCheckpoint = await page.evaluate(async () => {
    const pair = await readJaiRecoveryPair();
    return { snapshot: pair?.snapshot || null, checkpoint: pair?.checkpoint || null,
      trace: window.__jaiRecoveryTrace || [] };
  });
  holdRemoteCheckpointWrites = false;
  releaseRemoteCheckpointWrites();
  assert.equal(restoredFirstCheckpoint.checkpoint?.runId, beforeFirstReload.checkpoint.runId,
    "The first orchestration checkpoint must survive an actual browser reload.");
  assert.deepEqual(restoredFirstCheckpoint.checkpoint?.completed, beforeFirstReload.checkpoint.completed,
    "Startup recovery must reject a stale remote run without losing any locally completed stages: " +
    JSON.stringify({
      before: { runId: beforeFirstReload.checkpoint?.runId, completed: beforeFirstReload.checkpoint?.completed,
        snapshotRunId: beforeFirstReload.snapshotCheckpoint?.runId, snapshotCompleted: beforeFirstReload.snapshotCheckpoint?.completed },
      restored: { runId: restoredFirstCheckpoint.checkpoint?.runId, completed: restoredFirstCheckpoint.checkpoint?.completed },
      reconciliation: restoredFirstCheckpoint.trace.filter(event => event.event === "restore-remote-checkpoint-reconcile"),
      recentTrace: restoredFirstCheckpoint.trace.slice(-30)
    }));
  const startupReconciliation = restoredFirstCheckpoint.trace.find(event => event.event === "restore-remote-checkpoint-reconcile");
  assert.equal(startupReconciliation?.remoteRunId, "stale-remote-run-reload-regression",
    "The reload test must actually reconcile against a stale remote checkpoint.");
  assert.equal(startupReconciliation?.chosenRunId, beforeFirstReload.checkpoint.runId,
    "Startup reconciliation must preserve the local run identifier.");
  assert.equal(startupReconciliation?.remoteRejected, true,
    "Startup reconciliation must explicitly reject a remote checkpoint from another run.");
  assert.ok(restoredFirstCheckpoint.snapshot?.data?.story?.length > 0, "The recovered snapshot must retain the storyboard.");
  const recoveryPair = await page.evaluate(async () => {
    const pair = await readJaiRecoveryPair();
    const saved = pair?.snapshot;
    return {
      snapshot: saved ? { topic: saved.topic, data: { story: saved.data?.story }, plan: saved.plan, productionRun: saved.productionRun } : null,
      checkpoint: pair?.checkpoint || null
    };
  });
  const recoverySnapshot = recoveryPair?.snapshot;
  if (!recoverySnapshot?.topic) console.error("RECOVERY_SNAPSHOT_DIAGNOSTIC", JSON.stringify({ recoverySnapshot, recoveryPair, trace: await page.evaluate(() => window.__jaiRecoveryTrace || []), networkTrace: await page.evaluate(() => window.__jaiNetworkTrace || []), currentTopic: await page.evaluate(() => window.currentTopic || null), topicInput: await page.locator("#topic").inputValue() }));
  assert.ok(recoverySnapshot?.topic, "The first orchestration checkpoint must create a recoverable project snapshot even when the debounced autosave has not run");
  assert.ok(recoverySnapshot?.data?.story?.length > 0, "The initial recovery snapshot must retain the generated storyboard, not only the production state");
  assert.ok(recoverySnapshot?.plan, "The initial recovery snapshot must retain the generated production plan");
  const firstCheckpoint = recoverySnapshot?.productionRun || null;
  assert.ok(firstCheckpoint, "The app must persist the orchestration checkpoint alongside the recoverable project");
  const durableCheckpoint = recoveryPair?.checkpoint;
  assert.deepEqual(firstCheckpoint, durableCheckpoint, "The project snapshot and durable checkpoint must represent the same production run. Trace=" + JSON.stringify(await page.evaluate(() => window.__jaiRecoveryTrace || [])));
  assert.deepEqual(firstCheckpoint.completed, ["plan", "director", "visuals"], "Completed app stages must be checkpointed before the simulated inspector blocks the run; narration must not start before visual approval. Snapshot=" + JSON.stringify(firstCheckpoint) + " Durable=" + JSON.stringify(durableCheckpoint));
  // Reload resets the in-memory trace; use the captured pre-reload trace
  // for remote project reuse metrics and the post-reload trace for recovery.
  const remoteSyncTrace = beforeFirstReload.trace || [];
  const remoteProjectStarts = remoteSyncTrace.filter(event => event.event === "checkpoint-remote-project-start").length;
  const remoteProjectSkips = remoteSyncTrace.filter(event => event.event === "checkpoint-remote-project-skip").length;
  const checkpointSaves = remoteSyncTrace.filter(event => event.event === "checkpoint-save-enter").length;
  assert.ok(remoteProjectSkips > 0 && remoteProjectStarts < checkpointSaves,
    "Unchanged project media must be reused instead of uploaded again for every stage checkpoint: " +
    JSON.stringify({ remoteProjectStarts, remoteProjectSkips, checkpointSaves }));
  assert.equal(firstCheckpoint.status, "failed");
  assert.equal(firstCheckpoint.error.code, "SIMULATED_INSPECTION");
  assert.equal(counters.narrate, providerCallsBeforeOrchestration.narrate, "Already generated narration must not be requested again by orchestration");
  assert.equal(counters.generate, providerCallsBeforeOrchestration.generate, "A completed editorial plan must not be generated again");
  assert.equal(counters.directScenes, providerCallsBeforeOrchestration.directScenes, "A completed direction plan must not be requested again");
  const orchestrationShotCount = realScenePlan ? realScenePlan.shots.length : 8;
  const firstInspectionBatchSize = Math.min(4, orchestrationShotCount);
  assert.equal(counters.inspect, providerCallsBeforeOrchestration.inspect + 1,
    "A simulated result in the first bounded batch must short-circuit later provider batches and remain blocked.");
  assert.equal(counters.inspectedImages, providerCallsBeforeOrchestration.inspectedImages + firstInspectionBatchSize,
    "Only the first bounded batch may reach the provider before simulated output blocks the inspection stage.");

  const remoteRenderManifest = await page.evaluate(async expectedRunId => {
    const saved = await readJaiRecovery("latest-render");
    if (!(saved?.blob instanceof Blob)) throw new Error("The real MP4 export is missing from local recovery.");
    const client = await getJaiRemoteRecoveryClient();
    const manifest = await client.saveMedia(currentTopic, "render-mp4", saved.blob);
    // The reload regression deliberately leaves a stale remote checkpoint in
    // place. Seed the artifact round-trip from the recovered local checkpoint,
    // not by loading that intentionally stale remote record.
    const checkpoint = (await readJaiRecoveryPair())?.checkpoint;
    if (!checkpoint || checkpoint.runId !== expectedRunId) {
      throw new Error("The recovered local checkpoint is unavailable for the remote MP4 round-trip.");
    }
    await client.save({ ...checkpoint, remoteRender: manifest });
    const roundTrip = await client.loadMedia(currentTopic, manifest);
    if (roundTrip.size !== saved.blob.size || roundTrip.type !== saved.blob.type) {
      throw new Error("Remote MP4 artifact round-trip mismatch: " + JSON.stringify({ expectedSize: saved.blob.size, actualSize: roundTrip.size, expectedType: saved.blob.type, actualType: roundTrip.type }));
    }
    await deleteJaiRecoveryKey("latest-render");
    return { ...manifest, verifiedByteLength: roundTrip.size, verifiedMimeType: roundTrip.type };
  }, firstCheckpoint.runId);
  assert.ok(remoteRenderManifest.chunks.length > 0, "The real MP4 must be uploaded to remote artifact storage before browser reload.");
  const remoteRenderCheckpoint = [...remoteCheckpointRecords.values()].find(record => record.checkpoint?.remoteRender?.mediaId === remoteRenderManifest.mediaId);
  assert.ok(remoteRenderCheckpoint, "The remote checkpoint must retain the MP4 manifest after upload.");
  assert.equal(remoteRenderManifest.verifiedByteLength, remoteRenderManifest.byteLength, "The remote MP4 must survive an exact binary round-trip.");
  assert.equal(remoteRenderManifest.verifiedMimeType, "video/mp4");
  const preReloadRemote = [...remoteCheckpointRecords.values()][0];
  assert.ok(preReloadRemote?.checkpoint?.projectSnapshot?.data?.story?.length, "Remote checkpoint must contain the full project snapshot.");
  assert.ok(preReloadRemote.checkpoint.projectSnapshot.remoteMedia?.audio, "Remote project snapshot must contain the narration manifest.");
  assert.ok(preReloadRemote.checkpoint.projectSnapshot.images.some(image => image?.remoteMedia), "Remote project snapshot must contain image manifests.");
  assert.ok(remoteArtifactWrites > 0, "The browser flow must upload real media artifacts, not only checkpoint metadata.");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForTimeout(3000);
  const recoveryStatus = await page.locator("#status").innerText();
  const recoveryDiagnostics = await page.evaluate(async () => { const saved=await readJaiRecovery("latest-render"); return {topic:document.querySelector("#topic")?.value||"",status:document.querySelector("#status")?.textContent||"",autosave:document.querySelector("#autosaveStatus")?.textContent||"",renderKey:!!saved,renderMime:saved?.blob?.type||null,renderSize:saved?.blob?.size||0,downloadVisible:!!document.querySelector("#downloadVideo")&&!document.querySelector("#downloadVideo").hidden}; });
  assert.match(recoveryStatus,/J\.A\.I\. recuperó tu último proyecto/i,"The app must restore the complete project after reload; diagnostics: "+JSON.stringify(recoveryDiagnostics)+"; page errors: "+JSON.stringify(errors.slice(-10)));
  const remoteMp4Diagnostics = await page.evaluate(async () => {
    try {
      const client = await getJaiRemoteRecoveryClient();
      const remote = await client.load(currentTopic || document.querySelector("#topic")?.value || "");
      if (!remote?.remoteRender) return { topic: currentTopic, checkpointFound: !!remote, remoteRender: false };
      const blob = await client.loadMedia(currentTopic, remote.remoteRender);
      return { topic: currentTopic, checkpointFound: true, remoteRender: true, mediaSize: blob.size, mediaType: blob.type };
    } catch (error) {
      return { topic: currentTopic, error: error?.message || String(error), code: error?.code || null };
    }
  });
  try {
    await page.waitForFunction(() => { const link=document.querySelector("#downloadVideo"); return !!link&&!link.hidden&&/^blob:/.test(link.href); }, null, { timeout: 15000 });
  } catch (error) {
    throw new Error("Remote MP4 was not attached to the download UI after recovery. Diagnostics=" + JSON.stringify({ recoveryDiagnostics, remoteMp4Diagnostics, consoleErrors: consoleErrors.slice(-20), pageErrors: errors.slice(-10) }) + "; " + error.message);
  }
  const restoredVideo = await page.locator("#downloadVideo").evaluate(async link => { const blob=await (await fetch(link.href)).blob(); return {type:blob.type,size:blob.size}; });
  assert.equal(restoredVideo.type.startsWith("video/mp4"),true,"A technically approved MP4 must survive page reload in local recovery");
  assert.ok(restoredVideo.size>20000,"Recovered MP4 must retain its actual binary data");
  const recoveredCheckpoint = await page.evaluate(async () => (await readJaiRecovery("latest"))?.productionRun || null);
  assert.deepEqual(recoveredCheckpoint.completed, firstCheckpoint.completed, "Reload must restore the same completed production stages");
  /* Remove only the local project/run checkpoints, retain the local MP4 fixture,
     then prove that images, narration and the run state are reconstructed from Worker artifacts. */
  await page.evaluate(async () => {
    await deleteJaiRecoveryKey("latest");
    await deleteJaiRecoveryKey("latest-production-run");
    await deleteJaiRecoveryKey("latest-render");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  const expectedRecoveryTopic = realScenePlan ? "Cómo funciona la fotosíntesis: de la luz solar a la energía química" : "Cómo se transforma el chocolate al calentarse";
  await page.locator("#topic").fill(expectedRecoveryTopic);
  await page.waitForFunction(() => typeof projectRecoveryInProgress !== "undefined" && !projectRecoveryInProgress, null, { timeout: 15000 });
  await page.evaluate(async () => { await restoreJaiRecovery(); });
  await page.waitForFunction(() => typeof projectRecoveryInProgress !== "undefined" && !projectRecoveryInProgress, null, { timeout: 20000 });
  const remoteRebuild = await page.evaluate(expectedTopic => ({
    topic: currentTopic,
    topicInput: document.querySelector("#topic")?.value || "",
    hasPlan: !!currentPlanData,
    imageCount: jaiSceneImages.filter(item => item?.image).length,
    expectedImages: currentScenes.length,
    audioSize: kokoroAudioBlob?.size || 0,
    runStatus: jaiProductionRunState?.status || null,
    recoveredMp4: !document.querySelector("#downloadVideo")?.hidden,
    status: document.querySelector("#status")?.textContent || "",
    autosaveStatus: document.querySelector("#autosaveStatus")?.textContent || "",
    hasRemoteCredential: !!localStorage.getItem("jai.remote-production.v1:" + expectedTopic),
    recoveryTrace: (window.__jaiRecoveryTrace || []).slice(-24)
  }), expectedRecoveryTopic);
  assert.ok(remoteRebuild.hasPlan, "Remote recovery must rebuild the project after local metadata is removed: " + JSON.stringify(remoteRebuild));
  assert.equal(remoteRebuild.topic, expectedRecoveryTopic);
  assert.equal(remoteRebuild.imageCount, remoteRebuild.expectedImages, "All images must be rebuilt from remote artifacts without local project storage.");
  assert.ok(remoteRebuild.audioSize > 0, "Narration must be rebuilt from remote artifacts without local project storage.");
  assert.equal(remoteRebuild.runStatus, "failed", "The remote checkpoint must restore the incomplete run state.");
  assert.equal(remoteRebuild.recoveredMp4, true, "The completed MP4 must also be restored from remote artifacts without local render storage.");
  // Use the pre-reload durable snapshot as the baseline. Remote bootstrap may
  // expose a project snapshot before its standalone checkpoint read is hydrated.
  const inspectionAttemptsBeforeResume = Number(firstCheckpoint?.attempts?.inspection || 0);
  const inspectionCallsBeforeResume = counters.inspect;
  const failedInspectionPersistsBeforeResume = await page.evaluate(() =>
    (window.__jaiRecoveryTrace || []).filter(event =>
      event.event === "orchestrator-persist-done" &&
      event.stage === "inspection" && event.status === "failed").length);
  await page.locator("#runProduction").click();
  // Poll the in-memory orchestration trace, not IndexedDB. Repeated database
  // reads here can contend with the very checkpoint write this test is proving.
  await page.waitForFunction(({ previousCount }) => {
    const trace = window.__jaiRecoveryTrace || [];
    const failedInspectionPersists = trace.filter(event =>
      event.event === "orchestrator-persist-done" &&
      event.stage === "inspection" && event.status === "failed").length;
    return failedInspectionPersists > previousCount && !jaiProductionRunning;
  }, { previousCount: failedInspectionPersistsBeforeResume }, { timeout: 30000 });
  const resumedFailure = await page.evaluate(async () => {
    const state = (await readJaiRecovery("latest"))?.productionRun || null;
    return { status: state?.status || null, stage: state?.error?.stage || null, code: state?.error?.code || null, message: state?.error?.message || "", uiStatus: document.querySelector("#status")?.textContent || "", trace: (window.__jaiRecoveryTrace || []).slice(-20) };
  });
  assert.equal(resumedFailure.status, "failed");
  assert.equal(resumedFailure.stage, "inspection");
  assert.equal(resumedFailure.code, "SIMULATED_INSPECTION");
  assert.match(resumedFailure.message, /simulad|auditoría local/i, "The resumed run must preserve the explicit non-approval reason: " + JSON.stringify(resumedFailure));
  assert.equal(counters.generate, providerCallsBeforeOrchestration.generate, "Reload resume must not repeat completed plan generation");
  assert.equal(counters.directScenes, providerCallsBeforeOrchestration.directScenes, "Reload resume must not repeat completed direction generation");
  assert.equal(counters.narrate, providerCallsBeforeOrchestration.narrate, "Reload resume must not repeat completed narration generation");
  const resumedCheckpoint = await page.evaluate(async () => (await readJaiRecovery("latest"))?.productionRun || null);
  const resumedInspectionAttempts = Number(resumedCheckpoint?.attempts?.inspection || 0);
  const inspectionBatchSize = Math.min(4, realScenePlan?.shots.length ?? 8);
  assert.ok(resumedInspectionAttempts > inspectionAttemptsBeforeResume,
    "The failed inspection must be retried after durable recovery; before=" + inspectionAttemptsBeforeResume +
    " after=" + resumedInspectionAttempts + " trace=" + JSON.stringify(resumedFailure.trace));
  assert.ok(counters.inspect > inspectionCallsBeforeResume,
    "A resumed checkpoint must perform a new inspection provider call.");
  assert.equal(counters.inspect, providerCallsBeforeOrchestration.inspect + resumedInspectionAttempts,
    "Each inspection attempt must stop after its first simulated batch; later batches cannot run once semantic approval is unavailable.");
  assert.equal(counters.inspectedImages, providerCallsBeforeOrchestration.inspectedImages + inspectionBatchSize * resumedInspectionAttempts,
    "Only the first bounded batch of each inspection attempt may reach the provider before simulated output blocks the stage.");
  assert.deepEqual(resumedCheckpoint.completed, firstCheckpoint.completed, "The resumed app must preserve all prior completed stages");
  assert.equal(resumedCheckpoint.error.code, "SIMULATED_INSPECTION");
  assert.deepEqual(errors, [], "The integrated browser flow must not produce uncaught JavaScript errors");
  assert.ok(remoteCheckpointWrites >= 4, "Every orchestrator transition must be synchronized to remote checkpoint storage.");
  assert.equal(remoteCheckpointRecords.size, 1, "A stable production identity must be reused across retries and reloads.");
  const remoteCheckpoint = [...remoteCheckpointRecords.values()][0];
  assert.deepEqual(remoteCheckpoint.stages.map(stage => stage.name), ["plan", "director", "visuals", "inspection", "narration", "timeline", "render"]);
  assert.deepEqual(remoteCheckpoint.checkpoint.completed, ["plan", "director", "visuals"]);
  assert.equal(remoteCheckpoint.checkpoint.error.code, "SIMULATED_INSPECTION");
  assert.equal(remoteCheckpoint.stages.find(stage => stage.name === "inspection").status, "failed");
  console.log("PASS: full browser production, MP4/FFprobe QC, local + remote checkpoint persistence, reload recovery, no duplicate completed calls, and simulated-inspection rejection.");
} finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
}
