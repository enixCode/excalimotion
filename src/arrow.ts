// The path of an arrow between two elements. Excalidraw recomputes it when you move an element with the mouse, but does not offer this function.
export type Point = [number, number];
type Box = { type: string; x: number; y: number; width: number; height: number };

export const GAP = 6; // space between the tip and the element

const center = (box: Box): Point => [box.x + box.width / 2, box.y + box.height / 2];

/** The point where the line from the center to the target leaves the element, plus the space. */
function edge(box: Box, [targetX, targetY]: Point): Point {
  const [x, y] = center(box);
  const dx = targetX - x, dy = targetY - y;
  if (!dx && !dy) return [x, y];
  const across = Math.abs(dx) / (box.width / 2), down = Math.abs(dy) / (box.height / 2);
  // shortcut: a rotated element is treated as if it were straight, to fix if Claude must link rotated elements.
  const reach = 1 / (box.type === "ellipse" ? Math.hypot(across, down) : box.type === "diamond" ? across + down : Math.max(across, down));
  const t = reach + GAP / Math.hypot(dx, dy);
  return [x + dx * t, y + dy * t];
}

/** Attaches the ends of an arrow to its elements. The middle points, set by the user, do not move. */
export function connect(points: Point[], start?: Box, end?: Box): Point[] {
  const [first, last] = [points[0], points.at(-1)!];
  const straight = points.length === 2;
  const startTarget = straight ? (end ? center(end) : last) : points[1];
  const endTarget = straight ? (start ? center(start) : first) : points.at(-2)!;
  return [start ? edge(start, startTarget) : first, ...points.slice(1, -1), end ? edge(end, endTarget) : last];
}
