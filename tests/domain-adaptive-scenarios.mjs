import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const fixture = JSON.parse(await readFile(new URL("./fixtures/domain-adaptive-scenarios.json", import.meta.url), "utf8"));
assert.equal(fixture.version, 1);
assert.equal(fixture.scenarios.length, 2);
const byId = new Map(fixture.scenarios.map(item => [item.id, item]));
const app = byId.get("whatsapp-install-senior");
const food = byId.get("microwave-vegetable-food-safety");

assert.ok(app && food, "Both required domain scenarios must exist.");
for (const scenario of fixture.scenarios) {
  assert.equal(scenario.scenes.length, 4, scenario.id + " must have four complete conceptual scenes.");
  assert.equal(scenario.visual_requirements.length >= 6, true);
  assert.equal(scenario.motion_requirements.length >= 4, true);
  assert.ok(scenario.scenes.every(scene => scene.visual_subject && scene.visual_state && scene.visual_action && scene.continuity_anchor));
  assert.deepEqual(scenario.scenes.map(scene => scene.time), ["00:00–00:09","00:09–00:18","00:18–00:27","00:27–00:36"]);
}

assert.match(app.platform_policy, /No asumir Android ni iPhone/i);
assert.match(app.platform_policy, /nombres exactos de botones deben verificarse/i);
assert.match(app.narration, /Nunca compartas ese código/i);
assert.ok(app.forbidden.includes("fake interface labels"));
assert.ok(app.motion_requirements.includes("show resulting screen state"));

assert.match(food.scientific_guardrail, /no contamina automáticamente/i);
assert.match(food.narration, /deterioro de calidad, no una contaminación automática/i);
assert.match(food.narration, /contaminación cruzada/i);
assert.match(food.narration, /calentamiento fue uniforme/i);
assert.ok(food.forbidden.includes("claim that excess microwave time automatically contaminates food"));
assert.ok(food.forbidden.includes("equate overcooking with spoilage or microbial contamination"));
assert.ok(food.forbidden.includes("show pathogens as decoration without a causal route"));
assert.match(food.scenes[2].visual_action, /utensilio contaminado transfiere microorganismos entre superficies/i);
assert.match(food.scenes[2].visual_action, /mapa térmico revela una zona fría/i);
assert.match(food.scenes[1].continuity_anchor, /No usar bacterias/i);

// Safe regression fixture; no provider, deployment or paid service is invoked.
console.log("Domain scenario fixtures: WhatsApp novice tutorial and microwave vegetable food-safety causality: PASS");
