import assert from "node:assert/strict";
import { auditRenderedShot } from "../jai-visual-audit.js";

function frame(shift = 0) {
  const width = 720, height = 1280, data = new Uint8ClampedArray(width * height * 4);
  const corners = { tl: [8, 18, 36], tr: [24, 42, 58], bl: [28, 38, 48], br: [54, 52, 60] };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const fx = x / (width - 1), fy = y / (height - 1);
    const top = corners.tl.map((value, c) => value * (1 - fx) + corners.tr[c] * fx);
    const bottom = corners.bl.map((value, c) => value * (1 - fx) + corners.br[c] * fx);
    const color = top.map((value, c) => Math.round(value * (1 - fy) + bottom[c] * fy));
    const i = (y * width + x) * 4;
    data[i] = color[0]; data[i + 1] = color[1]; data[i + 2] = color[2]; data[i + 3] = 255;
  }
  const shapes = [
    [160 + shift, 260, 400 + shift, 720, [226, 154, 72]],
    [220, 180, 490, 340, [241, 196, 150]],
    [420 - shift, 520, 520 - shift, 760, [74, 156, 188]],
    [80, 900, 640, 1080, [74, 112, 84]],
    [280, 460, 360, 620, [238, 210, 92]],
    [500, 780, 590, 900, [136, 169, 198]]
  ];
  for (const [x1, y1, x2, y2, color] of shapes) {
    for (let y = y1; y < y2; y++) for (let x = x1; x < x2; x++) {
      const i = (y * width + x) * 4;
      const texture = ((x + y) % 31 === 0) ? 12 : 0;
      data[i] = Math.min(255, color[0] + texture);
      data[i + 1] = Math.min(255, color[1] + texture);
      data[i + 2] = Math.min(255, color[2] + texture);
    }
  }
  return data;
}
const neutral = { x: 0, y: 0, rotation: 0, scale: 1, opacity: 1 };
const shot = {
  shot_id: "visual-audit-fixture", subject: "Hoja verde",
  layers: [
    { id: "subject", role: "subject", description: "Hoja principal", path_d: "M 100 100 C 120 80 180 80 200 100 Z" },
    { id: "tool", role: "tool", description: "Herramienta de apoyo", path_d: "M 100 100 C 120 80 180 80 200 100 Z" },
    { id: "effect", role: "effect", description: "Partículas visibles", path_d: "M 100 100 C 120 80 180 80 200 100 Z" },
    { id: "background", role: "background", description: "Fondo", path_d: "M 100 100 C 120 80 180 80 200 100 Z" },
    { id: "detail", role: "detail", description: "Nervadura", path_d: "M 100 100 C 120 80 180 80 200 100 Z" },
    { id: "ingredient", role: "ingredient", description: "Agua", path_d: "M 100 100 C 120 80 180 80 200 100 Z" }
  ],
  animation_steps: [
    { target_id: "tool", action: "La herramienta se desplaza", start_progress: 0, end_progress: .7, from_transform: neutral, to_transform: { ...neutral, x: 48, y: 24 } },
    { target_id: "effect", action: "Las partículas ascienden", start_progress: .2, end_progress: 1, from_transform: neutral, to_transform: { ...neutral, x: -32, y: -40 } }
  ]
};
const pass = auditRenderedShot({ shot, width: 720, height: 1280, pixels: frame(24), earlyPixels: frame(0), latePixels: frame(48) });
assert.equal(pass.status, "pass", JSON.stringify(pass));
assert.ok(pass.metrics.raster.colorBins >= 8);
assert.equal(pass.metrics.raster.backgroundModel, "bilinear-corner-gradient", "Raster QC must account for illustrated gradient backdrops.");
assert.ok(pass.metrics.frameDifferenceRatio >= .0008);
assert.equal(pass.metrics.motion.physicalTargets, 2);

// Semantic role normalization must accept provider variants without weakening the one-subject rule.
const normalizedSubject = structuredClone(shot);
normalizedSubject.layers[0].role = "main subject";
const normalizedPass = auditRenderedShot({ shot: normalizedSubject, width: 720, height: 1280, pixels: frame(24), earlyPixels: frame(0), latePixels: frame(48) });
assert.equal(normalizedPass.status, "pass", JSON.stringify(normalizedPass));
const missingSubject = structuredClone(shot);
missingSubject.layers[0].role = "ingredient";
const missingSubjectRejected = auditRenderedShot({ shot: missingSubject, width: 720, height: 1280, pixels: frame(24), earlyPixels: frame(0), latePixels: frame(48) });
assert.equal(missingSubjectRejected.status, "revise");
assert.ok(missingSubjectRejected.issues.some(issue => /único sujeto principal/.test(issue)));

const blank = new Uint8ClampedArray(720 * 1280 * 4);
for (let i = 3; i < blank.length; i += 4) blank[i] = 255;
const rejected = auditRenderedShot({ shot, width: 720, height: 1280, pixels: blank, earlyPixels: blank, latePixels: blank });
assert.equal(rejected.status, "revise");
assert.ok(rejected.issues.some(issue => /diversidad cromática|ocupación visual|contraste|contornos|movimiento visible/.test(issue)));

const oneMotion = structuredClone(shot);
oneMotion.animation_steps = [shot.animation_steps[0]];
const motionRejected = auditRenderedShot({ shot: oneMotion, width: 720, height: 1280, pixels: frame(24), earlyPixels: frame(0), latePixels: frame(48) });
assert.equal(motionRejected.status, "revise");
assert.ok(motionRejected.issues.some(issue => /dos capas funcionales distintas/.test(issue)));

console.log("Independent deterministic visual audit: PASS (raster detail, contrast, frame motion, two physical targets, fail-closed cases).");
