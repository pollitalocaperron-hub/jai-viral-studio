import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../api/direct-scenes.js", import.meta.url), "utf8");
const profileSource = await readFile(new URL("../api/visual-style-profiles.js", import.meta.url), "utf8");

assert.match(source, /resolveVisualStyleProfile\(style_profile_id, topic, script\)/);
assert.match(source, /styleProfile\.prompt/);
assert.match(source, /tutoriales digitales, dispositivo, pantalla, controles y respuesta de la interfaz/i);
assert.match(source, /historia, personas, objetos y entornos de época/i);
assert.match(source, /temas abstractos, diagramas y metáforas visuales/i);
assert.match(source, /No conviertas todos los temas en cocina, naturaleza o tecnología/i);
assert.match(source, /Esta regla no obliga a introducir personas en tutoriales de interfaz/i);
assert.doesNotMatch(source, /cabeza y rostro en y=90\.\.420; torso en y=360\.\.760; zona de trabajo/i);
assert.doesNotMatch(source, /En cocina prioriza ingredientes, tabla, cuchillo, sartén/i);
assert.match(profileSource, /exact control being tapped/i);
assert.match(profileSource, /older or novice learner/i);
assert.match(profileSource, /microbial cross-contamination/i);
assert.match(profileSource, /A camera move or particle burst alone never counts/i);

console.log("Scene director topic adaptation: software tutorials, food safety, science, history, abstract topics and conditional character staging: PASS");
