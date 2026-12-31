import { importOpenverseAsset, importLocalMediaFile, getStoredAsset } from "./jai-visual-asset-store.js";
import { renderProceduralIllustration } from "./jai-procedural-illustrator.js";
import { easeMotionProgress, interpolateMotionTransform, resolveMotionTransform, resolveLayerMotionChain } from "./jai-2d-motion-engine.js";
window.JAI2DMotionEngine = { easeMotionProgress, interpolateMotionTransform, resolveMotionTransform, resolveLayerMotionChain };
import { prepareVisualAsset, prepareVisualSequence, drawPreparedVisualNow, awaitPreparedVisualFrame } from "./jai-media-renderer.js";
window.JAIMediaRenderer = { prepareVisualAsset, prepareVisualSequence, drawPreparedVisualNow, awaitPreparedVisualFrame };
const API_BASE = location.hostname === "pollitalocaperron-hub.github.io" ? "https://jai-viral-studio.vercel.app" : "";
const LIBRARY_KEY = "jai-visual-asset-library-v1";
const $ = id => document.getElementById(id);

function readLibrary() {
  try { const value = JSON.parse(localStorage.getItem(LIBRARY_KEY) || "[]"); return Array.isArray(value) ? value : []; }
  catch { return []; }
}
function saveLibrary(items) {
  localStorage.setItem(LIBRARY_KEY, JSON.stringify(items.slice(0, 120)));
}
function renderLibrary(target) {
  const items = readLibrary();
  target.innerHTML = "";
  const heading = document.createElement("p");
  heading.className = "hint";
  heading.textContent = "Biblioteca local: " + items.length + " candidatos registrados. Los archivos importados se guardan en IndexedDB de este dispositivo.";
  target.append(heading);
  for (const item of items.slice(0, 12)) {
    const row = document.createElement("div");
    row.className = "scene";
    const title = document.createElement("b"); title.textContent = item.title;
    const meta = document.createElement("p"); meta.className = "hint";
    meta.textContent = item.creator + " · licencia " + item.license.toUpperCase();
    const link = document.createElement("a"); link.href = item.source_url; link.target = "_blank"; link.rel = "noopener noreferrer"; link.textContent = "Ver fuente y licencia";
    row.append(title, meta, link); target.append(row);
  }
}
const GENERIC_TERMS = new Set(["the","and","with","from","into","over","under","scene","shot","close","wide","view","background","foreground","cinematic","illustration","illustrated","visual","image","photo","person","people","man","woman","character","showing","standing","looking","using","holding","near","inside","outside","a","an","of","to","in","on","at","by","for","de","la","el","los","las","un","una","con","desde","sobre","entre","persona","personas","escena","toma","fondo","vista","mostrando","usando","medium","centered","cartoon","white","cream","jacket","red","scarf","right","arm","reaching","pick","picking","placing","cutting","board","kitchen","countertop","knives","spices","jars","stainless","steel","visible","shallow","depth","field","movement","ground","dolly","overhead","warm","lighting","highlights","metal","wood","textures","continuity","previous","empty","frame","clearly","portrait","depicting","distinct","functional","parts","readable","contours","coherent","scale","balanced","subtle","tracking","bright","glossy","stove","gas","burner","directional","upward","crane","gentle","ambient","soft","leaning","forward","sprinkling","brown","black","cast","iron","glows","orange","gripping","sliding","flipping","sizzling","rises","golden","crust","tip","then","onto","stack","glistens","assembled","same","maintain","preserve","exact","specific","natural","high","quality","professional","photography","composition","camera","lens","focus","focal","length","detail","details","result","physical","state","stage","chef","hand","hat","hot","slice","top"]);
function visualTerms(value) {
  return String(value || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").match(/[a-z0-9]{3,}/g)?.filter(word=>!GENERIC_TERMS.has(word)) || [];
}
async function autoAssignShotAssets(shots) {
  const list=Array.isArray(shots)?shots:[];
  const report={provider:"Openverse / Wikimedia Commons · recursos originales",attempted:0,assigned:0,failed:0,skipped:0,errors:[]};
  const usedAssetIds=new Set();
  const pending=[];
  // Search metadata sequentially to preserve deterministic unique-asset selection.
  // Download and decode the selected originals concurrently: a slow Commons host
  // must not serialize every shot behind the previous image's 30-second timeout.
  for(let index=0;index<list.length;index++){
    const shot=list[index],shotId=String(shot?.shot_id||"");
    if(!shotId||window.jaiVisualAssignments?.[shotId]?.prepared||window.jaiVisualAssignments?.[shotId]?.preparedLayers?.length===3){report.skipped++;continue;}
    // Prefer explicit semantic fields over the long stylistic prompt. Otherwise
    // generic words such as "editorial", "portrait" or "cinematic" dominate the
    // query and return attractive but unrelated stock imagery.
    const subjectTerms=[...new Set(visualTerms([shot.subject,shot.visual_subject,shot.visual_state,shot.visual_prompt_en].filter(Boolean).join(" ")))];
    const actionTerms=[...new Set(visualTerms([shot.visual_action,shot.teaching_point,shot.setting,shot.environment].filter(Boolean).join(" ")))];
    const terms=[...new Set([...subjectTerms.slice(0,5),...actionTerms.slice(0,2)])];
    const query=terms.slice(0,8).join(" ");
    if(subjectTerms.length<1||query.length<3){report.failed++;report.errors.push({shot_id:shotId,message:"La toma no contiene un sujeto concreto para buscar material visual real."});continue;}
    report.attempted++;
    try{
      const response=await fetch(API_BASE+"/api/search-visual-assets",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({query}),signal:AbortSignal.timeout(45000)});
      if(!response.ok)throw new Error("búsqueda HTTP "+response.status);
      const data=await response.json();
      const ranked=(Array.isArray(data.assets)?data.assets:[]).map(asset=>{
        const titleTerms=new Set(visualTerms([asset.title,asset.attribution,asset.description].filter(Boolean).join(" ")));
        const subjectHits=subjectTerms.filter(term=>titleTerms.has(term)).length;
        const actionHits=actionTerms.filter(term=>titleTerms.has(term)).length;
        const subjectScore=subjectHits/Math.max(1,Math.min(2,subjectTerms.length));
        const actionScore=actionHits/Math.max(1,Math.min(2,actionTerms.length));
        return {asset,score:subjectScore*.8+actionScore*.2,subjectHits};
      }).sort((a,b)=>b.score-a.score);
      const match=ranked.find(item=>item.subjectHits>=1&&item.score>=0.4&&!usedAssetIds.has(item.asset.id)&&["cc0","pdm","by"].includes(String(item.asset.license||"").toLowerCase()));
      if(!match)throw new Error("No se encontró una imagen original con coincidencia suficiente del sujeto y licencia comercial compatible.");
      usedAssetIds.add(match.asset.id);
      pending.push({shotId,asset:match.asset});
    }catch(error){report.failed++;report.errors.push({shot_id:shotId,message:String(error?.message||error).slice(0,220)});}
  }
  const imported=await Promise.all(pending.map(async item=>{
    try{
      const stored=await importOpenverseAsset(item.asset);
      const prepared=await prepareVisualAsset(stored);
      if(prepared.source_type!=="image"||!prepared.image)throw new Error("El archivo original no se pudo decodificar como imagen.");
      return {...item,stored,prepared};
    }catch(error){return {...item,error};}
  }));
  for(const item of imported){
    if(item.error){report.failed++;report.errors.push({shot_id:item.shotId,message:String(item.error?.message||item.error).slice(0,220)});continue;}
    document.dispatchEvent(new CustomEvent("jai:visual-asset-ready",{detail:{asset:item.stored,prepared:item.prepared,autoAssignShotId:item.shotId}}));
    const library=readLibrary();
    if(!library.some(entry=>entry.id===item.asset.id))library.unshift(item.asset);
    saveLibrary(library);
    report.assigned++;
  }
  const saved=document.getElementById("jaiAssetSaved");if(saved)renderLibrary(saved);
  return report;
}
async function restoreProceduralLayerAssignments(shots){
 const restored=[],missing=[];
 for(const shot of Array.isArray(shots)?shots:[]){
  const shotId=String(shot?.shot_id||""),ids=Array.isArray(shot?.procedural_layer_asset_ids)?shot.procedural_layer_asset_ids:[];
  if(!shotId||ids.length!==3)continue;
  const records=await Promise.all(ids.map(id=>getStoredAsset(String(id))));
  if(records.some(record=>!record?.blob)){missing.push(shotId);continue;}
  const roles=["environment","subject","title"],preparedLayers=[];
  for(let index=0;index<records.length;index++){
   const asset=records[index];
   if(!String(asset.mime_type||asset.blob.type).startsWith("image/"))throw new Error("La capa "+roles[index]+" de "+shotId+" no es una imagen.");
   const prepared=await prepareVisualAsset(asset);
   preparedLayers.push({id:roles[index],role:roles[index],z:[0,20,30][index],asset,prepared});
  }
  const asset={asset_id:"procedural-"+shotId,title:"Ilustración procedural 2D · "+shotId,mime_type:"image/png",sha256:preparedLayers.map(layer=>layer.asset.sha256)};
  document.dispatchEvent(new CustomEvent("jai:visual-asset-ready",{detail:{asset,preparedLayers,autoAssignShotId:shotId,visualProducer:"procedural-2d-layer-stack-restored"}}));
  restored.push(shotId);
 }
 return {restored,missing};
}

async function restoreRealImageAssignments(shots){
 const restored=[],missing=[];
 for(const shot of Array.isArray(shots)?shots:[]){
  const shotId=String(shot?.shot_id||""),assetId=String(shot?.visual_asset_id||"");
  if(!shotId||!assetId||shot.visual_source_type!=="image")continue;
  try{
   const asset=await getStoredAsset(assetId);
   if(!asset?.blob){missing.push(shotId);continue;}
   const prepared=await prepareVisualAsset(asset);
   if(prepared.source_type!=="image"||!prepared.image){missing.push(shotId);continue;}
   document.dispatchEvent(new CustomEvent("jai:visual-asset-ready",{detail:{asset,prepared,autoAssignShotId:shotId}}));
   restored.push(shotId);
  }catch(error){missing.push(shotId);}
 }
 return {restored,missing};
}
window.JAIAutoVisualAssets={assignShotAssets:autoAssignShotAssets,restoreProceduralLayerAssignments,restoreRealImageAssignments};
document.dispatchEvent(new Event("jai:visual-asset-store-ready"));
function init() {
  const studio = $("visualStudio");
  if (!studio || $("jaiAssetLibrary")) return;
  const panel = document.createElement("section");
  panel.className = "scene";
  panel.id = "jaiAssetLibrary";
  panel.innerHTML = '<b>Biblioteca de recursos visuales · Openverse</b><p class="hint">Busca fotografías e ilustraciones con licencias abiertas. Importa originales con SHA-256 o añade archivos propios de imagen/vídeo; después asígnalos a una toma. Se conservan localmente en IndexedDB.</p><div class="row" style="gap:8px;flex-wrap:wrap"><input id="jaiAssetQuery" maxlength="180" placeholder="Ej. router Wi-Fi, fibra óptica, bosque" aria-label="Buscar recursos visuales"><button class="secondary" id="jaiAssetSearch" type="button">Buscar recursos</button></div><label class="hint" for="jaiLocalMediaFile">Importar archivo local (imagen o vídeo, máximo 24 MB)</label><input id="jaiLocalMediaFile" type="file" accept="image/png,image/jpeg,image/webp,video/mp4,video/webm" multiple><div class="hint" id="jaiAssetStatus" role="status">Los resultados se pueden revisar y guardar en la biblioteca local.</div><div id="jaiAssetResults" style="display:grid;gap:9px;margin-top:10px"></div><div id="jaiAssetSaved" style="display:grid;gap:8px;margin-top:12px"></div>';
  const visualScenes = $("visualScenes");
  if (visualScenes) visualScenes.insertAdjacentElement("beforebegin", panel); else studio.append(panel);
  const input = $("jaiAssetQuery"), button = $("jaiAssetSearch"), status = $("jaiAssetStatus"), results = $("jaiAssetResults"), saved = $("jaiAssetSaved");
  const localFile = $("jaiLocalMediaFile");
  localFile.addEventListener("change", async () => {
    const files = [...(localFile.files || [])]; if (!files.length) return;
    status.textContent = "Importando archivo(s) local(es) y comprobando integridad…";
    try {
      if (files.length > 1) {
        if (files.some(file => !String(file.type).startsWith("image/"))) throw new Error("Una secuencia debe contener solo imágenes.");
        const stored = await Promise.all(files.map(importLocalMediaFile));
        const prepared = await prepareVisualSequence(stored);
        const asset = { asset_id: "sequence-" + stored.map(item => item.sha256.slice(0, 8)).join("-"), title: "Secuencia · " + stored.length + " fotogramas", mime_type: "image_sequence", sha256: stored.map(item => item.sha256) };
        document.dispatchEvent(new CustomEvent("jai:visual-asset-ready", { detail: { asset, prepared } }));
        status.textContent = "Secuencia de " + stored.length + " imágenes importada, decodificada y guardada en IndexedDB.";
      } else {
        const stored = await importLocalMediaFile(files[0]);
        const prepared = await prepareVisualAsset(stored);
        document.dispatchEvent(new CustomEvent("jai:visual-asset-ready", { detail: { asset: stored, prepared } }));
        status.textContent = "Archivo local decodificado y guardado en IndexedDB. SHA-256: " + stored.sha256;
      }
    } catch (error) { status.textContent = "No se pudo importar el archivo: " + (error?.message || "error de formato"); }
    finally { localFile.value = ""; }
  });
  renderLibrary(saved);
  button.addEventListener("click", async () => {
    const query = input.value.trim();
    if (query.length < 3) { status.textContent = "Escribe al menos 3 caracteres."; return; }
    button.disabled = true; status.textContent = "Consultando Openverse…"; results.replaceChildren();
    try {
      const response = await fetch(API_BASE + "/api/search-visual-assets", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "No se pudo buscar.");
      status.textContent = data.assets.length + " candidatos encontrados para «" + query + "». Revisa cada licencia antes de usarlo.";
      for (const asset of data.assets) {
        const card = document.createElement("article"); card.className = "scene";
        const image = document.createElement("img"); image.src = asset.thumbnail; image.alt = asset.title; image.loading = "lazy";
        image.style.cssText = "width:100%;max-height:180px;object-fit:contain;background:#071326;border-radius:8px";
        const title = document.createElement("b"); title.textContent = asset.title;
        const meta = document.createElement("p"); meta.className = "hint"; meta.textContent = asset.creator + " · " + asset.license.toUpperCase() + (asset.license_version ? " " + asset.license_version : "");
        const source = document.createElement("a"); source.href = asset.source_url; source.target = "_blank"; source.rel = "noopener noreferrer"; source.textContent = "Abrir fuente y revisar condiciones";
        const save = document.createElement("button"); save.type = "button"; save.className = "secondary"; save.textContent = "Importar archivo original";
        save.addEventListener("click", async () => {
          save.disabled = true; save.textContent = "Descargando y verificando…";
          try {
            const stored = await importOpenverseAsset(asset);
            const prepared = await prepareVisualAsset(stored);
            const library = readLibrary();
            if (!library.some(item => item.id === asset.id)) library.unshift(asset);
            saveLibrary(library); renderLibrary(saved);
            document.dispatchEvent(new CustomEvent("jai:visual-asset-ready", { detail: { asset: stored, prepared } }));
            save.textContent = "Importado · listo para asignar";
            status.textContent = "Archivo original guardado localmente, decodificado y verificado con SHA-256. Asigna la toma en el panel de producción.";
          } catch (error) {
            save.disabled = false; save.textContent = "Reintentar importación";
            status.textContent = "No se pudo importar este original: " + (error?.message || "error CORS o archivo no válido");
          }
        });
        card.append(image, title, meta, source, save); results.append(card);
      }
      if (!data.assets.length) status.textContent += " No se devolvieron resultados con metadatos/licencias válidos.";
    } catch (error) { status.textContent = error.message || "Error al consultar recursos."; }
    finally { button.disabled = false; }
  });
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true }); else init();
