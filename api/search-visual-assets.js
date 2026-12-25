import { applyApiCors } from "../cors.js";

const MAX_QUERY = 180;
const ALLOWED_LICENSES = new Set(["by", "by-sa", "by-nd", "by-nc", "by-nc-sa", "by-nc-nd", "cc0", "pdm"]);

function text(value, max = 500) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function safeHttps(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : "";
  } catch { return ""; }
}

function cleanMetadata(value, max = 500) {
  return text(String(value || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " "), max);
}
function normalizeWikimediaAsset(page) {
  const info = page?.imageinfo?.[0] || {};
  const meta = info.extmetadata || {};
  const short = cleanMetadata(meta.LicenseShortName?.value || meta.License?.value, 80).toLowerCase();
  let license = "";
  if (/\bcc0\b/.test(short)) license = "cc0";
  else if (/public domain|\bpd[- ]|\bpublic-domain\b/.test(short)) license = "pdm";
  else if (/creative commons attribution|\bcc by(?:\s|$)/.test(short)) license = "by";
  // BY-SA, NC and ND are intentionally excluded from automatic commercial reuse.
  if (!license) return null;
  const original = safeHttps(info.url);
  const thumbnail = safeHttps(info.thumburl || info.url);
  const source = safeHttps(page?.canonicalurl || page?.fullurl);
  if (!original || !thumbnail || !source || !/^image\/(jpeg|png|webp)$/i.test(info.mime || "")) return null;
  return {
    id: "commons-" + String(page.pageid || page.title || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80),
    title: cleanMetadata(page.title || "Wikimedia Commons image", 220),
    creator: cleanMetadata(meta.Artist?.value || meta.Credit?.value || "Autor no indicado", 180),
    creator_url: safeHttps(meta.Artist?.source || ""),
    source_url: source,
    thumbnail,
    original_url: original,
    license,
    license_version: cleanMetadata(meta.LicenseVersion?.value || "", 20),
    attribution: cleanMetadata(meta.Attribution?.value || meta.Credit?.value || page.title || "", 500),
    description: cleanMetadata(meta.ImageDescription?.value || "", 500),
    provider: "Wikimedia Commons",
    media_type: "image"
  };
}
async function fetchWikimediaJson(url) {
  let lastError = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "Api-User-Agent": "JAI-Viral-Studio/1.0 (https://github.com/pollitalocaperron-hub/jai-viral-studio)",
        "User-Agent": "JAI-Viral-Studio/1.0 (https://github.com/pollitalocaperron-hub/jai-viral-studio)"
      },
      signal: AbortSignal.timeout(15000)
    });
    if (response.ok) return response.json();
    lastError = new Error("Wikimedia Commons HTTP " + response.status);
    if (![429, 503].includes(response.status)) throw lastError;
    const retryAfter = Number(response.headers.get("retry-after"));
    const waitMs = Math.min(15000, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1500 * (2 ** attempt));
    await new Promise(resolve => setTimeout(resolve, waitMs));
  }
  throw lastError || new Error("Wikimedia Commons rate limit persisted after retries.");
}
async function searchWikimediaCommons(query) {
  const url = new URL("https://commons.wikimedia.org/w/api.php");
  url.searchParams.set("action", "query");
  url.searchParams.set("generator", "search");
  url.searchParams.set("gsrnamespace", "6");
  url.searchParams.set("gsrlimit", "20");
  url.searchParams.set("prop", "info|imageinfo");
  url.searchParams.set("inprop", "url");
  url.searchParams.set("iiprop", "url|mime|extmetadata");
  url.searchParams.set("iiurlwidth", "1280");
  url.searchParams.set("maxlag", "5");
  url.searchParams.set("format", "json");
  url.searchParams.set("origin", "*");
  const candidates = [...new Set([query, query.split(" ").slice(0, 4).join(" "), query.split(" ").slice(0, 2).join(" ")].filter(Boolean))];
  const assets = [];
  for (let index = 0; index < candidates.length; index++) {
    url.searchParams.set("gsrsearch", candidates[index]);
    const data = await fetchWikimediaJson(url);
    assets.push(...Object.values(data.query?.pages || {}).map(normalizeWikimediaAsset).filter(Boolean));
    if (assets.length >= 8) break;
    if (index < candidates.length - 1) await new Promise(resolve => setTimeout(resolve, 1000));
  }
  return [...new Map(assets.map(asset => [asset.id, asset])).values()].slice(0, 12);
}

function normalizeAsset(item) {
  const license = text(item.license, 30).toLowerCase();
  const thumbnail = safeHttps(item.thumbnail || item.url);
  const original = safeHttps(item.url);
  const source = safeHttps(item.foreign_landing_url || item.detail_url);
  if (!thumbnail || !original || !source || !ALLOWED_LICENSES.has(license)) return null;
  return {
    id: text(item.id, 100),
    title: text(item.title, 220) || "Recurso sin título",
    creator: text(item.creator, 180) || "Autor no indicado",
    creator_url: safeHttps(item.creator_url),
    source_url: source,
    thumbnail,
    original_url: original,
    license,
    license_version: text(item.license_version, 20),
    attribution: text(item.attribution, 500),
    provider: "Openverse",
    media_type: "image"
  };
}

let cachedOpenverseToken = "";
let cachedOpenverseTokenExpiresAt = 0;
async function getOpenverseToken() {
  if (cachedOpenverseToken && cachedOpenverseTokenExpiresAt > Date.now() + 60000) return cachedOpenverseToken;
  const clientId = process.env.OPENVERSE_CLIENT_ID;
  const clientSecret = process.env.OPENVERSE_CLIENT_SECRET;
  if (!clientId || !clientSecret) return "";
  const body = new URLSearchParams({ grant_type: "client_credentials", client_id: clientId, client_secret: clientSecret });
  const response = await fetch("https://api.openverse.org/v1/auth_tokens/token/", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body, signal: AbortSignal.timeout(5000)
  });
  if (!response.ok) throw new Error("Openverse token HTTP " + response.status);
  const data = await response.json();
  cachedOpenverseToken = text(data.access_token, 4000);
  cachedOpenverseTokenExpiresAt = Date.now() + Math.max(0, (Number(data.expires_in) || 3600) - 60) * 1000;
  return cachedOpenverseToken;
}

export default async function handler(req, res) {
  if (!applyApiCors(req, res)) return res.status(403).json({ error: "Origen no autorizado." });
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "Método no permitido." }); }
  const query = text(req.body?.query, MAX_QUERY);
  if (query.length < 3) return res.status(400).json({ error: "Escribe una búsqueda visual de al menos 3 caracteres." });
  try {
    let openverseAssets = [];
    let openverseError = null;
    try {
      const token = await getOpenverseToken();
      if (!token) throw new Error("Openverse credentials are not configured; using public Wikimedia Commons search.");
      const url = new URL("https://api.openverse.org/v1/images/");
      url.searchParams.set("q", query);
      url.searchParams.set("page_size", "12");
      url.searchParams.set("license", [...ALLOWED_LICENSES].join(","));
      url.searchParams.set("mature", "false");
      const headers = { Accept: "application/json" };
      if (token) headers.Authorization = "Bearer " + token;
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(9000) });
      if (!response.ok) { const error = new Error("Openverse HTTP " + response.status); error.status = response.status; throw error; }
      const data = await response.json();
      openverseAssets = (Array.isArray(data.results) ? data.results : []).map(normalizeAsset).filter(Boolean);
    } catch (error) { openverseError = String(error?.message || error).slice(0, 180); }
    const commonsAssets = await searchWikimediaCommons(query);
    const seen = new Set(openverseAssets.map(asset => asset.id));
    const assets = [...openverseAssets, ...commonsAssets.filter(asset => !seen.has(asset.id))];
    const provider = openverseAssets.length && commonsAssets.length ? "Openverse + Wikimedia Commons" : openverseAssets.length ? "Openverse" : "Wikimedia Commons";
    return res.status(200).json({
      provider, query, assets: assets.slice(0, 12),
      fallback_used: !openverseAssets.length,
      openverse_error: openverseError,
      storage: "metadata_only",
      note: "Recursos originales con licencia compatible; cada escena debe superar una revisión visual de pertinencia antes de exportarse."
    });
  } catch (error) {
    console.warn("[JAI][Visual assets] No hay proveedor de imágenes disponible:", String(error?.message || error).slice(0, 240));
    return res.status(Number(error?.status) === 429 ? 429 : 502).json({
      error: "No se pudieron consultar Openverse ni Wikimedia Commons en este momento.",
      diagnosticCode: Number(error?.status) === 429 ? "OPENVERSE_RATE_LIMIT" : "OPENVERSE_UNAVAILABLE"
    });
  }
}
