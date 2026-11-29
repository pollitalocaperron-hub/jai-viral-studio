const WIDTH = 720;
const HEIGHT = 1280;
const C = Object.freeze({ navy:"#071426", navy2:"#0d2038", panel:"#102945", cyan:"#36DDF4", cyan2:"#8BEFFF", wood:"#95613D", amber:"#F5B65B", white:"#F4F8FF", muted:"#9CB5CC", green:"#57D6AE" });

function escapeXml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[char]));
}
function words(shot) {
  return [shot?.subject,shot?.visual_subject,shot?.visual_action,shot?.visual_state,shot?.setting,shot?.environment,shot?.visual_prompt_en,shot?.on_screen_text,shot?.description].filter(Boolean).join(" ").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"");
}
function svgWrap(content, label="J.A.I. 2D illustration") {
  const sharedFilters=`<defs></defs>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="${escapeXml(label)}">${sharedFilters}${content}</svg>`;
}
function background() {
  return `<defs><linearGradient id="bg" x2="0" y2="1"><stop stop-color="${C.navy2}"/><stop offset="1" stop-color="${C.navy}"/></linearGradient><linearGradient id="wood" x2="1" y2="1"><stop stop-color="#C58A56"/><stop offset="1" stop-color="${C.wood}"/></linearGradient><filter id="glow" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="9" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter><pattern id="grid" width="48" height="48" patternUnits="userSpaceOnUse"><path d="M48 0H0V48" fill="none" stroke="${C.cyan}" stroke-opacity=".09" stroke-width="1"/></pattern></defs><rect width="720" height="1280" fill="url(#bg)"/><rect width="720" height="1280" fill="url(#grid)"/><path d="M-80 900C120 680 230 1110 430 870S680 760 820 890" fill="none" stroke="${C.cyan}" stroke-opacity=".16" stroke-width="5" filter="url(#glow)"/><path d="M0 1040H720" stroke="${C.wood}" stroke-opacity=".35" stroke-width="3"/>`;
}
function titleLayer(title, kicker) {
  const safeTitle=escapeXml(String(title||"IDEA EN MOVIMIENTO").slice(0,72));
  const safeKicker=escapeXml(String(kicker||"J.A.I. · EXPLICACIÓN VISUAL").slice(0,80));
  const lines=safeTitle.match(/.{1,24}(?:\s|$)/g)?.slice(0,3)||[safeTitle];
  return `<g id="editorial-title"><text x="54" y="112" fill="${C.cyan}" font-family="Arial,sans-serif" font-size="19" font-weight="700" letter-spacing="3">${safeKicker.toUpperCase()}</text>${lines.map((line,i)=>`<text x="54" y="${190+i*66}" fill="${C.white}" font-family="Arial,sans-serif" font-size="48" font-weight="800">${line.trim()}</text>`).join("")}<rect x="54" y="400" width="110" height="7" rx="3" fill="${C.cyan}"/></g>`;
}
function laptop() {
  return `<g id="laptop" class="subject"><rect x="174" y="625" width="372" height="242" rx="20" fill="#142E49" stroke="${C.cyan}" stroke-width="7"/><rect x="195" y="646" width="330" height="198" rx="9" fill="#071426"/><path d="M145 875H575L625 929Q630 942 610 946H110Q90 942 96 929Z" fill="#A9BDCE" stroke="${C.white}" stroke-width="4"/><path d="M285 889H435L450 911H270Z" fill="#49647D"/><rect x="225" y="682" width="270" height="12" rx="6" fill="${C.cyan}"/><rect x="225" y="713" width="185" height="8" rx="4" fill="${C.muted}" opacity=".8"/><rect x="225" y="740" width="235" height="8" rx="4" fill="${C.muted}" opacity=".5"/><rect x="225" y="780" width="84" height="42" rx="8" fill="${C.wood}"/><rect x="321" y="780" width="84" height="42" rx="8" fill="${C.cyan}" opacity=".8"/><rect x="417" y="780" width="78" height="42" rx="8" fill="${C.green}" opacity=".8"/></g>`;
}
function router() {
  return `<g id="router" class="subject"><path d="M245 790L280 625Q285 605 305 605H415Q435 605 440 625L475 790Z" fill="#173B58" stroke="${C.cyan}" stroke-width="6"/><rect x="230" y="775" width="260" height="100" rx="26" fill="#D9E5EF" stroke="${C.white}" stroke-width="5"/><path d="M290 777L270 490M430 777L450 490" stroke="${C.white}" stroke-width="13" stroke-linecap="round"/><path d="M220 540Q360 390 500 540M260 590Q360 485 460 590" fill="none" stroke="${C.cyan}" stroke-width="8" stroke-linecap="round" filter="url(#glow)"/><circle cx="310" cy="827" r="9" fill="${C.green}"/><circle cx="360" cy="827" r="9" fill="${C.green}"/><circle cx="410" cy="827" r="9" fill="${C.amber}"/></g>`;
}
function phone() {
  return `<g id="smartphone" class="subject"><rect x="250" y="515" width="220" height="410" rx="34" fill="#C9D7E5" stroke="${C.white}" stroke-width="6"/><rect x="265" y="550" width="190" height="340" rx="16" fill="#0A1B30"/><rect x="285" y="590" width="150" height="16" rx="8" fill="${C.cyan}"/><rect x="285" y="630" width="112" height="9" rx="4" fill="${C.muted}"/><rect x="285" y="655" width="142" height="9" rx="4" fill="${C.muted}" opacity=".65"/><circle cx="360" cy="820" r="43" fill="${C.wood}" stroke="${C.amber}" stroke-width="5"/><path d="M345 820L357 832L380 805" fill="none" stroke="${C.white}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/></g>`;
}
function server() {
  return `<g id="server-rack" class="subject"><rect x="215" y="490" width="290" height="475" rx="18" fill="#102A43" stroke="${C.cyan}" stroke-width="6"/>${[0,1,2,3].map(i=>`<g transform="translate(0 ${i*105})"><rect x="240" y="515" width="240" height="82" rx="10" fill="#183C59" stroke="#47708B" stroke-width="3"/><circle cx="270" cy="555" r="8" fill="${C.green}"/><circle cx="300" cy="555" r="8" fill="${C.cyan}"/><path d="M335 545H445M335 565H420" stroke="${C.muted}" stroke-width="6" stroke-linecap="round"/></g>`).join("")}</g>`;
}
function network() {
  return `<g id="network-diagram" class="subject" fill="none" stroke-linecap="round"><path d="M360 620L190 480M360 620L530 480M360 620L190 800M360 620L530 800" stroke="${C.cyan}" stroke-width="8" filter="url(#glow)"/><circle cx="360" cy="620" r="82" fill="#123653" stroke="${C.white}" stroke-width="6"/><circle cx="190" cy="480" r="58" fill="#173A55" stroke="${C.cyan}" stroke-width="6"/><circle cx="530" cy="480" r="58" fill="#173A55" stroke="${C.cyan}" stroke-width="6"/><circle cx="190" cy="800" r="58" fill="#173A55" stroke="${C.cyan}" stroke-width="6"/><circle cx="530" cy="800" r="58" fill="#173A55" stroke="${C.cyan}" stroke-width="6"/><g fill="${C.white}" stroke="none" font-family="Arial" font-size="28" font-weight="700" text-anchor="middle"><text x="360" y="630">CORE</text><text x="190" y="490">01</text><text x="530" y="490">02</text><text x="190" y="810">03</text><text x="530" y="810">04</text></g></g>`;
}
function abstractObject() {
  return `<g id="concept-object" class="subject"><path d="M360 480L515 570V760L360 850L205 760V570Z" fill="#143753" stroke="${C.cyan}" stroke-width="7"/><path d="M360 480V665L515 570M360 665L205 570M360 665V850" fill="none" stroke="${C.white}" stroke-opacity=".8" stroke-width="5"/><circle cx="360" cy="665" r="38" fill="${C.wood}" stroke="${C.amber}" stroke-width="6"/><path d="M360 415V355M535 665H600M185 665H120" stroke="${C.cyan}" stroke-width="5" stroke-linecap="round"/></g>`;
}

export function buildProceduralIllustration(shot={}) {
  const text=words(shot);
  let kind="concept";
  if(/router|wifi|wi-fi|modem|internet|red inalambrica|wireless/.test(text))kind="router";
  else if(/laptop|computadora|ordenador|pc|portatil|software|codigo|programacion/.test(text))kind="laptop";
  else if(/telefono|smartphone|movil|celular|app|aplicacion/.test(text))kind="phone";
  else if(/servidor|server|centro de datos|datacenter|rack/.test(text))kind="server";
  else if(/red|network|conect|nodos|sistema distribuido/.test(text))kind="network";
  const subjects={router:router(),laptop:laptop(),phone:phone(),server:server(),network:network(),concept:abstractObject()};
  const title=shot?.on_screen_text||shot?.title||shot?.subject||"Una idea en movimiento";
  const kicker=shot?.section_label||shot?.chapter||"J.A.I. · EXPLICACIÓN VISUAL";
  const layers=[
    {id:"environment",role:"environment",z:0,svg:svgWrap(background(),"Fondo tecnológico azul marino")},
    {id:"subject-"+kind,role:"subject",z:20,svg:svgWrap(subjects[kind],"Ilustración vectorial de "+kind)},
    {id:"editorial-title",role:"title",z:30,svg:svgWrap(titleLayer(title,kicker),"Título editorial")}
  ];
  return {engine:"jai-procedural-2d-v1",kind,width:WIDTH,height:HEIGHT,aspect_ratio:"9:16",layers,svg:svgWrap(layers.map(layer=>layer.svg.replace(/^<svg[^>]*>|<\/svg>$/g,"")).join(""),"Escena 2D J.A.I.")};
}

export async function rasterizeProceduralLayer(layer) {
  if(!layer?.svg||typeof createImageBitmap!=="function")throw new Error("No se puede rasterizar la capa en este navegador.");
  const blob=new Blob([layer.svg],{type:"image/svg+xml"});
  const bitmap=await createImageBitmap(blob);
  try{
    const canvas=document.createElement("canvas");canvas.width=WIDTH;canvas.height=HEIGHT;
    const context=canvas.getContext("2d",{alpha:true});if(!context)throw new Error("Canvas 2D no disponible.");
    context.clearRect(0,0,WIDTH,HEIGHT);context.drawImage(bitmap,0,0,WIDTH,HEIGHT);
    const png=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error("No se pudo exportar la capa PNG.")),"image/png"));
    return png;
  }finally{bitmap.close();}
}

export async function renderProceduralIllustration(shot={}) {
  const scene=buildProceduralIllustration(shot);
  const layers=[];
  for(const layer of scene.layers){
    layers.push({...layer,blob:await rasterizeProceduralLayer(layer)});
  }
  return {...scene,layers,rendered:true,source:"procedural-vector"};
}

export async function rasterizeProceduralScene(scene) {
  if(!scene?.svg)throw new Error("La escena procedural no contiene SVG.");
  return rasterizeProceduralLayer({svg:scene.svg});
}
