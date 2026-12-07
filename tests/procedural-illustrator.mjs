import assert from "node:assert/strict";
import { buildProceduralIllustration } from "../jai-procedural-illustrator.js";

const cases=[
  [{subject:"Router Wi-Fi y señal inalámbrica",on_screen_text:"La señal viaja"}, "router"],
  [{subject:"Laptop y programación de software",on_screen_text:"Código"}, "laptop"],
  [{subject:"Aplicación móvil en smartphone",on_screen_text:"Tu teléfono"}, "phone"],
  [{subject:"Centro de datos con servidores",on_screen_text:"Datos"}, "server"],
  [{subject:"Red de nodos conectados",on_screen_text:"Conexiones"}, "network"],
  [{subject:"Concepto científico no clasificado",on_screen_text:"Una idea"}, "concept"]
];
for(const [shot,kind] of cases){
  const scene=buildProceduralIllustration(shot);
  assert.equal(scene.kind,kind);
  assert.equal(scene.width,720);
  assert.equal(scene.height,1280);
  assert.equal(scene.aspect_ratio,"9:16");
  assert.equal(scene.layers.length,3);
  assert.deepEqual(scene.layers.map(layer=>layer.role),["environment","subject","title"]);
  for(const layer of scene.layers)assert.match(layer.svg,/id="glow"/,`${layer.role} layer must carry its own filter definitions when rasterized independently`);
  assert.match(scene.svg,/viewBox="0 0 720 1280"/);
  assert.match(scene.svg,/linearGradient/);
}
const hostile=buildProceduralIllustration({subject:"Router",on_screen_text:'<script>alert("x")</script>'});
assert.doesNotMatch(hostile.svg,/<script>/);
assert.match(hostile.svg,/&lt;\/script&gt;/);
console.log("Procedural 2D illustration templates, 9:16 composition, separated layers and XML escaping: PASS");
