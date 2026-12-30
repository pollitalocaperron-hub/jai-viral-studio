import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { chromium } from "playwright";
import ffprobeStatic from "ffprobe-static";
import ffmpegStatic from "ffmpeg-static";

const preview = String(process.env.JAI_PREVIEW_URL || "").replace(/\/+$/, "");
const bypass = String(process.env.VERCEL_AUTOMATION_BYPASS_SECRET || "");
const outputDir = path.resolve("artifacts/two-domain-production");
const scenarios = [
  { id: "whatsapp-install-senior", topic: "Cómo instalar WhatsApp paso a paso para una persona mayor: guía sencilla y segura" },
  { id: "microwave-vegetable-food-safety", topic: "Qué ocurre al calentar demasiado tiempo un vegetal en el microondas: calidad, higiene y seguridad alimentaria" }
];
if (!preview.startsWith("https://") || bypass.length < 16) throw new Error("Se requiere una URL HTTPS de Vercel Preview y su bypass secret.");
fs.mkdirSync(outputDir, { recursive: true });

const browser = await chromium.launch({ headless: true, channel: "chrome", args: ["--no-sandbox"] });
const suite = { preview, startedAt: new Date().toISOString(), scenarios: [] };
try {
  for (const scenario of scenarios) {
    const dir = path.join(outputDir, scenario.id);
    fs.mkdirSync(dir, { recursive: true });
    const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const pageErrors = [], consoleErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    page.on("console", message => { if (message.type() === "error") consoleErrors.push(message.text()); });
    const origin = new URL(preview).origin;
    await page.route("**/*", route => {
      if (new URL(route.request().url()).origin === origin) return route.continue({ headers: { ...route.request().headers(), "x-vercel-protection-bypass": bypass } });
      return route.continue();
    });
    await page.addInitScript(() => { window.JAI_REQUIRE_REAL_AI = true; });
    const response = await page.goto(preview + "/?jaiPreviewProduction=1", { waitUntil: "domcontentloaded", timeout: 90000 });
    assert.equal(response?.status(), 200, "Vercel Preview must return HTTP 200 for " + scenario.id);
    await page.locator("#topic").waitFor({ state: "visible", timeout: 30000 });
    await page.waitForFunction(() => typeof projectRecoveryInProgress === "undefined" || !projectRecoveryInProgress, null, { timeout: 30000 });
    await page.screenshot({ path: path.join(dir, "preview-before.png"), fullPage: true });
    await page.locator("#topic").fill(scenario.topic);
    await page.locator("#runProduction").click();
    await page.waitForFunction(() => {
      const s = document.querySelector("#status")?.textContent || "";
      return /Producción completada|Producción detenida|Producción pausada|No se pudo iniciar el orquestador/.test(s);
    }, null, { timeout: 5 * 60 * 60 * 1000, polling: 1000 });
    const status = await page.locator("#status").innerText();
    assert.match(status, /Producción completada/i, scenario.id + " did not complete all production stages: " + status);
    const report = await page.evaluate(() => ({
      runStatus: jaiProductionRunState?.status || null,
      completed: jaiProductionRunState?.completed || [],
      topic: currentTopic,
      scenes: currentScenes?.length || 0,
      visualAssets: jaiSceneImages?.filter(x => x?.image || x?.src).length || 0,
      narrationSeconds: Number(kokoroAudioDuration) || 0,
      timelineItems: timelineState?.items?.length || 0,
      exportName: document.querySelector("#downloadVideo")?.download || "",
      exportVisible: !document.querySelector("#downloadVideo")?.hidden
    }));
    assert.equal(report.runStatus, "completed");
    assert.deepEqual(report.completed, ["plan", "director", "visuals", "inspection", "narration", "timeline", "render"]);
    assert.ok(report.scenes >= 4, "Expected a multi-scene storyboard.");
    assert.ok(report.visualAssets >= report.scenes, "Every scene must have a real generated visual.");
    assert.ok(report.narrationSeconds > 0, "Narration audio is missing.");
    assert.ok(report.timelineItems >= report.scenes, "Timeline does not include the directed scenes.");
    assert.ok(report.exportVisible, "The MP4 download control is not visible.");
    await page.screenshot({ path: path.join(dir, "production-complete.png"), fullPage: true });
    await page.locator("#visualScenes").screenshot({ path: path.join(dir, "directed-scenes.png") }).catch(() => {});
    const downloadPromise = page.waitForEvent("download", { timeout: 60000 });
    await page.locator("#downloadVideo").click();
    const download = await downloadPromise;
    const mp4Path = path.join(dir, scenario.id + ".mp4");
    await download.saveAs(mp4Path);
    assert.ok(fs.statSync(mp4Path).size > 20000, "MP4 output is empty or suspiciously small.");
    const probe = spawnSync(ffprobeStatic.path, [
      "-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height",
      "-show_entries", "format=duration,size,format_name", "-of", "json", mp4Path
    ], { encoding: "utf8" });
    assert.equal(probe.status, 0, "FFprobe failed: " + probe.stderr);
    const media = JSON.parse(probe.stdout);
    const video = media.streams?.find(x => x.codec_type === "video");
    const audio = media.streams?.find(x => x.codec_type === "audio");
    assert.ok(video && audio, "MP4 must contain video and audio streams.");
    assert.equal(video.width, 720);
    assert.equal(video.height, 1280);
    assert.equal(video.codec_name, "h264");
    assert.equal(audio.codec_name, "aac");
    assert.ok(Number(media.format?.duration) >= 8, "Rendered production is too short to be a complete explainer.");
    fs.writeFileSync(path.join(dir, "ffprobe.json"), JSON.stringify(media, null, 2));
    const duration = Number(media.format?.duration);
    for (const [label, fraction] of [["opening", 0.12], ["middle", 0.5], ["closing", 0.88]]) {
      const frame = spawnSync(ffmpegStatic, ["-y", "-ss", String(Math.max(0, duration * fraction)), "-i", mp4Path, "-frames:v", "1", "-q:v", "2", path.join(dir, label + "-frame.jpg")], { encoding: "utf8" });
      assert.equal(frame.status, 0, "FFmpeg could not extract " + label + " inspection frame: " + frame.stderr);
      assert.ok(fs.statSync(path.join(dir, label + "-frame.jpg")).size > 1000, "Extracted " + label + " frame is empty.");
    }
    fs.writeFileSync(path.join(dir, "production.json"), JSON.stringify({ scenario, status, report, media }, null, 2));
    fs.writeFileSync(path.join(dir, "browser-diagnostics.json"), JSON.stringify({ pageErrors, consoleErrors }, null, 2));
    assert.deepEqual(pageErrors, [], "Uncaught browser errors: " + pageErrors.join(" | "));
    suite.scenarios.push({ id: scenario.id, topic: scenario.topic, status: "passed", report, mp4: path.relative(outputDir, mp4Path), bytes: fs.statSync(mp4Path).size, ffprobe: media.format });
    await context.close();
  }
} finally {
  await browser.close();
  suite.finishedAt = new Date().toISOString();
  fs.writeFileSync(path.join(outputDir, "suite-report.json"), JSON.stringify(suite, null, 2));
}
assert.equal(suite.scenarios.length, 2, "Both independent productions must complete.");
console.log("PASS: both domain-adaptive J.A.I. productions rendered and passed Chromium + FFprobe verification.");
