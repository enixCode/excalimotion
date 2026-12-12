// Finds placement defects that are almost always unintended: Claude fixes them without looking at an image.
// An arrow that crosses boxes and boxes that overlap are often intended: they are not reported.
import type { Loose } from "./short.ts";

const EDGE = 4; // the hand-drawn stroke goes a little past its position
const NEAR = 5;
const SHAPES = ["rectangle", "ellipse", "diamond"];

type Bounds = { left: number; top: number; right: number; bottom: number };

// shortcut: rotation is ignored, add it if Claude can ever rotate an element.
function boundsOf({ x, y, width, height, points = [[0, 0], [width, height]] }: Loose): Bounds {
  const xs = points.map((point: number[]) => x + point[0]);
  const ys = points.map((point: number[]) => y + point[1]);
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}

const overlap = (a: Bounds, b: Bounds) =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
const contains = (a: Bounds, b: Bounds) => a.left <= b.left && a.top <= b.top && a.right >= b.right && a.bottom >= b.bottom;

/** The defects of the elements Claude just changed, never those of the rest of the scene. */
export function misplaced(elements: readonly Loose[], ids: readonly string[]): string[] {
  const scene = new Map(elements.map((element) => [element.id as string, element]));
  const checked = new Set<string>();
  const found: string[] = [];
  /** The first and last step of an element. It leaves when another element with the same key, in its frame, takes its place. */
  const stepsOf = (element: Loose) => {
    const object = scene.get(element.containerId) ?? element;
    const { key, step = 1, until = Infinity } = object.customData ?? {};
    const next = elements.filter((other) => key && other.customData?.key === key && other.frameId === object.frameId && (other.customData.step ?? 1) > step);
    return [step, Math.min(until, ...next.map((other) => other.customData.step - 1))];
  };
  const meet = (a: Loose, b: Loose) => stepsOf(a)[0] <= stepsOf(b)[1] && stepsOf(b)[0] <= stepsOf(a)[1];

  for (const id of new Set(ids)) {
    const element = scene.get(id);
    if (!element || element.type === "frame") continue;
    checked.add(id);
    const own = boundsOf(element);
    const near = elements.filter((other) => (other.frameId ?? null) === (element.frameId ?? null) && !checked.has(other.containerId ?? other.id) && meet(other, element));

    const frame = scene.get(element.frameId);
    if (frame) {
      const edge = boundsOf(frame);
      const sides = [own.left - edge.left < EDGE && "left", own.top - edge.top < EDGE && "top", edge.right - own.right < EDGE && "right", edge.bottom - own.bottom < EDGE && "bottom"].filter(Boolean);
      // All four edges at once: it is a background.
      if (sides.length && sides.length < 4) found.push(`"${id}" touches or crosses the ${sides.join(" and ")} edge of its frame.`);
    }

    const text = elements.find((other) => other.type === "text" && (other.containerId ?? other.id) === id);
    for (const other of near) {
      if (text && other.type === "text" && overlap(boundsOf(text), boundsOf(other))) found.push(`The texts of "${id}" and "${other.containerId ?? other.id}" overlap.`);
    }

    if (!SHAPES.includes(element.type)) continue;
    const shapes = near.filter((other) => SHAPES.includes(other.type)).map((other) => ({ id: other.id, ...boundsOf(other) })).filter((other) => !contains(own, other) && !contains(other, own));
    for (const [start, end, after, before] of [["left", "right", "right of", "left of"], ["top", "bottom", "below", "above"]] as const) {
      // Aligned with a box by an edge or by the center: the offset from the others is intended.
      const aligned = shapes.some((other) => [own[start] - other[start], own[end] - other[end], (own[start] + own[end] - other[start] - other[end]) / 2].some((gap) => Math.abs(gap) < 1));
      const close = !aligned && shapes.find((other) => Math.abs(own[start] - other[start]) <= NEAR);
      if (!close) continue;
      const gap = own[start] - close[start];
      found.push(`Almost aligned: the ${start} of "${id}" is ${Math.round(Math.abs(gap))} px ${gap > 0 ? after : before} the ${start} of "${close.id}".`);
    }
  }
  return found;
}
