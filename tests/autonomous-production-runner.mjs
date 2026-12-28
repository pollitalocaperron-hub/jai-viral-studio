import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import ffprobeStatic from "ffprobe-static";

const preview = String(process.env.JAI_PREVIEW_URL || "").replace(/\/+$/, "");
const bypass = String(process.env.VERCEL_AUTOMATION_BYPASS_SECRET || "");
const topic = String(process.env.JAI_PRODUCTION_TOPIC || "").trim();
const productionId = String(process.env.JAI_PRODUCTION_ID || "").trim();
const runnerSecret = String(process.env.JAI_RUNNER_CALLBACK_SECRET || "").trim();
const worker = String(process.env.JAI_REMOTE_WORKER_URL || "https://jai-viral-studio-api-dev.cesarjulio21hdz.workers.dev").replace(/\/+$/, "");
const outputDir = path.resolve("artifacts/autonomous-production");
if (!preview.startsWith("https://") || bypass.length < 16 || !topic || !/^[A-Za-z0-9_-]{8,100}$/.test(productionId) || !/^[A-Za-z0-9_-]{64}$/.test(runnerSecret)) {
  throw new Error("Faltan URL/credencial de Preview, tema, ID de producción o secreto de runner de 64 caracteres URL-safe.");
}
fs.mkdirSync(outputDir, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: "chrome", args: ["--no-sandbox"] });
try {
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();
  await page.addInitScript(({ topicName, id, token }) => {
    window.JAI_REQUIRE_REAL_AI = true;
    localStorage.setItem("jai.remote-production.v1:" + topicName, JSON.stringify({ id, token }));
  }, { topicName: topic, id: productionId, token: runnerSecret });
  const previewOrigin = new URL(preview).origin;
  await page.route("**/*", route => {
    if (new URL(route.request().url()).origin === previewOrigin) {
      return route.continue({ headers: { ...route.request().headers(), "x-vercel-protection-bypass": bypass } });
    }
    return route.continue();
  });
  const errors = [];
  page.on("pageerror", error => errors.push("pageerror: " + error.message));
  page.on("console", message => { if (message.type() === "error") errors.push("console: " + message.text()); });
  await page.goto(preview + "/?jaiRemoteRecovery=1&jaiRemoteRunner=1", { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.locator("#topic").fill(topic);
  await page.waitForFunction(() => typeof projectRecoveryInProgress !== "undefined" && !projectRecoveryInProgress, null, { timeout: 15000 });
  await page.evaluate(async () => { await restoreJaiRecovery(); });
  await page.locator("#runProduction").click();
  await page.waitForFunction(() => {
    const status = document.querySelector("#status")?.textContent || "";
    return status.includes("Producción completada") || status.includes("Producción detenida") ||
      status.includes("Producción pausada") || status.includes("No se pudo iniciar el orquestador");
  }, null, { timeout: 6 * 60 * 60 * 1000, polling: 1000 });
  const status = await page.locator("#status").innerText();
  if (!status.includes("Producción completada")) {
    throw new Error("La producción no completó las siete etapas: " + status);
  }
  const stageReport = await page.evaluate(() => ({
    stages: typeof jaiProductionRunState !== "undefined" ? jaiProductionRunState.completed : [],
    state: typeof jaiProductionRunState !== "undefined" ? jaiProductionRunState.status : "unknown",
    downloadVisible: !document.querySelector("#downloadVideo")?.hidden,
    filename: document.querySelector("#downloadVideo")?.download || ""
  }));
  assert.equal(stageReport.state, "completed");
  assert.deepEqual(stageReport.stages, ["plan", "director", "visuals", "inspection", "narration", "timeline", "render"]);
  assert.ok(stageReport.downloadVisible, "The completed production must expose its MP4 download.");
  const credentials = await page.evaluate(topicName => {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key === "jai.remote-production.v1:" + topicName) return JSON.parse(localStorage.getItem(key));
    }
    return null;
  }, topic);
  assert.equal(credentials?.id, productionId, "The runner must use the production identity created by the Worker trigger.");
  assert.equal(credentials?.token, runnerSecret, "The runner must use the protected callback capability, never a browser-generated token.");
  const remoteRender = await page.evaluate(async topicName => {
    const link = document.querySelector("#downloadVideo");
    if (!link || link.hidden || !link.href) throw new Error("No MP4 Blob is available for remote persistence.");
    const blob = await (await fetch(link.href)).blob();
    if (!blob.type.startsWith("video/mp4") || !blob.size) throw new Error("The rendered output is not a non-empty MP4.");
    const client = await getJaiRemoteRecoveryClient();
    const manifest = await client.saveMedia(topicName, "render-mp4", blob);
    const checkpoint = await client.load(topicName);
    if (!checkpoint || checkpoint.status !== "completed") throw new Error("The completed checkpoint is missing before MP4 persistence.");
    await client.save({ ...checkpoint, remoteRender: manifest });
    return { manifest, size: blob.size };
  }, topic);
  assert.ok(remoteRender.manifest?.chunks?.length, "The rendered MP4 must be persisted as remote Worker artifacts.");
  const downloadPromise = page.waitForEvent("download", { timeout: 60000 });
  await page.locator("#downloadVideo").click();
  const download = await downloadPromise;
  const mp4Path = path.join(outputDir, "jai-autonomous-production.mp4");
  await download.saveAs(mp4Path);
  assert.ok(fs.statSync(mp4Path).size > 20000, "The exported MP4 is unexpectedly small.");
  const { spawnSync } = await import("node:child_process");
  const probe = spawnSync(ffprobeStatic.path, [
    "-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height",
    "-show_entries", "format=duration,size", "-of", "json", mp4Path
  ], { encoding: "utf8" });
  assert.equal(probe.status, 0, "FFprobe could not read the exported MP4: " + probe.stderr);
  const report = JSON.parse(probe.stdout);
  const video = report.streams?.find(stream => stream.codec_type === "video");
  const audio = report.streams?.find(stream => stream.codec_type === "audio");
  assert.ok(video && audio, "The MP4 must contain both video and narration audio.");
  assert.equal(video.width, 720);
  assert.equal(video.height, 1280);
  assert.ok(Number(report.format?.duration) > 0);
  fs.writeFileSync(path.join(outputDir, "ffprobe.json"), JSON.stringify(report, null, 2));

  // Close the production browser context before recovering the checkpoint and media from the Worker.
  await context.close();
  console.log("PASS: production browser context closed before remote recovery verification.");

  // Verify the Worker has the complete run and the remote media, not only a browser-local copy.
  const remoteResponse = await fetch(worker + "/api/productions/" + encodeURIComponent(credentials.id) + "/checkpoint", {
    headers: { Authorization: "Bearer " + credentials.token }
  });
  assert.equal(remoteResponse.status, 200, "Worker checkpoint is not remotely readable.");
  const remote = await remoteResponse.json();
  assert.equal(remote.checkpoint?.status, "completed");
  assert.deepEqual(remote.checkpoint?.completed, stageReport.stages);
  const snapshot = remote.checkpoint?.projectSnapshot;
  assert.ok(snapshot?.data?.story?.length, "Remote checkpoint is missing the storyboard.");
  assert.ok(snapshot?.remoteMedia?.audio, "Remote checkpoint is missing the narration manifest.");
  assert.ok(snapshot.images?.some(image => image?.remoteMedia), "Remote checkpoint is missing image manifests.");
  assert.ok(remote.checkpoint?.remoteRender, "The completed MP4 manifest must be attached to the remote checkpoint.");
  const manifests = [snapshot.remoteMedia.audio, ...snapshot.images.filter(Boolean).map(image => image.remoteMedia), remote.checkpoint.remoteRender].filter(Boolean);
  let verifiedBytes = 0;
  const remoteRenderParts = [];
  for (const manifest of manifests) {
    for (const chunk of manifest.chunks) {
      const response = await fetch(worker + "/api/productions/" + encodeURIComponent(credentials.id) +
        "/artifacts?artifactId=" + encodeURIComponent(chunk.artifactId), {
          headers: { Authorization: "Bearer " + credentials.token }
        });
      assert.equal(response.status, 200, "Missing remote media artifact " + chunk.artifactId);
      const artifact = await response.json();
      const bytes = Buffer.from(artifact.data_base64, "base64");
      assert.equal(bytes.length, chunk.byteLength);
      assert.equal(artifact.byte_length, chunk.byteLength);
      verifiedBytes += bytes.length;
      if (manifest.mediaId === "render-mp4") remoteRenderParts.push(bytes);
    }
  }
  assert.deepEqual(Buffer.concat(remoteRenderParts), fs.readFileSync(mp4Path), "The remote MP4 bytes must exactly match the independently probed local export.");
  fs.writeFileSync(path.join(outputDir, "remote-verification.json"), JSON.stringify({
    productionId: credentials.id, topic, stages: stageReport.stages,
    remoteStatus: remote.checkpoint.status, manifests: manifests.length,
    remoteRenderVerified: true, verifiedArtifactBytes: verifiedBytes, mp4: report.format
  }, null, 2));
  fs.writeFileSync(path.join(outputDir, "browser-errors.json"), JSON.stringify(errors, null, 2));
  assert.equal(errors.length, 0, "The production page reported browser errors: " + errors.join(" | "));
  console.log("PASS: autonomous seven-stage production completed after running in GitHub-hosted Chromium.");
  console.log("PASS: MP4 verified by FFprobe and remote image/audio artifacts independently fetched from Worker.");
} finally {
  await browser.close();
}
