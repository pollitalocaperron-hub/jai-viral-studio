const ALLOWED_ORIGINS = new Set([
  "https://pollitalocaperron-hub.github.io",
  // Exact immutable deployment URL shown by Vercel for this preview.
  "https://jai-viral-studio-hqcuqg14l-jai-cc19.vercel.app"
]);

// Permit only this repository's named Vercel preview deployment for the
// production-checkpoint branch. Do not trust arbitrary *.vercel.app origins.
const ALLOWED_PREVIEW_ORIGIN = /^https:\/\/jai-viral-studio-git-jai-build-production-check-[a-z0-9-]+-jai-cc19\.vercel\.app$/;

export function applyApiCors(req, res) {
  const origin = String(req.headers?.origin || "");
  res.setHeader("Vary", "Origin");

  if (origin && !ALLOWED_ORIGINS.has(origin) && !ALLOWED_PREVIEW_ORIGIN.test(origin)) {
    return false;
  }

  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Max-Age", "600");
  }

  return true;
}
