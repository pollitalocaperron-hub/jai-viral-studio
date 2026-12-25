const LOCKED_STYLE = Object.freeze({
  id: "cinematic-cartoon-story",
  label: "J.A.I. Animated Narrative · ilustración 2D con personajes persistentes",
  references: ["referencia audiovisual del chef animado y su cocina"],
  palette: "paleta editorial viva y coherente con el tema; colores cálidos para personajes, alimentos y objetos; fondos ilustrados con profundidad; contraste alto para subtítulos legibles",
  prompt: "Premium cinematic 2D narrative animation, vertical 9:16, composed as a complete illustrated film scene rather than a slide. Keep one identical protagonist in every shot: same face, proportions, outfit and colors. Cooking uses the same friendly chef in a fully recognizable working kitchen with specific ingredients and utensils; other topics use a subject-matter-appropriate guide and location. Show rich scene depth, foreground and background details, tactile materials, expressive faces, functional props, motivated lighting, and clear physical storytelling. Avoid title cards, repeated words, empty backgrounds, abstract geometric placeholders, icon slides and decorative shapes.",
  motion: "Direct observable cause-and-effect actions: the character reaches, grips, lifts, cuts, stirs, pours, turns, opens, compares or presents a specific object. Show the object before, during and after the action; coordinate arm and prop movement, secondary environmental motion, camera framing and shot timing. Preserve character rig, object identity, spatial continuity and material state. Camera movement alone never counts.",
  audit: "Verify a readable subject-specific scene, same protagonist and outfit, six distinct functional layers, recognizable topic-specific props and environment, foreground/background depth, coherent object states, and visible arm-plus-prop cause-and-effect movement in every shot. Reject repeated text, title cards, empty frames, generic squares/ovals, abstract placeholders, static slides, character redesign and style drift."
});

export function resolveVisualStyleProfile() {
  return { ...LOCKED_STYLE };
}

export function getVisualStyleProfileIds() {
  return [LOCKED_STYLE.id];
}
