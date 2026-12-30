import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const appSource = fs.readFileSync(path.join(root, "index.html"), "utf8");
const runnerSource = fs.readFileSync(path.join(root, "tests/autonomous-production-runner.mjs"), "utf8");
assert.match(appSource, /function jaiApiUrl\(path\)\{return JAI_REMOTE_RUNNER_ENABLED\?JAI_REMOTE_RECOVERY_BASE\+path:JAI_API_BASE\+path;\}/,
  "Autonomous remote runner must route provider APIs through the isolated development Worker.");
assert.match(runnerSource, /jaiRemoteRecovery=1&jaiRemoteRunner=1/,
  "The seven-stage runner must explicitly enable remote runner mode.");
const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png"
};
const server = http.createServer((req, res) => {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname); }
  catch { res.writeHead(400); res.end("Bad request"); return; }
  const relativePath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const filePath = path.resolve(root, relativePath);
  if (filePath !== root && !filePath.startsWith(root + path.sep)) {
    res.writeHead(403); res.end("Forbidden"); return;
  }
  let stat;
  try { stat = fs.statSync(filePath); }
  catch { res.writeHead(404); res.end("Not found"); return; }
  if (!stat.isFile()) { res.writeHead(404); res.end("Not found"); return; }
  res.writeHead(200, { "content-type": contentTypes[path.extname(filePath)] || "application/octet-stream" });
  fs.createReadStream(filePath).pipe(res);
});

await new Promise((resolve) => server.listen(4173, "127.0.0.1", resolve));
let browser;
try {
  browser = await chromium.launch({ headless: true, args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
  const page = await browser.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("http://127.0.0.1:4173/", { waitUntil: "domcontentloaded" });
  await page.locator("#topic").waitFor();
  await page.waitForFunction(() => typeof writeJaiRecoveryKey === "function" && typeof readJaiRecovery === "function" && typeof deleteJaiRecoveryKey === "function", null, { timeout: 10000 });
  await page.context().grantPermissions(["microphone"], { origin: "http://127.0.0.1:4173" });
  await page.locator("#script").evaluate(element => { element.textContent = "Esta es una prueba de narración local. El micrófono debe grabar y validar el audio sin llamar a ningún proveedor externo."; });
  // The production workspace is revealed after editorial generation; expose that existing panel for this isolated mic test.
  await page.evaluate(() => { document.querySelector("#output").style.display = "block"; document.querySelector("#kokoroStudio").style.display = "block"; document.querySelector("#kokoroStudio").removeAttribute("aria-hidden"); });
  await page.locator("#recordLocalNarration").waitFor({ state: "visible" });
  await page.locator("#recordLocalNarration").click();
  await page.waitForFunction(() => document.querySelector("#stopLocalNarration")?.disabled === false, null, { timeout: 5000 });
  await page.waitForTimeout(1400);
  await page.locator("#stopLocalNarration").click({ force: true });
  await page.waitForFunction(() => document.querySelector("#kokoroStatus")?.textContent.includes("Respaldo local listo:"), null, { timeout: 12000 });
  assert.equal(await page.locator("#downloadNarration").getAttribute("hidden"), null, "A validated local recording must be downloadable.");
  assert.match(await page.locator("#downloadNarration").getAttribute("href"), /^blob:/, "The download must point to the locally recorded blob.");
  assert.match(await page.locator("#downloadNarration").getAttribute("download"), /jai-narracion\.(webm|m4a)/, "Local recording must expose its native audio format.");
  assert.equal((await page.locator("#kokoroAudio").getAttribute("src"))?.startsWith("blob:"), true, "The local recording must be playable in the narration editor.");
  assert.equal(await page.locator("#topic").inputValue(), "", "New sessions must start with an empty topic");
  assert.match(await page.locator("#projects").innerText(), /Todavía no hay proyectos guardados/);

  const result = await page.evaluate(async () => {
    const key = "browser-test:roundtrip";
    const audio = new Blob([new Uint8Array([0, 1, 2, 253, 254, 255])], { type: "audio/wav" });
    const snapshot = {
      savedAt: 1730000000000,
      topic: "Persistencia J.A.I.",
      data: { script: "Prueba de recuperación", story: [{ scene_index: 0 }] },
      images: [{ src: "data:image/png;base64,AA==", sceneIndex: 0 }],
      timeline: [{ id: "scene-1", duration: 4.2 }],
      audio,
      audioDuration: 4.2,
      audioSampleRate: 24000,
      captions: [{ start: 0, end: 1, text: "Hola" }]
    };
    await writeJaiRecoveryKey(key, snapshot);
    const restored = await readJaiRecovery(key);
    const audioBytes = [...new Uint8Array(await restored.audio.arrayBuffer())];
    await deleteJaiRecoveryKey(key);
    const deleted = await readJaiRecovery(key);
    return {
      topic: restored.topic,
      sceneCount: restored.data.story.length,
      imageIndex: restored.images[0].sceneIndex,
      timelineDuration: restored.timeline[0].duration,
      audioType: restored.audio.type,
      audioBytes,
      caption: restored.captions[0].text,
      deleted: deleted === null
    };
  });

  assert.deepEqual(result, {
    topic: "Persistencia J.A.I.",
    sceneCount: 1,
    imageIndex: 0,
    timelineDuration: 4.2,
    audioType: "audio/wav",
    audioBytes: [0, 1, 2, 253, 254, 255],
    caption: "Hola",
    deleted: true
  });
  const firstCheckpoint = await page.evaluate(async () => {
    const checkpoint = {
      version: 1, runId: "first-checkpoint-browser-regression", currentStage: "plan",
      completed: [], outputs: {}, status: "running", updatedAt: new Date().toISOString(),
      context: { topic: "Primer checkpoint" }
    };
    await writeJaiRecoveryKey("latest-production-run", checkpoint);
    const pair = await readJaiRecoveryPair();
    return {
      snapshot: pair.snapshot,
      runId: pair.checkpoint?.runId,
      stage: pair.checkpoint?.currentStage,
      completed: pair.checkpoint?.completed
    };
  });
  assert.equal(firstCheckpoint.snapshot, null, "A first-stage checkpoint must be discoverable even before a full project snapshot exists.");
  assert.equal(firstCheckpoint.runId, "first-checkpoint-browser-regression");
  assert.equal(firstCheckpoint.stage, "plan");
  assert.deepEqual(firstCheckpoint.completed, []);

  const sceneTimes = ["00:00 - 00:09", "00:09 - 00:18", "00:18 - 00:27", "00:27 - 00:36"];
  const beatTimes = Array.from({ length: 12 }, (_, index) => {
    const start = index * 3;
    const end = start + 3;
    return "00:" + String(start).padStart(2, "0") + " - 00:" + String(end).padStart(2, "0");
  });
  const story = sceneTimes.map((time, index) => ({
    scene_index: index,
    time,
    objective: "Explicar el paso " + (index + 1),
    on_screen_text: "Paso " + (index + 1),
    teaching_point: "La idea central de esta escena se demuestra con una relación observable.",
    visual_proof: "La evidencia visual muestra el cambio correspondiente al paso " + (index + 1) + ".",
    visual_subject: "Un modelo científico claramente identificable",
    visual_state: "Estado inicial y resultado distinguibles",
    visual_action: "El modelo cambia de forma progresiva y verificable",
    visual_composition: "Composición vertical centrada con jerarquía visual clara",
    visual_environment: "Entorno de laboratorio limpio y coherente",
    visual_prompt_en: "A highly detailed educational scientific visualization with a clearly identifiable subject, realistic materials, coherent lighting, precise composition, meaningful environmental context, accurate proportions, clean background, strong visual hierarchy, and a single observable transformation that communicates the teaching point without decorative clutter.",
    visual_medium: "Ilustración científica realista",
    animation_type: "Transformación progresiva",
    continuity_anchor: "Mantener el mismo sujeto, escala y paleta visual entre escenas",
    motion_sequence: ["Acercamiento lento al sujeto", "Mostrar el cambio y mantener el resultado"]
  }));
  const retentionMap = beatTimes.map((time, index) => ({
    time,
    new_stimulus: "Nuevo estímulo " + (index + 1),
    narrative_advance: "Avance narrativo " + (index + 1),
    curiosity: "Pregunta que impulsa el siguiente paso",
    visual_action: "Acción visual " + (index + 1),
    on_screen_text: "Paso " + (index + 1)
  }));
  const uiProject = {
    id: "browser-test:ui",
    snapshotKey: "project:browser-test:ui",
    topic: "Proyecto recuperado desde interfaz",
    date: "Prueba automatizada",
    savedAt: 1730000000000,
    notes: "Notas de prueba",
    plan: JSON.stringify({ script: "Guion persistido" }),
    data: {
      category: "Educación",
      angle: "Comprobación de recuperación",
      research_brief: "Resumen persistido",
      causal_chain: "Paso uno → paso dos",
      concept_explanations: "Conceptos guardados",
      fact_audit: "Auditoría pendiente",
      hook: "Hook recuperado",
      script: "Guion persistido",
      story,
      retention_map: retentionMap,
      duration_validation: { within_tolerance: true },
      editorial_warnings: [],
      verification: "Verificación guardada",
      quality_check: "Calidad guardada"
    }
  };
  await page.evaluate(async (project) => {
    const makeFrame = (index) => {
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 640;
      const context = canvas.getContext("2d");
      const gradient = context.createLinearGradient(0, 0, 640, 640);
      gradient.addColorStop(0, ["#12304a", "#244a36", "#4a2c55", "#59432b"][index]);
      gradient.addColorStop(1, ["#2879a0", "#77a95c", "#9a5c91", "#b98b49"][index]);
      context.fillStyle = gradient;
      context.fillRect(0, 0, 640, 640);
      context.fillStyle = "rgba(255,255,255,.85)";
      context.beginPath();
      context.arc(320, 300, 110 + index * 8, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = "rgba(5,15,28,.7)";
      context.fillRect(80, 490, 480, 70);
      return canvas.toDataURL("image/png");
    };
    const makeWav = (seconds, sampleRate) => {
      const sampleCount = seconds * sampleRate;
      const buffer = new ArrayBuffer(44 + sampleCount * 2);
      const view = new DataView(buffer);
      const write = (offset, value) => { for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)); };
      write(0, "RIFF"); view.setUint32(4, 36 + sampleCount * 2, true); write(8, "WAVE");
      write(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
      view.setUint16(22, 1, true); view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
      view.setUint16(32, 2, true); view.setUint16(34, 16, true); write(36, "data"); view.setUint32(40, sampleCount * 2, true);
      for (let i = 0; i < sampleCount; i++) view.setInt16(44 + i * 2, Math.round(Math.sin(2 * Math.PI * 220 * i / sampleRate) * 1800), true);
      return new Blob([buffer], { type: "audio/wav" });
    };
    await writeJaiRecoveryKey(project.snapshotKey, {
      savedAt: project.savedAt,
      topic: project.topic,
      notes: project.notes,
      plan: project.plan,
      data: project.data,
      retentionMap: project.data.retention_map,
      images: project.data.story.map((scene, sceneIndex) => ({ src: makeFrame(sceneIndex), sceneIndex, shot: sceneIndex, time: scene.time })),
      audit: project.data.story.map((scene, scene_index) => ({ scene_index, status: "pass", score: 92, explanation: "La imagen corresponde a la escena y explica el concepto.", issues: [] })),
      timeline: project.data.story.map((scene, index) => ({ id: "scene-" + (index + 1), sceneIndex: index, scene_index: index, visualIndex: index, time: scene.time, on_screen_text: scene.on_screen_text, seconds: 3, transition: "fade" })),
      audio: makeWav(36, 24000),
      audioDuration: 36,
      audioSampleRate: 24000,
      audioEdit: { trimStart: 0, trimEnd: 36, gain: 1 },
      captions: [{ start: 0, end: 1, text: "Subtítulo restaurado" }],
      shotPlan: Array.from({ length: 4 }, (_, sceneIndex) => ({
        shot_id: "browser-test-shot-" + sceneIndex,
        scene_index: sceneIndex,
        start_seconds: sceneIndex * 9,
        end_seconds: (sceneIndex + 1) * 9,
        layers: [],
        animation_steps: [],
        ...(sceneIndex === 0 ? { procedural_layer_asset_ids: ["browser-layer-environment", "browser-layer-subject", "browser-layer-title"] } : {})
      }))
    });
    const mediaDb = await new Promise((resolve, reject) => {
      const request = indexedDB.open("jai-visual-assets-v2", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("media", { keyPath: "asset_id" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const layerRecords = await Promise.all(["#18324a", "#16a6b5", "#f2b66d"].map(async (color, index) => {
      const canvas = document.createElement("canvas");
      canvas.width = 96; canvas.height = 96;
      const context = canvas.getContext("2d");
      context.fillStyle = color; context.fillRect(0, 0, 96, 96);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
      return {
        asset_id: ["browser-layer-environment", "browser-layer-subject", "browser-layer-title"][index],
        blob, mime_type: "image/png", width: 96, height: 96,
        sha256: "fixture-layer-sha256-" + index,
        title: "Browser fixture layer " + index
      };
    }));
    await new Promise((resolve, reject) => {
      const tx = mediaDb.transaction("media", "readwrite");
      for (const record of layerRecords) tx.objectStore("media").put(record);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("No se pudieron guardar las capas fixture."));
    });
    mediaDb.close();
    localStorage.setItem("jaiProjects", JSON.stringify([project]));
  }, uiProject);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Cargar" }).click();
  await page.waitForFunction(() => {
    const status = document.querySelector("#status")?.textContent || "";
    return status.includes("Proyecto restaurado con") || status.includes("No se pudo recuperar el proyecto completo") || status.includes("La sesión cambió") || status.includes("Espera a que termine");
  }, null, { timeout: 15000 });
  const recoveryStatus = await page.locator("#status").innerText();
  assert.match(recoveryStatus, /Proyecto restaurado con/, "Project restore failed: " + recoveryStatus);
  const restoredLayerState = await page.evaluate(() => {
    const assignment = window.jaiVisualAssignments?.["browser-test-shot-0"];
    return {
      count: assignment?.preparedLayers?.length || 0,
      roles: assignment?.preparedLayers?.map(layer => layer.role) || [],
      decoded: assignment?.preparedLayers?.every(layer => layer.prepared?.image?.width === 96 && layer.prepared?.image?.height === 96) || false,
      assetId: assignment?.asset?.asset_id || null
    };
  });
  assert.deepEqual(restoredLayerState, {
    count: 3,
    roles: ["environment", "subject", "title"],
    decoded: true,
    assetId: "procedural-browser-test-shot-0"
  }, "All three IndexedDB-backed procedural layers must be restored and decoded after a full page reload");
  assert.equal(await page.locator("#topic").inputValue(), uiProject.topic);
  assert.equal(await page.locator("#script").innerText(), "Guion persistido");
  assert.equal(await page.locator("#kokoroAudio").isVisible(), true);
  assert.equal(await page.locator('#captionEditor textarea[aria-label="Texto del subtítulo"]').inputValue(), "Subtítulo restaurado", "Recovered subtitle text must be restored into its editable control");
  assert.equal(await page.locator("#timelineTracks .scene").count(), 4, "All four restored storyboard scenes must populate the timeline");
  assert.equal(await page.locator("#mediaTracks .media-track").count(), 3, "Video, narration, and subtitle tracks must be restored");
  assert.equal(await page.locator("#mediaTracks .media-clip.audio").count(), 1, "Narration must appear as an audio clip");
  assert.equal(await page.locator("#mediaTracks .media-clip.subtitle").count(), 1, "Recovered captions must appear on the subtitle track");
  const transitionControl = page.locator('#timelineTracks select[aria-label="Transición del bloque 1"]');
  await transitionControl.selectOption("wipe");
  assert.equal(await transitionControl.inputValue(), "wipe", "A recovered scene transition must remain editable");
  await page.getByRole("button", { name: "Mover bloque 1 después" }).click();
  assert.match(await page.locator("#timelineTracks .scene p").first().innerText(), /Paso 2/, "Reordering must move the complete scene block, including its descriptive content");
  const durationControl = page.locator('#timelineTracks select[aria-label="Duración del bloque 1"]');
  await durationControl.selectOption("1");
  assert.equal(await durationControl.inputValue(), "1", "Timeline duration must remain editable after recovery");
  assert.match(await page.locator("#timelineTracks .scene h4").first().innerText(), /0:00 - 0:01/, "Changing duration must recalculate subsequent timeline timecodes");
  const initialAudioClip = page.locator("#mediaTracks .media-clip.audio");
  assert.equal(await initialAudioClip.count(), 1);
  assert.ok(parseFloat(await initialAudioClip.evaluate(node => node.style.width)) > 99, "The audio clip must occupy the full visual timeline after time-stretching, not use its unadjusted source duration");
  const trimStart = page.locator("#audioTrimStart");
  const trimEnd = page.locator("#audioTrimEnd");
  await trimStart.fill("1");
  await trimStart.dispatchEvent("change");
  await trimEnd.fill("11");
  await trimEnd.dispatchEvent("change");
  assert.equal(await trimStart.inputValue(), "1.0", "Narration trim-in must be editable after recovery");
  assert.equal(await trimEnd.inputValue(), "11.0", "Narration trim-out must be editable after recovery");
  await page.locator("#audioGain").fill("125");
  assert.equal(await page.locator("#audioGainValue").innerText(), "125%", "Narration gain must update the displayed track level");
  await page.locator("#audioTrackOffset").fill("1.5");
  await page.locator("#audioTrackOffset").dispatchEvent("change");
  assert.equal(await page.locator("#audioTrackOffset").inputValue(), "1.5", "Narration offset must remain editable after recovery");
  await trimEnd.fill("2");
  await trimEnd.dispatchEvent("change");
  assert.equal(await page.locator("#renderVideo").isDisabled(), true, "The export gate must immediately block narration trims that cannot fit the timeline safely");
  await trimEnd.fill("11");
  await trimEnd.dispatchEvent("change");
  assert.match(await page.locator("#audioEditStatus").innerText(), /Fragmento: 1\.0–11\.0 s/, "The restored narration trim must be valid and reflected in the editor");
  assert.equal(await page.locator("#renderVideo").isDisabled(), true, "Restoring a valid trim must not bypass missing directed layers or visual approval after recovery");
  assert.match(await page.locator("#renderStatus").innerText(), /Exportación bloqueada:/, "Export remains gated until all production checks pass");
  await page.locator("#subtitleTrackOffset").fill("0.5");
  await page.locator("#subtitleTrackOffset").dispatchEvent("change");
  assert.equal(await page.locator("#subtitleTrackOffset").inputValue(), "0.5", "Subtitle offset must remain editable after recovery");
  const transitionPixelDifference = await page.evaluate(() => {
    const fixtureColors=["#9b5136","#335b78","#56734c","#8a6a9a"];
    jaiSceneImages=fixtureColors.map((color,index)=>{
      const canvas=document.createElement("canvas");canvas.width=360;canvas.height=640;
      const context=canvas.getContext("2d");context.fillStyle=color;context.fillRect(0,0,360,640);
      context.fillStyle="#f1d8ae";context.fillRect(35+index*12,180,190,270);
      return {image:canvas,provider:"Wikimedia Commons test fixture",sourceUrl:"https://commons.wikimedia.org/wiki/File:scene-"+index+".png",license:"cc0"};
    });
    const previous = timelineState.items[0];
    const item = timelineState.items[1];
    item.previousVisualIndex = Number(previous.visualIndex);
    if (item.transition !== "wipe") return 0;
    drawVideoScene(item, Number(item.sceneIndex) || 0, 0.05, -1);
    const early = renderCtx.getImageData(0, 0, 360, 900).data;
    drawVideoScene(item, Number(item.sceneIndex) || 0, 0.5, -1);
    const late = renderCtx.getImageData(0, 0, 360, 900).data;
    let difference = 0;
    for (let i = 0; i < early.length; i += 4) {
      difference += Math.abs(early[i] - late[i]) + Math.abs(early[i + 1] - late[i + 1]) + Math.abs(early[i + 2] - late[i + 2]);
    }
    return difference;
  });
  assert.ok(transitionPixelDifference > 1000000, "The selected wipe transition must visibly composite the previous scene and reveal the next scene");
  const subtitlePixelDifference = await page.evaluate(() => {
    const item = timelineState.items[0];
    const sceneIndex = Number.isInteger(item.sceneIndex) ? item.sceneIndex : 0;
    drawVideoScene(item, sceneIndex, 0.5, 1.0);
    const active = renderCtx.getImageData(220, 950, 280, 150).data;
    drawVideoScene(item, sceneIndex, 0.5, 1.6);
    const inactive = renderCtx.getImageData(220, 950, 280, 150).data;
    let difference = 0;
    for (let i = 0; i < active.length; i += 4) {
      difference += Math.abs(active[i] - inactive[i]) + Math.abs(active[i + 1] - inactive[i + 1]) + Math.abs(active[i + 2] - inactive[i + 2]);
    }
    return difference;
  });
  assert.ok(subtitlePixelDifference > 100000, "Subtitle offset must place the caption visibly at the correct audio-relative moment in the rendered frame");
  assert.equal(await page.locator("#mediaTracks .media-clip.audio").count(), 1, "The edited narration must remain on its own track");
  assert.equal(await page.locator("#mediaTracks .media-clip.subtitle").count(), 1, "The edited subtitle cue must remain on its own track");
  const renderButton = page.locator("#renderVideo");
  assert.equal(await renderButton.isDisabled(), true, "A recovered project without its directed shot plan and per-shot visual approvals must remain blocked from final export");
  assert.equal(await page.locator("#downloadVideo").isVisible(), false, "No final video download may be exposed before the render has completed its technical quality checks");
  assert.match(await page.locator("#renderStatus").innerText(), /Exportación bloqueada:.*(imágenes originales|revisión visual)/i, "The UI must explain that original scene images and visual approval are required before export");
  await page.evaluate(() => buildTimeline());
  assert.equal(await page.locator("#timelineTracks .scene").count(), 4, "A recovered four-shot directed plan must rebuild four timeline blocks, preserving the full 36-second storyboard");
  const rebuiltTimeline = await page.evaluate(() => ({
    total: timelineState.items.reduce((sum, item) => sum + Number(item.seconds || 0), 0),
    sceneAssignments: timelineState.items.map(item => item.visualIndex)
  }));
  assert.equal(rebuiltTimeline.total, 36, "The rebuilt timeline must preserve the full storyboard duration");
  assert.deepEqual(rebuiltTimeline.sceneAssignments, [0, 1, 2, 3], "Each recovered directed shot must remain assigned to its corresponding conceptual scene");
  // Wait for the project-load autosave to finish before reloading the page.
  await page.waitForFunction(() => (document.querySelector("#autosaveStatus")?.textContent || "").includes("Recuperación automática guardada"), null, { timeout: 15000 });
  // Seed the first durable production checkpoint independently from the project snapshot.
  // This reproduces the crash window where the run record commits before snapshot.productionRun.
  const separatedCheckpoint = {
    version: 1,
    runId: "separated-checkpoint-two-reload-regression",
    currentStage: "visuals",
    completed: ["plan", "director"],
    outputs: { plan: { id: "plan-output" }, director: { id: "director-output" } },
    status: "failed",
    error: { code: "SIMULATED_RECOVERY_REGRESSION", message: "Fixture checkpoint" },
    updatedAt: new Date().toISOString(),
    context: { topic: uiProject.topic }
  };
  await page.evaluate(async (checkpoint) => {
    const snapshot = await readJaiRecovery("latest");
    if (!snapshot?.topic || !snapshot?.data?.story?.length || !snapshot?.plan) {
      throw new Error("The separated-checkpoint fixture requires a complete recoverable project snapshot.");
    }
    snapshot.productionRun = null;
    await writeJaiRecoveryKey("latest", snapshot);
    await writeJaiRecoveryKey("latest-production-run", checkpoint);
  }, separatedCheckpoint);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (document.querySelector("#status")?.textContent || "").includes("J.A.I. recuperó tu último proyecto"), null, { timeout: 15000 });
  await page.waitForFunction(async (runId) => (await readJaiRecovery("latest"))?.productionRun?.runId === runId, separatedCheckpoint.runId, { timeout: 15000 });
  const firstReloadRecovery = await page.evaluate(async () => ({
    topic: currentTopic,
    state: jaiProductionRunState,
    durable: (await readJaiRecoveryPair())?.checkpoint || null,
    snapshotRun: (await readJaiRecovery("latest"))?.productionRun || null
  }));
  assert.equal(firstReloadRecovery.topic, uiProject.topic, "The first reload must restore the associated project topic.");
  assert.equal(firstReloadRecovery.state?.runId, separatedCheckpoint.runId, "The first reload must incorporate the separate durable checkpoint into production state.");
  assert.deepEqual(firstReloadRecovery.state?.completed, ["plan", "director"], "The first reload must preserve completed production stages.");
  assert.equal(firstReloadRecovery.durable?.runId, separatedCheckpoint.runId, "The first reload must retain the independent durable checkpoint.");
  assert.equal(firstReloadRecovery.snapshotRun?.runId, separatedCheckpoint.runId, "The recovered snapshot must bind the checkpoint to its project.");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (document.querySelector("#status")?.textContent || "").includes("J.A.I. recuperó tu último proyecto"), null, { timeout: 15000 });
  const secondReloadRecovery = await page.evaluate(async () => ({
    topic: currentTopic,
    runId: jaiProductionRunState?.runId || null,
    completed: jaiProductionRunState?.completed || [],
    durableRunId: (await readJaiRecoveryPair())?.checkpoint?.runId || null
  }));
  assert.equal(secondReloadRecovery.topic, uiProject.topic, "The second reload must preserve the restored project.");
  assert.equal(secondReloadRecovery.runId, separatedCheckpoint.runId, "The production run must survive a second full reload.");
  assert.deepEqual(secondReloadRecovery.completed, ["plan", "director"], "Completed stages must remain unchanged after the second reload.");
  assert.equal(secondReloadRecovery.durableRunId, separatedCheckpoint.runId, "The durable checkpoint must remain available after the second reload.");
  assert.deepEqual(pageErrors, [], "Both checkpoint recovery reloads must complete without uncaught JavaScript exceptions.");
  // Exercise the real Save Project control, then reload and recover the saved project from its persisted list.
  await page.locator("#save").click();
  await page.waitForFunction(() => (document.querySelector("#status")?.textContent || "").includes("Proyecto completo guardado"));
  assert.equal(await page.locator("#projects button").filter({ hasText: "Cargar" }).count(), 2,
    "Saving from the production UI must add a persistent named project without replacing the existing one");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#topic").waitFor();
  assert.equal(await page.locator("#projects button").filter({ hasText: "Cargar" }).count(), 2,
    "Both saved projects must remain listed after a full page reload");
  await page.waitForFunction(() => (document.querySelector("#status")?.textContent || "").includes("J.A.I. recuperó tu último proyecto"), null, { timeout: 30000 });
  await page.locator("#projects button").filter({ hasText: "Cargar" }).first().click();
  await page.waitForFunction(() => (document.querySelector("#status")?.textContent || "").includes("Proyecto restaurado con"));
  assert.equal(await page.locator("#topic").inputValue(), uiProject.topic,
    "The newest saved project must restore its original topic after reload");
  assert.equal(await page.locator("#timelineTracks .scene").count(), 4,
    "The saved project must restore its complete editable storyboard");
  assert.equal(await page.locator("#mediaTracks .media-clip.audio").count(), 1,
    "The saved project's narration must remain available after reload");
  assert.equal(await page.locator('#captionEditor textarea[aria-label="Texto del subtítulo"]').inputValue(), "Subtítulo restaurado",
    "The saved project's captions must remain editable after reload");
  // Change the loaded project, wait for the automatic snapshot to commit, and prove it survives another reload.
  await page.locator("#subtitleTrackOffset").fill("0.7");
  await page.locator("#subtitleTrackOffset").dispatchEvent("change");
  await page.waitForFunction(async () => Number((await readJaiRecovery("latest"))?.subtitleTrackOffset) === 0.7, null, { timeout: 10000 });
  await page.waitForTimeout(1200);
  assert.equal(await page.evaluate(async () => Number((await readJaiRecovery("latest"))?.subtitleTrackOffset)), 0.7,
    "A later queued autosave must not roll back the newest project edit");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#topic").waitFor();
  await page.waitForFunction(() => (document.querySelector("#status")?.textContent || "").includes("J.A.I. recuperó tu último proyecto"), null, { timeout: 15000 });
  assert.equal(await page.locator("#topic").inputValue(), uiProject.topic,
    "The active project must be restored automatically after a second reload");
  const restoredOffsetState = await page.evaluate(async () => ({ field: document.querySelector("#subtitleTrackOffset")?.value, state: subtitleTrackOffset, stored: (await readJaiRecovery("latest"))?.subtitleTrackOffset, autosave: document.querySelector("#autosaveStatus")?.textContent || "" }));
  assert.equal(restoredOffsetState.field, "0.7",
    "Edits made after recovery must be autosaved and restored on the next reload: " + JSON.stringify(restoredOffsetState));
  assert.equal(await page.locator("#projects button").filter({ hasText: "Cargar" }).count(), 2,
    "Named project records must remain available after automatic session recovery");
  assert.deepEqual(pageErrors, [], "The application must not throw uncaught browser errors during recovery, editing, synchronization, export, or timeline rebuilding");
  console.log("PASS: API-independent Chromium recovery, storyboard/timeline editing, wipe transition, audio/subtitle synchronization, and strict final-export gate for projects without cinematic assets.");
} finally {
  if (browser) await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
