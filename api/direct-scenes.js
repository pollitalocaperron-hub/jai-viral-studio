import { applyApiCors } from "../cors.js";
import { fetchGeminiWithRetry } from "./gemini-request.js";
import { resolveVisualStyleProfile } from "./visual-style-profiles.js";
import { normalizeLegacyShot, getSceneReadiness } from "./jai-scene-contract.js";
import { validateCharacterRigContinuity, validateMotionStepContinuity } from "../jai-2d-motion-engine.js";

function parseRange(value) {
  const match = String(value || "").replace(/[–—]/g, "-").match(/^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/);
  if (!match) return null;
  const seconds = value => Number(value.split(":")[0]) * 60 + Number(value.split(":")[1]);
  const start = seconds(match[1]), end = seconds(match[2]);
  return end > start ? { start, end } : null;
}
function clean(value, max = 500) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function getRetryAfterSeconds(response, message = "") {
  const headers = response?.headers;
  const parseDuration = value => {
    const match = String(value || "").trim().match(/^(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|sec(?:onds?)?|m|min(?:utes?)?|h|hours?)?$/i);
    if (!match) return null;
    const amount = Number(match[1]), unit = String(match[2] || "s").toLowerCase();
    const seconds = /^ms|millisecond/.test(unit) ? amount / 1000 : /^m|min/.test(unit) ? amount * 60 : /^h|hour/.test(unit) ? amount * 3600 : amount;
    return Number.isFinite(seconds) && seconds > 0 ? Math.max(1, Math.ceil(seconds)) : null;
  };
  const retryAfter = headers?.get("retry-after");
  if (retryAfter) {
    const seconds = parseDuration(retryAfter);
    if (seconds) return seconds;
    const dateSeconds = Math.ceil((Date.parse(retryAfter) - Date.now()) / 1000);
    if (Number.isFinite(dateSeconds) && dateSeconds > 0) return dateSeconds;
  }
  const retryAfterMs = Number(headers?.get("retry-after-ms"));
  if (Number.isFinite(retryAfterMs) && retryAfterMs > 0) return Math.max(1, Math.ceil(retryAfterMs / 1000));
  const resets = ["x-ratelimit-reset-requests", "x-ratelimit-reset-tokens", "x-ratelimit-reset"].map(name => parseDuration(headers?.get(name))).filter(Boolean);
  if (resets.length) return Math.max(...resets);
  const messageMatch = String(message).match(/(?:retry|try again|in)\s*(?:after|in)?\s*(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|sec(?:onds?)?|m|min(?:utes?)?)?/i);
  if (messageMatch) return parseDuration(messageMatch[1] + (messageMatch[2] || "s"));
  return null;
}
function parseProviderPayload(raw, response, provider) {
  const source = String(raw || "").trim();
  let data;
  try {
    data = JSON.parse(source);
  } catch {
    const error = new Error(provider + " devolvió un cuerpo HTTP no JSON (HTTP " + response.status + ").");
    error.status = Number(response.status || 0);
    error.retryAfterSeconds = getRetryAfterSeconds(response, source);
    error.responseExcerpt = source.slice(0, 240);
    throw error;
  }
  if (!response.ok) {
    const message = data?.error?.message || data?.message || (provider + " HTTP " + response.status);
    const error = new Error(String(message).slice(0, 260));
    error.status = Number(response.status || 0);
    error.retryAfterSeconds = getRetryAfterSeconds(response, error.message);
    throw error;
  }
  return data;
}

function getVectorPathBounds(path) {
  const source = String(path || "").trim();
  const tokens = source.match(/[a-zA-Z]|[-+]?(?:\d*\.)?\d+(?:e[-+]?\d+)?/gi) || [];
  if (!tokens.length || tokens.join("").length === 0) return null;
  // Reject unparsed characters instead of silently measuring a partial path.
  if (source.replace(/[\s,]/g, "").toLowerCase() !== tokens.join("").toLowerCase()) return null;
  const arity = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7 };
  const points = [];
  let i = 0, command = "", x = 0, y = 0, startX = 0, startY = 0, firstMove = false;
  const add = (px, py) => {
    if (!Number.isFinite(px) || !Number.isFinite(py)) throw new Error("invalid path coordinate");
    points.push([px, py]);
  };
  try {
    while (i < tokens.length) {
      if (/^[a-z]$/i.test(tokens[i])) {
        command = tokens[i++];
        if (command.toUpperCase() === "Z") {
          x = startX; y = startY; add(x, y); command = "";
          continue;
        }
      } else if (!command) return null;
      const upper = command.toUpperCase(), relative = command !== upper, count = arity[upper];
      if (!count) return null;
      if (i + count > tokens.length || tokens.slice(i, i + count).some(token => /^[a-z]$/i.test(token))) return null;
      const v = tokens.slice(i, i + count).map(Number);
      if (v.some(value => !Number.isFinite(value))) return null;
      i += count;
      const ax = value => relative ? x + value : value;
      const ay = value => relative ? y + value : value;
      if (upper === "M" || upper === "L" || upper === "T") {
        x = ax(v[0]); y = ay(v[1]); add(x, y);
        if (upper === "M") { startX = x; startY = y; command = relative ? "l" : "L"; }
      } else if (upper === "H") { x = ax(v[0]); add(x, y); }
      else if (upper === "V") { y = ay(v[0]); add(x, y); }
      else if (upper === "C") {
        add(ax(v[0]), ay(v[1])); add(ax(v[2]), ay(v[3]));
        x = ax(v[4]); y = ay(v[5]); add(x, y);
      } else if (upper === "S" || upper === "Q") {
        add(ax(v[0]), ay(v[1])); x = ax(v[2]); y = ay(v[3]); add(x, y);
      } else if (upper === "A") {
        if (v[0] < 0 || v[1] < 0 || ![0,1].includes(v[3]) || ![0,1].includes(v[4])) return null;
        // Arc extrema are conservatively enclosed by the endpoint plus its radii.
        add(x - v[0], y - v[1]); add(x + v[0], y + v[1]);
        x = ax(v[5]); y = ay(v[6]); add(x - v[0], y - v[1]); add(x + v[0], y + v[1]); add(x, y);
      }
      firstMove = true;
    }
  } catch { return null; }
  if (!firstMove || points.length < 2) return null;
  const xs = points.map(point => point[0]), ys = points.map(point => point[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  return { minX, maxX, minY, maxY, width: maxX - minX, height: maxY - minY,
    areaRatio: Math.max(0, maxX - minX) * Math.max(0, maxY - minY) / (720 * 1280) };
}
const RIG_PARENT = {
  head: "torso", hair: "head", eyes: "head", mouth: "head", face: "head",
  upper_arm: "torso", arm_upper: "torso", forearm: "upper_arm", lower_arm: "upper_arm", hand: "forearm",
  upper_leg: "torso", thigh: "torso", lower_leg: "upper_leg", shin: "upper_leg", foot: "lower_leg"
};
function inferBoneParent(partId, characterId, layerIds) {
  const part = String(partId || "").toLowerCase().replace(/[ -]/g, "_");
  const candidate = RIG_PARENT[part];
  if (candidate && layerIds.has(characterId + ":" + candidate)) return candidate;
  return null;
}
function normalizeProviderCharacterRigs(shots) {
  if (!Array.isArray(shots)) return shots;
  const nonAnatomicalRoles = new Set(["prop", "tool", "utensil", "ingredient", "appliance", "appliance_component", "environment", "background", "detail", "effect", "evidence"]);
  const normalizeRole = layer => String(layer?.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  const inferPart = layer => {
    const role = normalizeRole(layer);
    // Only "detail" is eligible for anatomical inference, and only when its ID or
    // description explicitly names a body part. Props, tools, ingredients and effects
    // must never be reclassified as anatomy from incidental wording.
    if (nonAnatomicalRoles.has(role) && role !== "detail") return "";
    const text = [layer?.id, layer?.part_id, layer?.role, layer?.description].join(" ").toLowerCase().replace(/[_-]+/g, " ");
    if (/\b(head|cabeza)\b/.test(text)) return "head";
    if (/\b(torso|body|cuerpo|chest)\b/.test(text)) return "torso";
    if (/\b(hand|mano)\b/.test(text)) return "hand";
    if (/\b(arm|brazo)\b/.test(text)) return "arm";
    return "";
  };
  const humanContext = shot => /\b(chef|person|human|protagonist|host|cook|persona|humano)\b/i.test(clean(shot?.subject, 180)) ||
    (Array.isArray(shot?.layers) && shot.layers.some(layer => /\b(chef|person|human|protagonist|host|cook|persona|humano)\b/i.test(clean(layer?.description, 180))));
  const anatomicalLayers = shot => (Array.isArray(shot?.layers) ? shot.layers : []).filter(layer => !nonAnatomicalRoles.has(normalizeRole(layer)) &&
    (["head", "torso", "arm", "hand"].includes(String(layer?.part_id || "").toLowerCase().replace(/[ -]+/g, "_")) || !!inferPart(layer)));
  for (const shot of shots) {
    if (!humanContext(shot)) continue;
    for (const layer of Array.isArray(shot.layers) ? shot.layers : []) {
      const role = normalizeRole(layer);
      const originalPart = clean(layer.part_id, 80).toLowerCase().replace(/[ -]+/g, "_");
      const exactAnatomicalPart = ["head", "torso", "arm", "hand"].includes(originalPart);
      const inferredDetailPart = role === "detail" ? inferPart(layer) : "";
      const isExplicitAnatomicalDetail = role === "detail" &&
        (exactAnatomicalPart || ["head", "torso", "arm", "hand"].includes(inferredDetailPart));
      if (nonAnatomicalRoles.has(role) && (exactAnatomicalPart || isExplicitAnatomicalDetail)) {
        if (isExplicitAnatomicalDetail) {
          const relatedCharacterId = clean(layer.character_id, 80) || shot.layers.find(candidate =>
            candidate !== layer && !nonAnatomicalRoles.has(normalizeRole(candidate)) && clean(candidate.character_id, 80)
          )?.character_id || "main_character";
          const hasArm = shot.layers.some(candidate => candidate !== layer &&
            !nonAnatomicalRoles.has(normalizeRole(candidate)) &&
            String(candidate.part_id || "").toLowerCase().replace(/[ -]+/g, "_").includes("arm"));
          layer.character_id = relatedCharacterId;
          layer.parent_part_id = clean(layer.parent_part_id, 80) || ((originalPart || inferredDetailPart) === "hand" && hasArm ? "arm" : "torso");
          layer.part_id = originalPart || inferredDetailPart;
          // Only an explicit anatomy layer labeled "detail" can be promoted to the rig.
          layer.role = "subject";
        } else if (clean(layer.character_id, 80)) {
          // A prop/tool may carry incorrect anatomy metadata. Keep its identity as a prop
          // so it cannot satisfy the missing-limb contract or replace a real rig bone.
          layer.parent_part_id = clean(layer.parent_part_id, 80) || "torso";
          layer.part_id = clean(layer.id, 80) || (role + "_attachment");
          layer.role = "subject";
        } else {
          layer.part_id = null;
          layer.parent_part_id = null;
        }
      }
    }
    const candidates = anatomicalLayers(shot).map(layer => ({ layer, part: clean(layer.part_id, 80) || inferPart(layer) })).filter(item => item.part);
    const characterId = candidates.map(item => clean(item.layer.character_id, 80)).find(Boolean) || "main_character";
    const hasArm = candidates.some(item => /arm/.test(item.part.toLowerCase()));
    for (const item of candidates) {
      item.layer.character_id = clean(item.layer.character_id, 80) || characterId;
      item.layer.part_id = clean(item.layer.part_id, 80) || item.part;
      if (item.part === "torso" && ["torso", "character"].includes(normalizeRole(item.layer))) item.layer.role = "subject";
      if (!clean(item.layer.parent_part_id, 80) && item.part !== "torso") {
        item.layer.parent_part_id = item.part === "hand" && hasArm ? "arm" : "torso";
      }
    }
  }
  const referenceRigs = new Map();
  for (const shot of shots) {
    if (!humanContext(shot)) continue;
    const layers = anatomicalLayers(shot);
    const characterId = layers.map(layer => clean(layer.character_id, 80)).find(Boolean) || "main_character";
    const parts = new Map(layers.map(layer => [String(layer.part_id || inferPart(layer)).toLowerCase().replace(/[ -]+/g, "_"), layer]));
    if (parts.has("head") && parts.has("torso") && [...parts.keys()].some(part => /arm|hand/.test(part)) && !referenceRigs.has(characterId)) {
      referenceRigs.set(characterId, { parts, scene_index: shot.scene_index });
    }
  }
  for (const shot of shots) {
    if (!humanContext(shot)) continue;
    const layers = anatomicalLayers(shot);
    const characterId = layers.map(layer => clean(layer.character_id, 80)).find(Boolean) || "main_character";
    const reference = referenceRigs.get(characterId) || [...referenceRigs.values()][0];
    if (!reference) continue;
    const parts = new Set(layers.map(layer => String(layer.part_id || inferPart(layer)).toLowerCase().replace(/[ -]+/g, "_")));
    const required = ["head", "torso"];
    if (![...parts].some(part => /arm|hand/.test(part))) required.push(reference.parts.has("hand") ? "hand" : "arm");
    for (const part of required) {
      if (parts.has(part)) continue;
      const source = reference.parts.get(part);
      if (!source || shot.layers.length >= 8) continue;
      let id = clean(source.id, 80) || ("character_" + part);
      if (shot.layers.some(layer => String(layer.id) === id)) id = id + "_rig";
      shot.layers.push({
        ...source,
        id,
        character_id: characterId,
        part_id: part,
        parent_part_id: part === "head" || part === "hand" || part === "arm" ? "torso" : null,
        role: part === "torso" ? "subject" : "character",
        rig_reused_from_scene: reference.scene_index
      });
      parts.add(part);
    }
  }
  return shots;
}
function normalizeSubjectRoleCardinality(shots) {
  if (!Array.isArray(shots)) return shots;
  const mainRoles = new Set(["subject", "main_subject", "primary_subject"]);
  const normalizeRole = layer => String(layer?.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  const secondaryRole = layer => {
    const text = [layer?.id, layer?.description, layer?.visual_state].join(" ").toLowerCase().replace(/[_-]+/g, " ");
    if (/\b(light|sunlight|sunbeam|photon|ray|rayo|luz|brillo|glow|effect|efecto)\b/.test(text)) return "effect";
    if (/\b(shaker|especiero|spatula|espátula|knife|cuchillo|pan|sartén|board|tabla|plate|plato|utensil|utensilio|tool|herramienta|beaker|vaso|microscope|microscopio|container|recipiente)\b/.test(text)) return "prop";
    if (/\b(food|meat|carne|patty|bun|bread|pan|cheese|queso|vegetable|verdura|fruit|fruta|ingredient|ingrediente|leaf|hoja|root|raíz|seed|semilla|plant|planta|chloroplast|cloroplasto|glucose|glucosa|molecule|molécula|water|agua|sugar|azúcar|starch|almidón|nutrient|nutriente|soil|suelo|spice|especia)\b/.test(text)) return "ingredient";
    return "detail";
  };
  const tokenize = value => String(value || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/).filter(token => token.length > 3 && !["para", "sobre", "desde", "hasta", "con", "esta", "este", "that", "this"].includes(token));
  for (const shot of shots) {
    const layers = Array.isArray(shot?.layers) ? shot.layers : [];
    if (!layers.length) continue;
    // A provider repair can label a valid anatomical layer as "detail" or "subject".
    // Restore its rig role from explicit character metadata before choosing the one focal subject.
    for (const layer of layers) {
      const part = String(layer?.part_id || "").trim().toLowerCase().replace(/[ -]+/g, "_");
      if (!clean(layer?.character_id, 80) || !part) continue;
      if (part === "torso" || part.endsWith("_torso")) layer.role = "subject";
      else if (/head|arm|hand/.test(part) && ["subject", "main_subject", "primary_subject", "detail", "evidence"].includes(normalizeRole(layer))) {
        layer.role = "character";
      }
    }
    let candidates = layers.filter(layer => mainRoles.has(normalizeRole(layer)));
    const characterTorso = layers.find(layer =>
      clean(layer?.character_id, 80) && String(layer?.part_id || "").toLowerCase().replace(/[ -]+/g, "_") === "torso"
    );
    if (characterTorso && !candidates.includes(characterTorso)) candidates.unshift(characterTorso);
    let keep = characterTorso || null;
    if (!keep && candidates.length) {
      const subjectTokens = tokenize(shot?.subject);
      const score = layer => {
        const text = tokenize([layer?.id, layer?.description].join(" "));
        return subjectTokens.reduce((total, token) => total + (text.includes(token) ? 1 : 0), 0) +
          (["main_subject", "primary_subject"].includes(normalizeRole(layer)) ? 0.25 : 0);
      };
      keep = [...candidates].sort((left, right) => score(right) - score(left))[0];
    }
    if (!keep && !candidates.length) {
      const nonBackdrop = layers.filter(layer => !["environment", "context", "background"].includes(normalizeRole(layer)));
      keep = nonBackdrop[0] || null;
      if (keep) candidates = [keep];
    }
    if (!keep) continue;
    for (const layer of candidates) layer.role = layer === keep ? "subject" : secondaryRole(layer);
  }
  return shots;
}
function buildReusableRigs(shots) {
  const characters = new Map();
  for (const shot of shots) for (const layer of shot.layers || []) {
    if (!layer.character_id || !layer.part_id) continue;
    const key = String(layer.character_id);
    if (!characters.has(key)) characters.set(key, new Map());
    const parts = characters.get(key), part = String(layer.part_id).slice(0, 80);
    if (!parts.has(part)) parts.set(part, { bone_id: part, part_id: part, parent_bone_id: clean(layer.parent_part_id, 80), description: layer.description, pivot_x: layer.pivot_x, pivot_y: layer.pivot_y, source_layer_id: layer.id, source_shot_id: shot.shot_id });
    else if (!parts.get(part).parent_bone_id && clean(layer.parent_part_id, 80)) parts.get(part).parent_bone_id = clean(layer.parent_part_id, 80);
  }
  return [...characters.entries()].map(([character_id, parts]) => {
    const ids = new Set([...parts.keys()].map(part => character_id + ":" + part.toLowerCase().replace(/[ -]/g, "_")));
    return { rig_id: "rig-" + character_id, character_id, coordinate_space: "720x1280", reusable: true,
      bones: [...parts.values()].map(bone => ({ ...bone, parent_bone_id: bone.parent_bone_id && ids.has(character_id + ":" + bone.parent_bone_id.toLowerCase().replace(/[ -]/g, "_")) && bone.parent_bone_id.toLowerCase().replace(/[ -]/g, "_") !== bone.part_id.toLowerCase().replace(/[ -]/g, "_") ? bone.parent_bone_id : inferBoneParent(bone.part_id, character_id, ids) })) };
  });
}
function buildCharacterBible(shots) {
  const characters = new Map();
  for (const shot of Array.isArray(shots) ? shots : []) {
    for (const layer of Array.isArray(shot?.layers) ? shot.layers : []) {
      const characterId = clean(layer?.character_id, 80);
      const partId = clean(layer?.part_id, 80);
      if (!characterId || !partId) continue;
      if (!characters.has(characterId)) characters.set(characterId, new Map());
      const parts = characters.get(characterId);
      if (!parts.has(partId)) parts.set(partId, {
        part_id: partId,
        description: clean(layer?.description, 260),
        role: clean(layer?.role, 120),
        pivot_x: Number.isFinite(Number(layer?.pivot_x)) ? Number(layer.pivot_x) : null,
        pivot_y: Number.isFinite(Number(layer?.pivot_y)) ? Number(layer.pivot_y) : null
      });
    }
  }
  return [...characters.entries()].map(([character_id, parts]) => ({
    character_id,
    parts: [...parts.values()]
  }));
}
function buildNarrationSync(shot) {
  const duration = Math.max(0, Number(shot.end_seconds) - Number(shot.start_seconds));
  return (shot.animation_steps || []).map((step, index) => {
    const start = Number(shot.start_seconds) + duration * Number(step.start_progress);
    const end = Number(shot.start_seconds) + duration * Number(step.end_progress);
    const action = String(step.action || "").toLowerCase();
    const sound = /reveal|appear|show/.test(action) ? "soft_reveal" : /impact|hit|drop|slam/.test(action) ? "impact" :
      /move|turn|rotate|walk|gesture|wave/.test(action) ? "movement_whoosh" : "subtle_transition";
    return { event_id: shot.shot_id + "-sync-" + (index + 1), target_id: step.target_id,
      narration_segment: shot.narration_segment, subtitle: shot.subtitle, action: step.action,
      start_seconds: Number(start.toFixed(3)), end_seconds: Number(end.toFixed(3)),
      sound_cue: sound, camera_change: index === 0 ? "shot_entry" : "hold_or_reframe",
      from_transform: step.from_transform, to_transform: step.to_transform };
  });
}
function ensureDistinctSceneMotionTargets(shots) {
  for (const shot of Array.isArray(shots) ? shots : []) {
    const steps = Array.isArray(shot.animation_steps) ? shot.animation_steps : [];
    const layers = Array.isArray(shot.layers) ? shot.layers : [];
    if (steps.length < 2 || new Set(steps.map(step => String(step.target_id))).size >= 2) continue;
    const activeTarget = String(steps[0].target_id || "");
    const isFunctional = layer => {
      const role = String(layer.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
      return String(layer.id) !== activeTarget && ["tool", "utensil", "appliance", "appliance_component", "ingredient", "object", "prop", "detail"].includes(role);
    };
    const articulatedLimb = layers.find(layer => String(layer.id) !== activeTarget &&
      clean(layer.character_id, 80) && /^(hand|arm|forearm|upper_arm)$/.test(String(layer.part_id || "").toLowerCase().replace(/[ -]+/g, "_")));
    const candidate = articulatedLimb || layers.find(isFunctional) || layers.find(layer => {
      const role = String(layer.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
      return String(layer.id) !== activeTarget && ["subject", "main_subject", "primary_subject"].includes(role);
    });
    if (candidate) {
      const step = steps[steps.length - 1];
      step.target_id = String(candidate.id);
      if (articulatedLimb && candidate === articulatedLimb) step.action = "La mano o brazo articulado acompaña físicamente el movimiento del objeto en la zona de trabajo.";
    }
  }
}
function applyMinimumVisibleActionMotion(shots) {
  const clamp = value => Math.max(-96, Math.min(96, Number(value) || 0));
  for (const shot of Array.isArray(shots) ? shots : []) for (const step of Array.isArray(shot?.animation_steps) ? shot.animation_steps : []) {
    const from = step?.from_transform, originalTo = step?.to_transform;
    if (!from || !originalTo) continue;
    const delta = Math.max(Math.abs(Number(originalTo.x)-Number(from.x)), Math.abs(Number(originalTo.y)-Number(from.y)),
      Math.abs(Number(originalTo.rotation)-Number(from.rotation))*1.5, Math.abs(Number(originalTo.scale)-Number(from.scale))*100);
    if (delta >= 48) continue;
    const shift = value => {
      const current = Number(value) || 0;
      const direction = current >= 48 ? -1 : current <= -48 ? 1 : current >= 0 ? 1 : -1;
      return clamp(current + direction * 48);
    };
    const rotate = value => {
      const current = Number(value) || 0;
      return Math.max(-360, Math.min(360, current + (current >= 328 ? -32 : current <= -328 ? 32 : current >= 0 ? 32 : -32)));
    };
    const candidates = String(step.target_id) === "arm"
      ? [{ y: shift(from.y) }, { rotation: rotate(from.rotation) }, { x: shift(from.x) }]
      : [{ x: shift(from.x) }, { y: shift(from.y) }, { rotation: rotate(from.rotation) }];
    const to = { ...originalTo };
    const visibleCandidate = candidates.find(change => {
      const candidate = { ...to, ...change };
      const delta = Math.max(Math.abs(candidate.x - Number(from.x)), Math.abs(candidate.y - Number(from.y)),
        Math.abs(candidate.rotation - Number(from.rotation)) * 1.5, Math.abs(candidate.scale - Number(from.scale)) * 100);
      return delta >= 48;
    });
    if (!visibleCandidate) continue;
    Object.assign(to, visibleCandidate);
    step.to_transform = to;
    step.motion_autocorrected = true;
    step.motion_correction_reason = "minimum_visible_physical_layer_displacement_48px";
  }
}
function readDirectorSvgAttribute(markup, name) {
  return String(markup || "").match(new RegExp("\b" + String(name) + "\\s*=\\s*[\"']([^\"']+)[\"']", "i"))?.[1] ?? null;
}
function normalizeDirectorVectorPath(value, { preserveOpen = false } = {}) {
  const raw = String(value ?? "").trim();
  const embedded = raw.match(/<path\b[^>]*\bd\s*=\s*["']([^"']+)["'][^>]*\/?\s*>/i);
  let path = embedded?.[1] || "";
  if (!path) {
    const rect = raw.match(/<rect\b[^>]*>/i)?.[0];
    const ellipse = raw.match(/<ellipse\b[^>]*>/i)?.[0];
    const circle = raw.match(/<circle\b[^>]*>/i)?.[0];
    const polygon = raw.match(/<polygon\b[^>]*>/i)?.[0];
    const number = (tag, key, fallback = 0) => {
      const value = Number(readDirectorSvgAttribute(tag, key));
      return Number.isFinite(value) ? value : fallback;
    };
    if (rect) {
      const x=number(rect,"x"), y=number(rect,"y"), w=number(rect,"width",40), h=number(rect,"height",40);
      path = "M " + x + " " + y + " L " + (x+w) + " " + y + " L " + (x+w) + " " + (y+h) + " L " + x + " " + (y+h) + " Z";
    } else if (ellipse || circle) {
      const tag = ellipse || circle, cx=number(tag,"cx",360), cy=number(tag,"cy",640);
      const r=number(tag,"r",30), rx=number(tag,"rx",r), ry=number(tag,"ry",r), k=0.5522847498;
      path = "M " + (cx-rx) + " " + cy +
        " C " + (cx-rx) + " " + (cy-k*ry) + " " + (cx-k*rx) + " " + (cy-ry) + " " + cx + " " + (cy-ry) +
        " C " + (cx+k*rx) + " " + (cy-ry) + " " + (cx+rx) + " " + (cy-k*ry) + " " + (cx+rx) + " " + cy +
        " C " + (cx+rx) + " " + (cy+k*ry) + " " + (cx+k*rx) + " " + (cy+ry) + " " + cx + " " + (cy+ry) +
        " C " + (cx-k*rx) + " " + (cy+ry) + " " + (cx-rx) + " " + (cy+k*ry) + " " + (cx-rx) + " " + cy + " Z";
    } else if (polygon) {
      const points=(readDirectorSvgAttribute(polygon,"points")||"").trim().split(/[,\s]+/).map(Number);
      if(points.length>=6 && points.length%2===0 && points.every(Number.isFinite)) {
        path="M "+points[0]+" "+points[1];
        for(let i=2;i<points.length;i+=2) path+=" L "+points[i]+" "+points[i+1];
        path+=" Z";
      }
    }
  }
  if (!path) path = raw;
  path = path.replace(/\s+/g, " ").trim();
  if (path && !preserveOpen && !/[zZ]\s*$/.test(path)) path += " Z";
  return path;
}
function canonicalDirectorLayerId(value) {
  const raw = String(value ?? "").trim();
  const match = raw.match(/^(subject|head|arm|context|detail|prop)(?:[_\-\s]?\d+)?$/i);
  return match ? match[1].toLowerCase() : raw;
}
function isEssentialIngredientLayer(layer) {
  const role = String(layer?.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  const identity = [layer?.id, layer?.description].map(value => String(value || "")).join(" ").toLowerCase().replace(/[_-]+/g, " ");
  const description = String(layer?.description || "").toLowerCase();
  // Oxygen/gas bubbles are transient visual effects, not undersized ingredient masses.
  if (role === "effect" && /\b(bubble|bubbles|burbuja|burbujas)\b/.test(identity)) return false;
  return role === "ingredient" ||
    /\b(beef|steak|patty|burger|meat|cheese|bun|vegetable|water|agua|molecule|molécula|glucose|glucosa|sugar|azucar|azúcar|oxygen|oxigeno|oxígeno|carbon dioxide|dióxido de carbono|co2)\b/.test(description);
}
function isFunctionalToolLayer(layer) {
  const role = String(layer?.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  const description = String(layer?.description || "").toLowerCase();
  return ["tool", "utensil", "appliance", "appliance_component"].includes(role) ||
    /\b(knife|spatula|skillet|pan|pot|shaker|utensil|herramienta|utensilio)\b/.test(description);
}
export function isFineLineDetailLayer(layer) {
  if (String(layer?.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_") !== "detail") return false;
  const rawId = String(layer?.id || "").toLowerCase().replace(/[_-]+/g, " ").trim();
  const identity = [layer?.id, layer?.description].map(value => String(value || ""))
    .join(" ").toLowerCase().replace(/[_-]+/g, " ").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  // A complete leaf/root/chloroplast is an object silhouette, not a fine-line
  // detail merely because its description mentions veins or vascular structure.
  if (/^(?:(?:main|primary|principal) )?(?:leaf|foliage|hoja|hojas|root|roots|stem|tallo|chloroplast|cloroplasto)$/.test(rawId)) return false;
  if (/\b(particle|spark|steam|smoke|droplet|splash|bubble|bubbles|oxygen bubble|gas bubble|air bubble|flame|glow|vapor|vapour|dust|ember|beam|photon|ray|sunlight|luminous|pulse|flash|flare)\b/.test(identity)) return false;
  return /\b(vein|veins|vascular|vessel|vessels|xylem|stoma|stomata|pore|pores|cell.?grid|cell.?wall|membrane|capillary|filament|fiber|fibre|nerve|nervure|nervio|nervadura|estoma|poro|membrana|vaso conductor|vasos conductores)\b/.test(identity);
}
export function isValidFineLineDetail(layer) {
  const path = String(layer?.path_d || "").trim();
  const bounds = getVectorPathBounds(path);
  const hasSegments = (path.match(/[CcQq]/g) || []).length >= 1 || (path.match(/[LlHhVv]/g) || []).length >= 2;
  return isFineLineDetailLayer(layer) && path.length >= 18 && path.length <= 4000 &&
    hasSegments && !/[Zz]/.test(path) && layer.fill === "none" &&
    /^#[0-9a-fA-F]{6}$/.test(String(layer.stroke || "")) &&
    Number(layer.stroke_width) >= 1.5 && Number(layer.stroke_width) <= 24 &&
    !!bounds && Math.max(bounds.width, bounds.height) >= 12;
}

export function shouldPreferGroqGeometryRepair(lastProvider, hasGroqKey) {
  return Boolean(hasGroqKey) && lastProvider === "Gemini 3.5 Flash-Lite";
}

export function normalizeScientificFineLineLayer(layer) {
  if (!isFineLineDetailLayer(layer)) return false;
  const path = String(layer.path_d || "").trim();
  // Do not silently turn a filled/closed placeholder into an accepted scientific stroke.
  // Preserve the invalid closure so strict validation routes it through semantic AI repair.
  if (!path || /[Zz]/.test(path)) return false;
  layer.path_d = path;
  layer.fill = "none";
  if (!/^#[0-9a-fA-F]{6}$/.test(String(layer.stroke || ""))) layer.stroke = "#243447";
  const width = Number(layer.stroke_width);
  layer.stroke_width = Math.max(1.5, Math.min(8, Number.isFinite(width) && width > 0 ? width : 2));
  return true;
}
function normalizeDirectorLayer(layer) {
  layer.id = canonicalDirectorLayerId(layer.id);
  const semanticLayerText = (String(layer.id || "") + " " + String(layer.description || "")).toLowerCase();
  const currentRole = String(layer.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  // Fine particles, steam, smoke and other transient visual phenomena are effects,
  // not full-size props. Classify them semantically so strict geometry checks use
  // the effect silhouette contract and Gemini repairs them with effect-specific paths.
  const transientEffect = /particle|spark|steam|smoke|droplet|splash|bubble|bubbles|oxygen\s+bubble|gas\s+bubble|air\s+bubble|burbuja|burbujas|flame|glow|vapor|vapour|dust|ember|beam|photon|ray|sunlight|luminous|pulse|flash|flare|falling\s+spice|spice\s+particles|spice\s+grains/.test(semanticLayerText);
  const functionalProp = /knife|spatula|shaker|jar|skillet|pan|pot|board|plate|utensil|appliance/.test(semanticLayerText);
  const ingredientSubject = /patty|burger|meat|ingredient|food|cheese|bun|vegetable/.test(semanticLayerText);
  if (transientEffect && !["subject", "main_subject", "primary_subject", "character", "prop", "ingredient", "environment", "context", "background"].includes(currentRole)) {
    layer.role = "effect";
  } else if (functionalProp && currentRole === "effect") {
    layer.role = /skillet|pan|pot|appliance/.test(semanticLayerText) ? "appliance" : "tool";
  } else if (ingredientSubject && currentRole === "effect") {
    layer.role = "ingredient";
  }
  const raw = String(layer?.path_d ?? "");
  const palette = { subject:"#E7A65A", head:"#F0C49A", arm:"#E7A65A", context:"#D8E1E8", detail:"#E9D16C", prop:"#8FA9C4" };
  const validPaint = value => /^#[0-9a-fA-F]{6}$/.test(String(value || "")) || value === "none";
  if (!validPaint(layer.fill)) {
    const extractedFill = readDirectorSvgAttribute(raw,"fill");
    layer.fill = validPaint(extractedFill) ? extractedFill : (palette[layer.id] || "#D8E1E8");
  }
  if (!validPaint(layer.stroke)) {
    const extractedStroke = readDirectorSvgAttribute(raw,"stroke");
    layer.stroke = validPaint(extractedStroke) && extractedStroke !== "none" ? extractedStroke : "#25364A";
  }
  // Fine scientific structures are open strokes, never filled silhouettes; enforce the semantic paint contract at normalization.
  if (isFineLineDetailLayer(layer)) layer.fill = "none";
  else if (layer.fill === "none") layer.fill = palette[layer.id] || "#D8E1E8";
  if (layer.stroke === "none") layer.stroke = "#25364A";
  if (!Number.isFinite(Number(layer.stroke_width))) layer.stroke_width = Number(readDirectorSvgAttribute(raw,"stroke-width")) || 3;
  if (!Number.isFinite(Number(layer.pivot_x))) layer.pivot_x = 360;
  if (!Number.isFinite(Number(layer.pivot_y))) layer.pivot_y = 640;
  layer.stroke_width = Math.max(0, Math.min(24, Number(layer.stroke_width)));
  layer.pivot_x = Math.max(0, Math.min(720, Number(layer.pivot_x)));
  layer.pivot_y = Math.max(0, Math.min(1280, Number(layer.pivot_y)));
  layer.path_d = normalizeDirectorVectorPath(raw, { preserveOpen: isFineLineDetailLayer(layer) });
  if (isFineLineDetailLayer(layer)) normalizeScientificFineLineLayer(layer);
  // Never replace a failed provider drawing with a generic chef/body/prop silhouette.
  // Invalid geometry remains visible to strict validation and the semantic AI repair path.

}

function alignSingleShotScenesToStoryboard(shots, story) {
  if (!Array.isArray(shots) || shots.length !== story.length) return;
  const sceneIndexes = shots.map(shot => Number(shot?.scene_index));
  if (new Set(sceneIndexes).size !== story.length || sceneIndexes.some(index => !Number.isInteger(index) || index < 0 || index >= story.length)) return;
  for (const shot of shots) {
    const range = parseRange(story[Number(shot.scene_index)]?.time);
    if (!range) continue;
    if (Number(shot.start_seconds) !== range.start || Number(shot.end_seconds) !== range.end) {
      shot.start_seconds = range.start;
      shot.end_seconds = range.end;
      shot.timing_autocorrected = true;
      shot.timing_correction_reason = "single_shot_covers_approved_story_scene";
    }
    for (const layer of Array.isArray(shot.layers) ? shot.layers : []) {
      normalizeDirectorLayer(layer);
      for (const key of ["character_id", "part_id", "parent_part_id"]) {
        if (String(layer[key] ?? "").trim().toLowerCase() === "null") layer[key] = null;
      }

      if (["context", "detail", "prop"].includes(String(layer.id))) {
        layer.character_id = null;
        layer.part_id = null;
        layer.parent_part_id = null;
      }
    }
    // A scene has one dominant subject. When the chef and the narrated
    // ingredient both arrive as subject aliases, prioritize the narrated
    // object and keep the chef as a supporting character layer.
    const subjectLayers = (shot.layers || []).filter(layer =>
      ["subject", "main_subject", "primary_subject"].includes(String(layer.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_")));
    if (subjectLayers.length > 1) {
      const preferred = subjectLayers.find(layer => ["main_subject", "primary_subject"].includes(String(layer.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_"))) || subjectLayers[0];
      preferred.role = "subject";
      for (const layer of subjectLayers) {
        if (layer === preferred) continue;
        const description = String(layer.description || "").toLowerCase();
        layer.role = /chef|person|character|human|protagonist|host|cook/.test(description) ? "character" : "detail";
      }
    }
  }
}
export function isScientificParticleLayer(layer) {
  const identity = [layer?.id, layer?.description].map(value => String(value || "")).join(" ")
    .toLowerCase().replace(/[_-]+/g, " ").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return /\b(oxygen|bubble|bubbles|molecule|co2|glucose|oxigeno|burbuja|burbujas|molecula|glucosa)\b/.test(identity);
}
export function isDetailedVectorPath(path, role = "", partId = "", layer = null) {
  const value = String(path || "").trim();
  const effect = String(role || "").trim().toLowerCase() === "effect";
  const articulatedPart = /hand|finger|thumb|eye|ear|nose|mouth|small_detail/i.test(String(partId || ""));
  const scientificParticle = isScientificParticleLayer(layer);
  const normalizedRole = String(role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  const detailRole = normalizedRole === "detail";
  const primaryObject = ["subject", "main_subject", "primary_subject", "ingredient", "tool", "utensil", "appliance", "prop"].includes(normalizedRole) && !articulatedPart && !scientificParticle;
  const minLength = effect ? 20 : primaryObject ? 110 : 60;
  const minCurves = scientificParticle ? 3 : effect || detailRole ? 1 : primaryObject ? 3 : 2;
  const minLines = scientificParticle ? 8 : effect ? 4 : detailRole ? 2 : primaryObject ? 8 : 6;
  const bounds = getVectorPathBounds(value);
  // Small anatomical pieces occupy less canvas area by design; keep the same curve/segment
  // complexity checks while using a proportionate visibility floor for those parts.
  const minimumVisibleArea = effect ? 0.00015 : articulatedPart ? 0.0005 : 0.001;
  // Transient effects must remain subordinate to the subject; a spark, glow or particle may not become a canvas-sized geometric slab.
  const effectFootprintValid = !effect || (!!bounds && bounds.areaRatio <= 0.16);
  const visibleGeometry = !!bounds && bounds.width >= (articulatedPart ? 10 : 12) && bounds.height >= (articulatedPart ? 10 : 12) && bounds.areaRatio >= minimumVisibleArea && effectFootprintValid;
  return value.length >= minLength && value.length <= 4000 && visibleGeometry &&
    ((value.match(/[CcQqAa]/g) || []).length >= minCurves || (value.match(/[LlHhVv]/g) || []).length >= minLines) && /[Zz]$/.test(value);
}

export function normalizeOversizedSemanticEffects(shots) {
  let corrected = 0, correctedRoles = 0;
  const correctedLayers = [];
  for (const shot of Array.isArray(shots) ? shots : []) {
    for (const layer of Array.isArray(shot?.layers) ? shot.layers : []) {
      const role = String(layer?.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
      const identity = [layer?.id, layer?.description].join(" ").toLowerCase().replace(/[_-]+/g, " ");
      if (["appliance", "appliance_component", "tool", "prop", "detail"].includes(role) &&
          /\b(light spot|light glow|sun ray|sunlight ray|spark|sparkle|glow|flash|flare|beam|destello|brillo|rayo|chispa|resplandor)\b/.test(identity)) {
        layer.role = "effect";
        correctedRoles++;
      }
      if (String(layer.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_") !== "effect") continue;
      const bounds = getVectorPathBounds(layer.path_d);
      if (!bounds || bounds.areaRatio <= 0.16) continue;
      // Only repair clearly identified spark/glow effects. Unknown oversized effects remain
      // invalid and are rejected by validateShots instead of being silently reshaped.
      if (!/\b(spark|sparkle|glow|flash|flare|destello|brillo|chispa|resplandor)\b/.test(identity)) continue;
      const pivotX = Number(layer.pivot_x), pivotY = Number(layer.pivot_y);
      const cx = Number.isFinite(pivotX) && pivotX >= 40 && pivotX <= 680 ? pivotX : (bounds.minX + bounds.maxX) / 2;
      const cy = Number.isFinite(pivotY) && pivotY >= 40 && pivotY <= 1240 ? pivotY : (bounds.minY + bounds.maxY) / 2;
      const fmt = value => String(Number(value.toFixed(2)));
      const path = [
        "M", fmt(cx), fmt(cy - 58),
        "C", fmt(cx + 8), fmt(cy - 36), fmt(cx + 17), fmt(cy - 27), fmt(cx + 48), fmt(cy - 20),
        "C", fmt(cx + 23), fmt(cy - 10), fmt(cx + 14), fmt(cy + 1), fmt(cx + 27), fmt(cy + 34),
        "C", fmt(cx + 5), fmt(cy + 17), fmt(cx - 7), fmt(cy + 17), fmt(cx - 34), fmt(cy + 43),
        "C", fmt(cx - 23), fmt(cy + 13), fmt(cx - 29), fmt(cy + 1), fmt(cx - 58), fmt(cy - 13),
        "C", fmt(cx - 29), fmt(cy - 20), fmt(cx - 17), fmt(cy - 31), fmt(cx - 13), fmt(cy - 56),
        "C", fmt(cx - 5), fmt(cy - 34), fmt(cx + 1), fmt(cy - 27), fmt(cx), fmt(cy - 58), "Z"
      ].join(" ");
      const repairedBounds = getVectorPathBounds(path);
      if (!repairedBounds || repairedBounds.areaRatio > 0.16 || !isDetailedVectorPath(path, "effect", "", layer)) continue;
      layer.path_d = path;
      layer.pivot_x = cx;
      layer.pivot_y = cy;
      layer.geometry_autocorrected = true;
      layer.geometry_correction_reason = "oversized_semantic_spark_replaced_with_compact_vector_burst";
      corrected++;
      correctedLayers.push(String(layer.id || "effect"));
    }
  }
  if (corrected || correctedRoles) {
    console.info("[JAI][Scene Director] Normalización semántica de efectos vectoriales:", JSON.stringify({ corrected, correctedRoles, correctedLayers }));
  }
  return { corrected, correctedRoles, correctedLayers };
}

export function normalizePrimaryObjectIllustrationDetail(shots) {
  let corrected = 0;
  const correctedLayers = [];
  const fmt = value => String(Number(value.toFixed(2)));
  const ellipse = (cx, cy, rx, ry) =>
    "M " + fmt(cx-rx) + " " + fmt(cy) +
    " C " + fmt(cx-rx) + " " + fmt(cy-ry) + " " + fmt(cx+rx) + " " + fmt(cy-ry) + " " + fmt(cx+rx) + " " + fmt(cy) +
    " C " + fmt(cx+rx) + " " + fmt(cy+ry) + " " + fmt(cx-rx) + " " + fmt(cy+ry) + " " + fmt(cx-rx) + " " + fmt(cy) + " Z";
  const ribbon = (x1,y1,c1x,c1y,c2x,c2y,x2,y2,width) => {
    const dx=x2-x1,dy=y2-y1,len=Math.max(1,Math.hypot(dx,dy)),nx=-dy/len*width,ny=dx/len*width;
    return "M " + fmt(x1+nx) + " " + fmt(y1+ny) +
      " C " + fmt(c1x+nx) + " " + fmt(c1y+ny) + " " + fmt(c2x+nx) + " " + fmt(c2y+ny) + " " + fmt(x2+nx) + " " + fmt(y2+ny) +
      " C " + fmt(c2x-nx) + " " + fmt(c2y-ny) + " " + fmt(c1x-nx) + " " + fmt(c1y-ny) + " " + fmt(x1-nx) + " " + fmt(y1-ny) + " Z";
  };
  for (const shot of Array.isArray(shots) ? shots : []) {
    for (const layer of Array.isArray(shot?.layers) ? shot.layers : []) {
      const role = String(layer?.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
      const smallPart = /hand|finger|thumb|eye|ear|nose|mouth|small_detail/i.test(String(layer.part_id || ""));
      const identity = [layer.id,layer.description].join(" ").toLowerCase().replace(/[_-]+/g," ");
      // Scientific microstructures are open, unfilled strokes. Never pass them through
      // the closed-silhouette semantic detail repair, which would corrupt their contract.
      if (isFineLineDetailLayer(layer)) continue;
      const semanticObject = /\b(leaf|foliage|hoja|hojas|root|roots|stem|vascular|tallo|raiz|raíces|vaso|vasos|chloroplast|cloroplast|thylakoid|tilacoide|membrane|membrana|organelle|glucose|sugar|glucosa|azucar|azúcar|molecule|molecules|water|co2|oxygen|h2o|oxigeno|oxígeno|molécula|moléculas)\b/.test(identity);
      const primary = ["subject","main_subject","primary_subject","ingredient","tool","utensil","appliance","prop"].includes(role) && !smallPart;
      if (!primary && !(role === "detail" && semanticObject)) continue;
      const leafObject = /\b(leaf|foliage|hoja|hojas)\b/.test(identity);
      const rootObject = /\b(root|roots|stem|vascular|tallo|raiz|raíces|vaso|vasos)\b/.test(identity);
      const chloroplastObject = /\b(chloroplast|cloroplast|thylakoid|tilacoide|membrane|membrana|organelle)\b/.test(identity);
      const glucoseObject = /\b(glucose|sugar|glucosa|azucar|azúcar)\b/.test(identity);
      const moleculeObject = /\b(molecule|molecules|water|co2|oxygen|h2o|oxigeno|oxígeno|molécula|moléculas)\b/.test(identity);
      if (!leafObject && !rootObject && !chloroplastObject && !glucoseObject && !moleculeObject) continue;
      const existingCurveCount = (String(layer.path_d || "").match(/[CcQq]/g) || []).length;
      const bubbleParticle = /\b(bubble|bubbles|oxygen bubble|burbuja|burbujas)\b/.test(identity);
      if (bubbleParticle && existingCurveCount >= 3 && isDetailedVectorPath(layer.path_d,role,layer.part_id,layer)) continue;
      /* Provider subpath counts are not a quality signal: several simple
         triangles can satisfy the count while failing the actual silhouette
         contract. Only skip repair when the complete path validator passes. */
      if (isDetailedVectorPath(layer.path_d,role,layer.part_id,layer)) continue;
      const bounds = getVectorPathBounds(layer.path_d);
      if (!bounds || bounds.width < 24 || bounds.height < 24) continue;
      const cx=(bounds.minX+bounds.maxX)/2,cy=(bounds.minY+bounds.maxY)/2,rx=bounds.width*.32,ry=bounds.height*.32;
      const additions=[];
      let correctionReason="semantic_internal_material_details_added_without_replacing_ai_silhouette";
      if (leafObject) {
        const w=Math.max(2.5,Math.min(6,rx*.025));
        additions.push(ribbon(cx,cy-ry*.78,cx-rx*.04,cy-ry*.25,cx-rx*.02,cy+ry*.25,cx,cy+ry*.78,w));
        additions.push(ribbon(cx,cy-ry*.28,cx-rx*.25,cy-ry*.34,cx-rx*.48,cy-ry*.5,cx-rx*.72,cy-ry*.62,w*.72));
        additions.push(ribbon(cx,cy+ry*.08,cx+rx*.25,cy+ry*.16,cx+rx*.48,cy+ry*.3,cx+rx*.72,cy+ry*.42,w*.72));
        additions.push(ribbon(cx,cy+ry*.38,cx-rx*.2,cy+ry*.42,cx-rx*.42,cy+ry*.52,cx-rx*.62,cy+ry*.64,w*.65));
        correctionReason="semantic_leaf_veins_added_without_replacing_ai_silhouette";
      } else if (rootObject) {
        const channelWidth=Math.max(2.8,Math.min(6.5,rx*.024));
        for (const offset of [-.34,0,.34]) {
          const x=cx+rx*offset;
          additions.push(ribbon(x,cy-ry*.82,x-rx*.06,cy-ry*.25,x+rx*.06,cy+ry*.25,x,cy+ry*.82,channelWidth));
        }
        additions.push(ribbon(cx-rx*.28,cy+ry*.05,cx-rx*.42,cy+ry*.2,cx-rx*.58,cy+ry*.36,cx-rx*.72,cy+ry*.52,channelWidth*.9));
        for(const side of [-1,1]){
          additions.push(ribbon(cx+side*rx*.12,cy+ry*.32,cx+side*rx*.28,cy+ry*.4,cx+side*rx*.48,cy+ry*.57,cx+side*rx*.7,cy+ry*.78,channelWidth*.78));
          additions.push(ribbon(cx+side*rx*.2,cy+ry*.5,cx+side*rx*.36,cy+ry*.56,cx+side*rx*.48,cy+ry*.68,cx+side*rx*.58,cy+ry*.84,channelWidth*.62));
        }
        correctionReason="semantic_root_vascular_channels_added_without_replacing_ai_silhouette";
      } else if (chloroplastObject) {
        additions.push(ellipse(cx,cy,rx*.7,ry*.46));
        additions.push(ellipse(cx,cy,rx*.48,ry*.29));
        additions.push(ellipse(cx,cy,rx*.25,ry*.13));
        for(const offset of [-.24,0,.24]) additions.push(ellipse(cx,cy+ry*offset,rx*.34,Math.max(3.5,ry*.055)));
        correctionReason="semantic_chloroplast_membranes_added_without_replacing_ai_silhouette";
      } else if (glucoseObject) {
        const node=Math.max(10,Math.min(rx*.18,ry*.18,26));
        const nodes=[];
        for(let i=0;i<6;i++){
          const angle=(-Math.PI/2)+(Math.PI*2*i/6);
          const point={x:cx+Math.cos(angle)*rx*.43,y:cy+Math.sin(angle)*ry*.43};
          nodes.push(point);
          additions.push(ellipse(point.x,point.y,node,node));
        }
        for(let i=0;i<6;i++){
          const a=nodes[i],b=nodes[(i+1)%6],mx=(a.x+b.x)/2,my=(a.y+b.y)/2;
          additions.push(ribbon(a.x,a.y,mx,my,mx,my,b.x,b.y,Math.max(3.2,node*.3)));
        }
        correctionReason="semantic_glucose_molecular_ring_added_without_replacing_ai_silhouette";
      } else if (moleculeObject) {
        const r=Math.max(9,Math.min(rx*.22,ry*.22,32));
        const nodes=[{x:cx-r*1.5,y:cy-r*.35},{x:cx+r*1.5,y:cy-r*.35},{x:cx,y:cy+r*1.2}];
        additions.push(ellipse(nodes[0].x,nodes[0].y,r,r));
        additions.push(ellipse(nodes[1].x,nodes[1].y,r,r));
        additions.push(ellipse(nodes[2].x,nodes[2].y,r*.88,r*.88));
        additions.push(ribbon(nodes[0].x,nodes[0].y,nodes[0].x+r*.5,nodes[0].y,nodes[1].x-r*.5,nodes[1].y,nodes[1].x,nodes[1].y,Math.max(2.8,r*.25)));
        additions.push(ribbon(nodes[0].x,nodes[0].y,nodes[0].x+r*.4,nodes[0].y+r*.6,nodes[2].x-r*.4,nodes[2].y-r*.6,nodes[2].x,nodes[2].y,Math.max(2,r*.2)));
        correctionReason="semantic_molecule_nodes_added_without_replacing_ai_silhouette";
      }
      const nextPath=String(layer.path_d||"")+" "+additions.join(" ");
      if (!isDetailedVectorPath(nextPath,role,layer.part_id,layer)) continue;
      layer.path_d=nextPath;
      const detailStroke = leafObject ? { color: "#174d2e", width: 3.2 }
        : rootObject ? { color: "#512710", width: 3.5 }
        : chloroplastObject ? { color: "#145b2d", width: 4 }
        : glucoseObject ? { color: "#344d0b", width: 4.5 }
        : moleculeObject ? { color: "#05466a", width: 3.4 } : null;
      if (detailStroke) {
        layer.stroke = detailStroke.color;
        layer.stroke_width = Math.max(Number(layer.stroke_width) || 0, detailStroke.width);
      }
      layer.geometry_autocorrected=true;
      if (role === "detail") layer.geometry_semantic_detail = true;
      layer.geometry_detail_version=3;
      layer.geometry_correction_reason=correctionReason;
      corrected++;
      correctedLayers.push(String(layer.id||"object"));
    }
  }
  if (corrected) console.info("[JAI][Scene Director] Detalles internos semánticos añadidos a siluetas IA:",JSON.stringify({corrected,correctedLayers}));
  return {corrected,correctedLayers};
}
export function buildGeometryRepairTargets(shots) {
  const representatives = new Map();
  for (const shot of Array.isArray(shots) ? shots : []) {
    const sceneIndex = Number(shot?.scene_index);
    if (!representatives.has(sceneIndex)) representatives.set(sceneIndex, shot);
  }
  const duplicateLayersByShot = new Map();
  for (let shotIndex = 0; shotIndex < (Array.isArray(shots) ? shots.length : 0); shotIndex++) {
    const shot = shots[shotIndex], signatures = new Map();
    for (const layer of Array.isArray(shot?.layers) ? shot.layers : []) {
      // The validator rejects identical paths for every role, including subject and background.
      // Keep the first occurrence as the reference and repair only later duplicate layers.
      const signature = String(layer.path_d || "").replace(/\s+/g, " ").trim();
      if (!signatures.has(signature)) signatures.set(signature, []);
      signatures.get(signature).push(String(layer.id));
    }
    const duplicates = new Set();
    for (const ids of signatures.values()) if (ids.length > 1) for (const id of ids.slice(1)) duplicates.add(id);
    if (duplicates.size) duplicateLayersByShot.set(shotIndex, duplicates);
  }
  const duplicateScenes = new Map();
  for (const [sceneIndex, shot] of representatives) {
    for (const layer of Array.isArray(shot?.layers) ? shot.layers : []) {
      const role = String(layer.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
      if (["environment", "context", "background", "subject", "main_subject", "primary_subject", "character", "character_part"].includes(role)) continue;
      const id = String(layer.id), signature = String(layer.path_d || "").replace(/\s+/g, " ").trim();
      if (!duplicateScenes.has(id)) duplicateScenes.set(id, new Map());
      const groups = duplicateScenes.get(id);
      if (!groups.has(signature)) groups.set(signature, []);
      groups.get(signature).push(sceneIndex);
    }
  }
  for (const groups of duplicateScenes.values()) for (const scenes of groups.values()) {
    if (scenes.length > 1) for (const sceneIndex of scenes) {
      // Store duplicated scene membership on the per-layer map without restricting semantic IDs.
      if (!groups.duplicateSceneIndexes) groups.duplicateSceneIndexes = new Set();
      groups.duplicateSceneIndexes.add(sceneIndex);
    }
  }

  return (Array.isArray(shots) ? shots : []).map((shot, shotIndex) => {
    const sceneIndex = Number(shot?.scene_index);
    const required = new Set();
    const layers = Array.isArray(shot?.layers) ? shot.layers : [];
    const headLayer = layers.find(layer => String(layer?.part_id || "").toLowerCase().replace(/[ -]+/g, "_") === "head" && clean(layer?.character_id, 80));
    const headBounds = headLayer ? getVectorPathBounds(headLayer.path_d) : null;
    for (const layer of layers) {
      const id = String(layer.id);
      const role = String(layer.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
      const isNonObjectRole = ["environment", "context", "background"].includes(role);
      const isReusableRole = ["subject", "main_subject", "primary_subject"].includes(role);
      const isMainSubject = isReusableRole;
      const duplicatedInsideShot = duplicateLayersByShot.get(shotIndex)?.has(id) || false;
      const bounds = headBounds && clean(layer?.character_id, 80) !== clean(headLayer?.character_id, 80) && role !== "background" ? getVectorPathBounds(layer.path_d) : null;
      const overlapWidth = bounds ? Math.max(0, Math.min(headBounds.maxX, bounds.maxX) - Math.max(headBounds.minX, bounds.minX)) : 0;
      const overlapHeight = bounds ? Math.max(0, Math.min(headBounds.maxY, bounds.maxY) - Math.max(headBounds.minY, bounds.minY)) : 0;
      const faceOverlapHead = Boolean(headBounds && bounds && overlapWidth * overlapHeight / Math.max(1, headBounds.width * headBounds.height) > 0.08);
      const visibleBounds = getVectorPathBounds(layer.path_d);
      const fineLineDetail = isFineLineDetailLayer(layer);
      const minimumVisibleArea = isEssentialIngredientLayer(layer) ? 0.004 :
        isFunctionalToolLayer(layer) ? 0.0025 : role === "effect" ? 0.00015 : 0.001;
      const hasInsufficientVisibleArea = fineLineDetail ? !isValidFineLineDetail(layer) :
        (!visibleBounds || visibleBounds.width < 12 || visibleBounds.height < 12 || visibleBounds.areaRatio < minimumVisibleArea);
      const hasUnclearSubjectScale = isMainSubject && visibleBounds &&
        (visibleBounds.areaRatio < 0.06 || visibleBounds.areaRatio > 0.78);
      // The strict validator requires a readable main subject occupying 6%-78% of the canvas.
      const invalidFineLineDetail = isFineLineDetailLayer(layer) && !isValidFineLineDetail(layer);
      const invalidDetailedGeometry = fineLineDetail ? !isValidFineLineDetail(layer) : !isDetailedVectorPath(layer.path_d, role, layer.part_id, layer);
      if (faceOverlapHead || duplicatedInsideShot || hasInsufficientVisibleArea || hasUnclearSubjectScale || invalidFineLineDetail ||
          (!isNonObjectRole && (invalidDetailedGeometry ||
            (!isReusableRole && !fineLineDetail && duplicateScenes.get(id)?.duplicateSceneIndexes?.has(sceneIndex))))) required.add(id);
    }
    if (!required.size) return null;
    return {
      shot_index: shotIndex,
      shot_id: String(shot.shot_id || shot.id || ""),
      scene_index: sceneIndex,
      action: String(shot.visual_action || shot.action || "").slice(0, 240),
      state: String(shot.visual_state || "").slice(0, 180),
      visual_prompt: String(shot.visual_prompt_en || "").slice(0, 320),
      layers: (shot.layers || []).filter(layer => required.has(String(layer.id))).map(layer => ({
        id: String(layer.id),
        description: String(layer.description || "").slice(0, 180),
        role: String(layer.role || "").slice(0, 80),
        current_path_length: String(layer.path_d || "").length,
        current_curve_count: (String(layer.path_d || "").match(/[CcQq]/g) || []).length,
        current_line_count: (String(layer.path_d || "").match(/[LlHhVv]/g) || []).length,
        geometry_requirements: (() => {
          const targetRole = String(layer.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
          const smallPart = /hand|finger|thumb|eye|ear|nose|mouth|small_detail/i.test(String(layer.part_id || ""));
          const primaryObject = ["subject", "main_subject", "primary_subject", "ingredient", "tool", "utensil", "appliance", "prop"].includes(targetRole) && !smallPart && !isScientificParticleLayer(layer);
          const detailRole = targetRole === "detail";
          const scientificParticle = isScientificParticleLayer(layer);
          return { min_path_length: targetRole === "effect" ? 20 : primaryObject ? 110 : 60,
            min_curves: targetRole === "effect" || detailRole ? 1 : scientificParticle || primaryObject ? 3 : 2,
            min_line_segments: targetRole === "effect" ? 4 : detailRole ? 2 : scientificParticle || primaryObject ? 8 : 6,
            max_area_ratio: targetRole === "effect" ? 0.16 : null };
        })(),
        current_bounds: (() => { const value = getVectorPathBounds(layer.path_d); return value ? { width: value.width, height: value.height, area_ratio: value.areaRatio } : null; })(),
        face_overlap_head: Boolean(headBounds && clean(layer?.character_id, 80) !== clean(headLayer?.character_id, 80) && (() => {
          const bounds = getVectorPathBounds(layer.path_d);
          if (!bounds) return false;
          const width = Math.max(0, Math.min(headBounds.maxX, bounds.maxX) - Math.max(headBounds.minX, bounds.minX));
          const height = Math.max(0, Math.min(headBounds.maxY, bounds.maxY) - Math.max(headBounds.minY, bounds.minY));
          return width * height / Math.max(1, headBounds.width * headBounds.height) > 0.08;
        })())
      }))
    };
  }).filter(Boolean);
}
function parseGeometryRepairOutput(raw) {
  const text = String(raw || "").trim().replace(/^\s*\x60\x60\x60(?:json)?\s*/i, "").replace(/\s*\x60\x60\x60\s*$/i, "");
  try { return JSON.parse(text); } catch {}
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try { return JSON.parse(text.slice(start, end + 1)); } catch {}
  }
  return null;
}
async function requestGroqGeometryRepair(prompt, timeoutMs = 26000, maxTokens = 3200) {
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: "Bearer " + process.env.GROQ_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "openai/gpt-oss-120b",
      messages: [
        { role: "system", content: "Eres un especialista en reparación de geometría vectorial 2D. Devuelve exclusivamente JSON válido con la propiedad repairs solicitada. Conserva los IDs y modifica solo las capas enumeradas. Respeta geometry_requirements: las capas primarias necesitan mínimo 110 caracteres, 3 curvas C/Q o 8 segmentos L/H/V y subtrazados internos; los efectos nunca superan el 16% del lienzo. No sustituyas objetos por círculos, rectángulos ni placeholders." },
        { role: "user", content: prompt }
      ],
      response_format: { type: "json_object" },
      temperature: 0.1,
      reasoning_effort: "low",
      max_completion_tokens: maxTokens
    }),
    signal: AbortSignal.timeout(timeoutMs)
  });
  const raw = await response.text();
  const data = parseProviderPayload(raw, response, "Groq geometry repair");
  if (data.choices?.[0]?.finish_reason === "length") {
    const error = new Error("Groq truncó la reparación geométrica por el límite de tokens.");
    error.status = 502;
    throw error;
  }
  const output = data.choices?.[0]?.message?.content || "";
  const repair = output ? parseGeometryRepairOutput(output) : null;
  if (!repair) {
    const error = new Error("Groq no devolvió JSON completo de reparación geométrica.");
    error.status = 502;
    throw error;
  }
  return { output, repair, provider: "Groq GPT-OSS 120B" };
}
export async function requestGeminiGeometryRepairWithGroqFallback(prompt, timeoutMs = 26000, maxTokens = 3200, forceGroq = false) {
  let preferredGroqFailure = null;
  if (forceGroq) {
    try {
      return await requestGroqGeometryRepair(prompt, timeoutMs, maxTokens);
    } catch (groqError) {
      if (Number(groqError?.status) === 429) throw groqError;
      preferredGroqFailure = groqError;
      console.warn("[JAI][Scene Director] Groq no completó la reparación alternada; se conserva Gemini como respaldo gratuito.");
    }
  }
  try {
    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent", {
      method: "POST",
      headers: { "x-goog-api-key": process.env.GEMINI_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json", temperature: 0.1, maxOutputTokens: maxTokens } }),
      signal: AbortSignal.timeout(timeoutMs)
    });
    const raw = await response.text();
    const data = parseProviderPayload(raw, response, "Gemini geometry repair");
    const output = data?.candidates?.[0]?.content?.parts?.map(part => part.text || "").join("") || "";
    const repair = output ? parseGeometryRepairOutput(output) : null;
    if (!repair) {
      const error = new Error("Gemini no devolvió JSON completo de reparación geométrica.");
      error.status = 502;
      throw error;
    }
    return { output, repair, provider: "Gemini 3.5 Flash-Lite" };
  } catch (geminiError) {
    const geminiStatus = Number(geminiError?.status || 0);
    if (preferredGroqFailure) {
      geminiError.providerFailures = [
        { provider: "Groq GPT-OSS 120B", status: Number(preferredGroqFailure?.status || 502), message: String(preferredGroqFailure?.message || "Error de Groq").slice(0, 220), retryAfterSeconds: Number(preferredGroqFailure?.retryAfterSeconds) || null },
        { provider: "Gemini 3.5 Flash-Lite", status: geminiStatus || 502, message: String(geminiError?.message || "Error de Gemini").slice(0, 220), retryAfterSeconds: Number(geminiError?.retryAfterSeconds) || null }
      ];
      throw geminiError;
    }
    if (![0, 429, 502, 503, 504].includes(geminiStatus) || !process.env.GROQ_API_KEY) throw geminiError;
    console.warn("[JAI][Scene Director] Gemini no completó la reparación; se intenta Groq gratuito como proveedor alternativo.");
    try {
      return await requestGroqGeometryRepair(prompt, timeoutMs, maxTokens);
    } catch (groqError) {
      const failures = [
        { provider: "Gemini 3.5 Flash-Lite", status: geminiStatus || 502, message: String(geminiError?.message || "Error del proveedor").slice(0, 220), retryAfterSeconds: Number(geminiError?.retryAfterSeconds) || null },
        { provider: "Groq GPT-OSS 120B", status: Number(groqError?.status || 502), message: String(groqError?.message || "Error de Groq").slice(0, 220), retryAfterSeconds: Number(groqError?.retryAfterSeconds) || null }
      ];
      if (Number(groqError?.status) === 429) {
        const error = new Error("Gemini no pudo completar la reparación y Groq no está disponible por cuota gratuita. El plan original y el checkpoint se conservan.");
        error.status = 429;
        error.providerFailures = failures;
        throw error;
      }
      groqError.providerFailures = failures;
      throw groqError;
    }
  }
}
export function mergeGeometryRepairPaths(shots, repair) {
  if (!Array.isArray(repair?.repairs)) return 0;
  let updated = 0;
  for (const item of repair.repairs) {
    const shot = Number.isInteger(Number(item?.shot_index)) && shots[Number(item.shot_index)]
      ? shots[Number(item.shot_index)]
      : shots.find(candidate => String(candidate.shot_id || candidate.id || "") === String(item?.shot_id || "")) ||
        shots.find(candidate => Number(candidate.scene_index) === Number(item?.scene_index));
    if (!shot || !Array.isArray(item.layers)) continue;
    for (const repairedLayer of item.layers) {
      const id = String(repairedLayer?.id || "");
      const path = String(repairedLayer?.path_d || "").trim();
      if (!/^[a-zA-Z0-9_-]{1,60}$/.test(id) || !path) continue;
      const target = (shot.layers || []).find(layer => String(layer.id) === id);
      if (!target) continue;
      target.path_d = path;
      if (repairedLayer.fill === "none" || /^#[0-9a-fA-F]{6}$/.test(String(repairedLayer.fill || ""))) target.fill = repairedLayer.fill;
      if (/^#[0-9a-fA-F]{6}$/.test(String(repairedLayer.stroke || ""))) target.stroke = repairedLayer.stroke;
      if (Number.isFinite(Number(repairedLayer.stroke_width))) target.stroke_width = Number(repairedLayer.stroke_width);
      if (id === "subtitles_area") {
        const repairedRole = String(repairedLayer.role || "").trim().toLowerCase().replaceAll(" ", "_").replaceAll("-", "_");
        if (["detail", "ingredient", "prop", "tool", "effect"].includes(repairedRole)) target.role = repairedRole;
        const repairedDescription = String(repairedLayer.description || "").trim().slice(0, 260);
        if (repairedDescription) target.description = repairedDescription;
      }
      updated++;
    }
  }
  return updated;
}
function buildDuplicateSceneGeometryRepairTargets(shots) {
  const representatives = new Map();
  for (let shotIndex = 0; shotIndex < (Array.isArray(shots) ? shots.length : 0); shotIndex++) {
    const shot = shots[shotIndex], sceneIndex = Number(shot?.scene_index);
    if (Number.isInteger(sceneIndex) && !representatives.has(sceneIndex)) representatives.set(sceneIndex, { shot, shotIndex });
  }
  const signatures = new Map();
  for (const [sceneIndex, entry] of representatives) {
    const layers = (entry.shot.layers || []).filter(layer =>
      ["subject", "main_subject", "primary_subject", "detail", "prop", "object", "tool", "ingredient", "appliance", "appliance_component", "effect", "evidence"]
        .includes(String(layer.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_")));
    const signature = layers.map(layer => String(layer.path_d || "").replace(/\s+/g, " ").trim()).sort().join("|");
    if (!signatures.has(signature)) signatures.set(signature, []);
    signatures.get(signature).push(sceneIndex);
  }
  const targets = [];
  for (const scenes of signatures.values()) {
    if (scenes.length < 2) continue;
    // Keep the first scene as the visual reference; repair only repeated later states.
    for (const sceneIndex of scenes.slice(1)) {
      const entry = representatives.get(sceneIndex);
      const layers = (entry?.shot.layers || []).filter(layer =>
        ["detail", "prop", "object", "tool", "ingredient", "appliance", "appliance_component", "effect", "evidence", "subject", "main_subject", "primary_subject"]
          .includes(String(layer.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_")));
      const target = layers.find(layer => !["subject", "main_subject", "primary_subject"].includes(String(layer.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_"))) || layers[0];
      if (!entry || !target) continue;
      targets.push({
        shot_index: entry.shotIndex,
        shot_id: String(entry.shot.shot_id || ""),
        scene_index: sceneIndex,
        subject: clean(entry.shot.subject, 160),
        state: clean(entry.shot.visual_state, 180),
        action: clean(entry.shot.visual_action, 180),
        layer: { id: String(target.id), role: clean(target.role, 60), description: clean(target.description, 180), current_path: String(target.path_d || "").slice(0, 1200) }
      });
    }
  }
  return targets;
}
function validateShots(shots, story, { requireNarrativeCharacter = true } = {}) {
  if (!Array.isArray(shots) || shots.length < story.length || shots.length > story.length * 5) {
    return "El director debe entregar al menos una toma visual por cada escena conceptual; llegaron " + (Array.isArray(shots) ? shots.length : "un formato inválido") + ".";
  }
  const byScene = new Map();
  const sceneGeometryByIndex = new Map();
  for (const [index, shot] of shots.entries()) {
    const sceneIndex = Number(shot?.scene_index);
    if (!Number.isInteger(sceneIndex) || sceneIndex < 0 || sceneIndex >= story.length) return "La toma " + (index + 1) + " no está vinculada a una escena válida.";
    const sceneRange = parseRange(story[sceneIndex]?.time);
    const start = Number(shot.start_seconds), end = Number(shot.end_seconds);
    if (!sceneRange || !Number.isFinite(start) || !Number.isFinite(end) || end <= start || start < sceneRange.start || end > sceneRange.end) {
      return "La toma " + (index + 1) + " tiene tiempos inválidos o fuera de su escena conceptual.";
    }
    const required = ["narration_segment", "subtitle", "subject", "visual_state", "visual_action", "visual_prompt_en", "continuity_anchor"];
    for (const key of required) if (!clean(shot[key], key === "visual_prompt_en" ? 1800 : 700)) return "La toma " + (index + 1) + " no incluye " + key + ".";
    if (clean(shot.visual_prompt_en, 1800).split(/\s+/).length < 15) return "El prompt de la toma " + (index + 1) + " necesita describir un fotograma concreto con mayor precisión.";
    if (!/^#[0-9a-fA-F]{6}$/.test(clean(shot.background_color, 16))) return "La toma " + (index + 1) + " necesita un color de fondo hexadecimal válido.";
    if (!Array.isArray(shot.layers) || shot.layers.length !== 6) return "La toma " + (index + 1) + " necesita exactamente seis capas visuales independientes.";
    const layerIds = new Set(), layerPaths = new Set(), layerDescriptions = new Set(), subjectBounds = [];
    for (const [layerIndex, layer] of shot.layers.entries()) {
      const id = clean(layer?.id, 60), path = typeof layer?.path_d === "string" ? layer.path_d.trim() : "";
      const fill = clean(layer?.fill, 16), stroke = clean(layer?.stroke, 16);
      const strokeWidth = Number(layer?.stroke_width), pivotX = Number(layer?.pivot_x), pivotY = Number(layer?.pivot_y);
      if (!/^[a-zA-Z0-9_-]{1,60}$/.test(id) || layerIds.has(id) || !clean(layer?.description, 260) || !clean(layer?.role, 120)) {
        return "La capa " + (layerIndex + 1) + " de la toma " + (index + 1) + " tiene un identificador duplicado o datos incompletos.";
      }
      if (path.length < 10 || path.length > 4000 || !/^[MmLlHhVvCcSsQqTtAaZz0-9.,+\-\s]+$/.test(path)) return "La capa " + id + " de la toma " + (index + 1) + " no contiene una ruta vectorial segura y cerrada.";
      if (!/^#[0-9a-fA-F]{6}$/.test(fill) && fill !== "none") return "La capa " + id + " tiene un relleno no válido.";
      if (!/^#[0-9a-fA-F]{6}$/.test(stroke) && stroke !== "none") return "La capa " + id + " tiene un contorno no válido.";
      if (!Number.isFinite(strokeWidth) || strokeWidth < 0 || strokeWidth > 24 || !Number.isFinite(pivotX) || pivotX < 0 || pivotX > 720 || !Number.isFinite(pivotY) || pivotY < 0 || pivotY > 1280) return "La capa " + id + " tiene grosor o punto de pivote fuera del lienzo.";
      const normalizedPath = path.replace(/\s+/g, " ").trim();
      const layerRole = String(layer.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
      const isEffectLayer = layerRole === "effect";
      const isFineLineDetail = isFineLineDetailLayer(layer);
      if (!isFineLineDetail && !/[Zz]/.test(path)) return "La capa " + id + " de la toma " + (index + 1) + " no contiene una ruta vectorial segura y cerrada.";
      const isScientificParticle = isScientificParticleLayer(layer);
      const isSmallArticulatedPart = /hand|finger|thumb|eye|ear|nose|mouth|small_detail/i.test(String(layer.part_id || ""));
      const isDetailLayer = layerRole === "detail";
      const isPrimaryObjectLayer = ["subject", "main_subject", "primary_subject", "ingredient", "tool", "utensil", "appliance", "prop"].includes(layerRole) && !isSmallArticulatedPart && !isScientificParticle;
      const minPathLength = isFineLineDetail ? 18 : isEffectLayer ? 20 : isPrimaryObjectLayer ? 110 : 60;
      const minCurveCount = isScientificParticle || isPrimaryObjectLayer ? 3 : isEffectLayer || isFineLineDetail || isDetailLayer ? 1 : 2;
      const minLineCount = isScientificParticle || isPrimaryObjectLayer ? 8 : isFineLineDetail ? 2 : isEffectLayer ? 4 : isDetailLayer ? 2 : 6;
      if (requireNarrativeCharacter && !["environment", "context", "background"].includes(layerRole) &&
          (path.length < minPathLength || ((path.match(/[CcQqAa]/g) || []).length < minCurveCount && (path.match(/[LlHhVv]/g) || []).length < minLineCount))) {
        return "La capa " + id + " de la toma " + (index + 1) + " necesita una silueta ilustrada funcional y detallada, no un placeholder geométrico.";
      }
      if (requireNarrativeCharacter && isFineLineDetail &&
          (layer.fill !== "none" || stroke === "none" || strokeWidth < 1.5 || /[Zz]/.test(path))) {
        return "La capa " + id + " de la toma " + (index + 1) + " necesita un trazo vectorial abierto, sin relleno y con contorno visible para representar correctamente su detalle lineal.";
      }
      const bounds = getVectorPathBounds(path);
      const minimumVisibleArea = layerRole === "effect" || isFineLineDetail ? 0.00015 : 0.001;
      const hasVisibleFineLine = isFineLineDetail && bounds && Math.max(bounds.width, bounds.height) >= 12;
      if (!bounds || (!hasVisibleFineLine && (bounds.width < 12 || bounds.height < 12 || bounds.areaRatio < minimumVisibleArea))) return "La capa " + id + " no contiene geometría vectorial visible suficiente (w=" + (bounds?.width ?? "n/a") + ", h=" + (bounds?.height ?? "n/a") + ", area=" + (bounds?.areaRatio ?? "n/a") + ", path=" + path.slice(0, 90) + ").";
      if (layerRole === "effect" && bounds.areaRatio > 0.16) return "La capa de efecto " + id + " de la toma " + (index + 1) + " ocupa " + (bounds.areaRatio * 100).toFixed(1) + "% del lienzo; los destellos, rayos y partículas deben permanecer por debajo del 16% para no tapar el sujeto.";
      if (bounds.minX < -72 || bounds.maxX > 792 || bounds.minY < -128 || bounds.maxY > 1408) return "La capa " + id + " de la toma " + (index + 1) + " queda fuera del lienzo vertical 720x1280 y podría no aparecer en el render.";
      if (layerPaths.has(normalizedPath)) return "La toma " + (index + 1) + " repite una ruta vectorial: sus capas no son ilustraciones independientes.";
      const descriptionKey = clean(layer.description, 260).toLowerCase();
      if (layerDescriptions.has(descriptionKey)) return "La toma " + (index + 1) + " repite descripciones de capas y no demuestra componentes visuales distintos.";
      const normalizedRole = String(layer.role).trim().toLowerCase().replace(/[\s-]+/g, "_");
      if (["subject", "main_subject", "primary_subject"].includes(normalizedRole)) subjectBounds.push(bounds);
      layerPaths.add(normalizedPath); layerDescriptions.add(descriptionKey);
      layerIds.add(id);
    }
    const subjectLayerCount = shot.layers.filter(layer => ["subject", "main_subject", "primary_subject"].includes(String(layer?.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_"))).length;
    if (subjectLayerCount !== 1) return "La toma " + (index + 1) + " debe tener exactamente una capa de sujeto principal; detectadas: " + subjectLayerCount + ".";
    if (!subjectBounds.length || !subjectBounds.some(bounds => bounds.areaRatio >= 0.06 && bounds.areaRatio <= 0.78)) {
      return "La toma " + (index + 1) + " no tiene un sujeto principal con tamaño legible: la silueta debe ocupar entre 6% y 78% del lienzo.";
    }
    // Essential ingredients and functional tools must remain legible in every
    // visual style, including object-only scientific explainers without characters.
    for (const layer of shot.layers) {
      const bounds = getVectorPathBounds(layer.path_d);
      if (isEssentialIngredientLayer(layer) && bounds && bounds.areaRatio < 0.004) {
        return "La capa " + layer.id + " de la toma " + (index + 1) + " es un ingrediente demasiado pequeño para reconocerse (área " + bounds.areaRatio.toFixed(4) + ").";
      }
      if (isFunctionalToolLayer(layer) && bounds && bounds.areaRatio < 0.0025) {
        return "La herramienta " + layer.id + " de la toma " + (index + 1) + " no tiene tamaño funcional legible (área " + bounds.areaRatio.toFixed(4) + ").";
      }
    }
    if (requireNarrativeCharacter) {
      for (const layer of shot.layers) {
        const role = String(layer.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
        const description = String(layer.description || "").toLowerCase();
        const bounds = getVectorPathBounds(layer.path_d);
        const part = String(layer.part_id || "").toLowerCase().replace(/[ -]+/g, "_");
        if (/\b(cutting board|chopping board|wooden board)\b/.test(description) &&
            bounds && (bounds.areaRatio < 0.02 || bounds.width < bounds.height * 1.2)) {
          return "La tabla de trabajo " + layer.id + " de la toma " + (index + 1) + " debe ser una superficie horizontal amplia y legible.";
        }
        if (part === "torso_head" || part === "head_torso") {
          return "La capa " + layer.id + " fusiona cabeza y torso; separa anatomía en capas independientes para proteger rostro y proporciones.";
        }
      }
      const humanRequested = shot.layers.some(layer => {
        const role = String(layer.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
        const description = String(layer.description || "").toLowerCase();
        return ["subject", "main_subject", "primary_subject", "character"].includes(role) &&
          /\b(chef|person|human|protagonist|host|cook)\b/.test(description);
      });
      const nonAnatomicalRoles = new Set(["prop", "tool", "utensil", "ingredient", "appliance", "appliance_component", "environment", "background", "detail", "effect", "evidence"]);
      const characterLayers = shot.layers.filter(layer => {
        const role = String(layer.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
        if (nonAnatomicalRoles.has(role)) return false;
        return clean(layer.character_id, 80) || clean(layer.part_id, 80) ||
          role === "character" || role === "head" || role === "torso" || role === "arm" || role === "hand" ||
          (humanRequested && /\b(chef|person|human|protagonist|host|cook|head|torso|arm|hand)\b/.test(String(layer.description || "").toLowerCase()));
      });
      if (humanRequested && !characterLayers.length) {
        return "La toma " + (index + 1) + " describe una persona, pero no incluye capas anatómicas identificables.";
      }
      if (characterLayers.length) {
        const partIds = new Set(characterLayers.map(layer => String(layer.part_id || "").toLowerCase().replace(/[ -]+/g, "_")));
        const hasHead = [...partIds].some(part => part === "head" || part.endsWith("_head") || part.includes("head"));
        const hasTorso = [...partIds].some(part => part.includes("torso") || part.includes("body"));
        const hasArmOrHand = [...partIds].some(part => /arm|hand/.test(part));
        if (!hasHead || !hasTorso || !hasArmOrHand) {
          return "El personaje de la toma " + (index + 1) + " está incompleto: requiere cabeza, torso y al menos un brazo/mano en capas separadas.";
        }
        const headLayer = characterLayers.find(layer => /head/.test(String(layer.part_id || "").toLowerCase()));
        const headBounds = headLayer && getVectorPathBounds(headLayer.path_d);
        if (headBounds) for (const layer of shot.layers) {
          if (clean(layer.character_id, 80) === clean(headLayer.character_id, 80)) continue;
          const role = String(layer.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
          const layerId = String(layer.id || "").trim();
          const description = String(layer.description || "").trim();
          const isBackground = role === "background" ||
            (role === "environment" && (/^(bg|background)(?:[_-]|$)/i.test(layerId) || /\b(background|fondo)\b/i.test(description)));
          if (isBackground) continue;
          if (!["tool", "utensil", "appliance", "ingredient", "prop", "environment"].includes(role)) continue;
          const bounds = getVectorPathBounds(layer.path_d);
          if (!bounds) continue;
          const overlapWidth = Math.max(0, Math.min(headBounds.maxX, bounds.maxX) - Math.max(headBounds.minX, bounds.minX));
          const overlapHeight = Math.max(0, Math.min(headBounds.maxY, bounds.maxY) - Math.max(headBounds.minY, bounds.minY));
          const overlapRatio = overlapWidth * overlapHeight / Math.max(1, headBounds.width * headBounds.height);
          if (overlapRatio > 0.08) return "La capa " + layer.id + " invade la zona de cabeza/cara del personaje en la toma " + (index + 1) + "; conserva el rostro despejado.";
        }
      }
    }
    if (requireNarrativeCharacter) {
      const characterLayers = shot.layers.filter(layer =>
        clean(layer.character_id, 80) || clean(layer.part_id, 80) || clean(layer.parent_part_id, 80));
      if (characterLayers.length) {
        const groups = new Map();
        for (const layer of characterLayers) {
          const characterId = clean(layer.character_id, 80), partId = clean(layer.part_id, 80);
          if (!characterId || !partId) return "La toma " + (index + 1) + " contiene metadatos de personaje incompletos.";
          if (!groups.has(characterId)) groups.set(characterId, new Map());
          groups.get(characterId).set(partId, layer);
        }
        for (const [characterId, parts] of groups) for (const layer of characterLayers.filter(item => clean(item.character_id, 80) === characterId)) {
          const parent = clean(layer.parent_part_id, 80), part = clean(layer.part_id, 80);
          if (parent && (!parts.has(parent) || parent === part)) return "La toma " + (index + 1) + " contiene una articulación sin padre válido.";
        }
      }
    }
    if (requireNarrativeCharacter && !sceneGeometryByIndex.has(sceneIndex)) {
      const sceneSpecificLayers = shot.layers.filter(layer => {
        const role = String(layer.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
        return ["subject", "main_subject", "primary_subject", "detail", "prop", "object", "tool", "ingredient", "appliance", "appliance_component", "effect", "evidence"].includes(role);
      });
      sceneGeometryByIndex.set(sceneIndex, sceneSpecificLayers.map(layer => String(layer.path_d || "").replace(/\s+/g, " ").trim()).sort().join("|"));
    }
    if (!Array.isArray(shot.animation_steps) || shot.animation_steps.length < 2 || shot.animation_steps.length > 3) return "La toma " + (index + 1) + " necesita entre 2 y 3 acciones de animación.";
    const validTransform = value => value && ["x", "y", "rotation", "scale", "opacity"].every(key => Number.isFinite(Number(value[key]))) &&
      Number(value.x) >= -96 && Number(value.x) <= 96 && Number(value.y) >= -96 && Number(value.y) <= 96 &&
      Number(value.rotation) >= -360 && Number(value.rotation) <= 360 && Number(value.scale) >= 0.2 && Number(value.scale) <= 3 &&
      Number(value.opacity) >= 0 && Number(value.opacity) <= 1;
    for (const [stepIndex, step] of shot.animation_steps.entries()) {
      const target = clean(step?.target_id, 60), action = clean(step?.action, 180);
      const from = Number(step?.start_progress), to = Number(step?.end_progress);
      if (!layerIds.has(target)) return "La acción " + (stepIndex + 1) + " de la toma " + (index + 1) + " apunta a target_id=\"" + target + "\", que no coincide exactamente con ninguna capa. IDs válidos: " + [...layerIds].join(", ") + ".";
      if (!action) return "La acción " + (stepIndex + 1) + " de la toma " + (index + 1) + " no incluye una descripción de acción.";
      if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to > 1 || to <= from) return "La acción " + (stepIndex + 1) + " de la toma " + (index + 1) + " tiene una progresión inválida: start_progress y end_progress deben estar entre 0 y 1 y aumentar.";
      if (!validTransform(step?.from_transform) || !validTransform(step?.to_transform)) return "La acción " + (stepIndex + 1) + " de la toma " + (index + 1) + " tiene transformaciones inválidas: x, y, rotation, scale y opacity deben ser numéricos y estar dentro de los límites.";
      {
        const from = step.from_transform, to = step.to_transform;
        const delta = Math.max(Math.abs(Number(to.x)-Number(from.x)), Math.abs(Number(to.y)-Number(from.y)),
          Math.abs(Number(to.rotation)-Number(from.rotation))*1.5, Math.abs(Number(to.scale)-Number(from.scale))*100);
        if (delta < 48) return "La acción " + (stepIndex + 1) + " de la toma " + (index + 1) + " no produce un desplazamiento físico claramente visible de al menos 48 px equivalentes.";
      }
    }
    {
      const motionTargets = new Set(shot.animation_steps.map(step => String(step.target_id)));
      if (motionTargets.size < 2) return "La toma " + (index + 1) + " debe animar físicamente al menos dos capas funcionales distintas de la escena.";
    }
    const motionContinuityError = validateMotionStepContinuity([shot]);
    if (motionContinuityError) return motionContinuityError;
    const list = byScene.get(sceneIndex) || [];
    list.push({ start, end }); byScene.set(sceneIndex, list);
  }
  if (requireNarrativeCharacter) {
    if (sceneGeometryByIndex.size !== story.length) return "El director no entregó geometría visual independiente para todas las escenas conceptuales.";
    if (new Set([...sceneGeometryByIndex.values()]).size !== story.length) return "El director reutilizó la misma composición completa en escenas distintas; cada escena debe mostrar objetos y estados físicos propios.";
  }
  for (let sceneIndex = 0; sceneIndex < story.length; sceneIndex++) {
    const range = parseRange(story[sceneIndex]?.time), list = (byScene.get(sceneIndex) || []).sort((a, b) => a.start - b.start);
    if (!range) return "La escena conceptual " + (sceneIndex + 1) + " tiene un intervalo temporal inválido.";
    if (list.length < 1 || list.length > 5) return "La escena conceptual " + (sceneIndex + 1) + " recibió " + list.length + " tomas; se requiere al menos 1.";
    let cursor = range.start;
    for (const shot of list) {
      if (Math.abs(shot.start - cursor) > 0.05) return "Las tomas de la escena " + (sceneIndex + 1) + " tienen huecos o solapamientos.";
      cursor = shot.end;
    }
    if (Math.abs(cursor - range.end) > 0.05) return "Las tomas de la escena " + (sceneIndex + 1) + " no cubren toda su duración.";
  }
  return null;
}


function buildLocalFallbackShots(topic, script, story) {
  const archetypes = [
    { test: /persona|humano|cliente|usuario|cuerpo|cerebro|salud|equipo|comunidad/i, path: "M 360 330 C 280 330 250 390 250 460 C 250 530 290 570 330 590 L 260 650 C 220 690 205 760 205 850 L 205 900 L 515 900 L 515 850 C 515 760 500 690 460 650 L 390 590 C 430 570 470 530 470 460 C 470 390 440 330 360 330 Z" },
    { test: /planta|arbol|árbol|hoja|cultivo|flor|bosque|naturaleza|semilla/i, path: "M 345 900 C 350 760 340 650 360 500 C 300 550 230 520 220 440 C 310 410 350 455 365 500 C 370 370 450 300 535 320 C 535 420 470 485 370 520 C 390 650 390 770 400 900 Z" },
    { test: /agua|lluvia|oceano|océano|mar|rio|río|gota|hidrat|liquido|líquido/i, path: "M 360 300 C 320 390 220 510 220 650 C 220 810 275 910 360 910 C 445 910 500 810 500 650 C 500 510 400 390 360 300 Z" },
    { test: /libro|lectura|estudio|aprendizaje|educacion|educación|historia|documento|pagina|página/i, path: "M 150 420 C 240 370 310 390 360 445 C 410 390 480 370 570 420 L 570 850 C 480 800 410 825 360 880 C 310 825 240 800 150 850 Z M 360 445 L 360 880" },
    { test: /telefono|teléfono|movil|móvil|celular|aplicacion|aplicación|digital|tecnologia|tecnología|pantalla|internet/i, path: "M 265 300 C 265 270 290 245 320 245 L 400 245 C 430 245 455 270 455 300 L 455 930 C 455 960 430 985 400 985 L 320 985 C 290 985 265 960 265 930 Z M 300 340 L 420 340 L 420 850 L 300 850 Z" },
    { test: /grafica|gráfica|datos|estadistica|estadística|ventas|crecimiento|porcentaje|dinero|economia|economía|finanzas|mercado/i, path: "M 190 850 L 190 650 L 270 650 L 270 850 Z M 320 850 L 320 500 L 400 500 L 400 850 Z M 450 850 L 450 350 L 530 350 L 530 850 Z M 160 900 L 560 900 L 560 940 L 160 940 Z" }
  ];
  const generic = "M 285 330 L 435 330 L 435 445 C 435 490 500 565 500 690 L 500 835 C 500 895 455 935 395 935 L 325 935 C 265 935 220 895 220 835 L 220 690 C 220 565 285 490 285 445 Z";
  const sentences = String(script || "").match(/[^.!?]+[.!?]?/g) || [String(script || "")];
  const palette = ["#E7A65A", "#6E9B87", "#8FA9C4", "#D77B62"];
  const shots = [];
  story.forEach((scene, sceneIndex) => {
    const range = parseRange(scene.time);
    const source = [topic, scene.objective, scene.teaching_point, scene.visual_proof, scene.visual_subject, scene.visual_action].filter(Boolean).join(" ");
    const shape = archetypes.find(item => item.test.test(source))?.path || generic;
    const midpoint = (range.start + range.end) / 2;
    for (let part = 0; part < 2; part++) {
      const start = part === 0 ? range.start : midpoint;
      const end = part === 0 ? midpoint : range.end;
      const subject = clean(scene.visual_subject || scene.visual || scene.objective || topic, 160) || "Elemento principal del proceso";
      const action = clean(scene.visual_action || scene.teaching_point || scene.objective, 180) || "El elemento cambia de un estado inicial a un resultado observable";
      const narration = clean(sentences[(sceneIndex * 2 + part) % sentences.length], 260) || clean(scene.teaching_point || scene.objective, 260);
      const prompt = "A polished illustrated 2D educational scene of " + subject + ", showing " + action + ". Use six distinct functional visual layers, recognizable silhouettes, textured materials, dimensional shading, directional light, cast shadows, clear portrait composition and a visible teaching progression. No text, logos or decorative clutter. " + (part ? "Emphasize the resulting state." : "Establish the initial state.");
      const neutral = { x: 0, y: 0, rotation: 0, scale: 1, opacity: 1 };
      shots.push({
        scene_index: sceneIndex, start_seconds: Number(start.toFixed(3)), end_seconds: Number(end.toFixed(3)),
        narration_segment: narration, subtitle: clean(scene.on_screen_text || scene.teaching_point || subject, 160),
        subject, visual_state: clean(scene.visual_state || scene.objective, 180),
        visual_action: action + (part ? "; destaca el resultado" : "; presenta el estado inicial"),
        visual_prompt_en: prompt,
        continuity_anchor: "Mantener el mismo sujeto, proporciones, paleta y orientación: " + subject,
        background_color: "#F2EEE4",
        layers: [
          { id: "subject", description: subject + " · ilustración vectorial principal", role: "subject", path_d: shape, fill: palette[(sceneIndex + part) % palette.length], stroke: "#243447", stroke_width: 10, pivot_x: 360, pivot_y: 640 },
          { id: "context", description: "Base contextual de " + subject, role: "environment", path_d: part ? "M 135 955 L 585 955 L 555 1035 L 165 1035 Z" : "M 125 930 C 230 885 490 885 595 930 L 565 1015 L 155 1015 Z", fill: "#D8E1E8", stroke: "#243447", stroke_width: 8, pivot_x: 360, pivot_y: 990 },
          { id: "indicator", description: "Indicador del cambio de " + subject, role: "effect", path_d: part ? "M 500 250 L 625 375 L 500 500 L 375 375 Z" : "M 505 260 C 560 260 600 300 600 355 C 600 410 560 450 505 450 C 450 450 410 410 410 355 C 410 300 450 260 505 260 Z", fill: "#F3C969", stroke: "#243447", stroke_width: 8, pivot_x: 500, pivot_y: 375 },
          { id: "prop", description: "Herramienta funcional de " + subject, role: "prop", path_d: "M 155 700 C 145 675 165 650 190 645 C 215 640 235 660 230 685 L 215 735 C 205 770 190 810 175 850 L 145 840 C 155 790 165 745 155 700 Z M 165 710 C 180 700 200 705 205 720 C 210 735 195 745 180 740 Z", fill: "#8FA9C4", stroke: "#243447", stroke_width: 7, pivot_x: 190, pivot_y: 740 },
          { id: "detail", description: "Detalle material de " + subject, role: "detail", path_d: "M 500 700 C 520 675 560 675 585 700 C 610 725 605 765 580 785 C 555 805 515 795 495 770 C 480 750 480 720 500 700 Z M 520 725 C 535 710 555 715 565 730 C 575 745 560 760 545 760 C 530 760 515 745 520 725 Z", fill: "#E9D16C", stroke: "#243447", stroke_width: 6, pivot_x: 545, pivot_y: 740 },
          { id: "effect", description: "Efecto visual del proceso " + subject, role: "effect", path_d: "M 300 240 C 280 210 295 180 320 165 C 340 145 335 120 320 100 C 360 115 380 150 360 185 C 350 205 330 225 300 240 Z M 400 250 C 380 220 395 190 420 175 C 440 155 435 130 420 110 C 460 125 480 160 460 195 C 450 215 430 235 400 250 Z", fill: "#D77B62", stroke: "#243447", stroke_width: 5, pivot_x: 380, pivot_y: 190 }
        ],
        animation_steps: [
          { target_id: "subject", action: part ? "Acercar el sujeto para enfatizar el resultado" : "Presentar el sujeto con entrada suave", from_state: "Composición inicial", to_state: "Sujeto destacado", start_progress: 0, end_progress: 0.48, from_transform: neutral, to_transform: { x: part ? 8 : 0, y: part ? -22 : -10, rotation: part ? 2 : 0, scale: part ? 1.08 : 1.04, opacity: 1 } },
          { target_id: "indicator", action: "Revelar el indicador visual del cambio", from_state: "Evidencia discreta", to_state: "Evidencia visible", start_progress: 0.52, end_progress: 1, from_transform: { x: 0, y: 12, rotation: -4, scale: 0.85, opacity: 0.65 }, to_transform: neutral }
        ]
      });
    }
  });
  return shots;
}

export default async function handler(req, res) {
  if (!applyApiCors(req, res)) return res.status(403).json({ error: "Origen no autorizado." });
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "Método no permitido." }); }
  const { topic, script, story, retention_map = [], style_profile_id = "", shot_plan = null, previous_shots = null, repair_feedback = [] } = req.body || {};
  const visualRepairMode = Array.isArray(repair_feedback) && repair_feedback.length > 0;
  const requireRealAI = req.body?.require_real_ai === true || req.body?.requireRealAI === true;
  if (visualRepairMode) {
    if (!Array.isArray(previous_shots) || previous_shots.length < 4 || previous_shots.length > 8) {
      return res.status(400).json({ error: "La reparación visual requiere el plan anterior completo (4–8 tomas).", diagnosticCode: "VISUAL_REPAIR_PLAN_REQUIRED" });
    }
    if (!Array.isArray(repair_feedback) || repair_feedback.length > 8) {
      return res.status(400).json({ error: "La retroalimentación visual debe incluir entre 1 y 8 tomas.", diagnosticCode: "VISUAL_REPAIR_FEEDBACK_INVALID" });
    }
    const previousPlanError = validateShots(previous_shots, story, { requireNarrativeCharacter: false });
    if (previousPlanError) return res.status(400).json({ error: "El plan anterior no es válido para una reparación: " + previousPlanError, diagnosticCode: "VISUAL_REPAIR_SOURCE_INVALID" });
    const previousShotIds = new Set(previous_shots.map(shot => String(shot.shot_id || "")));
    if (repair_feedback.some(item => !item || !previousShotIds.has(String(item.shot_id || "")) ||
      !Number.isInteger(Number(item.scene_index)) || !Array.isArray(item.issues) || !item.issues.length)) {
      return res.status(400).json({ error: "Cada defecto debe referirse a una toma existente e incluir problemas observados.", diagnosticCode: "VISUAL_REPAIR_FEEDBACK_INVALID" });
    }
  }
  // Isolated Gemini validation is available only on a Vercel Preview deployment
  // reached through Vercel's deployment-protection bypass. Normal requests keep
  // Groq-first behavior and the existing hard stop on Groq HTTP 429.
  const protectedPreviewProviderTest = process.env.VERCEL_ENV === "preview" &&
    Boolean(req.headers?.["x-vercel-protection-bypass"]);
  const isolatedGeminiPreviewTest = protectedPreviewProviderTest && req.body?.preview_provider_test === "gemini";
  const isolatedGroqPreviewTest = protectedPreviewProviderTest && req.body?.preview_provider_test === "groq";
  const preferGeminiDirector = req.body?.provider_preference === "gemini";
  if (typeof topic !== "string" || !topic.trim() || topic.length > 500 || typeof script !== "string" || !script.trim() || script.length > 8000) {
    return res.status(400).json({ error: "Se requiere un tema y una narración válidos." });
  }
  if (!Array.isArray(story) || story.length < 4 || story.length > 5 || story.some(scene => !parseRange(scene?.time))) {
    return res.status(400).json({ error: "Se requiere un storyboard válido de 4 o 5 escenas conceptuales." });
  }
  // The local vector director is available when no external provider is configured.

  const styleProfile = resolveVisualStyleProfile(style_profile_id, topic, script);
  const reusableShotPlan = Array.isArray(shot_plan) ? shot_plan : null;
  const savedPlanValidationError = reusableShotPlan ? validateShots(reusableShotPlan, story) : null;
  if (savedPlanValidationError) return res.status(400).json({ error: "El plan de tomas guardado no supera la validación: " + savedPlanValidationError + " No se volverá a generar automáticamente.", diagnosticCode: "SAVED_SHOT_PLAN_INVALID" });
  const directorStoryboard = story.map((scene, index) => ({ scene_index: index, time: scene.time, objective: clean(scene.objective, 70), teaching_point: clean(scene.teaching_point, 80), visual_subject: clean(scene.visual_subject || scene.visual, 70), visual_state: clean(scene.visual_state, 70), visual_action: clean(scene.visual_action || scene.animation, 80), continuity_anchor: clean(scene.continuity_anchor, 60) }));

  let prompt = [
    "Actúa como director cinematográfico, director de fotografía y supervisor de continuidad de J.A.I. Convierte el storyboard aprobado en un video narrativo vertical 9:16, no en una presentación.",
    "Devuelve solo JSON válido con 4 escenas conceptuales y exactamente una toma visual por escena. No cambies el tema, el sentido, los hechos ni el orden del guion. Cada toma debe mostrar un momento distinto de la historia y hacer avanzar la acción.",
    "Devuelve un arreglo shots con exactamente una toma por cada escena del storyboard (4–5 tomas en total). Cada toma lleva scene_index de su escena conceptual y cubre por completo el intervalo de esa escena, con 3–9 segundos por toma.",
    "PRESUPUESTO DE SALIDA: responde JSON compacto en una sola línea, sin Markdown ni explicaciones. Mantén description en 3–7 palabras, subtitle en 3–8, narration_segment en máximo 18 palabras y continuity_anchor en máximo 12. visual_prompt_en debe tener entre 35 y 45 palabras en inglés: esta es la única longitud válida para ese campo. Cada path_d debe tener entre 80 y 4000 caracteres, respetar los mínimos geométricos por rol y contener una silueta legible con detalles funcionales; no sacrifiques geometría para ahorrar tokens. No repitas instrucciones en campos distintos ni omitas capas o pasos de animación.",
    "Cada toma usa campos explícitos shot_id,scene_index,start_seconds,end_seconds,narration_segment,subtitle,subject,visual_state,visual_action,visual_prompt_en,continuity_anchor,background_color,layers,m. visual_prompt_en debe tener 35–45 palabras en inglés y describir una imagen concreta, observable y filmable. Narración 8–12 palabras; subtítulo 2–5; continuidad 5–8. No añadas metadatos globales duplicados.",
    "Construye cada visual_prompt_en en este orden: tipo de plano y encuadre; sujeto principal con rasgos específicos; acción física exacta y resultado visible; entorno real y objetos funcionales; primer plano, plano medio y fondo con profundidad; movimiento de cámara; iluminación, materiales y atmósfera; continuidad con la toma anterior. Evita adjetivos vagos sin detalles visuales.",
    "La acción debe poder verse literalmente y corresponder al dominio: una persona toca un control y cambia la pantalla; una pieza encaja y activa un mecanismo; una sustancia fluye y cambia de estado; una célula transporta una molécula; una población cambia en una línea temporal; un dato se actualiza en un gráfico. Describe entidad, estado inicial, acción observable, dirección o relación espacial y resultado. No uses 'se transforma' sin explicar qué cambia. No fuerces cortar, mezclar, verter ni acciones culinarias cuando no correspondan.",
    "COMPOSICIÓN Y OCLUSIÓN: identifica primero el sujeto y el espacio que necesita la acción de esta disciplina. Reserva zonas legibles para los elementos funcionales; evita solapamientos que oculten controles, mecanismos, estructuras científicas, texto esencial o rostros. Organiza primer plano, plano medio y fondo según la escena real, con perspectiva y escala coherentes. Si aparece una persona, mantén rostro y articulaciones despejados; si no aparece, no reserves espacio anatómico artificial. No impongas coordenadas de cocina ni una distribución universal. Conserva escala, orientación y posición relativa de elementos recurrentes entre tomas.",
    "SEPARACIÓN DE CAPAS: divide la escena por entidades funcionales que realmente interactúan: sujeto, partes móviles, herramienta, interfaz, evidencia, estructura y entorno, según el tema. Mantén independientes los elementos que deban moverse, cambiar de estado o quedar enfocados por separado. No fusiones objetos distintos en una silueta única. Los pivotes deben estar en articulaciones reales o centros de giro de objetos; no uses el centro del lienzo por defecto.",
    "MOVIMIENTO CON SENTIDO: cada animation_steps.target_id debe ser una capa funcional que participa en visual_action. El texto action debe nombrar la acción exacta de ese objetivo y su efecto observable, usando vocabulario propio del dominio (por ejemplo: dedo toca el botón y la pantalla abre el menú; una molécula atraviesa un canal; una pieza gira y engrana; un mapa revela la siguiente región). El desplazamiento o cambio de estado debe ocurrir durante una fracción clara de la toma y terminar en un estado distinto. No desplaces el fondo ni animes capas irrelevantes para cumplir el mínimo.",
    "CONTRATO DE ANIMACIÓN OBLIGATORIO: cada toma debe devolver 2 o 3 animation_steps completos, nunca uno solo. Cada step debe incluir target_id que coincida exactamente con un ID de layers, action física concreta, start_progress/end_progress y from_transform/to_transform con x,y,rotation,scale,opacity. Anima al menos dos capas funcionales distintas por toma; cada transición debe alcanzar al menos 48 px equivalentes de desplazamiento/rotación/escala y representar la acción descrita. No inventes target IDs ni animes fondos para cumplir el mínimo.",
    "Cada escena debe representar el concepto específico del guion con entidades reconocibles y proporcionadas, elegidas por disciplina: en tutoriales digitales, dispositivo, pantalla, controles y respuesta de la interfaz; en alimentos, ingredientes, superficies, herramientas y cambios físicos; en ciencia, estructuras, organismos, instrumentos y procesos; en historia, personas, objetos y entornos de época; en temas abstractos, diagramas y metáforas visuales con relaciones y cantidades exactas. No conviertas todos los temas en cocina, naturaleza o tecnología. Incluye personas solo cuando la acción necesita mostrar una interacción humana.",
    "No generes tarjetas de título, diapositivas, palabras repetidas, letras decorativas, rectángulos, óvalos, círculos o cuadrados como sustitutos del sujeto. El texto solo puede aparecer como subtítulo breve y pertinente. No inventes formas abstractas para representar objetos concretos. PROHIBIDO crear capas subtitles_area, caption_area, safe_area, title_card, empty_frame o bandas de reserva: el espacio seguro para subtítulos es solo espacio vacío de composición, no una capa visual; el editor añade los subtítulos por separado. Usa las seis capas para objetos, estructuras y detalles funcionales del proceso.",
    "OBLIGATORIO: cada toma contiene exactamente seis capas independientes y funcionales. Cada capa debe incluir id semántico único, description, role, path_d, fill, stroke, stroke_width, pivot_x y pivot_y. La capa principal debe tener role=subject o main_subject y ocupar 6–78% del lienzo. Cada capa debe ser un objeto/parte real y reconocible; no omitas capas ni sustituyas utensilios o ingredientes por formas genéricas.",
    "REGLA DE SUJETO ÚNICO: cada toma debe contener exactamente una capa con role=subject, main_subject o primary_subject. Si aparece un personaje, el torso puede ser ese único sujeto; alimentos, ingredientes, herramientas, utensilios y demás objetos deben usar ingredient, prop, tool, appliance, detail o effect. Nunca marques simultáneamente al personaje y al ingrediente como sujetos principales.",
    "REGLA DE RIG CONDICIONAL: no dibujes personajes humanos parciales. Si una toma incluye cualquier parte de chef/persona (cabeza, torso, brazo o mano), reserva obligatoriamente tres de las seis capas para head, torso y hand (o arm) con el mismo character_id estable y part_id exacto; no omitas ninguna de esas tres partes. Si el presupuesto de seis capas no permite las tres partes anatómicas más los objetos esenciales, NO incluyas personaje: resuelve la acción con los objetos y elementos funcionales del dominio. Nunca dejes solo una cabeza o torso. usa como mínimo part_id=head, torso y hand o upper_arm. parent_part_id apunta SIEMPRE al padre, no al hijo: torso es la raíz y lleva parent_part_id vacío; head.parent_part_id=torso; upper_arm.parent_part_id=torso; forearm.parent_part_id=upper_arm; hand.parent_part_id=forearm. Conserva el padre dentro de la misma toma y el mismo character_id. Los metadatos de una pieza articulada nunca pueden quedar vacíos cuando la toma muestra un personaje completo. Si la toma solo requiere una mano aislada sin personaje, no la describas como chef/persona ni como cuerpo; usa una capa funcional independiente sin metadatos de rig. Nunca mezcles anatomía de personajes distintos en un rig. No devuelvas character_rig global.",
    "Las capas subject/main_subject/primary_subject, ingredient, tool, utensil, appliance y prop requieren path_d de al menos 110 caracteres, 3 curvas C/Q o 8 segmentos L/H/V y detalles internos reales en subtrazados; no uses siluetas mínimas ni formas de icono. Las capas detail requieren al menos 60 caracteres y una curva o dos segmentos. Las capas effect pueden ser más concisas: 20 caracteres y una curva o cuatro segmentos, pero su caja delimitadora nunca puede superar el 16% del lienzo: rayos, destellos, partículas y brillos deben permanecer proporcionados y jamás convertirse en rectángulos o polígonos gigantes. Usa siluetas funcionales cerradas, detalles internos, volumen, textura, iluminación y sombras. Evita placeholders y formas geométricas básicas. Piezas técnicas con partes exactas; interfaces con controles legibles; organismos con estructuras pertinentes; alimentos con textura y estado; mapas, artefactos y gráficos con datos correctos. Estilo de animación cartoon 2D/2.5D profesional adaptado al tema, no iconos.",
    "Mantén consistencia de estilo, paleta, materiales y luz entre tomas. Conserva identidad y proporciones solo de los elementos que reaparecen. Elige personajes opcionales y estilizados; el relato puede resolverse completamente con objetos, ingredientes y herramientas animados.",
    "La capa principal debe ser dominante y ocupar entre 6% y 78% del lienzo. Puede ser una persona, objeto, dispositivo, interfaz, organismo, estructura, artefacto, lugar, dato o componente de un sistema, según el contenido y la acción narrada.",
    "CONTROL DE PROPORCIONES Y LEGIBILIDAD: no basta con que una ruta sea larga o tenga curvas. Cada entidad principal debe ser suficientemente grande para reconocerse en un teléfono y mostrar sus rasgos funcionales; cada herramienta, control, estructura o evidencia debe tener escala relativa correcta y detalles que permitan identificar su función. Las superficies, pantallas, mapas y diagramas deben leerse con orientación y proporciones coherentes. Ningún elemento secundario puede dominar u ocultar al sujeto ni alterar artificialmente las relaciones de escala.",
    "ANATOMÍA CONDICIONAL: solo si la escena incluye una persona, nunca combines cabeza y torso en una sola ruta (prohibido part_id=torso_head). Usa capas separadas para head, torso y al menos un brazo/mano, con proporciones humanas estilizadas y pivotes en articulaciones. La cabeza debe mostrar cara y rasgos legibles; evita que herramientas u objetos tapen el rostro. Si no puedes dibujar anatomía coherente, cuenta la historia con los objetos reales y no inventes una persona incompleta. Esta regla no obliga a introducir personas en tutoriales de interfaz, diagramas, procesos físicos ni explicaciones de objetos.",
    "Cada toma avanza la explicación con un estado, relación o acción diferente; conserva los elementos recurrentes, materiales, dirección de luz, paleta y orientación de la interfaz o diagrama cuando corresponda. La composición debe tener evidencia o sujeto dominante, contexto secundario y detalles funcionales; nunca una pantalla vacía ni información visual ilegible.",
    "Las seis capas representan componentes visuales distintos, no partes corporales obligatorias. Los objetos importantes muestran forma funcional, detalles, textura y relación espacial. Mantén continuidad solo de elementos que reaparecen; cada escena tiene estado y geometría propios.",
    "m contiene dos o tres pasos. CADA paso debe incluir obligatoriamente target_id exacto, action con una descripción física no vacía, from_state, to_state, start_progress, end_progress, from_transform y to_transform. Cada action explica qué hace físicamente la capa objetivo; nunca omitas action. Usa objetos JSON from_transform y to_transform con claves x,y,rotation,scale,opacity; no uses arrays ni omitas claves. Conserva progresión temporal válida y al menos 48 px equivalentes. No uses solo opacidad ni cámara como sustituto.",
    "Todas las coordenadas de path_d deben permanecer dentro del lienzo 720x1280; evita elementos cortados o fuera de cuadro. Mantén margen seguro: x entre 0 y 720 e y entre 0 y 1280. No dibujes herramientas u objetos extendidos fuera del lienzo.",
    "Lienzo 720x1280. No incrustes títulos, texto repetido, marcas de agua ni logos. Reserva espacio limpio solo para los subtítulos añadidos por el editor.",
    "ESTILO FIJO J.A.I.: " + styleProfile.label + ". " + styleProfile.prompt + " Paleta: " + styleProfile.palette + ". Movimiento: " + styleProfile.motion,
    "Storyboard compacto aprobado: " + JSON.stringify(directorStoryboard),
    "Guion literal: " + script.slice(0, 300),
    "Tema: " + topic.trim()
  ].join("\n\n");
  if (visualRepairMode) {
    const feedback = repair_feedback.map(item => ({
      shot_id: String(item.shot_id).slice(0, 80),
      scene_index: Number(item.scene_index),
      reason: String(item.reason || "").slice(0, 400),
      issues: item.issues.slice(0, 5).map(issue => String(issue).slice(0, 240)),
      layer_feedback: (Array.isArray(item.layer_feedback) ? item.layer_feedback : []).slice(0, 6).map(layer => ({
        layer_id: typeof layer.layer_id === "string" ? layer.layer_id.slice(0, 60) : null,
        reason: String(layer.reason || "").slice(0, 240),
        repair_instruction: String(layer.repair_instruction || "").slice(0, 320)
      }))
    }));
    const requestedShotIds = new Set(feedback.map(item => item.shot_id));
    const previousShots = previous_shots.filter(shot => requestedShotIds.has(String(shot.shot_id))).map(shot => ({
      shot_id: shot.shot_id, scene_index: shot.scene_index, start_seconds: shot.start_seconds, end_seconds: shot.end_seconds,
      narration_segment: shot.narration_segment, subtitle: shot.subtitle, subject: shot.subject, visual_state: shot.visual_state,
      visual_action: shot.visual_action, visual_prompt_en: shot.visual_prompt_en, continuity_anchor: shot.continuity_anchor,
      background_color: shot.background_color,
      layers: shot.layers.map(layer => ({ id: layer.id, description: layer.description, role: layer.role, character_id: layer.character_id, part_id: layer.part_id, parent_part_id: layer.parent_part_id, path_d: layer.path_d, fill: layer.fill, stroke: layer.stroke, stroke_width: layer.stroke_width, pivot_x: layer.pivot_x, pivot_y: layer.pivot_y })),
      animation_steps: shot.animation_steps
    }));
    const characterRigRepair = feedback.some(item => /rig incompleto|brazo|mano|cabeza.*torso|torso.*cabeza/i.test([item.reason, ...(item.issues || [])].join(" ")));
    prompt += "\n\nREPARACIÓN VISUAL DIRIGIDA POR GEMINI VISION. No hagas un plan nuevo ni cambies la historia. Conserva exactamente shot_id, scene_index, start_seconds, end_seconds, narración, subtítulo y continuidad de todas las tomas. Devuelve únicamente las tomas marcadas por shot_id, con seis capas completas cada una. No devuelvas tomas no solicitadas: el servidor las conservará sin modificarlas. Conserva exactamente los shot_id, scene_index, tiempos, narración, subtítulos y continuidad de cada toma solicitada. En una toma marcada, corrige los defectos observables, no los ocultes con decoración. Si se señala una capa concreta, conserva su ID, rol, descripción y función, pero redibuja su path_d con silueta reconocible, tamaño proporcional, detalle interno y relación espacial correcta. Si layer_id es null, corrige la composición de la toma y las capas que causan el defecto. Personajes: cabeza, torso, brazos/manos en capas independientes, rasgos faciales limpios y proporciones constantes; ningún objeto invade la cara. Utensilios, ingredientes y escenario permanecen separados. La acción física debe leerse claramente en el fotograma y coincidir con animation_steps." +
      (characterRigRepair ? "\n\nREPARACIÓN ANATÓMICA OBLIGATORIA: el validador detectó un personaje incompleto. Conserva exactamente seis capas: mantén head y torso como partes separadas del mismo character_id, y añade una capa real y reconocible de arm o hand con parent_part_id correcto (head→torso; arm→torso; hand→arm cuando exista, o torso si no hay brazo). Para mantener seis capas, sustituye únicamente la capa ambiental/decorativa redundante de menor importancia; nunca elimines el sujeto principal, la cabeza, el torso ni el ingrediente/utensilio esencial. La nueva extremidad debe tener dedos/contorno funcional, articulación, pivote y escala humana; no uses un óvalo genérico. Si no puedes dibujar un rig completo y legible, elimina todas las partes humanas de esa toma y representa la acción con objetos, sin dejar cabeza o torso aislados. Devuelve seis capas exactas y conserva la acción física." : "") +
      "\nTOMAS ANTERIORES: " + JSON.stringify(previousShots) + "\nDEFECTOS CONFIRMADOS POR GEMINI VISION: " + JSON.stringify(feedback) + "\nDevuelve solo JSON válido con shots de las tomas solicitadas.";
  }

  let output = reusableShotPlan ? JSON.stringify({ shots: reusableShotPlan }) : "", provider = reusableShotPlan ? "Plan recuperado (sin IA)" : "", groqFailure = null, geminiFailure = null, fallbackMode = false, fallbackReason = null;
  let groqResponseMeta = null;
  let geminiResponseMeta = null;
  let geminiRequestStartedAt = 0;
  // Groq es el motor primario; Gemini es respaldo solo ante fallos que no sean de cuota.
  // Ante HTTP 429 se pausa para no gastar una segunda cuota gratuita.
  if (!output && process.env.GROQ_API_KEY && !isolatedGeminiPreviewTest && !visualRepairMode && !preferGeminiDirector) {
    try {
      const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: "Bearer " + process.env.GROQ_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ model: "openai/gpt-oss-120b", messages: [{ role: "system", content: "Eres director de arte senior de animación 2D ilustrada. Devuelve JSON válido con cuatro escenas conceptuales y una o dos tomas por escena (4–8 tomas), con exactamente seis capas visuales independientes por toma. Elige las capas según la narración: objetos, ingredientes, herramientas, maquinaria, entorno, efectos y, solo cuando sea necesario, personajes estilizados articulados. NO fuerces chef, cabeza, torso ni brazos en escenas de objetos. Usa IDs semánticos únicos y roles claros (subject, ingredient, tool, appliance, environment, detail, effect, character, etc.); exactamente una capa por toma debe ser el sujeto principal grande y legible. Si el torso de un personaje es el sujeto, los alimentos y objetos son ingredient/prop/tool, nunca subject. Cada capa tiene una geometría semántica reconocible y detalles funcionales; evita placeholders y formas geométricas genéricas. Cierra con Z las siluetas rellenas, EXCEPTO detalles científicos lineales (nervaduras, venas, vasos, xilema, estomas, membranas, fibras o filamentos), que deben ser trazos abiertos SIN Z, fill=none y stroke visible. Usa curvas C/Q cuando la forma lo requiera y líneas L/H/V para piezas técnicas. Estilo 2D ilustrado rico: volumen por sombreado, contornos limpios, textura, iluminación direccional y sombras. Anima al menos dos capas funcionales distintas con movimiento físico visible de 48 px equivalentes. Añade metadatos de rig únicamente a partes de personajes reales; cada parent_part_id debe apuntar a otra capa del mismo character_id dentro de la misma toma. Si la pieza es independiente, deja los metadatos de rig vacíos. Nunca inventes un rig para objetos. Mantén despejada la zona facial: ningún utensilio, encimera, barra, brazo u objeto puede cruzar ojos, nariz o boca. Separa personaje, utilería y entorno en capas independientes. Cada movimiento debe corresponder a la acción física narrada y a una capa funcional real; no animes fondos ni capas irrelevantes para cumplir el mínimo." }, { role: "user", content: prompt }], response_format: { type: "json_object" }, temperature: 0.25, reasoning_effort: "low", max_completion_tokens: 10000 }),
        signal: AbortSignal.timeout(24000)
      });
      const raw = await response.text();
      const data = parseProviderPayload(raw, response, "Groq");
      groqResponseMeta = { finishReason: data.choices?.[0]?.finish_reason || null, promptTokens: data.usage?.prompt_tokens ?? null, completionTokens: data.usage?.completion_tokens ?? null, totalTokens: data.usage?.total_tokens ?? null };
      // A length-truncated completion is not a provider success: never parse or accept a partial scene plan.
      if (groqResponseMeta.finishReason === "length") {
        const error = new Error("Groq alcanzó el límite de tokens y truncó el plan; se activa Gemini como respaldo gratuito.");
        error.status = 502;
        throw error;
      }
      output = data.choices?.[0]?.message?.content || "";
      if (!output) throw new Error("Groq respondió sin contenido.");
      provider = "Groq GPT-OSS 120B";
    } catch (error) {
      groqFailure = { status: Number(error?.status || 0), message: String(error?.message || "Error de Groq").slice(0, 260), retryAfterSeconds: Number(error?.retryAfterSeconds) || null };
      console.warn(groqFailure.status === 429 ? "[JAI][Scene Director] Cuota de Groq limitada; se pausa sin activar otro proveedor:" : "[JAI][Scene Director] Groq no disponible; se evalúa el respaldo gratuito:", groqFailure.message);
    }
  }
  if (!output && (groqFailure?.status !== 429 || visualRepairMode || preferGeminiDirector) && process.env.GEMINI_API_KEY && !isolatedGroqPreviewTest) {
    try {
      geminiRequestStartedAt = Date.now();
      const requestGemini = timeoutMs => fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent", {
        method: "POST",
        headers: { "x-goog-api-key": process.env.GEMINI_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json", temperature: 0.2, maxOutputTokens: 8192, thinkingConfig: { thinkingLevel: "MINIMAL" } } }),
        signal: AbortSignal.timeout(timeoutMs)
      });
      const { response, deferredRetryAfterSeconds } = await fetchGeminiWithRetry(
        timeoutMs => requestGemini(timeoutMs),
        visualRepairMode
          ? { timeoutMs: 26000, budgetMs: 28000, maxAttempts: 1 }
          : { timeoutMs: 50000, budgetMs: 54000, maxAttempts: 4 }
      );
      const raw = await response.text();
      const data = parseProviderPayload(raw, response, "Gemini");
      geminiResponseMeta = { finishReason: data.candidates?.[0]?.finishReason || null, promptTokenCount: data.usageMetadata?.promptTokenCount ?? null, candidatesTokenCount: data.usageMetadata?.candidatesTokenCount ?? null, totalTokenCount: data.usageMetadata?.totalTokenCount ?? null };
      output = data.candidates?.[0]?.content?.parts?.map(part => part.text || "").join("") || "";
      if (!output) throw new Error("Gemini respondió sin contenido.");
      provider = "Gemini 3.5 Flash-Lite";
    } catch (error) {
      geminiFailure = { status: Number(error?.status || 0), message: String(error?.message || "Error de Gemini").slice(0, 260), retryAfterSeconds: Number(error?.retryAfterSeconds) || null };
      console.error("[JAI][Scene Director] El respaldo gratuito tampoco está disponible:", geminiFailure.message);
    }
  }
  if (!output && visualRepairMode && process.env.GROQ_API_KEY &&
      [0, 429, 502, 503, 504].includes(Number(geminiFailure?.status || 0))) {
    try {
      const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: "Bearer " + process.env.GROQ_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "openai/gpt-oss-120b",
          messages: [
            { role: "system", content: "Eres un director de arte vectorial 2D. Repara solo las tomas y capas indicadas por la retroalimentación visual. Conserva IDs, tiempos, narración y continuidad. Devuelve únicamente JSON válido con shots." },
            { role: "user", content: prompt }
          ],
          response_format: { type: "json_object" },
          temperature: 0.1,
          reasoning_effort: "low",
          max_completion_tokens: 8192
        }),
        signal: AbortSignal.timeout(26000)
      });
      const raw = await response.text();
      const data = parseProviderPayload(raw, response, "Groq visual repair fallback");
      if (data.choices?.[0]?.finish_reason === "length") {
        const error = new Error("Groq truncó el JSON de reparación visual.");
        error.status = 502;
        throw error;
      }
      output = data.choices?.[0]?.message?.content || "";
      if (!output) throw new Error("Groq respondió sin contenido para la reparación visual.");
      provider = "Groq GPT-OSS 120B (respaldo de reparación visual)";
      groqResponseMeta = {
        finishReason: data.choices?.[0]?.finish_reason || null,
        promptTokens: data.usage?.prompt_tokens ?? null,
        completionTokens: data.usage?.completion_tokens ?? null,
        totalTokens: data.usage?.total_tokens ?? null,
        fallbackFrom: "Gemini 3.5 Flash-Lite"
      };
      groqFailure = null;
    } catch (error) {
      groqFailure = { status: Number(error?.status || 502), message: String(error?.message || error).slice(0, 260), retryAfterSeconds: Number(error?.retryAfterSeconds) || null };
      console.warn("[JAI][Scene Director] Groq tampoco pudo completar la reparación visual:", groqFailure.message);
    }
  }
  if (!output && visualRepairMode) {
    const quotaExhausted = [groqFailure, geminiFailure].some(item => Number(item?.status) === 429);
    const providerStatus = quotaExhausted ? 429 : 503;
    return res.status(providerStatus).json({
      error: quotaExhausted ? "Gemini y Groq no pueden continuar la reparación visual por sus cuotas gratuitas. No se aplicó ningún cambio; el plan anterior se conserva." : "Los proveedores gratuitos no pudieron completar la reparación visual. No se aplicó ningún cambio; el plan anterior se conserva.",
      diagnosticCode: quotaExhausted ? "VISUAL_REPAIR_QUOTA_EXHAUSTED" : "VISUAL_REPAIR_PROVIDER_UNAVAILABLE",
      retryAfterSeconds: Math.max(Number(geminiFailure?.retryAfterSeconds) || 0, Number(groqFailure?.retryAfterSeconds) || 0) || null,
      checkpointPreserved: true, repair_mode: true,
      providerFailures: [groqFailure, geminiFailure].filter(Boolean)
    });
  }
  if (!output && requireRealAI) {
    const quotaExhausted = [groqFailure, geminiFailure].some(item => Number(item?.status) === 429);
    return res.status(quotaExhausted ? 429 : 503).json({
      error: "Los proveedores gratuitos de IA no están disponibles. El modo de producción real no sustituirá la dirección por geometría local.",
      diagnosticCode: quotaExhausted ? "FREE_PROVIDER_QUOTA_EXHAUSTED" : "REAL_AI_PROVIDER_UNAVAILABLE",
      checkpointPreserved: true,
      providerFailures: [groqFailure, geminiFailure].filter(Boolean)
    });
  }
  if (!output) {
    fallbackReason = [groqFailure, geminiFailure].some(item => item?.status === 429)
      ? "free_provider_quota"
      : (!process.env.GROQ_API_KEY && !process.env.GEMINI_API_KEY ? "no_ai_provider_configured" : "free_provider_unavailable");
    const localShots = buildLocalFallbackShots(topic, script, story);
    applyMinimumVisibleActionMotion(localShots);
    const localValidationError = validateShots(localShots, story, { requireNarrativeCharacter: false });
    if (!localValidationError) {
      output = JSON.stringify({ shots: localShots });
      provider = "Director vectorial local (sin IA)";
      fallbackMode = true;
      console.warn("[JAI][Scene Director] Se activa el modo local gratuito:", fallbackReason);
    } else {
      console.error("[JAI][Scene Director] El plan local no superó la validación:", localValidationError);
      return res.status(502).json({
        error: "Los proveedores gratuitos no están disponibles y el plan local no superó la validación: " + localValidationError,
        diagnosticCode: "LOCAL_SCENE_DIRECTOR_INVALID",
        checkpointPreserved: true,
        providerFailures: [groqFailure, geminiFailure].filter(Boolean)
      });
    }
  }
  const fitVectorPathToPortrait = (path, options = {}) => {
    const bounds = getVectorPathBounds(path);
    if (!bounds || bounds.width <= 0 || bounds.height <= 0) return path;
    const targetAreaRatio = options.targetAreaRatio ?? 0.22;
    const minAreaRatio = options.minAreaRatio ?? 0.06, maxAreaRatio = options.maxAreaRatio ?? 0.78;
    const maxWidth = options.maxWidth ?? 640, maxHeight = options.maxHeight ?? 1080;
    const targetCenterX = options.centerX ?? 360, targetCenterY = options.centerY ?? 640;
    const minWidth = options.minWidth ?? 12, minHeight = options.minHeight ?? 12;
    const safelyInsidePortrait = bounds.minX >= -72 && bounds.maxX <= 792 && bounds.minY >= -128 && bounds.maxY <= 1408;
    if (!options.force && bounds.width >= minWidth && bounds.height >= minHeight && bounds.areaRatio >= minAreaRatio && bounds.areaRatio <= maxAreaRatio && safelyInsidePortrait) return path;
    let scale = Math.sqrt(targetAreaRatio / Math.max(bounds.areaRatio, 0.00001));
    scale = Math.min(scale, maxWidth / bounds.width, maxHeight / bounds.height);
    if (!Number.isFinite(scale) || scale <= 0) return path;
    const centerX = (bounds.minX + bounds.maxX) / 2, centerY = (bounds.minY + bounds.maxY) / 2;
    const tokens = String(path).match(/[a-zA-Z]|[-+]?(?:\d*\.)?\d+(?:e[-+]?\d+)?/gi) || [];
    const arity = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7 };
    const out = [];
    let index = 0, command = "", firstMove = true;
    const fmt = value => String(Number(value.toFixed(2)));
    const absoluteX = value => targetCenterX + (value - centerX) * scale;
    const absoluteY = value => targetCenterY + (value - centerY) * scale;
    while (index < tokens.length) {
      if (/^[a-z]$/i.test(tokens[index])) {
        command = tokens[index++];
        if (command.toUpperCase() === "Z") { out.push(command); command = ""; continue; }
      } else if (!command) return path;
      const outputCommand = command;
      const upper = command.toUpperCase(), relative = command !== upper, count = arity[upper];
      if (!count || index + count > tokens.length || tokens.slice(index, index + count).some(token => /^[a-z]$/i.test(token))) return path;
      const values = tokens.slice(index, index + count).map(Number);
      index += count;
      const scaled = values.slice();
      const pair = (xIndex, yIndex, initial = false) => {
        if (relative && !initial) { scaled[xIndex] = values[xIndex] * scale; scaled[yIndex] = values[yIndex] * scale; }
        else { scaled[xIndex] = absoluteX(values[xIndex]); scaled[yIndex] = absoluteY(values[yIndex]); }
      };
      if (upper === "M" || upper === "L" || upper === "T") {
        pair(0, 1, upper === "M" && firstMove);
        if (upper === "M") { firstMove = false; command = relative ? "l" : "L"; }
      } else if (upper === "H") scaled[0] = relative ? values[0] * scale : absoluteX(values[0]);
      else if (upper === "V") scaled[0] = relative ? values[0] * scale : absoluteY(values[0]);
      else if (upper === "C") { pair(0, 1); pair(2, 3); pair(4, 5); }
      else if (upper === "S" || upper === "Q") { pair(0, 1); pair(2, 3); }
      else if (upper === "A") {
        scaled[0] = values[0] * scale; scaled[1] = values[1] * scale;
        pair(5, 6);
      }
      out.push(outputCommand + " " + scaled.map(fmt).join(" "));
    }
    const fitted = out.join(" ");
    const fittedBounds = getVectorPathBounds(fitted);
    const fittedInsidePortrait = fittedBounds && fittedBounds.minX >= -72 && fittedBounds.maxX <= 792 && fittedBounds.minY >= -128 && fittedBounds.maxY <= 1408;
    return fittedBounds && fittedBounds.width >= minWidth && fittedBounds.height >= minHeight && fittedBounds.areaRatio >= minAreaRatio && fittedBounds.areaRatio <= maxAreaRatio && fittedInsidePortrait ? fitted : path;
  };
  const fitMinimumIngredientVisibility = shots => {
    let corrected = 0;
    for (const shot of Array.isArray(shots) ? shots : []) {
      for (const layer of Array.isArray(shot?.layers) ? shot.layers : []) {
        const role = String(layer?.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
        if (role !== "ingredient") continue;
        const bounds = getVectorPathBounds(layer.path_d);
        if (!bounds || bounds.areaRatio >= 0.005 || !/[Zz]$/.test(String(layer.path_d || ""))) continue;
        const fittedPath = fitVectorPathToPortrait(layer.path_d, {
          force: true, targetAreaRatio: 0.006, minAreaRatio: 0.005, maxAreaRatio: 0.78,
          maxWidth: 280, maxHeight: 280,
          centerX: (bounds.minX + bounds.maxX) / 2, centerY: (bounds.minY + bounds.maxY) / 2,
          minWidth: 24, minHeight: 24
        });
        if (!fittedPath || fittedPath === layer.path_d) continue;
        const fittedBounds = getVectorPathBounds(fittedPath);
        if (!fittedBounds || fittedBounds.areaRatio < 0.005) continue;
        layer.path_d = fittedPath;
        layer.pivot_x = (fittedBounds.minX + fittedBounds.maxX) / 2;
        layer.pivot_y = (fittedBounds.minY + fittedBounds.maxY) / 2;
        layer.geometry_autocorrected = true;
        layer.geometry_correction_reason = "minimum_visible_ingredient_area_shape_preserved";
        corrected++;
      }
    }
    if (corrected) console.info("[JAI][Scene Director] Se amplió la geometría de ingredientes pequeños mediante escala uniforme, conservando sus curvas y silueta:", JSON.stringify({ corrected }));
    return corrected;
  };
  const parseDiagnostics = [];
  const parseDirectorOutput = (value, story) => {
    const raw = String(value || "").trim();
    const cleanedRaw = raw.replace(/^\\x60\\x60\\x60(?:json)?\\s*/i, "").replace(/\\s*\\x60\\x60\\x60\\s*$/, "").trim();
    const repairedAnimationArrays = cleanedRaw.replace(/("from_transform"\s*:\s*\[[^\]]+\])\s*,\s*(\[[^\]]+\])/g, '$1,"to_transform":$2');
    const candidates = [cleanedRaw, repairedAnimationArrays].filter((item, index, list) => list.indexOf(item) === index);
    // Some observed Gemini responses append one or two unmatched JSON closing delimiters.
    // Accept only a successfully parsed document followed exclusively by those delimiters.
    for (const source of [cleanedRaw, repairedAnimationArrays]) {
      for (let trim = 1; trim <= 3; trim++) {
        const suffix = source.slice(-trim);
        if (/^[}\\]]+$/.test(suffix)) candidates.push(source.slice(0, -trim).trim());
      }
    }
    // Gemini may emit the complete shot list as a top-level array, occasionally followed
    // by one unmatched envelope brace. Extract exactly one balanced root document; never
    // concatenate or silently discard arbitrary trailing text.
    const rootStart = raw.search(/[\[{]/);
    if (rootStart >= 0) {
      const stack = [];
      let inString = false, escaped = false, rootEnd = -1;
      for (let index = rootStart; index < raw.length; index++) {
        const char = raw[index];
        if (inString) {
          if (escaped) escaped = false;
          else if (char === "\\") escaped = true;
          else if (char === '"') inString = false;
          continue;
        }
        if (char === '"') { inString = true; continue; }
        if (char === "{" || char === "[") stack.push(char);
        else if (char === "}" || char === "]") {
          const expected = char === "}" ? "{" : "[";
          if (stack.pop() !== expected) { stack.length = 0; break; }
          if (!stack.length) { rootEnd = index + 1; break; }
        }
      }
      if (rootEnd > rootStart) {
        const prefix = raw.slice(0, rootStart).trim();
        const suffix = raw.slice(rootEnd).trim();
        const rootCandidate = raw.slice(rootStart, rootEnd);
        const recognizedPrefix = !prefix || prefix === "JSON response:" || prefix === "JSON response:\\n" || prefix === "JSON response:\n";
        const recognizedSuffix = !suffix || (rootCandidate.startsWith("[") && ["}", "}]"].includes(suffix)) ||
          suffix === "End of response." || suffix === "\\nEnd of response." || suffix === "\nEnd of response." ||
          suffix === "}][" || suffix === "][" ||
          suffix === "}][スタジオJ.A.I.]" || suffix === "][スタジオJ.A.I.]" || /^\}?\]\[スタジオ\s*J\.A\.I\.\]$/.test(suffix);
        if (recognizedPrefix && recognizedSuffix) {
          candidates.push(rootCandidate);
          const repairedRoot = rootCandidate.replace(/("from_transform"\s*:\s*\[[^\]]+\])\s*,\s*(\[[^\]]+\])/g, '$1,"to_transform":$2');
          if (repairedRoot !== rootCandidate) candidates.push(repairedRoot);
        } else parseDiagnostics.push({ kind: "json-root-trailing-content", prefix_preview: prefix.slice(0, 80), suffix_length: suffix.length, suffix_preview: suffix.slice(0, 100) });
      }
    }
    for (const candidate of [...candidates, ...candidates.map(item => item.replace(/(^|[,{]\\s*)_comment"/gm, '$1"_comment"')).filter((item, index) => item !== candidates[index])]) {
      try {
        const parsedValue = JSON.parse(candidate);
        const parsed = Array.isArray(parsedValue) ? { shots: parsedValue } : parsedValue;
        if (!Array.isArray(parsed?.shots) && Array.isArray(parsed?.scenes)) {
          const shots = [];
          parsed.scenes.forEach((scene, sceneIndex) => {
            if (Array.isArray(scene?.shots)) {
              for (const shot of scene.shots) if (shot && typeof shot === "object") shots.push({ ...shot, scene_index: Number.isInteger(Number(shot.scene_index)) ? Number(shot.scene_index) : sceneIndex });
            } else if (scene?.shot && typeof scene.shot === "object") {
              shots.push({ ...scene.shot, scene_index: Number.isInteger(Number(scene.shot.scene_index)) ? Number(scene.shot.scene_index) : sceneIndex });
            } else if (scene && typeof scene === "object" && Array.isArray(scene.layers)) {
              shots.push({ ...scene, scene_index: Number.isInteger(Number(scene.scene_index)) ? Number(scene.scene_index) : sceneIndex });
            } else if (scene && typeof scene === "object") {
              for (const shotKey of ["shot_1", "shot_2"]) if (scene[shotKey] && typeof scene[shotKey] === "object") shots.push({ ...scene[shotKey], scene_index: sceneIndex });
            }
          });
          parsed.shots = shots;
        }
        const rootHasSceneMap = parsed && typeof parsed === "object" && (
          Object.prototype.hasOwnProperty.call(parsed, "scene_0") ||
          Object.prototype.hasOwnProperty.call(parsed, "scene_1") ||
          Object.prototype.hasOwnProperty.call(parsed, "scene0") ||
          Object.prototype.hasOwnProperty.call(parsed, "scene1")
        );
        const sceneMapCandidate = parsed?.scenes && typeof parsed.scenes === "object"
          ? parsed.scenes
          : rootHasSceneMap ? parsed : null;
        if (!Array.isArray(parsed?.shots) && sceneMapCandidate) {
          const shots = [];
          const sceneMap = sceneMapCandidate;
          // Providers may serialize scene maps as scene_0..scene_n or scene_1..scene_n.
          // Detect the index convention once; mixing both conventions can silently skip or duplicate scenes.
          const oneBasedSceneKeys = Object.prototype.hasOwnProperty.call(sceneMap, "scene_1")
            && !Object.prototype.hasOwnProperty.call(sceneMap, "scene_0");
          for (let sceneIndex = 0; sceneIndex < story.length; sceneIndex++) {
            const externalIndex = oneBasedSceneKeys ? sceneIndex + 1 : sceneIndex;
            const scene = sceneMap["scene_" + externalIndex] ?? sceneMap["scene" + externalIndex] ?? sceneMap[String(externalIndex)];
            if (!scene || typeof scene !== "object") continue;
            if (Array.isArray(scene.shots)) {
              for (const shot of scene.shots) if (shot && typeof shot === "object") shots.push({ ...shot, scene_index: Number.isInteger(Number(shot.scene_index)) ? Number(shot.scene_index) : sceneIndex });
            } else if (scene.shot && typeof scene.shot === "object") {
              shots.push({ ...scene.shot, scene_index: Number.isInteger(Number(scene.shot.scene_index)) ? Number(scene.shot.scene_index) : sceneIndex });
            } else if (Array.isArray(scene.layers)) {
              shots.push({ ...scene, scene_index: Number.isInteger(Number(scene.scene_index)) ? Number(scene.scene_index) : sceneIndex });
            } else {
              for (const shotKey of ["shot_1", "shot_2", "shot1", "shot2"]) {
                if (scene[shotKey] && typeof scene[shotKey] === "object") shots.push({ ...scene[shotKey], scene_index: sceneIndex });
              }
            }
          }
          parsed.shots = shots;
        }
        const rawCharacterRig = parsed?.character_rig || parsed?.characterRig || parsed?.reusable_character || null;
        const sharedRigLayers = (Array.isArray(rawCharacterRig) ? rawCharacterRig : ["subject", "head", "arm"].map(id => ({
          id, ...(rawCharacterRig?.[id] && typeof rawCharacterRig[id] === "object" ? rawCharacterRig[id] : {})
        }))).map(layer => ({
          id: canonicalDirectorLayerId(layer.id ?? layer.i), description: layer.description ?? layer.d, role: layer.role ?? layer.r,
          path_d: layer.path_d ?? layer.p, fill: layer.fill ?? layer.f, stroke: layer.stroke ?? layer.s,
          stroke_width: layer.stroke_width ?? layer.w, pivot_x: layer.pivot_x ?? layer.x, pivot_y: layer.pivot_y ?? layer.y,
          character_id: layer.character_id ?? layer.c ?? null, part_id: layer.part_id ?? layer.b ?? null, parent_part_id: layer.parent_part_id ?? layer.q ?? null
        })).filter(layer => ["subject", "head", "arm"].includes(layer.id) && typeof layer.path_d === "string" && layer.path_d.length >= 10);
        const normalizeTransform = value => {
          if (!value || (typeof value !== "object")) return { x: 0, y: 0, rotation: 0, scale: 1, opacity: 1 };
          const read = (key, index, fallback) => {
            const raw = Array.isArray(value) ? value[index] : value[key];
            const numeric = Number(raw);
            return Number.isFinite(numeric) ? numeric : fallback;
          };
          const clamp = (number, min, max) => Math.min(max, Math.max(min, number));
          return {
            x: clamp(read("x", 0, 0), -96, 96),
            y: clamp(read("y", 1, 0), -96, 96),
            rotation: clamp(read("rotation", 2, 0), -360, 360),
            scale: clamp(read("scale", 3, 1), 0.2, 3),
            opacity: clamp(read("opacity", 4, 1), 0, 1)
          };
        };
        if (Array.isArray(parsed?.shots)) {
          if (parsed.shots.length === story.length && parsed.shots.some(shot => shot?.scene_index == null)) {
            parsed.shots = parsed.shots.map((shot, index) => ({ ...shot, scene_index: index }));
          }
          parsed.shots = parsed.shots.map((shot, shotIndex) => {
            let normalized = { ...shot };
            const aliases = {
              shot_id: "id", start_seconds: "a", end_seconds: "b", narration_segment: "n",
              subtitle: "sub", subject: "u", visual_state: "v", visual_action: "x",
              visual_prompt_en: "p", continuity_anchor: "c", background_color: "bg"
            };
            for (const [field, compact] of Object.entries(aliases)) {
              if (normalized[field] == null && normalized[compact] != null) normalized[field] = normalized[compact];
            }
            if ((!Array.isArray(normalized.layers) || normalized.layers.length === 0) && Array.isArray(normalized.l) && normalized.l.length) {
              normalized.layers = normalized.l.map(layer => ({
                id: canonicalDirectorLayerId(layer.id ?? layer.i), description: layer.description ?? layer.d, role: layer.role ?? layer.r,
                path_d: layer.path_d ?? layer.p, fill: layer.fill ?? layer.f, stroke: layer.stroke ?? layer.s,
                stroke_width: layer.stroke_width ?? layer.w, pivot_x: layer.pivot_x ?? layer.x, pivot_y: layer.pivot_y ?? layer.y,
                character_id: layer.character_id ?? layer.c ?? null, part_id: layer.part_id ?? layer.b ?? null, parent_part_id: layer.parent_part_id ?? layer.q ?? null
              }));
            }
            if ((!Array.isArray(normalized.layers) || normalized.layers.length === 0) && normalized.l && typeof normalized.l === "object" && !Array.isArray(normalized.l)) {
              normalized.layers = Object.entries(normalized.l).map(([id, layer]) => ({
                id: canonicalDirectorLayerId(id), description: layer.description ?? layer.d, role: layer.role ?? layer.r,
                path_d: layer.path_d ?? layer.p, fill: layer.fill ?? layer.f, stroke: layer.stroke ?? layer.s,
                stroke_width: layer.stroke_width ?? layer.w, pivot_x: layer.pivot_x ?? layer.x, pivot_y: layer.pivot_y ?? layer.y,
                character_id: layer.character_id ?? layer.c ?? null, part_id: layer.part_id ?? layer.b ?? null, parent_part_id: layer.parent_part_id ?? layer.q ?? null
              }));
            }
            if (!Array.isArray(normalized?.layers) && normalized?.layers && typeof normalized.layers === "object") {
              normalized.layers = Object.entries(normalized.layers).map(([id, layer]) => ({
                id, description: layer.description ?? layer.d, role: layer.role ?? layer.r,
                path_d: layer.path_d ?? layer.p, fill: layer.fill ?? layer.f, stroke: layer.stroke ?? layer.s,
                stroke_width: layer.stroke_width ?? layer.w, pivot_x: layer.pivot_x ?? layer.x, pivot_y: layer.pivot_y ?? layer.y,
                character_id: layer.character_id ?? layer.c ?? null, part_id: layer.part_id ?? layer.b ?? null, parent_part_id: layer.parent_part_id ?? layer.q ?? null
              }));
            }
            if (Array.isArray(normalized.layers)) normalized.layers = normalized.layers.map(layer => {
              if (typeof layer === "string") return { id: canonicalDirectorLayerId(layer) };
              return layer && typeof layer === "object" ? { ...layer, id: canonicalDirectorLayerId(layer.id ?? layer.i ?? layer.name) } : layer;
            });
            // Character rigs are opt-in: object-led scenes do not inherit a synthetic chef or anatomy.
            const cleanRigReference = value => {
              const normalized = clean(value, 80);
              return !normalized || ["null", "undefined", "none"].includes(normalized.toLowerCase()) ? null : normalized;
            };
            normalized.layers = (Array.isArray(normalized.layers) ? normalized.layers : []).map(layer => ({
              ...layer,
              character_id: cleanRigReference(layer.character_id),
              part_id: cleanRigReference(layer.part_id),
              parent_part_id: cleanRigReference(layer.parent_part_id)
            }));
            // Recover omitted rig metadata only when the provider clearly supplied a complete,
            // separately identifiable human anatomy. Never synthesize a partial character.
            const anatomyPart = layer => {
              const text = [layer?.id, layer?.part_id, layer?.role, layer?.description].join(" ").toLowerCase().replace(/[_-]+/g, " ");
              if (/\b(head|cabeza)\b/.test(text)) return "head";
              if (/\b(torso|body|cuerpo|chest)\b/.test(text)) return "torso";
              if (/\b(hand|mano)\b/.test(text)) return "hand";
              if (/\b(arm|brazo)\b/.test(text)) return "arm";
              return "";
            };
            const humanContext = /\b(chef|person|human|protagonist|host|cook|persona|humano)\b/i.test(clean(normalized.subject, 180)) ||
              normalized.layers.some(layer => /\b(chef|person|human|protagonist|host|cook|persona|humano)\b/i.test(clean(layer.description, 180)));
            if (humanContext) {
              const anatomy = normalized.layers.map(layer => ({ layer, part: clean(layer.part_id, 80) || anatomyPart(layer) })).filter(item => item.part);
              const parts = new Set(anatomy.map(item => item.part.toLowerCase().replace(/[ -]+/g, "_")));
              if (parts.has("head") && parts.has("torso") && [...parts].some(part => /arm|hand/.test(part))) {
                const inferredCharacterId = anatomy.map(item => clean(item.layer.character_id, 80)).find(Boolean) || "main_character";
                const hasArm = parts.has("arm");
                for (const item of anatomy) {
                  item.layer.character_id = clean(item.layer.character_id, 80) || inferredCharacterId;
                  item.layer.part_id = clean(item.layer.part_id, 80) || item.part;
                  if (["detail", "evidence"].includes(String(item.layer.role || "").trim().toLowerCase()) &&
                      ["head", "torso", "arm", "hand"].includes(item.part)) {
                    // A provider may identify a real hand/arm by ID and description but leave
                    // character metadata blank and label it "detail". Once the complete rig is
                    // independently established in this human scene, keep that body part in it.
                    item.layer.role = "subject";
                  }
                  if (item.part === "torso" && ["torso", "character"].includes(String(item.layer.role || "").trim().toLowerCase())) {
                    item.layer.role = "subject";
                  }
                  if (!clean(item.layer.parent_part_id, 80) && item.part !== "torso") {
                    item.layer.parent_part_id = item.part === "hand" && hasArm ? "arm" : "torso";
                  }
                }
              }
            }
            // Optional rigs are kept only when every referenced parent exists in the same shot.
            // An isolated hand/arm can remain a standalone semantic layer; it must not poison the whole plan.
            const rigPartsByCharacter = new Map();
            for (const layer of normalized.layers) {
              const characterId = clean(layer.character_id, 80), partId = clean(layer.part_id, 80);
              if (!characterId || !partId) continue;
              if (!rigPartsByCharacter.has(characterId)) rigPartsByCharacter.set(characterId, new Set());
              rigPartsByCharacter.get(characterId).add(partId);
            }
            const invalidRigCharacters = new Set();
            const invalidStandaloneRigLayers = new Set();
            for (const layer of normalized.layers) {
              const characterId = clean(layer.character_id, 80), partId = clean(layer.part_id, 80);
              const parentPartId = clean(layer.parent_part_id, 80);
              const hasRigMetadata = !!(characterId || partId || parentPartId);
              if (!hasRigMetadata) continue;
              const invalid = !characterId || !partId || (parentPartId && (parentPartId === partId || !rigPartsByCharacter.get(characterId)?.has(parentPartId)));
              if (invalid) {
                if (characterId) invalidRigCharacters.add(characterId);
                else invalidStandaloneRigLayers.add(layer);
              }
            }
            if (invalidRigCharacters.size || invalidStandaloneRigLayers.size) {
              for (const layer of normalized.layers) {
                if (invalidRigCharacters.has(clean(layer.character_id, 80)) || invalidStandaloneRigLayers.has(layer)) {
                  layer.character_id = null;
                  layer.part_id = null;
                  layer.parent_part_id = null;
                }
              }
            }
            if (!Array.isArray(normalized.animation_steps) && normalized.m && typeof normalized.m === "object" && !Array.isArray(normalized.m)) {
              normalized.animation_steps = ["step_1", "step_2"].map(key => normalized.m[key]).filter(Boolean).map(step => ({
                ...step, target_id: step.target_id ?? step.i, action: step.action ?? step.a,
                from_state: step.from_state ?? step.f, to_state: step.to_state ?? step.t,
                start_progress: step.start_progress ?? step.s, end_progress: step.end_progress ?? step.e,
                from_transform: normalizeTransform(step.from_transform ?? step.from ?? (Array.isArray(step.s) ? step.s : undefined)), to_transform: normalizeTransform(step.to_transform ?? step.to ?? (Array.isArray(step.e) ? step.e : undefined))
              }));
            }
            if (!Array.isArray(normalized.animation_steps) && Array.isArray(normalized.m)) {
              normalized.animation_steps = normalized.m.map(step => ({
                target_id: step.target_id ?? step.i, action: step.action ?? step.a,
                from_state: step.from_state ?? step.f, to_state: step.to_state ?? step.t,
                start_progress: step.start_progress ?? step.s, end_progress: step.end_progress ?? step.e,
                from_transform: normalizeTransform(step.from ?? step.from_transform ?? (Array.isArray(step.s) ? step.s : undefined)),
                to_transform: normalizeTransform(step.to ?? step.to_transform ?? (Array.isArray(step.e) ? step.e : undefined))
              }));
            }
            if (!Array.isArray(normalized.animation_steps) && normalized.animation_steps && typeof normalized.animation_steps === "object") {
              normalized.animation_steps = ["step_1", "step_2"].map(key => normalized.animation_steps[key]).filter(Boolean);
            }
            if (Array.isArray(normalized.animation_steps)) normalized.animation_steps = normalized.animation_steps.map((step, stepIndex) => {
              const from = normalizeTransform(step.from_transform ?? step.from);
              const to = normalizeTransform(step.to_transform ?? step.to);
              const start = Number(step.start_progress), end = Number(step.end_progress);
              const validProgress = Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end <= 1 && end > start;
              const fallbackProgress = stepIndex === 0 ? { start_progress: 0, end_progress: 0.45 } : { start_progress: 0.55, end_progress: 1 };
              // Keep the articulated arm and manipulated prop visible; zero-opacity transforms silently erased real actions.
              from.opacity = Math.max(0.85, Number(from.opacity) || 0);
              to.opacity = Math.max(0.85, Number(to.opacity) || 0);
              return {
                ...step,
                target_id: clean(canonicalDirectorLayerId(step?.target_id || step?.i || step?.target || step?.layer_id || normalized.layers?.find(layer => layer.id === (stepIndex === 0 ? "arm" : "prop"))?.id || normalized.layers?.[stepIndex]?.id || normalized.layers?.[0]?.id), 60),
                action: clean(step?.action || step?.a, 180) || (clean(normalized.visual_action, 180)
                  ? "Acción física de " + clean(normalized.layers?.find(layer => String(layer.id) === String(step?.target_id || step?.i || step?.target || step?.layer_id))?.description || "la capa objetivo", 90) + ": " + clean(normalized.visual_action, 180)
                  : ""),
                ...(validProgress ? {} : fallbackProgress),
                from_transform: from,
                to_transform: to
              };
            });
            for (const layer of normalized.layers || []) { if (layer.id === "evidence") layer.id = "detail"; if (layer.role === "evidence") layer.role = "detail"; }
            for (const step of normalized.animation_steps || []) if (step.target_id === "evidence") step.target_id = "detail";
            if (!normalized.shot_id) normalized.shot_id = "scene-" + String(normalized.scene_index ?? 0) + "-shot-" + (shotIndex + 1);
            for (const layer of normalized.layers || []) {
              // Normalize provider SVG markup before portrait fitting; raw XML has no measurable vector bounds.
              normalizeDirectorLayer(layer);
              const vectorPath = typeof layer.path_d === "string" ? layer.path_d.trim() : "";
              if (!normalizeScientificFineLineLayer(layer) && vectorPath.length >= 10 && vectorPath.length <= 1600 && /^[MmLlHhVvCcSsQqTtAaZz0-9.,+\-\s]+$/.test(vectorPath) && !/[Zz]/.test(vectorPath)) {
                layer.path_d = vectorPath + " Z";
              }
            }
            const layerProfiles = {
              subject: { role: "subject", options: { targetAreaRatio: 0.3, minAreaRatio: 0.06, maxAreaRatio: 0.78, maxWidth: 660, maxHeight: 1080, centerX: 360, centerY: 690 } },
              context: { role: "environment", options: { targetAreaRatio: 0.04, minAreaRatio: 0.001, maxAreaRatio: 0.78, maxWidth: 600, maxHeight: 400, centerX: 360, centerY: 1000 } },
              detail: { role: "detail", options: { targetAreaRatio: 0.012, minAreaRatio: 0.001, maxAreaRatio: 0.08, maxWidth: 180, maxHeight: 180, centerX: 520, centerY: 430 } },
              prop: { role: "prop", options: { targetAreaRatio: 0.04, minAreaRatio: 0.001, maxAreaRatio: 0.22, maxWidth: 320, maxHeight: 360, centerX: 520, centerY: 720 } }
            };
            for (const layer of normalized.layers || []) {
              const role = String(layer.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
              const isMainSubject = ["subject", "main_subject", "primary_subject"].includes(role);
              const isCharacterPart = role === "character" && layer.character_id && layer.part_id && ["head", "arm"].includes(String(layer.id));
              const currentBounds = getVectorPathBounds(layer.path_d);
              const currentCenterX = currentBounds ? Math.min(640, Math.max(80, (currentBounds.minX + currentBounds.maxX) / 2)) : 360;
              const currentCenterY = currentBounds ? Math.min(1200, Math.max(80, (currentBounds.minY + currentBounds.maxY) / 2)) : 640;
              const tinyEffect = role === "effect" && currentBounds &&
                (currentBounds.width < 12 || currentBounds.height < 12 || currentBounds.areaRatio < 0.00015);
              const semanticRoleProfile = tinyEffect
                ? { role: null, options: { targetAreaRatio: 0.002, minAreaRatio: 0.00015, maxAreaRatio: 0.08,
                    maxWidth: 120, maxHeight: 180, centerX: currentCenterX, centerY: currentCenterY, minWidth: 12, minHeight: 12 } }
                : ["detail", "evidence"].includes(role)
                  ? layerProfiles.detail
                  : ["prop", "object", "tool", "utensil", "ingredient", "appliance", "appliance_component"].includes(role)
                    ? { ...layerProfiles.prop, role: null }
                    : null;
              const profile = isMainSubject ? layerProfiles.subject : isCharacterPart ? {
                role: "character", options: String(layer.id) === "head"
                  ? { targetAreaRatio: 0.045, minAreaRatio: 0.001, maxAreaRatio: 0.18, maxWidth: 260, maxHeight: 280, centerX: 360, centerY: 340 }
                  : { targetAreaRatio: 0.045, minAreaRatio: 0.001, maxAreaRatio: 0.2, maxWidth: 340, maxHeight: 420, centerX: 430, centerY: 610 }
              } : semanticRoleProfile || (layerProfiles[layer.id] && (
                (layer.id === "context" && ["environment", "context", "background"].includes(role)) ||
                (layer.id === "detail" && ["detail", "evidence", "effect"].includes(role)) ||
                (layer.id === "prop" && ["prop", "object", "tool", "utensil", "ingredient", "appliance", "appliance_component"].includes(role))
              ) ? layerProfiles[layer.id] : null);
              const outsidePortrait = currentBounds && (currentBounds.minX < -72 || currentBounds.maxX > 792 || currentBounds.minY < -128 || currentBounds.maxY > 1408);
              if (!profile && !outsidePortrait) continue;
              if (profile?.role && !isMainSubject && !isCharacterPart && layer.role !== profile.role) layer.role = profile.role;
              const fitOptions = profile?.options
                ? semanticRoleProfile ? { ...profile.options, centerX: currentCenterX, centerY: currentCenterY } : profile.options
                : {
                    targetAreaRatio: Math.min(0.55, Math.max(0.005, currentBounds?.areaRatio || 0.08)),
                    minAreaRatio: 0.0005, maxAreaRatio: 0.78, maxWidth: 640, maxHeight: 1080,
                    centerX: 360, centerY: 640, minWidth: 12, minHeight: 12
                  };
              layer.path_d = fitVectorPathToPortrait(layer.path_d, fitOptions);
              const fittedBounds = getVectorPathBounds(layer.path_d);
              if (fittedBounds) { layer.pivot_x = (fittedBounds.minX + fittedBounds.maxX) / 2; layer.pivot_y = (fittedBounds.minY + fittedBounds.maxY) / 2; }
            }
            const promptText = clean(normalized?.visual_prompt_en, 1800);
            if (promptText.split(/\\s+/).filter(Boolean).length < 15) {
              const subjectText = clean(normalized?.subject, 140) || "the main subject";
              const actionText = clean(normalized?.visual_action, 180) || "the described process";
              normalized.visual_prompt_en = (promptText + " Show " + subjectText + " clearly in portrait framing, depicting " + actionText + ", with distinct functional parts, readable contours, coherent scale, balanced lighting, and a visible teaching result.").trim();
            }
            return normalized;
          });
        }
        if (!Array.isArray(parsed?.shots)) {
          const sceneValue = parsed?.scenes;
          const firstScene = Array.isArray(sceneValue) ? sceneValue[0]
            : sceneValue && typeof sceneValue === "object" ? sceneValue[Object.keys(sceneValue)[0]] : null;
          parseDiagnostics.push({
            kind: "unrecognized-director-json-shape",
            top_level_type: Array.isArray(parsed) ? "array" : typeof parsed,
            top_level_keys: parsed && typeof parsed === "object" && !Array.isArray(parsed) ? Object.keys(parsed).slice(0, 24) : [],
            scenes_type: Array.isArray(sceneValue) ? "array" : sceneValue === null || sceneValue === undefined ? "missing" : typeof sceneValue,
            scene_keys: sceneValue && typeof sceneValue === "object" && !Array.isArray(sceneValue) ? Object.keys(sceneValue).slice(0, 12) : [],
            first_scene_type: Array.isArray(firstScene) ? "array" : firstScene === null || firstScene === undefined ? "missing" : typeof firstScene,
            first_scene_keys: firstScene && typeof firstScene === "object" && !Array.isArray(firstScene) ? Object.keys(firstScene).slice(0, 20) : []
          });
        }
        return parsed;
      } catch (error) {
        const message = String(error?.message || error);
        const positionMatch = message.match(/position (\d+)/i);
        const errorPosition = positionMatch ? Number(positionMatch[1]) : null;
        const diagnostic = {
          message: message.slice(0, 240),
          length: candidate.length,
          error_position: errorPosition,
          error_context: Number.isInteger(errorPosition) ? candidate.slice(Math.max(0, errorPosition - 180), Math.min(candidate.length, errorPosition + 220)) : undefined,
          preview: candidate.slice(0, 220),
          tail: candidate.slice(-160)
        };
        parseDiagnostics.push(diagnostic);
        console.warn("[JAI][Scene Director] JSON parse/normalization failed:", JSON.stringify(diagnostic));
      }
    }
    return null;
  };
  const requestGroqSceneDirector = async (scenePrompt, timeoutMs = 26000, maxTokens = 8192) => {
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: "Bearer " + process.env.GROQ_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "openai/gpt-oss-120b",
        messages: [
          { role: "system", content: "Eres el director de escenas vectoriales 2D de J.A.I. Produce el plan completo solicitado, con geometría funcional y movimiento explícito. Devuelve únicamente JSON válido con la propiedad shots. No uses geometría local genérica, no omitas escenas y no inventes capas de reserva." },
          { role: "user", content: scenePrompt }
        ],
        response_format: { type: "json_object" },
        temperature: 0.1,
        reasoning_effort: "low",
        max_completion_tokens: maxTokens
      }),
      signal: AbortSignal.timeout(timeoutMs)
    });
    const raw = await response.text();
    const data = parseProviderPayload(raw, response, "Groq full scene director fallback");
    if (data.choices?.[0]?.finish_reason === "length") {
      const error = new Error("Groq truncó el plan completo de escenas por el límite de tokens.");
      error.status = 502;
      throw error;
    }
    const output = data.choices?.[0]?.message?.content || "";
    const parsed = output ? parseDirectorOutput(output, story) : null;
    if (!Array.isArray(parsed?.shots)) {
      const error = new Error("Groq no devolvió un plan completo de escenas en JSON válido.");
      error.status = 502;
      throw error;
    }
    return {
      data, output, parsed, provider: "Groq GPT-OSS 120B (respaldo del director de escenas)"
    };
  };
  const requestGroqVisualRepair = async (repairPrompt, timeoutMs = 22000, maxTokens = 6000) => {
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: "Bearer " + process.env.GROQ_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "openai/gpt-oss-120b",
        messages: [
          { role: "system", content: "Eres un director de arte vectorial 2D. Repara exclusivamente las tomas solicitadas, conserva shot_id, scene_index, tiempos, narración, subtítulos, IDs y seis capas por toma. Devuelve solo JSON válido con la propiedad shots; cambia de verdad los path_d de las capas señaladas." },
          { role: "user", content: repairPrompt }
        ],
        response_format: { type: "json_object" },
        temperature: 0.1,
        reasoning_effort: "low",
        max_completion_tokens: maxTokens
      }),
      signal: AbortSignal.timeout(timeoutMs)
    });
    const raw = await response.text();
    const data = parseProviderPayload(raw, response, "Groq visual geometry repair");
    if (data.choices?.[0]?.finish_reason === "length") {
      const error = new Error("Groq truncó el JSON de reparación visual.");
      error.status = 502;
      throw error;
    }
    const output = data.choices?.[0]?.message?.content || "";
    const parsed = output ? parseDirectorOutput(output, story) : null;
    if (!Array.isArray(parsed?.shots)) {
      const error = new Error("Groq no devolvió JSON completo con tomas para la reparación visual.");
      error.status = 502;
      throw error;
    }
    return { data, output, parsed, provider: "Groq GPT-OSS 120B" };
  };
  let parsed = parseDirectorOutput(output, story);
  if (!parsed && !visualRepairMode && !isolatedGeminiPreviewTest && provider.startsWith("Gemini") && process.env.GROQ_API_KEY) {
    geminiFailure = geminiFailure || {
      status: 502,
      message: "Gemini devolvió JSON incompleto o inválido para el plan de escenas.",
      retryAfterSeconds: Number(geminiFailure?.retryAfterSeconds) || null
    };
    try {
      console.warn("[JAI][Scene Director] Gemini no entregó JSON válido; se solicita un plan completo a Groq gratuito.");
      const groqPlan = await requestGroqSceneDirector(prompt, 26000, 8192);
      output = groqPlan.output;
      parsed = groqPlan.parsed;
      provider = groqPlan.provider;
      groqResponseMeta = {
        finishReason: groqPlan.data.choices?.[0]?.finish_reason || null,
        promptTokens: groqPlan.data.usage?.prompt_tokens ?? null,
        completionTokens: groqPlan.data.usage?.completion_tokens ?? null,
        totalTokens: groqPlan.data.usage?.total_tokens ?? null,
        fallbackFrom: "Gemini 3.5 Flash-Lite"
      };
      groqFailure = null;
      fallbackMode = false;
      fallbackReason = null;
    } catch (error) {
      groqFailure = {
        status: Number(error?.status || 502),
        message: String(error?.message || error).slice(0, 260),
        retryAfterSeconds: Number(error?.retryAfterSeconds) || null
      };
      if (requireRealAI) {
        const quotaExhausted = Number(error?.status) === 429 || Number(geminiFailure?.status) === 429;
        return res.status(quotaExhausted ? 429 : 503).json({
          error: "Gemini no produjo JSON válido y Groq no pudo completar el plan. No se utilizará geometría local.",
          diagnosticCode: quotaExhausted ? "FREE_PROVIDER_QUOTA_EXHAUSTED" : "REAL_AI_PROVIDER_UNAVAILABLE",
          checkpointPreserved: true,
          providerFailures: [geminiFailure, groqFailure].filter(Boolean)
        });
      }
    }
  }
  if (!parsed && requireRealAI) {
    return res.status(503).json({
      error: "El director de IA no produjo un plan JSON válido. La producción real se detuvo sin sustituirlo por geometría local.",
      diagnosticCode: "REAL_AI_INVALID_PROVIDER_JSON",
      checkpointPreserved: true,
      providerFailures: [groqFailure, geminiFailure].filter(Boolean)
    });
  }
  if (!parsed && visualRepairMode && provider.startsWith("Groq")) {
    return res.status(502).json({
      error: "Groq no devolvió un JSON completo para la reparación visual. El plan anterior se conserva.",
      diagnosticCode: "VISUAL_REPAIR_GROQ_JSON_INVALID",
      checkpointPreserved: true, repair_mode: true,
      providerFailures: [groqFailure, geminiFailure].filter(Boolean)
    });
  }
  // Gemini can finish with STOP while returning an incomplete JSON document. Retry once with a
  // compact, complete-output instruction when enough of the function time budget remains.
  const initialCoverageError = parsed ? validateShots(parsed.shots, story) : null;
  const missingSceneCoverage = /El director debe entregar al menos una toma visual por cada escena conceptual/.test(String(initialCoverageError || ""));
  if ((!parsed || missingSceneCoverage) && provider.startsWith("Gemini") && !visualRepairMode && geminiRequestStartedAt) {
    const elapsed = Date.now() - geminiRequestStartedAt;
    const retryBudgetMs = Math.min(16000, Math.max(0, 54000 - elapsed - 1200));
    if (retryBudgetMs >= 7000) {
      try {
        const initialMeta = geminiResponseMeta;
        const storyboardCoverage = story.map((scene, sceneIndex) => ({ scene_index: sceneIndex, time: clean(scene?.time, 40), objective: clean(scene?.objective || scene?.teaching_point || scene?.visual_subject || scene?.visual || scene?.visual_action, 220) }));
        const retryReason = missingSceneCoverage ? "La respuesta anterior era JSON válido, pero omitió escenas conceptuales." : "La respuesta anterior terminó con JSON incompleto o inválido.";
        const retryPrompt = prompt + "\n\nREINTENTO OBLIGATORIO: " + retryReason + " Regenera desde cero un único objeto JSON completo con propiedad shots y EXACTAMENTE " + story.length + " tomas, al menos una y exactamente una por cada scene_index del 0 al " + (story.length - 1) + ". No concentres todo el storyboard en scene_index 0. Cobertura obligatoria por índice y tiempo: " + JSON.stringify(storyboardCoverage) + ". Cada toma debe contener exactamente seis capas independientes y dos pasos de animación. Usa JSON compacto; descriptions de 3–6 palabras; narration_segment de 8–12 palabras; visual_prompt_en de 25–35 palabras; cada path_d cerrado de 80–150 caracteres con detalles funcionales. Conserva la narración y acción específica de cada escena. No omitas escenas, capas ni campos obligatorios. No añadas explicaciones, prefijos, sufijos ni firmas. Verifica que todos los índices de escena estén presentes una sola vez y que todos los delimitadores JSON estén cerrados.";
        const retryRequest = timeoutMs => fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent", {
          method: "POST",
          headers: { "x-goog-api-key": process.env.GEMINI_API_KEY, "Content-Type": "application/json" },
          body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: retryPrompt }] }], generationConfig: { responseMimeType: "application/json", temperature: 0.1, maxOutputTokens: 8192, thinkingConfig: { thinkingLevel: "MINIMAL" } } }),
          signal: AbortSignal.timeout(timeoutMs)
        });
        const { response: retryResponse } = await fetchGeminiWithRetry(retryRequest, { timeoutMs: retryBudgetMs, budgetMs: retryBudgetMs, maxAttempts: 1 });
        const retryRaw = await retryResponse.text();
        const retryData = parseProviderPayload(retryRaw, retryResponse, "Gemini JSON completion retry");
        const retryOutput = retryData.candidates?.[0]?.content?.parts?.map(part => part.text || "").join("") || "";
        const retryMeta = { finishReason: retryData.candidates?.[0]?.finishReason || null, promptTokenCount: retryData.usageMetadata?.promptTokenCount ?? null, candidatesTokenCount: retryData.usageMetadata?.candidatesTokenCount ?? null, totalTokenCount: retryData.usageMetadata?.totalTokenCount ?? null };
        const retryParsed = retryOutput ? parseDirectorOutput(retryOutput, story) : null;
        if (retryParsed && !validateShots(retryParsed.shots, story)) {
          output = retryOutput;
          parsed = retryParsed;
          geminiResponseMeta = { ...retryMeta, retryAttempt: true, initialAttempt: initialMeta };
          console.info("[JAI][Scene Director] Gemini completó el JSON en un segundo intento acotado:", JSON.stringify({ initialFinishReason: initialMeta?.finishReason, retryFinishReason: retryMeta.finishReason, elapsedMs: Date.now() - geminiRequestStartedAt }));
        } else {
          geminiResponseMeta = { ...initialMeta, retryAttempt: true, retryFinishReason: retryMeta.finishReason, retryCandidateTokens: retryMeta.candidatesTokenCount };
          console.warn("[JAI][Scene Director] El segundo intento de Gemini también devolvió JSON incompleto.");
        }
      } catch (retryError) {
        geminiFailure = { status: Number(retryError?.status || 0), message: ("Reintento de JSON Gemini: " + String(retryError?.message || retryError)).slice(0, 260), retryAfterSeconds: Number(retryError?.retryAfterSeconds) || null };
        console.warn("[JAI][Scene Director] No se pudo completar el reintento JSON:", geminiFailure.message);
      }
    }
  }
  if (visualRepairMode && parsed) {
    const findUnchangedRepairs = candidateShots => repair_feedback.filter(item => {
      const before = previous_shots.find(shot => String(shot.shot_id) === String(item.shot_id));
      const after = (Array.isArray(candidateShots) ? candidateShots : []).find(shot => String(shot.shot_id) === String(item.shot_id));
      if (!before || !after) return true;
      const targetIds = (Array.isArray(item.layer_feedback) ? item.layer_feedback : [])
        .map(layer => typeof layer?.layer_id === "string" ? layer.layer_id : null).filter(Boolean);
      const changed = targetIds.length
        ? targetIds.every(id => before.layers?.find(layer => layer.id === id) &&
            after.layers?.find(layer => layer.id === id) &&
            before.layers.find(layer => layer.id === id).path_d !== after.layers.find(layer => layer.id === id).path_d)
        : (before.layers || []).some(layer => layer.path_d !== after.layers?.find(next => next.id === layer.id)?.path_d);
      return !changed;
    });
    const unchangedFeedback = findUnchangedRepairs(parsed.shots);
    if (unchangedFeedback.length) {
      const requested = unchangedFeedback.map(item => {
        const before = previous_shots.find(shot => String(shot.shot_id) === String(item.shot_id));
        const targetIds = (Array.isArray(item.layer_feedback) ? item.layer_feedback : [])
          .map(layer => typeof layer?.layer_id === "string" ? layer.layer_id : null).filter(Boolean);
        return {
          shot_id: String(item.shot_id),
          target_layer_ids: targetIds,
          required_geometry_change: true,
          issues: (item.issues || []).slice(0, 5),
          layer_feedback: (item.layer_feedback || []).slice(0, 6),
          previous_paths: (before?.layers || []).filter(layer => !targetIds.length || targetIds.includes(String(layer.id)))
            .map(layer => ({ id: layer.id, path_d: layer.path_d }))
        };
      });
      const retryPrompt = prompt +
        "\n\nREINTENTO GEOMÉTRICO OBLIGATORIO: la respuesta anterior no cambió ningún path_d objetivo en las tomas indicadas. Esta vez DEBES modificar la geometría, no el color, texto, metadatos ni transforms. " +
        "Para cada shot_id de la lista, cambia el path_d de TODOS los target_layer_ids exactos. Si target_layer_ids está vacío, cambia al menos un path_d de una capa que cause el defecto visible. " +
        "La ruta nueva debe ser visiblemente distinta, funcional, reconocible y coherente con repair_instruction; no copies la ruta anterior ni hagas un cambio cosmético. " +
        "Conserva shot_id, scene_index, tiempos, narración, subtítulos, seis capas, IDs, roles y acciones. Devuelve solo JSON {shots:[...]} con exactamente estas tomas. " +
        "Objetivos que aún no muestran cambio geométrico: " + JSON.stringify(requested);
      try {
        let retryData = null, retryText = "", retryParsed = null, retryProvider = "Gemini 3.5 Flash-Lite";
        try {
          const retryResult = await fetchGeminiWithRetry(timeoutMs => fetch(
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
            {
              method: "POST",
              headers: { "x-goog-api-key": process.env.GEMINI_API_KEY, "Content-Type": "application/json" },
              body: JSON.stringify({
                contents: [{ role: "user", parts: [{ text: retryPrompt }] }],
                generationConfig: { responseMimeType: "application/json", temperature: 0.15, maxOutputTokens: 6000, thinkingConfig: { thinkingLevel: "MINIMAL" } }
              }),
              signal: AbortSignal.timeout(timeoutMs)
            }
          ), { timeoutMs: 22000, budgetMs: 23000, maxAttempts: 1 });
          const retryResponse = retryResult.response;
          const retryRaw = await retryResponse.text();
          retryData = parseProviderPayload(retryRaw, retryResponse, "Gemini visual geometry retry");
          retryText = retryData.candidates?.[0]?.content?.parts?.map(part => part.text || "").join("") || "";
          retryParsed = retryText ? parseDirectorOutput(retryText, story) : null;
          if (!Array.isArray(retryParsed?.shots)) {
            const error = new Error("Gemini no devolvió JSON completo en el reintento geométrico.");
            error.status = 502;
            throw error;
          }
        } catch (geminiVisualRepairError) {
          const status = Number(geminiVisualRepairError?.status || 0);
          if (!process.env.GROQ_API_KEY || ![0, 429, 502, 503, 504].includes(status)) throw geminiVisualRepairError;
          console.warn("[JAI][Scene Director] Gemini no completó la reparación visual; se intenta Groq gratuito:", String(geminiVisualRepairError?.message || geminiVisualRepairError).slice(0, 240));
          try {
            const groqRetry = await requestGroqVisualRepair(retryPrompt, 22000, 6000);
            retryData = groqRetry.data;
            retryText = groqRetry.output;
            retryParsed = groqRetry.parsed;
            retryProvider = groqRetry.provider;
            geminiFailure = { status: status || 502, message: String(geminiVisualRepairError?.message || geminiVisualRepairError).slice(0, 260), retryAfterSeconds: Number(geminiVisualRepairError?.retryAfterSeconds) || null };
          } catch (groqVisualRepairError) {
            groqVisualRepairError.providerFailures = [
              { provider: "Gemini 3.5 Flash-Lite", status: status || 502, message: String(geminiVisualRepairError?.message || geminiVisualRepairError).slice(0, 240), retryAfterSeconds: Number(geminiVisualRepairError?.retryAfterSeconds) || null },
              { provider: "Groq GPT-OSS 120B", status: Number(groqVisualRepairError?.status || 502), message: String(groqVisualRepairError?.message || groqVisualRepairError).slice(0, 240), retryAfterSeconds: Number(groqVisualRepairError?.retryAfterSeconds) || null }
            ];
            throw groqVisualRepairError;
          }
        }
        const merged = new Map((parsed.shots || []).map(shot => [String(shot.shot_id), shot]));
        for (const shot of retryParsed.shots) merged.set(String(shot.shot_id), shot);
        const mergedShots = [...merged.values()];
        const stillUnchanged = findUnchangedRepairs(mergedShots);
        if (stillUnchanged.length) {
          return res.status(502).json({
            error: "Gemini no cambió la geometría de las tomas rechazadas después de un reintento dirigido. El plan anterior se conserva.",
            diagnosticCode: "VISUAL_REPAIR_GEOMETRY_UNCHANGED",
            checkpointPreserved: true, repair_mode: true,
            unchangedShotIds: stillUnchanged.map(item => String(item.shot_id)),
            requestedLayerIds: requested.map(item => ({ shot_id: item.shot_id, target_layer_ids: item.target_layer_ids }))
          });
        }
        parsed.shots = mergedShots;
        provider = retryProvider + " (reparación visual dirigida con reintento geométrico)";
        geminiResponseMeta = {
          ...(geminiResponseMeta || {}),
          visualRepairRetry: true,
          retryProvider,
          retryFinishReason: retryProvider.startsWith("Gemini") ? retryData.candidates?.[0]?.finishReason || null : retryData.choices?.[0]?.finish_reason || null,
          retryPromptTokenCount: retryProvider.startsWith("Gemini") ? retryData.usageMetadata?.promptTokenCount ?? null : retryData.usage?.prompt_tokens ?? null,
          retryCandidatesTokenCount: retryProvider.startsWith("Gemini") ? retryData.usageMetadata?.candidatesTokenCount ?? null : retryData.usage?.completion_tokens ?? null,
          retryTotalTokenCount: retryProvider.startsWith("Gemini") ? retryData.usageMetadata?.totalTokenCount ?? null : retryData.usage?.total_tokens ?? null,
          retriedShotIds: unchangedFeedback.map(item => String(item.shot_id))
        };
        console.info("[JAI][Scene Director] Gemini aplicó un reintento geométrico dirigido:", JSON.stringify({ shotIds: unchangedFeedback.map(item => String(item.shot_id)) }));
      } catch (retryError) {
        const status = Number(retryError?.status || 0);
        const message = String(retryError?.message || retryError).slice(0, 360);
        if (status === 429) {
          return res.status(429).json({
            error: "Los proveedores gratuitos agotaron su cuota durante el reintento geométrico. No se aplicó una reparación parcial y el plan anterior se conserva.",
            diagnosticCode: "VISUAL_REPAIR_RETRY_QUOTA_EXHAUSTED",
            retryAfterSeconds: Number(retryError?.retryAfterSeconds) || null,
            providerFailures: retryError.providerFailures || [{ provider: "Visual repair", status: 429, message, retryAfterSeconds: Number(retryError?.retryAfterSeconds) || null }],
            checkpointPreserved: true, repair_mode: true
          });
        }
        return res.status(status === 503 ? 503 : 502).json({
          error: "Gemini no pudo completar el reintento geométrico dirigido: " + message,
          diagnosticCode: "VISUAL_REPAIR_RETRY_FAILED",
          checkpointPreserved: true, repair_mode: true,
          unchangedShotIds: unchangedFeedback.map(item => String(item.shot_id))
        });
      }
    }
  }
  if (visualRepairMode) {
    const requestedIds = new Set(repair_feedback.map(item => String(item.shot_id)));
    const returnedShots = Array.isArray(parsed?.shots) ? parsed.shots : [];
    const returnedIds = returnedShots.map(shot => String(shot.shot_id || ""));
    if (returnedIds.length !== requestedIds.size || new Set(returnedIds).size !== requestedIds.size ||
        returnedIds.some(id => !requestedIds.has(id)) || [...requestedIds].some(id => !returnedIds.includes(id))) {
      return res.status(502).json({
        error: "Gemini no devolvió exactamente las tomas solicitadas para reparación. El plan anterior permanece intacto.",
        diagnosticCode: "VISUAL_REPAIR_SHOT_SCOPE_MISMATCH", checkpointPreserved: true, repair_mode: true,
        requestedShotIds: [...requestedIds], returnedShotIds: returnedIds
      });
    }
    const repairedById = new Map(returnedShots.map(shot => [String(shot.shot_id), shot]));
    parsed.shots = previous_shots.map(shot => repairedById.get(String(shot.shot_id)) || shot);
  }
  let directorOutputSummary = (Array.isArray(parsed?.shots) ? parsed.shots : []).slice(0, 2).map(shot => ({
    shot_id: clean(shot?.shot_id, 80), scene_index: shot?.scene_index, start_seconds: shot?.start_seconds, end_seconds: shot?.end_seconds,
    layer_count: Array.isArray(shot?.layers) ? shot.layers.length : 0,
    layer_ids: (Array.isArray(shot?.layers) ? shot.layers : []).map(layer => clean(layer?.id, 40)),
    character_parts: (Array.isArray(shot?.layers) ? shot.layers : []).map(layer => ({
      id: clean(layer?.id, 40), role: clean(layer?.role, 40), character_id: clean(layer?.character_id, 80),
      part_id: clean(layer?.part_id, 40), parent_part_id: clean(layer?.parent_part_id, 40),
      path_length: String(layer?.path_d ?? "").length, path_tail: String(layer?.path_d ?? "").slice(-18)
    })),
    animation_targets: (Array.isArray(shot?.animation_steps) ? shot.animation_steps : []).map(step => clean(step?.target_id, 40))
  }));
  if (parsed && !reusableShotPlan) {
    alignSingleShotScenesToStoryboard(parsed.shots, story);
    ensureDistinctSceneMotionTargets(parsed.shots);
    applyMinimumVisibleActionMotion(parsed.shots);
  }
  if (parsed && !reusableShotPlan) normalizeProviderCharacterRigs(parsed.shots);
  if (parsed) normalizeSubjectRoleCardinality(parsed.shots);
  if (parsed) normalizeOversizedSemanticEffects(parsed.shots);
  if (parsed) normalizePrimaryObjectIllustrationDetail(parsed.shots);
  if (parsed && !reusableShotPlan) fitMinimumIngredientVisibility(parsed.shots);
  let validationError = parsed ? validateShots(parsed?.shots, story) : "El director no devolvió JSON válido. Metadatos Gemini: " + JSON.stringify(geminiResponseMeta);
  let characterRigRepairApplied = false;
  const incompleteRigMatch = String(validationError || "").match(/El personaje de la toma (\d+) está incompleto: requiere cabeza, torso y al menos un brazo\/mano/i);
  if (parsed && incompleteRigMatch && !visualRepairMode && provider.startsWith("Gemini")) {
    const incompleteRigShots = parsed.shots.filter(shot => {
      const parts = new Set((Array.isArray(shot.layers) ? shot.layers : []).map(layer => String(layer.part_id || "").toLowerCase().replace(/[ -]+/g, "_")));
      return parts.has("head") && parts.has("torso") && ![...parts].some(part => /arm|hand/.test(part));
    });
    const repairFeedback = incompleteRigShots.map(shot => ({
      shot_id: String(shot.shot_id), scene_index: Number(shot.scene_index),
      reason: "Rig incompleto: falta una extremidad anatómica visible separada de cabeza y torso.",
      issues: ["El personaje debe mostrar cabeza, torso y al menos un brazo/mano en capas distintas; un utensilio u objeto no sustituye la mano."],
      layer_feedback: [{ layer_id: null, reason: "No existe una mano o brazo anatómico visible.", repair_instruction: "Añade una mano o brazo detallado dentro del límite de seis capas, reemplazando una capa ambiental redundante si hace falta." }]
    }));
    if (repairFeedback.length) {
      const repairResponse = {
        statusCode: 200, body: null, headers: {},
        setHeader() {},
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; },
        end() { return this; }
      };
      try {
        await handler({ method: "POST", headers: req.headers || {}, body: {
          topic, script, story, retention_map, style_profile_id,
          previous_shots: parsed.shots, repair_feedback: repairFeedback
        } }, repairResponse);
        if (repairResponse.statusCode === 200 && repairResponse.body?.repair_mode === true &&
            repairResponse.body?.fallback_mode !== true && Array.isArray(repairResponse.body?.shots)) {
          parsed.shots = repairResponse.body.shots;
          validationError = validateShots(parsed.shots, story);
          characterRigRepairApplied = !validationError;
          if (characterRigRepairApplied) console.info("[JAI][Scene Director] Gemini completó los rigs anatómicos solicitados en seis capas:", JSON.stringify(repairFeedback.map(item => item.shot_id)));
          else console.warn("[JAI][Scene Director] La reparación anatómica no superó la validación:", validationError);
        } else {
          console.warn("[JAI][Scene Director] La reparación anatómica no se aplicó; se conserva el plan original:", repairResponse.body?.error || repairResponse.statusCode);
        }
      } catch (repairError) {
        console.warn("[JAI][Scene Director] Error en reparación anatómica dirigida:", String(repairError?.message || repairError).slice(0, 240));
      }
    }
  }
  let geometryRepairProviderUsed = null;
  for (let geometryRepairRound = 0; geometryRepairRound < 12 && parsed && validationError && provider.startsWith("Gemini"); geometryRepairRound++) {
    const duplicateCompositionError = /reutilizó la misma composición completa en escenas distintas/i.test(String(validationError || ""));
    const duplicatePathError = /repite una ruta vectorial/i.test(String(validationError || ""));
    const detailedGeometryError = /La capa .+? de la toma \d+ necesita una silueta ilustrada funcional y detallada|La capa .+? necesita una silueta ilustrada funcional y detallada|placeholder geométrico|geometría vectorial visible|invade la zona de cabeza\/cara|La tabla de trabajo ([a-zA-Z0-9_-]+) de la toma \d+ debe ser una superficie horizontal amplia y legible|repite una ruta vectorial|no tiene un sujeto principal con tamaño legible|trazo vectorial abierto|ingrediente demasiado pequeño|no tiene tamaño funcional legible/i.test(String(validationError || ""));
    if (!(duplicateCompositionError || detailedGeometryError)) break;
    try {
      let targets = [];
      if (duplicateCompositionError) {
        targets = buildDuplicateSceneGeometryRepairTargets(parsed.shots).map(item => ({
          shot_index: item.shot_index, shot_id: item.shot_id, scene_index: item.scene_index,
          subject: item.subject, state: item.state, action: item.action,
          layers: [item.layer]
        }));
      } else {
        const allTargets = buildGeometryRepairTargets(parsed.shots);
        const issueMatch = String(validationError).match(/(?:La capa|La tabla de trabajo) ([a-zA-Z0-9_-]+) de la toma (\d+)/i);
        const shotIndex = issueMatch ? Number(issueMatch[2]) - 1 : null;
        const layerId = issueMatch ? issueMatch[1] : null;
        targets = allTargets.map(item => ({
          ...item,
          layers: item.layers.filter(layer => !layerId || (Number(item.shot_index) === shotIndex && String(layer.id) === layerId))
            .map(layer => ({ ...layer, current_path: String(parsed.shots[Number(item.shot_index)]?.layers?.find(candidate => String(candidate.id) === String(layer.id))?.path_d || "").slice(0, 1800) }))
        })).filter(item => item.layers.length);
      }
      if (!targets.length) throw new Error("No se identificaron capas concretas para la reparación geométrica dirigida.");
      const expected = targets.flatMap(item => (item.layers || []).map(layer => Number(item.shot_index) + ":" + String(layer.id)));
      // If Gemini returned geometry that still fails the strict validator, switch
      // to Groq on the next attempt even when the error text is unchanged. Repeating
      // the same Gemini repair was wasting free quota without changing the rejected path.
      const forceGroqRepair = shouldPreferGroqGeometryRepair(geometryRepairProviderUsed, process.env.GROQ_API_KEY);
      const repairPrompt = [
        "Eres un director de arte vectorial 2D profesional. La validación estricta rechazó capas geométricas específicas del plan real.",
        duplicateCompositionError
          ? "Las escenas consecutivas reutilizan la misma composición. Conserva identidad y continuidad, pero representa con geometría propia el estado físico diferente de cada escena."
          : duplicatePathError
          ? "Una capa repite exactamente el path_d de otra capa de la misma toma. Conserva intacta la primera capa de referencia y crea para cada ID solicitado una ruta vectorial completamente distinta, coherente con su propia descripción y función. No copies, transformes mínimamente ni reutilices el path_d de ninguna otra capa; la ruta reparada debe ser única dentro de la toma."
          : targets.some(item => item.layers.some(layer => String(layer.id) === "subtitles_area"))
          ? "La capa subtitles_area es solo un identificador técnico de reserva, NO una capa de subtítulos. Sustitúyela por un componente científico real y funcional (por ejemplo cloroplasto, molécula, estoma o detalle celular), con contorno reconocible y textura; no dibujes un marco, banda, rectángulo ni zona vacía. Devuelve description y role=detail junto con su geometría."
          : targets.some(item => item.layers.some(layer => /\b(oxygen|bubble|molecule|photon|co2|glucose|oxigeno|oxígeno|burbuja|molécula|glucosa)\b/i.test(String(layer.id || "") + " " + String(layer.description || ""))))
          ? "Para burbujas, moléculas, fotones y productos químicos no uses una sola circunferencia, elipse o forma geométrica básica. Construye una silueta orgánica funcional con al menos tres curvas Bézier cúbicas, contorno reconocible y detalle interno (reflejo, órbita, centro molecular o estructura). Usa comandos C/Q, conserva el ID y representa el objeto científico descrito, no un círculo genérico."
          : /La tabla de trabajo/i.test(String(validationError || ""))
          ? "La tabla de trabajo debe leerse como una tabla de cortar horizontal, ancha y baja: superficie rectangular orgánica de madera con esquinas redondeadas, borde lateral visible, veta y marcas de corte discretas. Su ancho debe ser al menos 1.2 veces su alto y ocupar un área funcional suficiente; no la dibujes vertical ni como bloque alto."
          : /trazo vectorial abierto/i.test(String(validationError || ""))
          ? "La capa objetivo representa una estructura lineal fina (por ejemplo vena foliar, vaso conductor, estoma o membrana). No la dibujes como una silueta cerrada: entrega una curva Bézier ABIERTA, con fill=none, stroke de color visible y stroke_width >= 2. La ruta no debe contener Z; debe tener al menos 20 caracteres, una curva C/Q y una extensión visible mínima de 12x12 px. Conserva su ubicación anatómica y no la conviertas en una mancha ni en un triángulo."
          : /ingrediente demasiado pequeño/i.test(String(validationError || ""))
          ? "El objeto objetivo es un ingrediente esencial demasiado pequeño. Redibuja su silueta completa y amplíala alrededor de su centro actual hasta ocupar al menos 0.4% del lienzo 720x1280, idealmente 0.6%-1.5%. Mantén su forma reconocible, textura y relación espacial; no lo conviertas en un punto, círculo genérico ni partícula. Devuelve una ruta cerrada detallada con al menos 90 caracteres y dos curvas C/Q."
          : "Una o más capas son placeholders geométricos. Sustituye cada rectángulo o silueta simple por una forma funcional reconocible, con contorno orgánico, detalles internos y proporciones adecuadas al objeto descrito.",
        "Repara únicamente los IDs enumerados. Conserva todas las demás capas, el encuadre, paleta, personaje, anatomía, tiempos y relaciones espaciales. No uses rectángulos, óvalos básicos ni cambios cosméticos mínimos.",
        "Si el ID solicitado tiene rol subject, main_subject o primary_subject, su caja delimitadora debe ocupar entre 6% y 78% del lienzo 720x1280, preferiblemente 15%-35%; conserva el objeto principal grande y legible, no lo reduzcas a un detalle.",
        /trazo vectorial abierto/i.test(String(validationError || ""))
          ? "Para una vena, nervadura, vaso conductor, estoma, poro o membrana lineal: path_d abierto de al menos 20 caracteres con una curva C/Q, SIN Z; fill=none, stroke hexadecimal visible y stroke_width >=2. Devuelve también fill, stroke y stroke_width. El trazo debe medir al menos 12x12 px, seguir una trayectoria orgánica y no formar una cuña cerrada."
          : /ingrediente demasiado pequeño/i.test(String(validationError || ""))
          ? "La silueta cerrada del ingrediente debe tener área >=0.4% del lienzo, al menos 90 caracteres y dos curvas C/Q. Devuelve el contorno orgánico completo con textura y detalles internos, ampliado sin deformar ni cambiar su identidad."
          : "Cada path_d debe tener al menos 90 caracteres, terminar en Z, incluir al menos dos comandos C/Q o seis comandos L/H/V, ocupar un área visible mayor al 0.1% del lienzo y ser coherente con la descripción, estado y acción de su toma. Cada ruta reparada debe ser distinta de todas las otras rutas de su toma. No devuelvas rutas cortas, rectángulos simples ni geometría duplicada.",
        "Devuelve SOLO un objeto JSON con una propiedad repairs (arreglo). Cada elemento incluye shot_index, shot_id, scene_index y layers; cada capa incluye id y path_d; para trazos abiertos incluye también fill, stroke y stroke_width; para subtitles_area incluye description y role=detail del objeto científico que la sustituye. Incluye exactamente una reparación por cada ID solicitado y ninguna capa adicional.",
        "Objetivos: " + JSON.stringify(targets)
      ].join("\n\n");
      // Retry the same defective target with Gemini; alternate to Groq only when moving to a new target after a successful Gemini repair.
      const repairResult = await requestGeminiGeometryRepairWithGroqFallback(repairPrompt, 26000, 3200, forceGroqRepair);
      geometryRepairProviderUsed = repairResult.provider;
      const repair = repairResult.repair;
      const returned = (repair?.repairs || []).flatMap(item => (item.layers || []).map(layer => Number(item.shot_index) + ":" + String(layer.id || "")));
      if (returned.length !== expected.length || new Set(returned).size !== expected.length || expected.some(key => !returned.includes(key))) {
        throw new Error("Gemini no devolvió exactamente las capas requeridas para la reparación geométrica.");
      }
      const updated = mergeGeometryRepairPaths(parsed.shots, repair);
      if (updated !== expected.length) throw new Error("La reparación geométrica aplicó " + updated + "/" + expected.length + " capas.");
      validationError = validateShots(parsed.shots, story);
      if (validationError) {
        const nextIssueMatch = String(validationError).match(/(?:La capa|La tabla de trabajo) ([a-zA-Z0-9_-]+) de la toma (\d+)/i);
        const nextIssueKey = nextIssueMatch ? (Number(nextIssueMatch[2]) - 1) + ":" + nextIssueMatch[1] : null;
        if (nextIssueKey && !expected.includes(nextIssueKey)) {
          console.info("[JAI][Scene Director] La primera reparación corrigió su objetivo; se pasa a la siguiente capa inválida:", nextIssueKey);
          continue;
        }
        const retryTargets = targets.map(item => ({
          ...item,
          layers: (item.layers || []).map(layer => ({
            ...layer,
            current_path: String(parsed.shots[Number(item.shot_index)]?.layers?.find(candidate => String(candidate.id) === String(layer.id))?.path_d || "").slice(0, 1800)
          }))
        }));
        const retryPrompt = repairPrompt + "\n\nSEGUNDO INTENTO OBLIGATORIO: la primera ruta fue rechazada por el validador con este error: " + validationError +
          ". Corrige específicamente ese defecto. La ruta debe cumplir todos los mínimos de longitud, curvas, cierre Z y área visible; no repitas la geometría rechazada. Objetivos actuales: " + JSON.stringify(retryTargets);
        // A syntactically valid repair is not a successful repair until it passes
        // validateShots. If Gemini's path is still rejected, use the free alternate.
        const forceGroqRetry = shouldPreferGroqGeometryRepair(repairResult.provider, process.env.GROQ_API_KEY);
        const retryResult = await requestGeminiGeometryRepairWithGroqFallback(retryPrompt, 24000, 3200, forceGroqRetry);
        geometryRepairProviderUsed = retryResult.provider;
        const retryRepair = retryResult.repair;
        const retryReturned = (retryRepair?.repairs || []).flatMap(item => (item.layers || []).map(layer => Number(item.shot_index) + ":" + String(layer.id || "")));
        if (retryReturned.length !== expected.length || new Set(retryReturned).size !== expected.length || expected.some(key => !retryReturned.includes(key))) {
          throw new Error("Gemini no devolvió exactamente las capas requeridas en el segundo intento geométrico.");
        }
        const retryUpdated = mergeGeometryRepairPaths(parsed.shots, retryRepair);
        if (retryUpdated !== expected.length) throw new Error("El segundo intento geométrico aplicó " + retryUpdated + "/" + expected.length + " capas.");
        validationError = validateShots(parsed.shots, story);
      }
      const faceOverlapMatch = String(validationError || "").match(/La capa ([a-zA-Z0-9_-]+) invade la zona de cabeza\/cara del personaje en la toma (\d+)/i);
      if (faceOverlapMatch) {
        const shotIndex = Number(faceOverlapMatch[2]) - 1;
        const shot = parsed.shots[shotIndex];
        const layer = shot?.layers?.find(item => String(item.id) === faceOverlapMatch[1]);
        const headLayer = shot?.layers?.find(item => String(item.part_id || "").toLowerCase().replace(/[ -]+/g, "_") === "head" && clean(item.character_id, 80));
        const headBounds = headLayer ? getVectorPathBounds(headLayer.path_d) : null;
        const layerBounds = layer ? getVectorPathBounds(layer.path_d) : null;
        if (layer && headBounds && layerBounds && ["prop", "tool", "utensil", "appliance", "appliance_component", "ingredient"].includes(String(layer.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_"))) {
          const maxCenterY = 1280 - layerBounds.height / 2 - 24;
          const targetCenterY = Math.min(maxCenterY, Math.max(920, headBounds.maxY + layerBounds.height / 2 + 120));
          const movedPath = fitVectorPathToPortrait(layer.path_d, {
            force: true,
            targetAreaRatio: Math.min(0.35, Math.max(0.005, layerBounds.areaRatio)),
            minAreaRatio: 0.0005, maxAreaRatio: 0.78, maxWidth: 640, maxHeight: 600,
            centerX: (layerBounds.minX + layerBounds.maxX) / 2, centerY: targetCenterY,
            minWidth: 12, minHeight: 12
          });
          if (movedPath !== layer.path_d) {
            layer.path_d = movedPath;
            const movedBounds = getVectorPathBounds(movedPath);
            if (movedBounds) { layer.pivot_x = (movedBounds.minX + movedBounds.maxX) / 2; layer.pivot_y = (movedBounds.minY + movedBounds.maxY) / 2; }
            validationError = validateShots(parsed.shots, story);
            if (!validationError) console.info("[JAI][Scene Director] Se preservó la forma y se reubicó la capa fuera del área facial:", JSON.stringify({ shotIndex, layerId: layer.id, headBottom: headBounds.maxY, newLayerTop: movedBounds?.minY }));
          }
        }
      }
      if (validationError) {
        console.warn("[JAI][Scene Director] La reparación corrigió una capa, pero queda otro defecto visual; se continúa con el siguiente objetivo:", validationError);
        continue;
      }
      console.info("[JAI][Scene Director] Gemini reparó geometría dirigida:", JSON.stringify({ repairedLayers: updated, scenes: targets.map(item => item.scene_index) }));
    } catch (repairError) {
      // A provider outage must not block a deterministic, shape-preserving spatial
      // correction when the only remaining defect is a prop crossing the character's face.
      // This is a constrained geometric transform, not a generated/fallback illustration.
      const faceOverlapMatch = String(validationError || "").match(/La capa ([a-zA-Z0-9_-]+) invade la zona de cabeza\/cara del personaje en la toma (\d+)/i);
      if (Number(repairError?.status) !== 429 && faceOverlapMatch) {
        const shotIndex = Number(faceOverlapMatch[2]) - 1;
        const shot = parsed?.shots?.[shotIndex];
        const layer = shot?.layers?.find(item => String(item.id) === faceOverlapMatch[1]);
        const headLayer = shot?.layers?.find(item => String(item.part_id || "").toLowerCase().replace(/[ -]+/g, "_") === "head" && clean(item.character_id, 80));
        const headBounds = headLayer ? getVectorPathBounds(headLayer.path_d) : null;
        const layerBounds = layer ? getVectorPathBounds(layer.path_d) : null;
        const role = String(layer?.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
        if (layer && headBounds && layerBounds && ["prop", "tool", "utensil", "appliance", "appliance_component", "ingredient"].includes(role)) {
          const targetCenterY = Math.min(1280 - layerBounds.height / 2 - 24, Math.max(920, headBounds.maxY + layerBounds.height / 2 + 120));
          const movedPath = fitVectorPathToPortrait(layer.path_d, {
            force: true,
            targetAreaRatio: Math.min(0.35, Math.max(0.005, layerBounds.areaRatio)),
            minAreaRatio: 0.0005, maxAreaRatio: 0.78, maxWidth: 640, maxHeight: 600,
            centerX: (layerBounds.minX + layerBounds.maxX) / 2, centerY: targetCenterY,
            minWidth: 12, minHeight: 12
          });
          if (movedPath && movedPath !== layer.path_d) {
            layer.path_d = movedPath;
            const movedBounds = getVectorPathBounds(movedPath);
            if (movedBounds) {
              layer.pivot_x = (movedBounds.minX + movedBounds.maxX) / 2;
              layer.pivot_y = (movedBounds.minY + movedBounds.maxY) / 2;
            }
            validationError = validateShots(parsed.shots, story);
            if (!validationError) {
              console.info("[JAI][Scene Director] Se aplicó corrección espacial determinista tras indisponibilidad del proveedor; se conservó la geometría:", JSON.stringify({ shotIndex, layerId: layer.id, headBottom: headBounds.maxY, newLayerTop: movedBounds?.minY }));
              continue;
            }
          }
        }
      }
      if (Number(repairError?.status) === 429) {
        return res.status(429).json({
          error: "Los proveedores gratuitos agotaron su cuota durante la reparación geométrica. No se aplicó una reparación parcial; el proyecto y el checkpoint se conservan.",
          diagnosticCode: "FREE_QUOTA_EXHAUSTED",
          checkpointPreserved: true,
          providerFailures: repairError.providerFailures || [{ provider: "Geometry repair", status: 429, message: String(repairError?.message || repairError).slice(0, 240), retryAfterSeconds: Number(repairError?.retryAfterSeconds) || null }]
        });
      }
      validationError = "La reparación geométrica dirigida no pudo completarse sin relajar la validación: " + String(repairError?.message || repairError).slice(0, 420);
      console.error("[JAI][Scene Director] Falló la reparación geométrica dirigida:", String(repairError?.message || repairError).slice(0, 500));
      break;
    }
  }
  if (geometryRepairProviderUsed) {
    provider = geometryRepairProviderUsed + " (reparación geométrica dirigida)";
  }
  // Gemini may return a parseable plan with a structural contract defect (for example, seven
  // layers in one shot). Repair only the affected shots, preserve their identity/timing, and
  // fail closed if the bounded repair cannot satisfy the same strict validator.
  const structuralDirectorError = /necesita exactamente seis capas visuales independientes|apunta a target_id=/i.test(String(validationError || ""));
  if (parsed && validationError && provider.startsWith("Gemini") && structuralDirectorError && !visualRepairMode) {
    const repairTargets = parsed.shots.map((shot, index) => ({ shot, index })).filter(({ shot }) => {
      const ids = new Set((Array.isArray(shot.layers) ? shot.layers : []).map(layer => String(layer?.id || "")));
      const steps = Array.isArray(shot.animation_steps) ? shot.animation_steps : [];
      return shot.layers?.length !== 6 || steps.some(step => !ids.has(String(step?.target_id || "")));
    });
    try {
      if (!repairTargets.length) throw new Error("El validador detectó un defecto estructural que no puede delimitarse a tomas concretas.");
      const requestedShots = repairTargets.map(item => item.shot);
      const repairPrompt = [
        "REPARACIÓN ESTRUCTURAL DIRIGIDA DEL DIRECTOR J.A.I.",
        "Repara exclusivamente las tomas incluidas abajo. Devuelve solo JSON válido con una propiedad shots que contenga exactamente una toma por cada shot_id solicitado y ninguna toma adicional.",
        "Cada toma debe contener exactamente seis capas visuales independientes y funcionales. No elimines el sujeto principal, ingredientes/objetos esenciales ni partes anatómicas obligatorias de un personaje completo. Si sobra una capa ambiental/decorativa redundante, puedes sustituirla por la capa funcional que falta; el color de fondo ya está definido en background_color.",
        "Cada animation_steps.target_id debe apuntar a la capa que realmente ejecuta la acción descrita. No asignes una acción de herramienta a la capa de fondo o a una superficie que no se mueve. Usa entre dos y tres acciones sobre capas funcionales distintas.",
        "Conserva exactamente shot_id, scene_index, start_seconds, end_seconds, narration_segment, subtitle, visual_action, visual_state y continuity_anchor. Conserva las capas correctas sin rediseñarlas; corrige solo el número/selección de capas y los destinos de animación defectuosos.",
        "Cada capa debe conservar id único, description, role, path_d, fill, stroke, stroke_width, pivot_x y pivot_y. Las siluetas rellenas se cierran con Z; los detalles científicos lineales (nervaduras, venas, vasos, xilema, estomas, membranas, fibras o filamentos) permanecen abiertos SIN Z, con fill=none y stroke visible. Cada paso debe conservar transformaciones completas y progresión válida. No uses placeholders ni inventes objetos.",
        "Defecto detectado por el validador: " + String(validationError || "").slice(0, 500),
        "Tomas exactas a reparar: " + JSON.stringify(requestedShots)
      ].join("\n\n");
      let repairData = null, repairPlan = null, structuralRepairProvider = "Gemini 3.5 Flash-Lite";
      try {
        const repairResponse = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent", {
          method: "POST",
          headers: { "x-goog-api-key": process.env.GEMINI_API_KEY, "Content-Type": "application/json" },
          body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: repairPrompt }] }], generationConfig: { responseMimeType: "application/json", temperature: 0.1, maxOutputTokens: 6000, thinkingConfig: { thinkingLevel: "MINIMAL" } } }),
          signal: AbortSignal.timeout(18000)
        });
        const repairRaw = await repairResponse.text();
        repairData = parseProviderPayload(repairRaw, repairResponse, "Gemini structural scene repair");
        const repairOutput = repairData.candidates?.[0]?.content?.parts?.map(part => part.text || "").join("") || "";
        repairPlan = repairOutput ? parseDirectorOutput(repairOutput, story) : null;
        if (!Array.isArray(repairPlan?.shots) || repairPlan.shots.length !== requestedShots.length) {
          const error = new Error("Gemini no devolvió exactamente las tomas estructurales solicitadas.");
          error.status = 502;
          throw error;
        }
      } catch (geminiStructuralError) {
        const status = Number(geminiStructuralError?.status || 0);
        if (![0, 429, 502, 503, 504].includes(status) || !process.env.GROQ_API_KEY) throw geminiStructuralError;
        geminiFailure = {
          status: status || 502,
          message: String(geminiStructuralError?.message || geminiStructuralError).slice(0, 260),
          retryAfterSeconds: Number(geminiStructuralError?.retryAfterSeconds) || null
        };
        console.warn("[JAI][Scene Director] Gemini no completó la reparación estructural; se intenta Groq gratuito.");
        const groqRepair = await requestGroqVisualRepair(repairPrompt, 26000, 8192);
        repairData = groqRepair.data;
        repairPlan = groqRepair.parsed;
        structuralRepairProvider = groqRepair.provider;
        groqResponseMeta = {
          finishReason: repairData.choices?.[0]?.finish_reason || null,
          promptTokens: repairData.usage?.prompt_tokens ?? null,
          completionTokens: repairData.usage?.completion_tokens ?? null,
          totalTokens: repairData.usage?.total_tokens ?? null,
          fallbackFrom: "Gemini 3.5 Flash-Lite"
        };
        groqFailure = null;
      }
      if (!Array.isArray(repairPlan?.shots) || repairPlan.shots.length !== requestedShots.length) {
        throw new Error(structuralRepairProvider + " no devolvió exactamente las tomas estructurales solicitadas.");
      }
      const returnedById = new Map(repairPlan.shots.map(shot => [String(shot.shot_id || ""), shot]));
      const expectedIds = requestedShots.map(shot => String(shot.shot_id || ""));
      if (returnedById.size !== expectedIds.length || expectedIds.some(id => !returnedById.has(id))) {
        throw new Error("Gemini cambió, duplicó u omitió la identidad de una toma durante la reparación estructural.");
      }
      for (const item of repairTargets) {
        const original = item.shot;
        const repaired = returnedById.get(String(original.shot_id));
        if (Number(repaired.scene_index) !== Number(original.scene_index) ||
            Math.abs(Number(repaired.start_seconds) - Number(original.start_seconds)) > 0.05 ||
            Math.abs(Number(repaired.end_seconds) - Number(original.end_seconds)) > 0.05) {
          throw new Error("Gemini alteró la escena o el intervalo temporal de " + original.shot_id + ".");
        }
        parsed.shots[item.index] = { ...original, layers: repaired.layers, animation_steps: repaired.animation_steps };
      }
      validationError = validateShots(parsed.shots, story);
      if (validationError) throw new Error("La reparación estructural sigue siendo inválida: " + validationError);
      if (structuralRepairProvider.startsWith("Gemini")) {
        geminiResponseMeta = {
          finishReason: repairData.candidates?.[0]?.finishReason || null,
          promptTokenCount: repairData.usageMetadata?.promptTokenCount ?? null,
          candidatesTokenCount: repairData.usageMetadata?.candidatesTokenCount ?? null,
          totalTokenCount: repairData.usageMetadata?.totalTokenCount ?? null,
          structuralRepair: true, repairedShotIds: expectedIds
        };
      } else {
        groqResponseMeta = { ...(groqResponseMeta || {}), structuralRepair: true, repairedShotIds: expectedIds };
      }
      provider = structuralRepairProvider + " (reparación estructural dirigida)";
      console.info("[JAI][Scene Director] " + structuralRepairProvider + " reparó el contrato estructural:", JSON.stringify({ repairedShotIds: expectedIds }));
    } catch (repairError) {
      const status = Number(repairError?.status || 0);
      const message = String(repairError?.message || repairError).slice(0, 360);
      if (status === 429) {
        return res.status(429).json({
          error: "Gemini alcanzó su cuota gratuita durante la reparación estructural. El proyecto y el checkpoint se conservan; no se aplicó una reparación parcial.",
          diagnosticCode: "SCENE_DIRECTOR_REPAIR_QUOTA_EXHAUSTED",
          retryAfterSeconds: Number(repairError?.retryAfterSeconds) || null,
          checkpointPreserved: true, providerFailures: [geminiFailure, { status, message }].filter(Boolean)
        });
      }
      return res.status(502).json({
        error: "Gemini no pudo reparar el contrato estructural sin alterar la identidad o la cronología: " + message,
        diagnosticCode: "SCENE_DIRECTOR_STRUCTURAL_REPAIR_FAILED",
        checkpointPreserved: true, provider, providerFailures: [geminiFailure, { status: status || 502, message }].filter(Boolean),
        validationError, geminiResponseMeta
      });
    }
  }
  let providerValidationError = validationError;
  let failClosedValidation = false;
  // Strict structured output fixes the cross-layer target contract before application validation.
  if ((!parsed || validationError) && provider.startsWith("Groq") && process.env.GEMINI_API_KEY && !isolatedGroqPreviewTest) {
    try {
      const structuralError = /articulación sin padre válido|metadatos de personaje incompletos|rig.*inconsistente|target_id|IDs válidos|coincide exactamente/i.test(String(validationError || ""));
      if (structuralError) {
        failClosedValidation = true;
        throw new Error("La estructura del rig o los destinos de animación del director son incompletos o inconsistentes.");
      }
      const repairTargets = parsed ? buildGeometryRepairTargets(parsed.shots) : [];
      const geometryError = /path_d|ruta|curva|geometría|geometry|detail|prop|vector|silueta|detallad|placeholder|fuera del lienzo|geometría vectorial visible|invade la zona de cabeza\/cara|zona de cabeza\/cara|no tiene un sujeto principal con tamaño legible/i.test(String(validationError || ""));
      const useFullPlanRepair = !parsed || !repairTargets.length || !geometryError;
      if (useFullPlanRepair) {
        const legacyRepairPrompt = prompt + "\n\nREPARACIÓN OBLIGATORIA: el plan anterior no superó la validación. Devuelve shots JSON completo con exactamente seis capas semánticas independientes por toma. No fuerces chef, cabeza, torso ni brazo: usa objetos, ingredientes, herramientas, maquinaria, entorno o personajes solo si el guion lo requiere. Cada capa debe tener silueta propia detallada, sin placeholders ni duplicados. Anima físicamente al menos dos capas funcionales distintas con desplazamiento visible de 48 px equivalentes. Conserva acciones, tiempos y narración. Responde solo JSON.";
        const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent", {
          method: "POST",
          headers: { "x-goog-api-key": process.env.GEMINI_API_KEY, "Content-Type": "application/json" },
          body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: legacyRepairPrompt }] }], generationConfig: { responseMimeType: "application/json", temperature: 0.2, maxOutputTokens: 8192 } }),
          signal: AbortSignal.timeout(45000)
        });
        const raw = await response.text();
        const data = parseProviderPayload(raw, response, "Gemini");
        geminiResponseMeta = {
          finishReason: data.candidates?.[0]?.finishReason || null,
          promptTokenCount: data.usageMetadata?.promptTokenCount ?? null,
          candidatesTokenCount: data.usageMetadata?.candidatesTokenCount ?? null,
          totalTokenCount: data.usageMetadata?.totalTokenCount ?? null
        };
        output = data.candidates?.[0]?.content?.parts?.map(part => part.text || "").join("") || "";
        parsed = parseDirectorOutput(output, story);
        if (parsed) {
          alignSingleShotScenesToStoryboard(parsed.shots, story);
          ensureDistinctSceneMotionTargets(parsed.shots);
          applyMinimumVisibleActionMotion(parsed.shots);
        }
        validationError = parsed ? validateShots(parsed.shots, story) : "Gemini no devolvió JSON válido.";
        if (validationError) throw new Error(validationError);
        provider = "Gemini 3.5 Flash-Lite (reparación completa del plan Groq)";
      } else {
        // Repair one directed shot at a time: large multi-shot JSON responses were
        // frequently truncated or omitted layer IDs under Gemini's output budget.
        const repairBatches = repairTargets.flatMap(target => {
          const groups = [];
          for (let offset = 0; offset < target.layers.length; offset += 4) {
            groups.push({ ...target, layers: target.layers.slice(offset, offset + 4) });
          }
          return groups;
        });
        if (!repairBatches.length) throw new Error("No existen objetivos geométricos reparables.");
        const summarizeRepairTargets = targets => targets.map(target => ({
          shot_index: target.shot_index,
          shot_id: target.shot_id,
          scene_index: target.scene_index,
          layers: target.layers.map(layer => ({ id: layer.id, face_overlap_head: layer.face_overlap_head === true }))
        }));
        const applyScopedGeometryRepair = (targets, repair, responseText, finishReason, providerName) => {
          const expected = targets.flatMap(target => target.layers.map(layer => target.shot_index + ":" + layer.id));
          const expectedSet = new Set(expected);
          const scopedRepair = {
            repairs: (repair?.repairs || []).map(item => ({
              ...item,
              layers: (item.layers || []).filter(layer => expectedSet.has(Number(item.shot_index) + ":" + String(layer.id || "")))
            })).filter(item => (item.layers || []).length > 0)
          };
          const returned = scopedRepair.repairs.flatMap(item => (item.layers || []).map(layer => Number(item.shot_index) + ":" + String(layer.id || "")));
          const missing = expected.filter(key => !returned.includes(key));
          if (missing.length || returned.length !== expected.length || new Set(returned).size !== expected.length) {
            throw new Error(providerName + " geometry repair omitted or duplicated requested layer IDs: missing=" + JSON.stringify(missing) +
              ", returned=" + JSON.stringify(returned) + ", finishReason=" + String(finishReason || "unknown") +
              ", response=" + String(responseText || "").slice(0, 900));
          }
          const updated = mergeGeometryRepairPaths(parsed.shots, scopedRepair);
          if (updated !== expected.length) throw new Error(providerName + " geometry repair applied " + updated + "/" + expected.length + " layers.");
          return updated;
        };
        const requestGeometryRepair = async (targets, attempt) => {
          const repairPrompt = [
            "Eres un ilustrador vectorial 2D profesional. Repara todas y solo las capas enumeradas.",
            "Devuelve únicamente un objeto JSON con una propiedad repairs; cada elemento debe incluir shot_index, shot_id, scene_index y layers, y cada capa debe incluir id y path_d.",
            "Incluye exactamente una ruta por cada ID solicitado, sin omitir ni inventar IDs. shot_index, shot_id y scene_index deben copiarse exactamente.",
            "Cada ruta debe ser una silueta reconocible y funcional según su descripción y rol, no un placeholder geométrico. No reutilices una silueta de objeto para representar otro objeto distinto. Herramientas: mango, unión y cabeza; ingredientes: contorno orgánico y textura; efectos: trazos legibles.",
            "Si el defecto detectado es una ruta duplicada, conserva intacta la primera capa de referencia y crea para cada ID solicitado un path_d nuevo, con geometría inequívocamente distinta de todas las demás capas de esa misma toma. No copies ni transformes mínimamente la ruta repetida; cambia contorno, proporciones y detalles para representar el objeto descrito.",
            "Visibilidad obligatoria: toda capa no-effect (incluidas raíces, tallos, hojas, membranas, objetos, ingredientes y herramientas) debe tener una caja delimitadora de al menos 24x24 píxeles y área >=0.2% del lienzo. Las capas effect deben tener al menos 12x12 píxeles y área >=0.03%. No dibujes raíces, semillas ni detalles funcionales como puntos o trazos diminutos.",
            "Si el ID solicitado tiene rol subject, main_subject o primary_subject, su caja delimitadora debe ocupar entre 6% y 78% del lienzo 720x1280, preferiblemente 15%-35%; conserva el objeto principal grande y legible, no lo reduzcas a un detalle.",
            "Complejidad ilustrada obligatoria: las capas subject/main_subject/primary_subject, ingredient, tool, utensil, appliance y prop requieren path_d de al menos 110 caracteres y 3 curvas C/Q o 8 segmentos L/H/V; añade subtrazados internos de contorno, volumen y material, no una silueta mínima. Las capas detail requieren 60 caracteres y 1 curva o 2 segmentos. Efectos: mínimo 20 caracteres, una curva o cuatro segmentos, y caja <=16% del lienzo. Las piezas articuladas de personaje también deben superar el área visible mínima; conserva su pivote y articulación sin convertirlas en puntos o trazos diminutos. Cierra con Z solo las siluetas rellenas. Los detalles científicos lineales (vein, veins, vascular, vessel, xylem, stoma, stomata, pore, membrane, capillary, filament, fiber, nervadura, nervio, estoma, poro, membrana, vasos conductores) deben permanecer abiertos SIN Z, fill=none y stroke de 1.5–8 px con longitud visible >=12 px. Conserva el área/posición semántica salvo cuando face_overlap_head=true: en ese caso redibuja TODA la capa para que quede por debajo de y=780 y no intersecte el rectángulo de cabeza/cara. Coordenadas en 0..720 x 0..1280.",
            "Intento: " + attempt + ". Objetivos exactos: " + JSON.stringify(summarizeRepairTargets(targets))
          ].join("\\n");
          try {
            const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent", {
              method: "POST",
              headers: { "x-goog-api-key": process.env.GEMINI_API_KEY, "Content-Type": "application/json" },
              body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: repairPrompt }] }], generationConfig: { responseMimeType: "application/json", temperature: attempt === 1 ? 0.15 : 0.05, maxOutputTokens: 4500 } }),
              signal: AbortSignal.timeout(45000)
            });
            const raw = await response.text();
            const data = parseProviderPayload(raw, response, "Gemini");
            geminiResponseMeta = {
              finishReason: data.candidates?.[0]?.finishReason || null,
              promptTokenCount: data.usageMetadata?.promptTokenCount ?? null,
              candidatesTokenCount: data.usageMetadata?.candidatesTokenCount ?? null,
              totalTokenCount: data.usageMetadata?.totalTokenCount ?? null,
              geometryRepairBatch: targets[0]?.shot_index,
              geometryRepairAttempt: attempt
            };
            const responseText = data.candidates?.[0]?.content?.parts?.map(part => part.text || "").join("") || "";
            const repair = parseGeometryRepairOutput(responseText);
            return applyScopedGeometryRepair(targets, repair, responseText, geminiResponseMeta.finishReason, "Gemini");
          } catch (error) {
            error.repairPrompt = repairPrompt;
            throw error;
          }
        };
        for (const batch of repairBatches) {
          try {
            await requestGeometryRepair([batch], 1);
          } catch (firstError) {
            // One focused Gemini retry for the same defect. If it still omits IDs,
            // ask Groq for the exact same batch before failing the complete plan.
            try {
              await requestGeometryRepair([batch], 2);
            } catch (retryError) {
              if (!process.env.GROQ_API_KEY) throw retryError;
              try {
                const groqRepair = await requestGroqGeometryRepair(retryError.repairPrompt || firstError.repairPrompt, 45000, 4500);
                const applied = applyScopedGeometryRepair([batch], groqRepair.repair, groqRepair.output, "stop", "Groq");
                groqResponseMeta = {
                  ...(groqResponseMeta || {}),
                  finishReason: "stop",
                  geometryRepairBatch: batch.shot_index,
                  geometryRepairFallback: true,
                  fallbackFrom: "Gemini 3.5 Flash-Lite"
                };
                console.warn("[JAI][Scene Director] Groq completó el lote geométrico que Gemini dejó incompleto:", JSON.stringify({ shotIndex: batch.shot_index, repairedLayers: applied }));
              } catch (groqError) {
                groqError.providerFailures = [
                  { provider: "Gemini 3.5 Flash-Lite", status: Number(retryError?.status || 502), message: String(retryError?.message || "Gemini omitted geometry IDs").slice(0, 220) },
                  { provider: "Groq GPT-OSS 120B", status: Number(groqError?.status || 502), message: String(groqError?.message || "Groq geometry repair failed").slice(0, 220) }
                ];
                throw groqError;
              }
            }
          }
        }
        validationError = validateShots(parsed.shots, story);
        if (validationError) {
          const remainingTargets = buildGeometryRepairTargets(parsed.shots);
          if (remainingTargets.length && process.env.GROQ_API_KEY) {
            const remainingRepairPrompt = [
              "Eres un director de arte vectorial 2D. Gemini ya corrigió parte del plan, pero quedan únicamente los objetivos listados. Repara todos y solo esos IDs.",
              "Devuelve solo JSON con repairs; cada reparación debe copiar exactamente shot_index, shot_id y scene_index, e incluir una capa por cada ID solicitado con id y path_d.",
              "No reutilices la geometría de otra capa de la toma. Si un efecto de luz, resplandor, rayo u overlay tiene el mismo path que el fondo, sustitúyelo por una forma de luz localizada, curva y claramente distinta; nunca uses un rectángulo de lienzo completo como efecto. Para roles primarios, cumple 110 caracteres y 3 curvas C/Q o 8 segmentos L/H/V con subtrazados internos; efectos <=16% del lienzo.",
              "Conserva identidad, escala semántica, color, relación espacial y función. No cambies tiempos, narración, subtítulos ni IDs. No generes placeholders ni siluetas básicas.",
              "Cada objetivo incluye su shot, rol, descripción y geometría actual. El defecto global detectado por el validador es: " + String(validationError).slice(0, 500),
              "Objetivos exactos: " + JSON.stringify(remainingTargets.map(target => ({
                shot_index: target.shot_index, shot_id: target.shot_id, scene_index: target.scene_index,
                layers: (target.layers || []).map(layer => ({
                  id: layer.id, role: layer.role, description: layer.description,
                  current_path: String(layer.current_path || layer.path_d || "").slice(0, 1400),
                  current_path_length: layer.current_path_length,
                  current_curve_count: layer.current_curve_count,
                  current_line_count: layer.current_line_count,
                  current_bounds: layer.current_bounds,
                  geometry_requirements: layer.geometry_requirements,
                  face_overlap_head: layer.face_overlap_head === true
                }))
              })))
            ].join("\\n");
            const groqRepair = await requestGroqGeometryRepair(remainingRepairPrompt, 45000, 4500);
            const repairedRemaining = applyScopedGeometryRepair(remainingTargets, groqRepair.repair, groqRepair.output, "stop", "Groq");
            groqResponseMeta = {
              ...(groqResponseMeta || {}),
              finishReason: groqRepair.data?.choices?.[0]?.finish_reason || "stop",
              remainingGeometryRepair: true,
              repairedLayers: repairedRemaining,
              fallbackFrom: "Gemini 3.5 Flash-Lite"
            };
            provider = "Gemini 3.5 Flash-Lite + Groq GPT-OSS 120B (reparación geométrica dirigida)";
            validationError = validateShots(parsed.shots, story);
          }
          if (validationError) {
            const stillInvalid = buildGeometryRepairTargets(parsed.shots);
            throw new Error("La reparación dirigida dejó geometría inválida: " + validationError +
              "; remainingTargets=" + JSON.stringify(summarizeRepairTargets(stillInvalid)));
          }
        }
        directorOutputSummary = (Array.isArray(parsed.shots) ? parsed.shots : []).slice(0, 2).map(shot => ({
          shot_id: clean(shot?.shot_id, 80), scene_index: shot?.scene_index, start_seconds: shot?.start_seconds, end_seconds: shot?.end_seconds,
          layer_ids: (Array.isArray(shot?.layers) ? shot.layers : []).map(layer => clean(layer?.id, 40)),
          character_parts: (Array.isArray(shot?.layers) ? shot.layers : []).map(layer => ({
            id: clean(layer?.id, 40), role: clean(layer?.role, 40), character_id: clean(layer?.character_id, 80),
            part_id: clean(layer?.part_id, 40), parent_part_id: clean(layer?.parent_part_id, 40),
            path_length: String(layer?.path_d ?? "").length, path_tail: String(layer?.path_d ?? "").slice(-18)
          })),
          animation_targets: (Array.isArray(shot?.animation_steps) ? shot.animation_steps : []).map(step => clean(step?.target_id, 40))
        }));
        provider = "Gemini 3.5 Flash-Lite (reparación geométrica del plan Groq)";
      }
    } catch (error) {
      const fallbackStatus = Number(error?.status || 0);
      const fallbackMessage = String(error?.message || "Error del respaldo Gemini").slice(0, 240);
      console.warn("[JAI][Scene Director] Groq produjo un plan inválido y Gemini no pudo repararlo:", fallbackMessage, "validación Groq:", providerValidationError, "metadatos Gemini:", JSON.stringify(geminiResponseMeta));
      if (fallbackStatus === 429) {
        return res.status(429).json({
          error: "El plan de Groq necesitaba reparación y el motor gratuito Gemini alcanzó su cuota temporal. No se realizará ningún cobro; conserva tu proyecto y vuelve a intentarlo cuando se renueve la cuota.",
          diagnosticCode: "FREE_QUOTA_EXHAUSTED",
          retryAfterSeconds: Number(error?.retryAfterSeconds) || null,
          checkpointPreserved: true,
          providerFailures: [groqFailure, { status: fallbackStatus, message: fallbackMessage, retryAfterSeconds: Number(error?.retryAfterSeconds) || null }].filter(Boolean)
        });
      }
      if (failClosedValidation) {
        return res.status(502).json({
          error: "El plan de IA no supera la validación estructural: " + String(providerValidationError || fallbackMessage),
          diagnosticCode: "SCENE_DIRECTOR_INVALID_SHOTS",
          provider,
          fallback_mode: false,
          checkpointPreserved: true,
          providerFailures: [groqFailure, { status: fallbackStatus || 502, message: fallbackMessage }].filter(Boolean),
          groqResponseMeta, geminiResponseMeta, directorOutputSummary, validationError: providerValidationError
        });
      }
      const localShots = buildLocalFallbackShots(topic, script, story);
      applyMinimumVisibleActionMotion(localShots);
      const localValidationError = validateShots(localShots, story, { requireNarrativeCharacter: false });
      if (localValidationError) {
        return res.status(502).json({
          error: "El plan vectorial no superó la validación y el respaldo local tampoco: " + localValidationError + ". No se exportará una animación incompleta.",
          diagnosticCode: "SCENE_DIRECTOR_FALLBACK_FAILED",
          provider: "Director vectorial local (sin IA)",
          fallbackReason: fallbackReason || "provider_repair_unavailable",
          providerFailures: [groqFailure, geminiFailure, { status: fallbackStatus, message: fallbackMessage }].filter(Boolean),
          groqResponseMeta, geminiResponseMeta, directorOutputSummary, validationError: providerValidationError
        });
      }
      output = JSON.stringify({ shots: localShots });
      parsed = parseDirectorOutput(output, story);
      validationError = validateShots(parsed?.shots, story);
      provider = "Director vectorial local (sin IA)";
      fallbackMode = true;
      fallbackReason = "provider_repair_unavailable";
      geminiFailure = { status: fallbackStatus, message: fallbackMessage };
      console.warn("[JAI][Scene Director] Se activa el plan local validado tras fallar la reparación IA:", fallbackMessage);
    }
  }
  if (!parsed && !fallbackMode) {
    const localShots = buildLocalFallbackShots(topic, script, story);
    applyMinimumVisibleActionMotion(localShots);
    const localValidationError = validateShots(localShots, story, { requireNarrativeCharacter: false });
    if (localValidationError) {
      return res.status(502).json({
        error: "La respuesta de IA fue inválida y el respaldo local tampoco superó la validación: " + localValidationError,
        diagnosticCode: "SCENE_DIRECTOR_FALLBACK_FAILED",
        checkpointPreserved: true,
        providerFailures: [groqFailure, geminiFailure].filter(Boolean),
        groqResponseMeta, geminiResponseMeta, validationError: providerValidationError
      });
    }
    output = JSON.stringify({ shots: localShots });
    parsed = parseDirectorOutput(output, story);
    provider = "Director vectorial local (sin IA)";
    fallbackMode = true;
    fallbackReason = "invalid_provider_json";
    validationError = parsed ? validateShots(parsed.shots, story, { requireNarrativeCharacter: false }) : "No se pudo interpretar el respaldo local.";
    console.warn("[JAI][Scene Director] Respuesta IA inválida; se entrega respaldo local explícitamente identificado:", fallbackReason);
  }
  if (!parsed) return res.status(502).json({
    error: "El director de escenas no devolvió JSON válido.",
    diagnosticCode: "SCENE_DIRECTOR_INVALID_JSON",
    provider, providerFailures: [groqFailure, geminiFailure].filter(Boolean),
    groqResponseMeta, geminiResponseMeta,
    outputLength: String(output || "").length,
    outputPreview: String(output || "").slice(0, 220),
    outputTail: String(output || "").slice(-220)
  });
  // Repairs from either provider can replace the original shot objects. Reapply the semantic
  // single-subject contract at the final boundary so no repaired plan bypasses normalization.
  normalizeSubjectRoleCardinality(parsed?.shots);
  validationError = validateShots(parsed?.shots, story, { requireNarrativeCharacter: !fallbackMode });
  const shots = parsed?.shots;
  if (validationError) {
    const diagnostics = provider.startsWith("Groq") ? " Groq finish_reason=" + String(groqResponseMeta?.finishReason || "unknown") + ", completion_tokens=" + String(groqResponseMeta?.completionTokens ?? "unknown") + ", total_tokens=" + String(groqResponseMeta?.totalTokens ?? "unknown") + "." : "";
    const sceneDiagnostics = (Array.isArray(shots) ? shots : []).slice(0, 2).map(shot => ({
      shot_id: clean(shot?.shot_id, 80),
      layer_count: Array.isArray(shot?.layers) ? shot.layers.length : 0,
      layers: (Array.isArray(shot?.layers) ? shot.layers : []).map(layer => ({
        id: clean(layer?.id, 40), role: clean(layer?.role, 40), character_id: clean(layer?.character_id, 80),
        part_id: clean(layer?.part_id, 40), parent_part_id: clean(layer?.parent_part_id, 40),
        path_length: String(layer?.path_d ?? "").length, path_tail: String(layer?.path_d ?? "").slice(-18)
      })),
      animation_targets: (Array.isArray(shot?.animation_steps) ? shot.animation_steps : []).map(step => clean(step?.target_id, 40)),
      animation_actions: (Array.isArray(shot?.animation_steps) ? shot.animation_steps : []).map(step => ({
        target_id: clean(step?.target_id, 40), action: clean(step?.action, 180),
        from_transform: step?.from_transform || null, to_transform: step?.to_transform || null
      }))
    }));
    return res.status(502).json({ error: validationError + diagnostics, diagnosticCode: "SCENE_DIRECTOR_INVALID_SHOTS", sceneDiagnostics,
      provider, providerFailures: [groqFailure, geminiFailure].filter(Boolean), groqResponseMeta, geminiResponseMeta, directorOutputSummary, parseDiagnostics,
      outputLength: String(output || "").length, outputPreview: String(output || "").slice(0, 1200), outputTail: String(output || "").slice(-600),
      validationError: providerValidationError, fallbackReason });
  }
  const normalized = shots.map((shot, index) => ({
    ...shot, shot_id: clean(shot.shot_id, 80) || "shot-" + String(index + 1).padStart(2, "0"), style_profile_id: styleProfile.id,
    scene_index: Number(shot.scene_index), start_seconds: Number(shot.start_seconds), end_seconds: Number(shot.end_seconds),
    background_color: clean(shot.background_color, 16),
    layers: shot.layers.map((layer, layerIndex) => ({
      id: clean(layer?.id, 60) || "layer-" + (layerIndex + 1), description: clean(layer?.description, 260), role: clean(layer?.role, 120), character_id: clean(layer?.character_id, 80), part_id: clean(layer?.part_id, 80), parent_part_id: clean(layer?.parent_part_id, 80),
      path_d: layer.path_d.trim(), fill: clean(layer.fill, 16), stroke: clean(layer.stroke, 16), stroke_width: Number(layer.stroke_width),
      pivot_x: Number(layer.pivot_x), pivot_y: Number(layer.pivot_y),
      geometry_autocorrected: layer.geometry_autocorrected === true,
      geometry_correction_reason: clean(layer.geometry_correction_reason, 120) || null
    })),
    animation_steps: shot.animation_steps.map(step => ({
      target_id: clean(step?.target_id, 60), action: clean(step?.action, 180), from_state: clean(step?.from_state, 140), to_state: clean(step?.to_state, 140),
      start_progress: Number(step.start_progress), end_progress: Number(step.end_progress),
      from_transform: Object.fromEntries(["x", "y", "rotation", "scale", "opacity"].map(key => [key, Number(step.from_transform[key])])),
      to_transform: Object.fromEntries(["x", "y", "rotation", "scale", "opacity"].map(key => [key, Number(step.to_transform[key])])),
      motion_autocorrected: step.motion_autocorrected === true,
      motion_correction_reason: clean(step.motion_correction_reason, 120) || null
    }))
  }));
  const rigValidationError = validateCharacterRigContinuity(normalized);
  if (rigValidationError) {
    const savedPlan = Array.isArray(shot_plan);
    return res.status(savedPlan ? 400 : 502).json({
      error: rigValidationError,
      diagnosticCode: savedPlan ? "SAVED_SHOT_PLAN_INVALID" : "SCENE_DIRECTOR_INVALID_RIG"
    });
  }
  normalized.forEach(shot => { shot.narration_sync = buildNarrationSync(shot); });
  const characterBible = buildCharacterBible(normalized);
  const reusableRigs = buildReusableRigs(normalized);
  const sceneContracts = normalized.map((shot, index) => normalizeLegacyShot(shot, index));
  const sceneReadiness = sceneContracts.map(getSceneReadiness);
  return res.status(200).json({ shots: normalized, scene_contracts: sceneContracts, visual_engine_status: "vector_preview_only", cinematic_ready: sceneReadiness.every(item => item.cinematic_ready), scene_readiness: sceneReadiness, character_bible: characterBible, reusable_rigs: reusableRigs,
    narration_sync_validated: normalized.every(shot => shot.narration_sync.every(event => event.start_seconds >= shot.start_seconds - 0.01 && event.end_seconds <= shot.end_seconds + 0.01)),
    shot_count: normalized.length, conceptual_scene_count: story.length, provider, fallback_mode: fallbackMode, fallback_reason: fallbackReason,
    repair_mode: visualRepairMode, repair_feedback_applied: visualRepairMode ? repair_feedback.map(item => String(item.shot_id)) : [],
    character_rig_repair_applied: characterRigRepairApplied,
    fallback_notice: fallbackMode ? "Modo de continuidad local gratuito: plan vectorial simbólico y simplificado; no equivale a una dirección generada por IA." : null,
    style_profile_id: styleProfile.id, style_profile_label: styleProfile.label, animation_plan_validated: true, vector_preview_ready: true, animation_ready: false,
    provider_failures: [groqFailure, geminiFailure].filter(Boolean),
    providerFailures: [groqFailure, geminiFailure].filter(Boolean), groqResponseMeta, geminiResponseMeta, directorOutputSummary, parseDiagnostics, outputPreview: String(output || "").slice(0, 220), outputTail: String(output || "").slice(-160), validationError: providerValidationError, fallbackReason });
}
