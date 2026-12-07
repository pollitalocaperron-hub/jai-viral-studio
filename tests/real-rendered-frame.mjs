import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const visionFixtureShot = {
  shot_id: "vision-water-cycle-real-render",
  scene_index: 0,
  style_profile_id: "paper-craft-explainer",
  background_color: "#F2EEE4",
  subject: "Una gota de agua azul",
  visual_state: "La gota de agua está suspendida debajo de una nube",
  visual_action: "La gota cae desde la nube hacia una superficie de agua",
  visual_prompt_en: "A clearly recognizable blue water droplet falling beneath a soft white cloud toward a blue water surface, educational editorial 2D illustration, portrait composition, clean separated vector silhouettes and warm paper craft background.",
  layers: [
    { id: "water-surface", description: "Superficie azul del agua", role: "environment", path_d: "M 60 1000 C 180 960 270 1020 360 990 C 470 955 560 985 660 960 L 660 1160 L 60 1160 Z", fill: "#6BB9D5", stroke: "#315C78", stroke_width: 10, pivot_x: 360, pivot_y: 1060 },
    { id: "water-drop", description: "Gota de agua azul", role: "subject", path_d: "M 360 360 C 315 435 250 515 250 610 C 250 700 300 765 360 765 C 420 765 470 700 470 610 C 470 515 405 435 360 360 Z", fill: "#38A9D6", stroke: "#245779", stroke_width: 12, pivot_x: 360, pivot_y: 610 },
    { id: "cloud", description: "Nube blanca sobre la gota", role: "detail", path_d: "M 190 330 C 165 280 205 225 260 235 C 280 165 380 150 420 220 C 485 195 545 245 530 310 C 520 350 480 365 440 365 L 255 365 C 220 365 195 350 190 330 Z", fill: "#FFFDF4", stroke: "#52677A", stroke_width: 10, pivot_x: 360, pivot_y: 300 }
  ],
  animation_steps: [
    { target_id: "water-drop", action: "La gota desciende desde la nube", from_state: "Suspendida", to_state: "Cayendo", start_progress: 0, end_progress: 1, from_transform: { x: 0, y: 0, rotation: 0, scale: 1, opacity: 1 }, to_transform: { x: 0, y: 85, rotation: 0, scale: 1, opacity: 1 } },
    { target_id: "cloud", action: "La nube permanece estable", from_state: "Visible", to_state: "Visible", start_progress: 0, end_progress: 1, from_transform: { x: 0, y: 0, rotation: 0, scale: 1, opacity: 1 }, to_transform: { x: 0, y: 0, rotation: 0, scale: 1, opacity: 1 } }
  ]
};

export async function renderRealShotFrame(shot) {
  if (!shot || !Array.isArray(shot.layers) || shot.layers.length < 3) throw new Error("No hay una toma vectorial válida para renderizar.");
  const server = http.createServer(async (req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
    const requested = pathname === "/" ? "index.html" : pathname.slice(1);
    const file = path.resolve(root, requested);
    if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
    try {
      const body = await readFile(file);
      const extension = path.extname(file);
      const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json" };
      res.writeHead(200, { "content-type": types[extension] || "application/octet-stream" }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto("http://127.0.0.1:" + address.port + "/", { waitUntil: "load", timeout: 30000 });
    await page.waitForFunction(() => typeof window.vectorShotPreview === "function", { timeout: 15000 });
    const rendered = await page.evaluate(input => {
      const dataUrl = window.vectorShotPreview(input, 0.5);
      if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/jpeg;base64,")) throw new Error("El renderizador de producción no produjo JPEG.");
      return new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve({ base64: dataUrl.slice(dataUrl.indexOf(",") + 1), width: image.naturalWidth, height: image.naturalHeight, bytes: Math.floor((dataUrl.length - dataUrl.indexOf(",") - 1) * 0.75) });
        image.onerror = () => reject(new Error("El fotograma renderizado no se pudo decodificar."));
        image.src = dataUrl;
      });
    }, shot);
    if (rendered.width !== 720 || rendered.height !== 1280 || rendered.bytes < 8000) throw new Error("El fotograma real no cumple resolución/tamaño mínimos: " + JSON.stringify(rendered));
    if (errors.length) throw new Error("El renderizador de J.A.I. produjo errores: " + errors.join("; "));
    return rendered.base64;
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}
