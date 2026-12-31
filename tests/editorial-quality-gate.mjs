import assert from "node:assert/strict";
import { assessEditorialProduction } from "../api/editorial-quality-gate.js";
import { buildLocalEditorialPlan } from "../api/local-editorial-fallback.js";
const fallback=buildLocalEditorialPlan({topic:"Historia de la imprenta",duration:"30–45 segundos"});
const fallbackGate=assessEditorialProduction({topic:"Historia de la imprenta",plan:fallback});
assert.equal(fallbackGate.ready,false);
assert.ok(fallbackGate.issues.some(issue=>/editor local|contingencia/i.test(issue)));
assert.ok(fallbackGate.issues.some(issue=>/términos concretos/i.test(issue)));
const good={script:"La imprenta de tipos móviles transformó la circulación de los libros. Gutenberg reunió piezas metálicas reutilizables, tinta espesa y una prensa adaptada. Cada letra podía ordenarse para formar una página, entintarse y transferirse al papel mediante presión. Después las piezas se desmontaban y volvían a utilizarse. El cambio decisivo no fue una máquina aislada: fue combinar tipos, tinta, papel y un método repetible que aceleró la copia de textos. Así más lectores pudieron acceder a obras que antes requerían copistas. La producción se organizó en talleres donde los impresores componían páginas, corregían pruebas y repetían tiradas. La técnica también facilitó conservar textos y difundir debates entre ciudades. Su impacto dependió de redes comerciales, alfabetización, lenguas y decisiones editoriales, no únicamente de la velocidad de la prensa.",research_brief:["Los tipos móviles permitían reutilizar caracteres metálicos.","La tinta espesa se aplicaba sobre las caras en relieve.","La prensa transfería la tinta al papel mediante presión.","La composición y corrección se organizaban en talleres."],research_sources:[{id:"S1",title:"The printing press and early modern communication",url:"https://doi.org/10.1234/example",abstract:"Movable type and printing workshops transformed book production and circulation."}],fact_audit:[{claim:"Los tipos móviles podían reutilizarse para componer nuevas páginas.",status:"respaldo directo",source_ids:["S1"],evidence:"El resumen describe el uso de tipos móviles."}],story:[
 {objective:"Tipos móviles",teaching_point:"Las letras metálicas individuales se ordenan para formar líneas reutilizables.",visual_subject:"Tipos metálicos individuales",visual_action:"Las letras se colocan en una galera formando una línea."},
 {objective:"Entintado",teaching_point:"La tinta espesa cubre las caras elevadas de los tipos.",visual_subject:"Rodillo y tinta sobre tipos",visual_action:"El rodillo distribuye tinta sobre las letras en relieve."},
 {objective:"Prensado",teaching_point:"La prensa aplica presión uniforme para transferir tinta al papel.",visual_subject:"Prensa de tornillo y hoja",visual_action:"El plato desciende y presiona la hoja contra los tipos."},
 {objective:"Reutilización",teaching_point:"Los tipos se desmontan y se reorganizan para imprimir otra página.",visual_subject:"Tipos desmontados en cajas",visual_action:"Las letras regresan a compartimentos para componer otra página."}
]};
const goodGate=assessEditorialProduction({topic:"Historia de la imprenta",plan:good});
assert.equal(goodGate.ready,true,JSON.stringify(goodGate.issues));
const unsourced=structuredClone(good);unsourced.research_sources=[];unsourced.fact_audit=[{claim:"Afirmación sin fuente",status:"conocimiento general",source_ids:[]}];
assert.equal(assessEditorialProduction({topic:"Historia de la imprenta",plan:unsourced}).ready,false,"A plan without selected research sources must not be production-ready.");
const unaudited=structuredClone(good);unaudited.fact_audit=[];
assert.equal(assessEditorialProduction({topic:"Historia de la imprenta",plan:unaudited}).ready,false,"A plan without a claim audit must not be production-ready.");
const repetitive=structuredClone(good);repetitive.story[3].visual_action=repetitive.story[2].visual_action;repetitive.story[3].teaching_point=repetitive.story[2].teaching_point;
assert.equal(assessEditorialProduction({topic:"Historia de la imprenta",plan:repetitive}).ready,false);
const unrelated=structuredClone(good);unrelated.script=unrelated.script.replace(/imprenta/gi,"universo");unrelated.story=unrelated.story.map(scene=>Object.fromEntries(Object.entries(scene).map(([key,value])=>[key,typeof value==="string"?value.replace(/imprenta|tipos metálicos|rodillo|prensa|papel/gi,"universo y galaxias"):value])));
assert.equal(assessEditorialProduction({topic:"Historia de la imprenta",plan:unrelated}).ready,false);
console.log("PASS: editorial readiness blocks generic fallback, off-topic narration and repeated scenes while accepting a topic-specific causal story.");
