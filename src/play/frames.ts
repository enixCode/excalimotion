// What the playback shows, step by step: pieces, in layer order, and a framing.
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { framesOf } from "../../server/short.ts";
import { changesAt, isObject, keyOf, labelOf, objectsAt, stepOf } from "../links.ts";

type Elements = readonly ExcalidrawElement[];
export type View = { frame: ExcalidrawElement; step: number };
/** What moves as one block. The text of a box is a separate piece: it is not distorted when the box grows. */
export type Piece = { key: string; object: ExcalidrawElement; elements: ExcalidrawElement[] };
export type Box = { x: number; y: number; width: number; height: number };

const stepsOf = (scene: Elements, frame: ExcalidrawElement) =>
  [...new Set([1, ...scene.filter((element) => element.frameId === frame.id && isObject(element)).flatMap(changesAt)])].sort((a, b) => a - b);

/** The whole playback: the steps of each frame, except those where nothing changes. */
export const viewsOf = (scene: Elements): View[] => framesOf(scene).flatMap((frame) => stepsOf(scene, frame).map((step) => ({ frame, step })));

/** The frames and what they contain, without the drafts around them. */
export function insideFrames(scene: Elements) {
  const frames = new Set<string | null>(framesOf(scene).map(({ id }) => id));
  const inside = new Set<string | null>(scene.filter(({ id, frameId }) => frames.has(id) || frames.has(frameId)).map(({ id }) => id));
  return scene.filter((element) => inside.has(element.id) || (element.type === "text" && inside.has(element.containerId)));
}

/** A rectangle named "camera" is not drawn: it gives the framing. The old text "caméra" still works, because existing drawings use it. */
function isCamera(scene: Elements, object: ExcalidrawElement) {
  const label = object.type === "rectangle" && labelOf(scene, object);
  return Boolean(label && label.type === "text" && ["camera", "caméra"].includes(label.originalText.trim().toLowerCase()));
}

export function framingOf(scene: Elements, { frame, step }: View): Box {
  const cameras = objectsAt(scene, frame.id, step).filter((object) => isCamera(scene, object));
  const { x, y, width, height } = cameras.sort((a, b) => stepOf(a) - stepOf(b)).at(-1) ?? frame;
  return { x: x - frame.x, y: y - frame.y, width, height };
}

export function piecesOf(scene: Elements, { frame, step }: View): Piece[] {
  const taken = new Set<string>();
  return objectsAt(scene, frame.id, step)
    .filter((object) => !isCamera(scene, object))
    .flatMap((object) => {
      const linked = keyOf(object);
      const key = linked && !taken.has(linked) ? linked : object.id;
      taken.add(key);
      const text = labelOf(scene, object);
      if (!text) return [{ key, object, elements: [object] }];
      // The text of an arrow stays with it: Excalidraw interrupts the line behind it.
      if (object.type === "arrow") return [{ key, object, elements: [object, text] }];
      return [{ key, object, elements: [object] }, { key: `${key} text`, object, elements: [text] }];
    });
}

/** Objects that arrive enter from top to bottom, then from left to right. Arrows come last. */
export const entranceOrder = (pieces: Piece[]) =>
  [...new Set(pieces.map(({ object }) => object))].sort((a, b) => Number(a.type === "arrow") - Number(b.type === "arrow") || a.y - b.y || a.x - b.x);
