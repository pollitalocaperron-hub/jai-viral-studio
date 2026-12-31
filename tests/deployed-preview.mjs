import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";

async function main() {
const url = process.env.JAI_PREVIEW_URL || "https://jai-viral-studio-git-jai-visual-assets-preview-f3dcf1-jai-cc19.vercel.app";
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, extraHTTPHeaders: process.env.VERCEL_AUTOMATION_BYPASS_SECRET ? { "x-vercel-protection-bypass": process.env.VERCEL_AUTOMATION_BYPASS_SECRET } : {} });
const errors = [];
page.on("pageerror", error => errors.push(error.message));
try {
  const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
  fs.mkdirSync("artifacts", { recursive: true });
  const initial = {
    title: await page.title(),
    finalUrl: page.url(),
    bodyText: (await page.locator("body").innerText().catch(() => "")).slice(0, 1800),
    topicCount: await page.locator("#topic").count(),
    visualStudioCount: await page.locator("#visualStudio").count(),
    assetLibraryCount: await page.locator("#jaiAssetLibrary").count()
  };
  await page.screenshot({ path: "artifacts/jai-preview-mobile.png", fullPage: true });
  console.log("PREVIEW_INITIAL_DIAGNOSTICS=" + JSON.stringify(initial));
  const protectedByVercel = /auth\.vercel\.com/i.test(initial.finalUrl) ||
    (/vercel\.com\/login(?:\?|$)/i.test(initial.finalUrl) && /login\s*[–-]\s*vercel/i.test(initial.title)) ||
    (/Log in to Vercel/i.test(initial.bodyText) && initial.topicCount === 0);
  if (protectedByVercel) {
    console.log("SKIP: Vercel Deployment Protection redirected this CI browser to its login screen. The application itself was not reached; verify the public GitHub Pages deployment separately.");
    return;
  }
  assert.ok(response && response.status() === 200, "Preview must return HTTP 200; got " + (response?.status() ?? "no response"));
  const bypassHeaders = process.env.VERCEL_AUTOMATION_BYPASS_SECRET
    ? { "x-vercel-protection-bypass": process.env.VERCEL_AUTOMATION_BYPASS_SECRET }
    : {};
  const buildResponse = await fetch(new URL("/api/build-info", url), { headers: bypassHeaders, signal: AbortSignal.timeout(15000) });
  assert.equal(buildResponse.status, 200, "Preview must expose /api/build-info so the deployed Vercel commit can be identified; got HTTP " + buildResponse.status);
  const buildInfo = await buildResponse.json();
  assert.match(String(buildInfo.commit || ""), /^[a-f0-9]{40}$/i, "Vercel build info must report the exact deployed Git commit SHA");
  if (process.env.JAI_EXPECTED_VERCEL_COMMIT) {
    assert.equal(buildInfo.commit, process.env.JAI_EXPECTED_VERCEL_COMMIT, "Preview must serve the expected Git commit");
  }
  if (process.env.JAI_EXPECTED_VERCEL_BRANCH) {
    assert.equal(buildInfo.branch, process.env.JAI_EXPECTED_VERCEL_BRANCH, "Preview must serve the expected Git branch");
  }
  console.log("VERCEL_DEPLOYED_BUILD=" + JSON.stringify(buildInfo));
  await page.locator("#topic").waitFor({ state: "visible", timeout: 20000 });
  const visualStudio = page.locator("#visualStudio");
  await visualStudio.waitFor({ state: "attached", timeout: 10000 });
  assert.equal(await visualStudio.isVisible(), false, "Visual production stage must remain gated until an editorial plan exists");
  const assetLibrary = page.locator("#jaiAssetLibrary");
  await assetLibrary.waitFor({ state: "attached", timeout: 15000 });
  assert.equal(await page.locator("#jaiAssetSearch").count(), 1, "Openverse search control must be mounted inside the gated visual stage");
  assert.equal(await page.locator("#jaiAssetQuery").count(), 1, "Asset query field must be mounted inside the gated visual stage");
  assert.equal(await assetLibrary.isVisible(), false, "Asset library must remain gated with the visual stage before an editorial plan exists");
  assert.equal(await page.locator("#renderVideo").isDisabled(), true, "Export must remain gated before production QA");
  assert.deepEqual(errors, [], "The deployed preview must not throw browser runtime errors: " + errors.join(" | "));
  console.log(JSON.stringify({ status: response.status(), url: page.url(), viewport: "390x844", assetLibrary: true, exportGate: "locked-before-QA", pageErrors: errors.length, screenshot: "artifacts/jai-preview-mobile.png" }, null, 2));
} finally {
  await browser.close();
}
}

await main();
