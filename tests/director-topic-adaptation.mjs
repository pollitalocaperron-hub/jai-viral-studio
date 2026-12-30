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
assert.match(source, /la acción debe poder verse literalmente y corresponder al dominio/i);
assert.match(source, /una persona toca un control y cambia la pantalla/i);
assert.match(source, /una molécula atraviesa un canal/i);
assert.match(source, /un dato se actualiza en un gráfico/i);
assert.match(source, /visual_prompt_en debe tener entre 35 y 45 palabras en inglés: esta es la única longitud válida/i);
assert.match(source, /Cada entidad principal debe ser suficientemente grande para reconocerse en un teléfono/i);
assert.doesNotMatch(source, /visual_prompt_en en 20–30/);
assert.doesNotMatch(source, /mano toma el salero, granos caen sobre la carne, espátula entra bajo la hamburguesa/i);
assert.doesNotMatch(source, /Cada ingrediente importante debe ocupar al menos 0\.4%/);
assert.doesNotMatch(source, /Una tabla\/encimera debe ocupar al menos 2%/);
assert.doesNotMatch(source, /cabeza y rostro en y=90\.\.420; torso en y=360\.\.760; zona de trabajo/i);
assert.doesNotMatch(source, /En cocina prioriza ingredientes, tabla, cuchillo, sartén/i);
assert.match(profileSource, /exact control being tapped/i);
assert.match(profileSource, /older or novice learner/i);
assert.match(profileSource, /microbial cross-contamination/i);
assert.match(profileSource, /A camera move or particle burst alone never counts/i);

console.log("Scene director topic adaptation: software tutorials, food safety, science, history, abstract topics and conditional character staging: PASS");
