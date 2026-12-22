const LOCKED_STYLE = Object.freeze({
  id: "jai-animated-narrative-2d",
  label: "J.A.I. Animated Narrative · ilustración 2D con personajes persistentes",
  references: ["referencia audiovisual del chef animado y su cocina"],
  palette: "paleta editorial viva y coherente con el tema; colores cálidos para personajes, alimentos y objetos; fondos ilustrados con profundidad; contraste alto para subtítulos legibles",
  prompt: "Create a cohesive 2D animated narrative illustration, like a polished educational cartoon short. Build a recognizable recurring main character with a stable face, body proportions, clothing, colors and silhouette across every shot. Use expressive character poses, readable facial expressions, carefully illustrated environments and functional props. For cooking or food topics, use a lively illustrated kitchen with a chef character, counter, stove, pan, knife, ingredients, steam and fire only when relevant; for other topics, create an equally specific environment and recurring character suited to that subject. Compose scenes as layered 2D artwork with foreground, character, props and background separated for animation. Keep the same character identity, object design, lighting logic and art direction across the whole video. Use clean detailed contours, appealing color, visual depth and clear staging. This is animated editorial storytelling, not a slideshow, generic geometric infographic, static poster, stock-photo montage, photorealistic footage or 3D CGI.",
  motion: "Animate meaningful actions that advance the explanation: the character looks, gestures, points, holds and uses objects; props move and change state; ingredients are cut, mixed, heated or revealed when relevant; objects enter, turn, open, compare and react. Use articulated character parts and layered object motion, with anticipation, action and settle phases. Vary camera framing and transitions to support the narrative. Every shot must visibly change through purposeful action; zooming or panning a static image alone does not qualify.",
  audit: "Verify a consistent recurring character and environment across shots; recognizable topic-specific props; clear expressive poses; distinct visual states; visible purposeful actions; stable object identity and continuity; readable 9:16 composition and subtitles; and a coherent illustrated 2D cartoon style. Reject generic placeholder shapes, unrelated stock assets, character redesign between shots, static slideshow sequences and motion consisting only of zoom or pan."
});

export function resolveVisualStyleProfile() {
  return { ...LOCKED_STYLE };
}

export function getVisualStyleProfileIds() {
  return [LOCKED_STYLE.id];
}
