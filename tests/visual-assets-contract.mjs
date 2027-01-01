import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveVisualStyleProfile, getVisualStyleProfileIds } from "../api/visual-style-profiles.js";

// Assertions describe the domain-adaptive visual contract and its renderer integration.
const locked = resolveVisualStyleProfile("paper-craft-explainer", "un tema cualquiera", "texto");
assert.equal(locked.id, "cinematic-cartoon-story");
assert.deepEqual(getVisualStyleProfileIds(), ["cinematic-cartoon-story"]);
assert.match(locked.prompt, /premium, topic-specific animated film/i);
assert.match(locked.prompt, /never force a human protagonist/i);
assert.match(locked.prompt, /complete audiovisual scene, never a slide deck/i);
assert.match(locked.prompt, /generic geometric placeholders/i);
assert.match(locked.prompt, /use people only when a human action or experience is being taught/i);
assert.match(locked.prompt, /generic geometric placeholders/i);

const renderer = readFileSync(new URL("../index.html", import.meta.url), "utf8");
assert.match(renderer, /profile==="cinematic-cartoon-story"/);
assert.match(renderer, /profile==="cinematic-cartoon-story"/);
assert.match(renderer, /J\.A\.I\. Narrative Cartoon/);
assert.match(renderer, /personajes expresivos y consistentes/);
assert.match(renderer, /const orderedLayers=layers\.map\(\(layer,index\)=>\(\{layer,index\}\)\)/);
assert.match(renderer, /role==="environment"\|\|role==="setting"/, "Environment layers must render behind the main subject");
assert.doesNotMatch(renderer, /paintChefSceneEnhancements\(ctx,p,shot\)/, "A fixed chef overlay must never cover director-authored face and prop layers.");
assert.match(renderer, /opaqueEnvironment/, "Full-frame environment PNGs may be opaque while semantic foreground layers preserve alpha.");
assert.match(renderer, /dataset\.transparentRequired=String\(!opaqueEnvironment\)/);
assert.match(renderer, /https:\/\/unpkg\.com\/@ffmpeg\/ffmpeg@0\.12\.10\/dist\/esm\/index\.js/, "MP4 conversion must use a CORS-capable fallback CDN rather than the failing jsDelivr module URL.");
assert.match(renderer, /https:\/\/unpkg\.com\/@ffmpeg\/core@0\.12\.10\/dist\/esm/);


const direct = readFileSync(new URL("../api/direct-scenes.js", import.meta.url), "utf8");
assert.match(direct, /function buildCharacterBible\(shots\)/);
assert.match(direct, /const characterBible = buildCharacterBible\(normalized\)/);
assert.match(direct, /character_bible: characterBible/);
assert.match(direct, /Eres director de arte senior de animación 2D ilustrada/);
assert.match(direct, /Actúa como director cinematográfico/);
assert.match(direct, /visual_prompt_en debe tener entre 35 y 45 palabras en inglés/);
assert.match(direct, /tipo de plano y encuadre/);
assert.match(direct, /No generes tarjetas de título, diapositivas, palabras repetidas/);
assert.match(direct, /48 px equivalentes/);
assert.match(locked.motion, /coordinate interacting layers/i);
assert.doesNotMatch(locked.audit, /arm-plus-prop/i);
assert.match(direct, /COMPOSICIÓN Y OCLUSIÓN/);
assert.match(direct, /evita solapamientos que oculten controles, mecanismos, estructuras científicas, texto esencial o rostros/);
assert.match(direct, /No impongas coordenadas de cocina ni una distribución universal/);
assert.match(direct, /parent_part_id apunta SIEMPRE al padre/);
assert.match(direct, /SEPARACIÓN DE CAPAS/);
assert.match(direct, /MOVIMIENTO CON SENTIDO/);
assert.match(direct, /CONTROL DE PROPORCIONES Y LEGIBILIDAD/);
assert.match(direct, /ANATOMÍA CONDICIONAL/);
assert.match(direct, /const humanRequested = shot\.layers\.some/);
assert.match(direct, /\bchef\|person\|human\|protagonist\|host\|cook\b/);
assert.match(direct, /requiere cabeza, torso y al menos un brazo\/mano/);
assert.match(direct, /fusiona cabeza y torso/);
assert.match(direct, /invade la zona de cabeza\/cara/);
assert.match(direct, /bounds\.areaRatio < 0\.004/);
assert.match(direct, /bounds\.areaRatio < 0\.0025/);


assert.match(direct, /zero-opacity transforms silently erased real actions/);





assert.match(direct, /fallbackProgress = stepIndex === 0/);
assert.match(direct, /No devuelvas character_rig global/);
assert.match(direct, /const isMainSubject = \["subject", "main_subject", "primary_subject"\]/, "Semantic main subjects must be fitted by role, not a fixed subject layer ID.");

assert.match(direct, /exactamente seis capas independientes/);
assert.match(direct, /m contiene dos o tres pasos/);

assert.match(direct, /no produce un desplazamiento físico claramente visible de al menos 48 px equivalentes/);
assert.match(direct, /layer.character_id \?\? layer.c/);
assert.match(direct, /debe animar físicamente al menos dos capas funcionales distintas/);
assert.match(renderer, /sceneSpecificRoles=new Set/);
assert.match(renderer, /delta>=48/, "The browser must reject motion that does not visibly change the character or prop.");
assert.match(direct, /Evita placeholders y formas geométricas básicas/);
assert.match(direct, /Las seis capas representan componentes visuales distintos/);
assert.match(direct, /Cada ruta debe ser una silueta reconocible y funcional/);
assert.match(direct, /const isNonObjectRole = \["environment", "context", "background"\]\.includes\(role\)/, "Undersized character parts must be included in Gemini geometry repair rather than silently excluded.");
assert.match(direct, /const articulatedPart = \/hand\|finger\|thumb\|eye\|ear\|nose\|mouth\|small_detail\/i/);
assert.match(direct, /const minimumVisibleArea = effect \? 0\.00015 : articulatedPart \? 0\.0005 : 0\.001/);
assert.match(direct, /bounds\.width >= \(articulatedPart \? 10 : 12\).*bounds\.height >= \(articulatedPart \? 10 : 12\)/, "Small articulated parts retain curve/detail checks with a proportionate minimum visible area.");
assert.match(direct, /Las piezas articuladas de personaje también deben superar el área visible mínima/);
assert.match(direct, /Visibilidad obligatoria: toda capa no-effect/);
assert.match(direct, /área >=0\.2% del lienzo/);
assert.match(direct, /su caja delimitadora debe ocupar entre 6% y 78% del lienzo 720x1280/);
assert.match(direct, /REGLA DE SUJETO ÚNICO/);
assert.match(direct, /REINTENTO GEOMÉTRICO OBLIGATORIO/);

assert.match(renderer, /minLength=effect\?20:60/);
assert.match(renderer, /distinctSceneGeometry/);
assert.match(renderer, /flipAngle=p\*Math\.PI/, "The patty must visibly flip during the turning scene.");
assert.match(renderer, /fall=\(p\*155\+i\*19\)%155/, "Seasoning particles must travel through the frame.");
assert.match(renderer, /translate\(\(1-p\)\*95,0\)/, "Cheese must slide onto the burger during assembly.");
assert.match(direct, /const isPrimaryObjectLayer = \["subject", "main_subject", "primary_subject", "ingredient", "tool", "utensil", "appliance", "prop"\]\.includes\(layerRole\)/);
assert.match(direct, /minPathLength = isFineLineDetail \? 18 : isEffectLayer \? 20 : isPrimaryObjectLayer \? 110 : 60/);
assert.ok(direct.includes('layer.fill !== "none" || stroke === "none" || strokeWidth < 1.5'), "Fine botanical details require open, unfilled visible strokes.");

assert.ok(direct.includes("path.match(/[CcQq]/g)"));
assert.match(direct, /shot\.layers\.length !== 6/, "The director contract requires exactly six semantic vector layers");
assert.match(direct, /shot\.animation_steps\.length > 3/, "The director contract must reject more than three animation steps");
assert.match(direct, /entre 2 y 3 acciones de animación/);
assert.match(direct, /Cada toma avanza la explicación con un estado, relación o acción diferente/);
assert.doesNotMatch(direct, /const characterBible\s*=\s*parsed\?\.character_bible/);

const endpoint = readFileSync(new URL("../api/search-visual-assets.js", import.meta.url), "utf8");
assert.match(endpoint, /foreign_landing_url/);
assert.match(endpoint, /ALLOWED_LICENSES/);
assert.match(endpoint, /storage: "metadata_only"/);
assert.match(endpoint, /OPENVERSE_CLIENT_ID/);

const bridge = readFileSync(new URL("../jai-openverse-asset-bridge.js", import.meta.url), "utf8");
assert.match(bridge, /localStorage/);
assert.match(bridge, /importOpenverseAsset/);
assert.match(bridge, /jai:visual-asset-ready/);
assert.match(bridge, /assignShotAssets/);
assert.match(bridge, /autoAssignShotId/);
assert.match(bridge, /\["cc0","pdm","by"\]/);
assert.match(bridge, /score>=0\.4/);
assert.doesNotMatch(bridge, /assignProcedural/);
assert.match(bridge, /No se encontró una imagen original con coincidencia suficiente/);
assert.match(bridge, /Wikimedia Commons/);
assert.match(bridge, /restoreRealImageAssignments/);
assert.match(bridge, /usedAssetIds/);
assert.match(renderer, /if\(detail\.autoAssignShotId\)/);
assert.match(renderer, /scheduleJaiAutosave\(\)/);
assert.match(renderer, /const hasDirectedVector=shot=>/);
assert.match(renderer, /Sin sustitución fotográfica de Openverse/);
assert.match(renderer, /if\(!currentShotPlan\.every\(hasVerifiedRealAsset\)\)return false/, "Final rendering must require a verified real visual asset for every directed shot; vector layers alone remain preview-only.");
assert.match(endpoint, /searchWikimediaCommons/);
assert.match(endpoint, /normalizeWikimediaAsset/);
assert.match(endpoint, /commons\.wikimedia\.org/);
assert.match(endpoint, /public domain/i);
const store = readFileSync(new URL("../jai-visual-asset-store.js", import.meta.url), "utf8");
assert.match(store, /provider: String\(asset\.provider/);
assert.match(store, /asset_id: "licensed-"/);
assert.ok(renderer.includes("PALABRA") && renderer.includes("drawReferenceTitle"), "Repeated placeholder subtitles must be filtered before drawing.");
assert.match(direct, /volumen, textura, iluminación y sombras/);
assert.match(renderer, /if\(hasRenderableVectorShot&&!sourceImage\)/, "A real assigned image must take precedence over the vector preview during export.");
assert.match(renderer, /const hasVerifiedRealAsset=shot=>/, "A vector storyboard alone must never satisfy final-render readiness.");
assert.match(renderer, /if\(!currentShotPlan\.every\(hasVerifiedRealAsset\)\)return false/);
assert.match(renderer, /REAL_VISUAL_ASSETS_INCOMPLETE/);
assert.match(renderer, /assignShotAssets\(currentShotPlan\)/, "The production visual stage must retrieve real assets for every directed shot.");
assert.match(renderer, /sourceImage=assignment\?\.prepared\?\.image/, "Semantic inspection must inspect the imported visual asset rather than the vector placeholder.");
console.log("Director-authored vector scene layers, motion and subtitle placeholder guards: PASS");
