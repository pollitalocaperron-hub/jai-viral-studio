import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { isDetailedVectorPath, normalizeOversizedSemanticEffects, normalizePrimaryObjectIllustrationDetail, isScientificParticleLayer } from "../api/direct-scenes.js";

const fixturePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "verified-ai-scene-plan.json.gz.base64");
const encoded = fs.readFileSync(fixturePath, "utf8").trim();
assert.ok(encoded.length > 1000 && /^[A-Za-z0-9+/]+={0,2}$/.test(encoded), "The cached AI plan must be complete base64 data.");
const plan = JSON.parse(gunzipSync(Buffer.from(encoded, "base64")).toString("utf8"));
const effectNormalization = normalizeOversizedSemanticEffects(plan.shots);
const primaryDetailNormalization = normalizePrimaryObjectIllustrationDetail(plan.shots);
const primaryRoles = new Set(["subject", "main_subject", "primary_subject", "ingredient", "tool", "utensil", "appliance", "prop"]);
const stalePrimaryLayers = plan.shots.flatMap(shot => (shot.layers || [])
  .filter(layer => primaryRoles.has(String(layer.role || "").toLowerCase()) &&
    !/hand|finger|thumb|eye|ear|nose|mouth|small_detail/i.test(String(layer.part_id || "")) && !isScientificParticleLayer(layer) &&
    !isDetailedVectorPath(layer.path_d, layer.role, layer.part_id, layer))
  .map(layer => ({ shot_id: shot.shot_id, layer_id: layer.id, role: layer.role, path_length: String(layer.path_d || "").length })));
assert.match(String(plan.provider || ""), /^(Groq|Gemini)/, "The cached plan must retain real-provider provenance.");
assert.equal(plan.fallback_mode, false, "A local/synthetic fallback cannot be used as a real AI scene plan.");
assert.equal(plan.vector_preview_ready, true, "The cached AI plan must be explicitly ready for vector rendering.");
assert.deepEqual(plan.character_bible, [], "The object-only reference plan must not introduce character rigs.");
assert.deepEqual(plan.reusable_rigs, [], "The object-only reference plan must not introduce reusable character rigs.");
assert.equal(plan.shots?.length, 4, "The cached plan must cover all four conceptual scenes.");
assert.deepEqual(plan.shots.map(shot => Number(shot.scene_index)), [0, 1, 2, 3], "Each conceptual scene must appear exactly once and in order.");
for (const [index, shot] of plan.shots.entries()) {
  assert.equal(shot.layers?.length, 6, "Scene " + index + " must preserve six semantic layers.");
  assert.equal(new Set(shot.layers.map(layer => layer.id)).size, 6, "Scene " + index + " layer IDs must be unique.");
  assert.ok(Array.isArray(shot.animation_steps) && shot.animation_steps.length >= 2, "Scene " + index + " must contain at least two directed animation steps.");
  const layerIds = new Set(shot.layers.map(layer => layer.id));
  const targets = new Set(shot.animation_steps.map(step => step.target_id));
  assert.ok([...targets].every(id => layerIds.has(id)), "Scene " + index + " animation targets must resolve to actual layers.");
  assert.ok(targets.size >= 2, "Scene " + index + " must animate at least two distinct layers.");
  for (const layer of shot.layers.filter(layer => String(layer.role || "").toLowerCase() === "effect")) {
    assert.equal(isDetailedVectorPath(layer.path_d, "effect", layer.part_id, layer), true, "Cached effect " + layer.id + " must be compact and remain below the 16% scene footprint after semantic normalization.");
  }
}
console.log("Real-AI cache integrity checked: gzip, provider provenance, 4/4 coverage, six layers, two motion targets and compact effects passed.", { effectNormalization, primaryDetailNormalization, stalePrimaryLayers });
