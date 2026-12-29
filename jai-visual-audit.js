const BACKGROUND_ROLES = new Set(["background", "backdrop", "environment", "context", "setting"]);
const MOVABLE_ROLES = new Set(["subject", "main_subject", "primary_subject", "character", "tool", "utensil", "appliance", "appliance_component", "ingredient", "prop", "effect", "detail", "evidence"]);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
function pixelMetrics(pixels, width, height) {
  if (!pixels || pixels.length !== width * height * 4) return null;
  const stride = 8, colors = new Map();
  let samples = 0, sum = 0, sumSquares = 0, edgeCount = 0, edgePairs = 0, foregroundSamples = 0;
  let previousRow = null;
  const cornerAverage = (left, top) => {
    const patch = Math.max(stride * 2, Math.round(Math.min(width, height) * .025 / stride) * stride);
    const totals = [0, 0, 0]; let count = 0;
    for (let y = top ? 0 : height - patch; y < (top ? patch : height); y += stride) {
      for (let x = left ? 0 : width - patch; x < (left ? patch : width); x += stride) {
        const offset = (y * width + x) * 4;
        if (pixels[offset + 3] < 16) continue;
        totals[0] += pixels[offset]; totals[1] += pixels[offset + 1]; totals[2] += pixels[offset + 2]; count++;
      }
    }
    return count ? totals.map(value => value / count) : [0, 0, 0];
  };
  // Model a smooth illustrated backdrop from its four corner colors. This distinguishes
  // foreground objects from intentional gradients instead of treating every gradient
  // color as foreground noise or assuming the most common color is the background.
  const corners = { tl: cornerAverage(true, true), tr: cornerAverage(false, true),
    bl: cornerAverage(true, false), br: cornerAverage(false, false) };
  for (let y = 0; y < height; y += stride) {
    let previous = null;
    for (let x = 0; x < width; x += stride) {
      const offset = (y * width + x) * 4;
      const r = pixels[offset], g = pixels[offset + 1], b = pixels[offset + 2], a = pixels[offset + 3];
      if (a < 16) continue;
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      colors.set(key, (colors.get(key) || 0) + 1);
      const luma = .2126 * r + .7152 * g + .0722 * b;
      samples++; sum += luma; sumSquares += luma * luma;
      if (previous !== null) { edgePairs++; if (Math.abs(luma - previous) >= 22) edgeCount++; }
      previous = luma;
      if (previousRow && previousRow[x / stride] !== undefined) {
        edgePairs++;
        if (Math.abs(luma - previousRow[x / stride]) >= 22) edgeCount++;
      }
      if (!previousRow) previousRow = [];
      previousRow[x / stride] = luma;
      const fx = x / Math.max(1, width - 1), fy = y / Math.max(1, height - 1);
      const expected = [0, 1, 2].map(channel => {
        const topColor = corners.tl[channel] * (1 - fx) + corners.tr[channel] * fx;
        const bottomColor = corners.bl[channel] * (1 - fx) + corners.br[channel] * fx;
        return topColor * (1 - fy) + bottomColor * fy;
      });
      if (Math.max(Math.abs(r - expected[0]), Math.abs(g - expected[1]), Math.abs(b - expected[2])) >= 42) foregroundSamples++;
    }
  }
  if (!samples) return null;
  const dominant = Math.max(...colors.values());
  const mean = sum / samples;
  return {
    samples, colorBins: colors.size, dominantColorRatio: dominant / samples,
    foregroundRatio: foregroundSamples / samples,
    backgroundModel: "bilinear-corner-gradient",
    luminanceVariance: Math.max(0, sumSquares / samples - mean * mean),
    edgeDensity: edgePairs ? edgeCount / edgePairs : 0
  };
}
function motionMetrics(shot) {
  const layers = Array.isArray(shot?.layers) ? shot.layers : [];
  const byId = new Map(layers.map(layer => [String(layer?.id || ""), layer]));
  const steps = Array.isArray(shot?.animation_steps) ? shot.animation_steps : [];
  const targets = new Set(), physical = [];
  for (const step of steps) {
    const id = String(step?.target_id || ""), layer = byId.get(id);
    if (!id || !layer || BACKGROUND_ROLES.has(String(layer.role || "").toLowerCase().replace(/[\s-]+/g, "_"))) continue;
    targets.add(id);
    const from = step.from_transform || {}, to = step.to_transform || {};
    const dx = Number(to.x || 0) - Number(from.x || 0);
    const dy = Number(to.y || 0) - Number(from.y || 0);
    const rotation = Number(to.rotation || 0) - Number(from.rotation || 0);
    const scale = Number(to.scale ?? 1) - Number(from.scale ?? 1);
    const displacement = Math.hypot(dx, dy) + Math.abs(rotation) * .75 + Math.abs(scale) * 80;
    if (displacement >= 24 && Number(step.end_progress) > Number(step.start_progress)) physical.push({ id, displacement });
  }
  return { distinctTargets: targets.size, physicalTargets: physical.length, physical };
}
export function auditRenderedShot({ shot, width, height, pixels, earlyPixels, latePixels }) {
  const issues = [];
  const layers = Array.isArray(shot?.layers) ? shot.layers : [];
  const ids = layers.map(layer => String(layer?.id || ""));
  const subjectLayers = layers.filter(layer => ["subject", "main_subject", "primary_subject"].includes(String(layer?.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_")));
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 180 || height < 320 || Math.abs(width / height - 9 / 16) > .015) issues.push("El fotograma no conserva una resolución vertical 9:16 legible.");
  if (layers.length !== 6) issues.push("La toma no contiene exactamente seis capas visuales.");
  if (ids.some(id => !id) || new Set(ids).size !== ids.length) issues.push("Las capas tienen identificadores ausentes o duplicados.");
  if (subjectLayers.length !== 1) issues.push("La toma no identifica un único sujeto principal.");
  if (layers.some(layer => typeof layer.path_d !== "string" || layer.path_d.length < 18 || !String(layer.description || "").trim())) issues.push("Hay una capa sin geometría o descripción suficiente.");
  const motion = motionMetrics(shot);
  if (motion.distinctTargets < 2 || motion.physicalTargets < 2) issues.push("La acción no mueve físicamente al menos dos capas funcionales distintas.");
  const mid = pixelMetrics(pixels, width, height);
  const early = pixelMetrics(earlyPixels, width, height);
  const late = pixelMetrics(latePixels, width, height);
  if (!mid || !early || !late) issues.push("No se pudieron leer los píxeles de los tres fotogramas de auditoría.");
  if (mid) {
    if (mid.colorBins < 8) issues.push("La imagen tiene diversidad cromática insuficiente para una ilustración por capas.");
    if (mid.foregroundRatio < .018 || mid.foregroundRatio > .94) issues.push("La ocupación visual indica un fotograma vacío o saturado por un solo color.");
    if (mid.luminanceVariance < 180) issues.push("El fotograma carece de contraste tonal suficiente.");
    if (mid.edgeDensity < .006) issues.push("El fotograma carece de contornos y detalle rasterizado suficiente.");
  }
  let frameDifferenceRatio = 0;
  if (earlyPixels && latePixels && earlyPixels.length === latePixels.length && earlyPixels.length === width * height * 4) {
    let changed = 0, sampled = 0;
    for (let y = 0; y < height; y += 8) for (let x = 0; x < width; x += 8) {
      const i = (y * width + x) * 4;
      const delta = Math.max(Math.abs(earlyPixels[i] - latePixels[i]), Math.abs(earlyPixels[i + 1] - latePixels[i + 1]), Math.abs(earlyPixels[i + 2] - latePixels[i + 2]));
      sampled++; if (delta >= 24) changed++;
    }
    frameDifferenceRatio = sampled ? changed / sampled : 0;
    if (frameDifferenceRatio < .0008) issues.push("La comparación de fotogramas no demuestra movimiento visible durante la toma.");
  }
  const score = clamp(Math.round((mid ? Math.min(1, mid.colorBins / 24) * 20 + Math.min(1, mid.edgeDensity / .035) * 25 + Math.min(1, mid.luminanceVariance / 1800) * 15 + Math.min(1, mid.foregroundRatio / .22) * 15 : 0) + Math.min(1, frameDifferenceRatio / .012) * 15 + (motion.physicalTargets >= 2 ? 10 : 0)), 0, 100);
  return {
    status: issues.length ? "revise" : "pass",
    score,
    reason: issues.length ? issues[0] : "Auditoría local independiente: geometría de seis capas, legibilidad rasterizada, contraste, contornos y desplazamiento físico comprobados.",
    issues,
    metrics: { raster: mid, frameDifferenceRatio, motion }
  };
}

if (typeof window !== "undefined") window.JAIVisualAudit = { auditRenderedShot };
