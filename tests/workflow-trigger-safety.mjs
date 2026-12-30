import fs from "node:fs";
import assert from "node:assert/strict";

const guarded = [
  {
    path: ".github/workflows/real-ai-preview.yml",
    job: "real-ai-preview",
    protectedOperation: "Deploy isolated development Worker and sync provider secrets"
  },
  {
    path: ".github/workflows/cloudflare-credentials-check.yml",
    job: "validate-cloudflare-access",
    protectedOperation: "Synchronize protected runner credentials to the isolated development Worker"
  }
];

for (const item of guarded) {
  const source = fs.readFileSync(item.path, "utf8");
  const events = source.match(/^on:\s*[\s\S]*?(?=^permissions:)/m)?.[0] ?? "";
  assert.match(events, /^on:\s*\n\s+workflow_dispatch:/m, `${item.path}: manual dispatch must remain available`);
  assert.doesNotMatch(events, /^\s+push:/m, `${item.path}: code pushes must never launch Worker mutations`);
  assert.match(events, /authorize_dev_worker_deploy:[\s\S]*?required:\s*true[\s\S]*?type:\s*boolean[\s\S]*?default:\s*false/m,
    `${item.path}: explicit false-by-default authorization input is required`);
  const jobStart = source.indexOf(`  ${item.job}:\n`);
  assert.notEqual(jobStart, -1, `${item.path}: protected job exists`);
  const jobHeader = source.slice(jobStart, source.indexOf("\n    steps:", jobStart));
  assert.match(jobHeader, /if:\s*\$\{\{\s*inputs\.authorize_dev_worker_deploy\s*==\s*true\s*\}\}/,
    `${item.path}: protected job must be gated by affirmative authorization`);
  assert.ok(source.includes(item.protectedOperation), `${item.path}: expected protected operation remains present`);
  console.log(`PASS: ${item.path} has no push trigger and requires explicit manual authorization.`);
}
