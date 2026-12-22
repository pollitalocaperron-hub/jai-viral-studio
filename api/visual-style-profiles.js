const LOCKED_STYLE = Object.freeze({
  id: "cinematic-cartoon-story",
  label: "J.A.I. Animated Narrative · ilustración 2D con personajes persistentes",
  references: ["referencia audiovisual del chef animado y su cocina"],
  palette: "paleta editorial viva y coherente con el tema; colores cálidos para personajes, alimentos y objetos; fondos ilustrados con profundidad; contraste alto para subtítulos legibles",
  prompt: "Polished educational 2D cartoon, vertical 9:16. Keep one identical protagonist in every shot: same face, proportions, outfit and colors. Cooking uses the same friendly chef in a recognizable kitchen; other topics use a relevant guide. Draw expressive faces, clear silhouettes, concrete props, dimensional illustrated settings and clean caption space. No icon slides, stock collage, photorealism, anime, 3D CGI or navy/cyan tech tunnel.",
  motion: "Show physical actions: point, pick up, cut, stir, pour, lift, turn, open, compare and present. Animate the character arm and manipulated prop with coordinated timing; preserve rig, spatial continuity and object state. Camera movement alone never counts.",
  audit: "Verify the same protagonist and outfit, six readable scene layers, topic-specific props and setting, coherent object states and visible arm-plus-prop movement in every shot. Reject static slides, placeholders, character redesign and style drift."
});

export function resolveVisualStyleProfile() {
  return { ...LOCKED_STYLE };
}

export function getVisualStyleProfileIds() {
  return [LOCKED_STYLE.id];
}
