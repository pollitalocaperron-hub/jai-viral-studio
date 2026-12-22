const LOCKED_STYLE = Object.freeze({
  id: "jai-narrative-cartoon-01",
  label: "J.A.I. Narrative Cartoon · ilustración 2D narrativa",
  references: ["chef cartoon animado de referencia"],
  palette: "paleta cálida y expresiva adaptada al tema; fondos ilustrados con profundidad; colores consistentes para personajes, utilería y entorno; contraste alto para lectura vertical y subtítulos",
  prompt: "Create one coherent character-led 2D cartoon narrative across every shot. Use polished hand-crafted educational animation with expressive, appealing characters, clear silhouettes, dimensional illustrated backgrounds, deliberate foreground/midground/background separation, rich but controlled color, soft cinematic lighting, and readable vertical staging. The protagonist must remain recognizably the same character across the whole video: preserve face, body proportions, clothing, colors, accessories, and visual identity. When the topic is cooking, use a friendly cartoon chef in a recognizable kitchen; for other topics, adapt the protagonist and setting to the subject rather than inserting an unrelated chef. Build real scene elements and useful props (tools, ingredients, objects, surfaces, furniture and environmental details) instead of generic geometric symbols. Show a clear beginning, action and resulting state. Do not use the old navy/cyan technology tunnel look, generic icon slides, stock-photo collages, anime, photorealism, or unrelated style changes. No text embedded in the artwork; reserve clean areas for separately rendered captions.",
  motion: "Animate the story, not just the camera: the same character performs visible purposeful actions such as pointing, picking up, cutting, stirring, pouring, opening, turning, comparing, demonstrating, reacting and presenting a result. Animate relevant props and environmental elements with coordinated timing; use character-part rigs and object layers where available. Maintain spatial continuity and consistent prop states between shots. Use camera moves only to support the action. Every shot must visibly change through a meaningful action or state transition; reject static slides with only zoom or pan.",
  audit: "Check the same protagonist identity across all shots (face, proportions, clothing, palette and accessories); recognizable topic-specific props and setting; distinct foreground, character, props and background; meaningful visible actions; consistent object states and spatial continuity; readable vertical composition; and captions kept separate from artwork. Reject generic placeholder shapes, duplicated layers, static slides with camera-only movement, character redesign between shots, and style drift."
});

export function resolveVisualStyleProfile() {
  return { ...LOCKED_STYLE };
}

export function getVisualStyleProfileIds() {
  return [LOCKED_STYLE.id];
}
