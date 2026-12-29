const LOCKED_STYLE = Object.freeze({
  id: "cinematic-cartoon-story",
  label: "J.A.I. Animated Narrative · ilustración 2D con sujetos y capas persistentes",
  references: ["referencia audiovisual de animación 2D narrativa con objetos funcionales, profundidad y movimiento físico"],
  palette: "paleta editorial viva y coherente con el tema; colores cálidos para personajes, alimentos y objetos; fondos ilustrados con profundidad; contraste alto para subtítulos legibles",
  prompt: "Premium cinematic 2D narrative animation, vertical 9:16, composed as a complete illustrated film scene rather than a slide. Preserve the identity, proportions, materials and colors of recurring subjects only when the story requires them; never force a human protagonist. Cooking may be told through ingredients, utensils, cookware and food transformations, with a chef only when human interaction is essential. Show rich scene depth, foreground and background details, tactile materials, expressive faces, functional props, motivated lighting, and clear physical storytelling. Every major subject, ingredient, tool and prop must have a carefully designed, recognizable silhouette with internal contours, material marks, highlights, shadow shapes and at least two distinct visual details; primary-object paths require at least 110 characters and 3 C/Q curves or 8 L/H/V segments, with separate internal detail subpaths rather than a single oval or simple polygon. Compose six functional layers as a cohesive illustrated scene, not six flat icons. Use layered color variation, bevel-like highlights, subtle surface texture and visible form volume. Avoid title cards, repeated words, empty backgrounds, abstract geometric placeholders, icon slides and decorative shapes.",
  motion: "Direct observable cause-and-effect actions: a hand or functional object reaches, grips, lifts, cuts, stirs, pours, turns, opens, compares or presents a specific subject. Show the subject before, during and after the action; coordinate interacting layers, secondary environmental motion, camera framing and shot timing. Preserve character rig, object identity, spatial continuity and material state. Camera movement alone never counts.",
  audit: "Verify a readable subject-specific scene, consistent identity for recurring subjects, six distinct functional layers, recognizable topic-specific props and environment, foreground/background depth, coherent object states, rich silhouette design, visible internal details, material variation, highlights and shadows, and visible cause-and-effect movement between relevant functional layers in every shot. Reject flat single-shape icons and featureless solid-color objects. Reject repeated text, title cards, empty frames, generic squares/ovals, abstract placeholders, static slides, character redesign and style drift."
});

export function resolveVisualStyleProfile() {
  return { ...LOCKED_STYLE };
}

export function getVisualStyleProfileIds() {
  return [LOCKED_STYLE.id];
}
