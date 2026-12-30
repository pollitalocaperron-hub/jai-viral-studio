import assert from "node:assert/strict";
import { normalizeLegacyShot, validateSceneContract, getSceneReadiness } from "../api/jai-scene-contract.js";
import { normalizeScientificFineLineLayer, isValidFineLineDetail, isDetailedVectorPath, normalizeOversizedSemanticEffects, normalizePrimaryObjectIllustrationDetail } from "../api/direct-scenes.js";

const legacy = {
  shot_id: "shot-01", scene_index: 0, start_seconds: 0, end_seconds: 4.5,
  continuity_anchor: "mismo personaje y entorno",
  narration_segment: "La transformación comienza.", subtitle: "Inicio",
  layers: [
    { id: "a", path_d: "M 1 1 L 20 1 L 20 20 Z", character_id: "hero" },
    { id: "b", path_d: "M 2 2 L 21 2 L 21 21 Z", character_id: "hero" },
    { id: "c", path_d: "M 3 3 L 22 3 L 22 22 Z" }
  ],
  animation_steps: [{ target_id: "a", action: "move" }],
  narration_sync: [{ start_seconds: 0, end_seconds: 1 }]
};
const scene = normalizeLegacyShot(legacy);
assert.equal(validateSceneContract(scene).valid, true);
assert.equal(scene.visual.source_type, "vector_scene");
assert.equal(getSceneReadiness(scene).cinematic_ready, false);
assert.equal(getSceneReadiness(scene).status, "vector_preview_only");

assert.throws(() => normalizeLegacyShot({ ...legacy, end_seconds: -1 }), /intervalo temporal inválido/);

const scientificVein = {
  id: "vein_output", description: "Red de nervaduras vasculares de la hoja", role: "detail",
  path_d: "M 120 240 C 150 260 180 280 210 300",
  fill: "#2d8a4e", stroke: "none", stroke_width: 0
};
assert.equal(normalizeScientificFineLineLayer(scientificVein), true);
assert.equal(scientificVein.fill, "none", "Scientific veins must render as open stroke-only geometry.");
assert.doesNotMatch(scientificVein.path_d, /[Zz]/, "Scientific vein paths must remain open strokes.");
assert.match(scientificVein.stroke, /^#[0-9a-f]{6}$/i, "Scientific veins must keep a visible valid stroke color.");
assert.ok(scientificVein.stroke_width >= 1.5 && scientificVein.stroke_width <= 8);
assert.equal(isValidFineLineDetail(scientificVein), true, "Normalized scientific fine lines must pass the same strict geometry validator.");
const compactEffect = "M 300 300 C 315 270 345 270 360 300 C 375 330 345 350 330 340 Z";
const oversizedEffect = "M 0 0 C 0 500 500 500 500 0 L 500 500 L 0 500 Z";
assert.equal(isDetailedVectorPath(compactEffect, "effect", "", { id: "small_glow", description: "Brillo pequeño", role: "effect" }), true,
  "A compact effect must remain valid and visible.");
assert.equal(isDetailedVectorPath(oversizedEffect, "effect", "", { id: "giant_spark", description: "Destello", role: "effect" }), false,
  "A giant effect must be rejected before it can obscure the main scene.");
const simplePrimarySubject = "M 360 300 C 480 350 520 600 360 900 C 200 600 240 350 360 300 Z";
assert.equal(isDetailedVectorPath(simplePrimarySubject, "subject", "", { id: "main_leaf", description: "Hoja principal", role: "subject" }), false,
  "A primary subject with only a minimal two-curve silhouette must be rejected.");
const detailedPrimarySubject = "M 360 260 C 470 300 520 430 460 590 C 430 670 395 760 360 890 C 325 760 290 670 260 590 C 200 430 250 300 360 260 Z M 360 310 C 345 440 345 600 360 820 M 360 430 C 320 420 295 390 280 360 M 360 520 C 400 505 430 475 450 440 Z";
assert.equal(isDetailedVectorPath(detailedPrimarySubject, "subject", "", { id: "detailed_leaf", description: "Hoja con nervaduras", role: "subject" }), true,
  "A primary subject with a multi-curve silhouette and internal detail paths must pass.");
const simpleLeafLayer = { id: "main_leaf", description: "Hoja verde principal", role: "subject",
  path_d: simplePrimarySubject, pivot_x: 360, pivot_y: 600 };
const leafDetailResult = normalizePrimaryObjectIllustrationDetail([{ layers: [simpleLeafLayer] }]);
assert.equal(leafDetailResult.corrected, 1, "Recognized AI leaf silhouettes may receive internal vein details without replacing their outer path.");
assert.equal(simpleLeafLayer.geometry_correction_reason, "semantic_leaf_veins_added_without_replacing_ai_silhouette");
assert.equal(simpleLeafLayer.stroke, "#174d2e");
assert.ok(simpleLeafLayer.stroke_width >= 3.2);
assert.equal(isDetailedVectorPath(simpleLeafLayer.path_d, "subject", "", simpleLeafLayer), true,
  "The enhanced leaf must satisfy the primary-object geometry contract.");
const sparseProviderLeaf = {
  id: "main_leaf", description: "Hoja principal", role: "detail",
  /* Four subpaths fooled the former count-only early exit, despite having no
     curves or functional internal veins and therefore failing the real path validator. */
  path_d: "M 260 300 Z M 460 300 Z M 460 800 Z M 260 800 Z",
  pivot_x: 360, pivot_y: 550
};
assert.equal(isDetailedVectorPath(sparseProviderLeaf.path_d, "detail", "", sparseProviderLeaf), false);
const sparseLeafRepair = normalizePrimaryObjectIllustrationDetail([{ layers: [sparseProviderLeaf] }]);
assert.equal(sparseLeafRepair.corrected, 1, "Semantic leaf details must be repaired even when the provider supplied enough empty subpaths.");
assert.equal(sparseProviderLeaf.geometry_semantic_detail, true);
assert.equal(sparseProviderLeaf.role, "detail", "Semantic repair must preserve the provider layer role.");
assert.equal(sparseProviderLeaf.geometry_autocorrected, true);
assert.equal(isDetailedVectorPath(sparseProviderLeaf.path_d, "detail", "", sparseProviderLeaf), true,
  "The repaired secondary leaf must satisfy the same detailed vector validator without changing its semantic role.");
const unknownSimpleSubject = { id: "unknown_subject", description: "Unrecognized object", role: "subject", path_d: simplePrimarySubject };
const unknownDetailResult = normalizePrimaryObjectIllustrationDetail([{ layers: [unknownSimpleSubject] }]);
assert.equal(unknownDetailResult.corrected, 0, "Unknown subjects must not receive invented semantic geometry.");
assert.equal(isDetailedVectorPath(unknownSimpleSubject.path_d, "subject", "", unknownSimpleSubject), false);
const simpleRootLayer = { id: "stem_roots", description: "Raíces conductoras", role: "subject", path_d: simplePrimarySubject };
const rootDetailResult = normalizePrimaryObjectIllustrationDetail([{ layers: [simpleRootLayer] }]);
assert.equal(rootDetailResult.corrected, 1, "Recognized root structures may receive vascular channels while preserving the AI silhouette.");
assert.equal(simpleRootLayer.geometry_correction_reason, "semantic_root_vascular_channels_added_without_replacing_ai_silhouette");
assert.equal(simpleRootLayer.stroke, "#512710");
assert.ok(simpleRootLayer.stroke_width >= 3.5);
assert.equal(isDetailedVectorPath(simpleRootLayer.path_d, "subject", "", simpleRootLayer), true);
const simpleGlucoseLayer = { id: "glucose_formation", description: "Glucosa formada", role: "ingredient", path_d: simplePrimarySubject };
const glucoseDetailResult = normalizePrimaryObjectIllustrationDetail([{ layers: [simpleGlucoseLayer] }]);
assert.equal(glucoseDetailResult.corrected, 1, "Recognized glucose objects may receive a molecular ring.");
assert.equal(simpleGlucoseLayer.geometry_correction_reason, "semantic_glucose_molecular_ring_added_without_replacing_ai_silhouette");
assert.equal(simpleGlucoseLayer.stroke, "#344d0b");
assert.ok(simpleGlucoseLayer.stroke_width >= 4.5);
assert.equal(isDetailedVectorPath(simpleGlucoseLayer.path_d, "ingredient", "", simpleGlucoseLayer), true);
const preservedBubble = { id: "oxygen_bubble_1", description: "Oxygen bubble", role: "ingredient", path_d: detailedPrimarySubject };
const bubbleDetailResult = normalizePrimaryObjectIllustrationDetail([{ layers: [preservedBubble] }]);
assert.equal(bubbleDetailResult.corrected, 0, "An already multi-curve scientific bubble must keep its original silhouette.");
assert.equal(preservedBubble.path_d, detailedPrimarySubject);
const oversizedSparkLayer = {
  id: "energy_spark", description: "Chispa de energía luminosa", role: "effect",
  path_d: oversizedEffect, fill: "#FFD700", stroke: "#FFAA00", stroke_width: 2,
  pivot_x: 360, pivot_y: 420
};
const effectRepair = normalizeOversizedSemanticEffects([{ layers: [oversizedSparkLayer] }]);
assert.equal(effectRepair.corrected, 1, "A clearly identified oversized spark may receive a local geometry-only correction.");
assert.equal(oversizedSparkLayer.geometry_autocorrected, true);
assert.equal(oversizedSparkLayer.geometry_correction_reason, "oversized_semantic_spark_replaced_with_compact_vector_burst");
assert.equal(isDetailedVectorPath(oversizedSparkLayer.path_d, "effect", "", oversizedSparkLayer), true,
  "The corrected spark must remain a compact, valid effect layer.");
const unknownOversizedEffect = { ...oversizedSparkLayer, id: "unknown_fx", description: "Decorative background slab", path_d: oversizedEffect, geometry_autocorrected: false };
const unknownRepair = normalizeOversizedSemanticEffects([{ layers: [unknownOversizedEffect] }]);
assert.equal(unknownRepair.corrected, 0, "Unrecognized oversized effects must not be silently replaced with generic local geometry.");
assert.equal(unknownOversizedEffect.path_d, oversizedEffect);

