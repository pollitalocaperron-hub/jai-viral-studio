import assert from "node:assert/strict";
import { getVisualStyleProfileIds, resolveVisualStyleProfile } from "../api/visual-style-profiles.js";

const profile = resolveVisualStyleProfile();
assert.deepEqual(getVisualStyleProfileIds(), [profile.id]);
assert.equal(profile.id, "cinematic-cartoon-story");

const requiredCapabilities = [
  "vertical 9:16",
  "never a slide deck",
  "DOMAIN ADAPTATION",
  "software",
  "legible screen UI",
  "older or novice learner",
  "food safety",
  "microbial cross-contamination",
  "biology and natural science",
  "history, geography and society",
  "mathematics, finance and abstract ideas",
  "Every narrated sentence",
  "Never invent interface labels",
  "initial state",
  "visible result",
  "camera push-ins",
  "A camera move or particle burst alone never counts",
  "Audit the video as an instructional animated film",
  "fake UI",
  "unreadable text"
];
for (const phrase of requiredCapabilities) {
  assert.ok(
    [profile.prompt, profile.motion, profile.audit].some(value => value.toLowerCase().includes(phrase.toLowerCase())),
    "Visual direction must explicitly cover: " + phrase
  );
}

assert.match(profile.prompt, /exact control being tapped/i);
assert.match(profile.prompt, /distinguish heat damage, spoilage and microbial cross-contamination/i);
assert.match(profile.motion, /resulting screen state/i);
assert.match(profile.motion, /initial state, meaningful action and visible result/i);
assert.match(profile.audit, /first-time or older user/i);
assert.match(profile.audit, /distinguishes contamination, spoilage, heating and quality changes/i);

console.log("Adaptive visual direction: software tutorials, food safety, science, history, abstract topics, purposeful motion and factual guardrails: PASS");
