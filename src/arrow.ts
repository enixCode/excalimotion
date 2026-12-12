// Le tracé d'une flèche entre deux éléments. Excalidraw le recalcule quand on déplace un élément à la souris, mais n'offre pas cette fonction.
export type Point = [number, number];
type Box = { type: string; x: number; y: number; width: number; height: number };

export const GAP = 6; // espace entre la pointe et l'élément

const center = (box: Box): Point => [box.x + box.width / 2, box.y + box.height / 2];

/** Le point où la ligne qui va du centre vers la cible sort de l'élément, plus l'espace. */
function edge(box: Box, [targetX, targetY]: Point): Point {
  const [x, y] = center(box);
  const dx = targetX - x, dy = targetY - y;
  if (!dx && !dy) return [x, y];
  const across = Math.abs(dx) / (box.width / 2), down = Math.abs(dy) / (box.height / 2);
  // shortcut: un élément tourné est traité comme s'il était droit, à corriger si Claude doit relier des éléments tournés.
  const reach = 1 / (box.type === "ellipse" ? Math.hypot(across, down) : box.type === "diamond" ? across + down : Math.max(across, down));
  const t = reach + GAP / Math.hypot(dx, dy);
  return [x + dx * t, y + dy * t];
}

/** Attache les bouts d'une flèche à ses éléments. Les points du milieu, posés par l'utilisateur, ne bougent pas. */
export function connect(points: Point[], start?: Box, end?: Box): Point[] {
  const [first, last] = [points[0], points.at(-1)!];
  const straight = points.length === 2;
  const startTarget = straight ? (end ? center(end) : last) : points[1];
  const endTarget = straight ? (start ? center(start) : first) : points.at(-2)!;
  return [start ? edge(start, startTarget) : first, ...points.slice(1, -1), end ? edge(end, endTarget) : last];
}
