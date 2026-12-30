import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const editorial = await readFile(new URL("../api/generate.js", import.meta.url), "utf8");
const director = await readFile(new URL("../api/direct-scenes.js", import.meta.url), "utf8");
const style = await readFile(new URL("../api/visual-style-profiles.js", import.meta.url), "utf8");

assert.match(editorial, /nunca afirmes que exceder el tiempo de microondas contamina automáticamente el vegetal/i);
assert.match(editorial, /Separa explícitamente el deterioro de calidad .* de los peligros microbiológicos/i);
assert.match(editorial, /contaminación cruzada/i);
assert.match(editorial, /calentamiento desigual o puntos fríos/i);
assert.match(editorial, /el microondas no esteriliza por defecto/i);
assert.match(editorial, /No inventes umbrales de tiempo universales/i);
assert.match(editorial, /No inventes nombres de botones, pantallas, permisos/i);
assert.match(editorial, /Android\/iPhone/i);
assert.match(editorial, /Nunca dibujes una interfaz falsa como si fuera la real/i);
assert.match(director, /software|tutoriales digitales/i);
assert.match(style, /heat damage, spoilage and microbial cross-contamination/i);
assert.match(style, /resulting screen state/i);

// Runs in the branch validation workflow; it does not invoke providers or deployments.
console.log("Domain factual guardrails: microwave overcooking vs microbial contamination and truthful novice app tutorials: PASS");
