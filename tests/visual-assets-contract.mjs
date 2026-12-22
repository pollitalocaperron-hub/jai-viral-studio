import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveVisualStyleProfile, getVisualStyleProfileIds } from "../api/visual-style-profiles.js";

const locked = resolveVisualStyleProfile("paper-craft-explainer", "un tema cualquiera", "texto");
assert.equal(locked.id, "cinematic-cartoon-story");
assert.deepEqual(getVisualStyleProfileIds(), ["cinematic-cartoon-story"]);
assert.match(locked.prompt, /character-led 2D cartoon narrative/i);
assert.match(locked.prompt, /same character across the whole video/i);
assert.match(locked.prompt, /friendly cartoon chef/i);
assert.match(locked.prompt, /Do not use the old navy\/cyan technology tunnel look/i);

const renderer = readFileSync(new URL("../index.html", import.meta.url), "utf8");
assert.match(renderer, /profile==="cinematic-cartoon-story"/);
assert.match(renderer, /profile==="cinematic-cartoon-story"/);
assert.match(renderer, /J\.A\.I\. Narrative Cartoon/);
assert.match(renderer, /personajes expresivos y consistentes/);
assert.match(renderer, /const orderedLayers=layers\.map\(\(layer,index\)=>\(\{layer,index\}\)\)/);
assert.match(renderer, /role==="environment"\|\|role==="setting"/, "Environment layers must render behind the main subject");

const direct = readFileSync(new URL("../api/direct-scenes.js", import.meta.url), "utf8");
assert.match(direct, /function buildCharacterBible\(shots\)/);
assert.match(direct, /const characterBible = buildCharacterBible\(normalized\)/);
assert.match(direct, /character_bible: characterBible/);
assert.match(direct, /CALIDAD DE ILUSTRACIÓN OBLIGATORIA/);
assert.match(direct, /exactamente 6 capas/);
assert.match(direct, /jai-protagonist/);
assert.match(direct, /obligatoriamente arm y prop/);
assert.match(direct, /no produce un cambio visible/);
assert.match(direct, /layer.character_id \?\? layer.c/);
assert.match(direct, /La toma .* debe animar tanto el brazo del personaje como el objeto que manipula/);
assert.match(renderer, /requiredNarrativeLayers=\["subject","head","arm","context","detail","prop"\]/);
assert.match(renderer, /delta>=8/, "The browser must reject motion that does not visibly change the character or prop.");
assert.match(direct, /No uses un rectángulo, círculo, cápsula o polígono genérico/);
assert.match(direct, /shot\.layers\.length > 6/, "The director contract must reject more than six vector layers");
assert.match(direct, /shot\.animation_steps\.length > 3/, "The director contract must reject more than three animation steps");
assert.match(direct, /entre 2 y 3 acciones de animación/);
assert.match(direct, /Cada toma debe ser visualmente distinta según el avance narrativo/);
assert.doesNotMatch(direct, /const characterBible\s*=\s*parsed\?\.character_bible/);

const endpoint = readFileSync(new URL("../api/search-visual-assets.js", import.meta.url), "utf8");
assert.match(endpoint, /foreign_landing_url/);
assert.match(endpoint, /ALLOWED_LICENSES/);
assert.match(endpoint, /storage: "metadata_only"/);
assert.match(endpoint, /OPENVERSE_CLIENT_ID/);

const bridge = readFileSync(new URL("../jai-openverse-asset-bridge.js", import.meta.url), "utf8");
assert.match(bridge, /localStorage/);
assert.match(bridge, /Importar archivo original/);
assert.match(bridge, /importOpenverseAsset/);
assert.match(bridge, /jai:visual-asset-ready/);
assert.match(bridge, /assignShotAssets/);
assert.match(bridge, /autoAssignShotId/);
assert.match(bridge, /\["cc0","pdm","by"\]/, "Automatic imports must exclude NC, ND and ShareAlike licenses");
assert.match(bridge, /score>=0\.35/, "Automatic matching must require a meaningful subject match");
assert.match(renderer, /if\(detail\.autoAssignShotId\)/, "Automatic assignments must use the application's assignment handler");
assert.match(renderer, /scheduleJaiAutosave\(\)/, "Automatic assignments must persist the project");
assert.match(bridge, /IndexedDB/);
console.log("Locked style, character bible and visual asset library contracts: PASS");

const procedural = readFileSync(new URL("../jai-procedural-illustrator.js", import.meta.url), "utf8");
assert.match(procedural, /rasterizeProceduralScene/);
assert.match(bridge, /renderProceduralIllustration/);
assert.match(bridge, /preparedLayers\.push/);
assert.match(bridge, /visualProducer:"procedural-2d-layer-stack"/);
assert.match(bridge, /proceduralAssigned/);
assert.match(bridge, /visualProducer:"procedural-2d-layer-stack"/);
assert.match(bridge, /new File\(\[layer\.blob\]/);
assert.match(renderer, /assignedCount<currentShotPlan.length/, "The visuals stage may continue only when every shot has either a valid base visual or an assigned local asset");
assert.match(renderer, /procedural-2d-fallback/, "The orchestrator must report when procedural art substitutes for the vector preview");
assert.match(renderer, /function drawProceduralLayerStack/);
assert.match(renderer, /drawProceduralLayerStack\(ctx,w,h,assigned\.preparedLayers,p\)/, "Procedural environment, subject and title must be drawn as independent prepared layers");
assert.match(renderer, /procedural_layer_asset_ids/, "Procedural layer asset identifiers must be attached to the shot metadata");
console.log("Procedural visual fallback is wired to local asset storage and automatic shot assignment: PASS");

assert.match(bridge, /getStoredAsset/,"Persisted visual layers must be read back from IndexedDB");
assert.match(bridge, /restoreProceduralLayerAssignments/,"The bridge must reconstruct procedural layer stacks after reload");
assert.match(renderer, /layerRecovery=await window\.JAIAutoVisualAssets(?:\?\.|\.)restoreProceduralLayerAssignments/,"Project recovery must await restored layers before rendering");
console.log("Procedural layer IndexedDB recovery contract: PASS");
