// What the animation knows about an object, in customData: the same object elsewhere (key), the step where it arrives (step), the last one where it is there (until), its effect (effect).
// An object that changes at a step has two versions, two elements with the same key: the second one, at that step, takes the place of the first.
// A link between two frames is never guessed: it comes from duplicating a frame, from "Link" or from Claude.
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { Effect } from "../server/short.ts";

type Elements = readonly ExcalidrawElement[];
/** The settings of an element. `steps` is the one of a frame. An "undefined" value is removed. */
export type Tags = { key?: string; step?: number; until?: number; effect?: Effect; steps?: number };

export const keyOf = (element: ExcalidrawElement): string | undefined => element.customData?.key || undefined;
export const stepOf = (element: ExcalidrawElement): number => element.customData?.step ?? 1;
export const untilOf = (element: ExcalidrawElement): number => element.customData?.until ?? Infinity;
export const effectOf = (element: ExcalidrawElement): Effect => element.customData?.effect ?? "draw";
export const newKey = () => Math.random().toString(36).slice(2, 8);

/** What has a step and links: neither a frame, nor the text of a box, which follows its box. */
export const isObject = (element: ExcalidrawElement) => element.type !== "frame" && !(element.type === "text" && element.containerId);
export const labelOf = (scene: Elements, object: ExcalidrawElement) => scene.find((element) => element.type === "text" && element.containerId === object.id);

/** All versions of an object in its frame, in step order. */
export const versionsOf = (scene: Elements, object: ExcalidrawElement) =>
  keyOf(object) && object.frameId
    ? scene.filter((other) => isObject(other) && other.frameId === object.frameId && keyOf(other) === keyOf(object)).sort((a, b) => stepOf(a) - stepOf(b))
    : scene.filter(({ id }) => id === object.id);

/** The steps where an element arrives or leaves. */
export const changesAt = (object: ExcalidrawElement) => (untilOf(object) < Infinity ? [stepOf(object), untilOf(object) + 1] : [stepOf(object)]);

/** The number of steps of a frame. A step added where nothing changes yet counts too (steps). */
export const countSteps = (scene: Elements, frame: ExcalidrawElement) =>
  Math.max(frame.customData?.steps ?? 1, ...scene.filter((element) => element.frameId === frame.id && isObject(element)).flatMap(changesAt));

/** The objects of a frame at a step. */
export function objectsAt(scene: Elements, frameId: string, step: number) {
  const there = scene.filter((element) => element.frameId === frameId && isObject(element) && stepOf(element) <= step);
  return there.filter((object) => untilOf(object) >= step && (!keyOf(object) || !there.some((other) => keyOf(other) === keyOf(object) && stepOf(other) > stepOf(object))));
}

/** The same object, in the other frames. */
export const twinsOf = (objects: Elements, scene: Elements) =>
  scene.filter((element) => element.frameId && isObject(element) && objects.some((object) => keyOf(object) && keyOf(object) === keyOf(element) && object.frameId !== element.frameId));

/** You link objects that are never there at the same time: each in its frame, or at its step. */
export function canLink(objects: Elements, scene: Elements) {
  const versions = [...new Set(objects.flatMap((object) => versionsOf(scene, object)))];
  return (
    objects.length > 1 &&
    objects.every((object) => object.frameId) &&
    new Set(versions.map((version) => `${version.frameId} ${stepOf(version)}`)).size === versions.length &&
    !objects.every((object) => keyOf(object) && keyOf(object) === keyOf(objects[0]))
  );
}

/**
 * What a duplicated frame or object becomes.
 * - Frame: the new one contains what was shown, in one single step, and each object in it is linked to the original (keys).
 * - Single object: a new object, without a link.
 *
 * With Alt+drag, Excalidraw leaves the copy in place and moves the original: the original is then the new one. `behind` gives the original of each copy left behind.
 */
export function linkCopies(next: Elements, before: Elements) {
  const known = new Set(before.map(({ id }) => id));
  const behind = new Map<string, string>();
  const pairs = next.filter(({ id }) => !known.has(id)).map((copy) => {
    // Excalidraw does not say where a copy comes from. At the time of the call, it still has the rank and the size of its original.
    const original = before.find((e) => !e.isDeleted && e.index === copy.index && e.type === copy.type && e.width === copy.width && e.height === copy.height);
    const left = original && original.x === copy.x && original.y === copy.y;
    if (left) behind.set(copy.id, original.id);
    return { original, added: left ? original : copy };
  });
  const newFrames = new Set<string | null>(pairs.filter(({ added }) => added.type === "frame").map(({ added }) => added.id));

  const changes = new Map<string, Tags>();
  const keys = new Map<string, string>();
  const fresh = { step: undefined, until: undefined, steps: undefined };
  for (const { original, added } of pairs) {
    if (added.type === "frame") changes.set(added.id, fresh);
    else if (!isObject(added)) continue;
    else if (!newFrames.has(added.frameId)) changes.set(added.id, { ...fresh, key: undefined });
    else if (!original) changes.set(added.id, fresh); // pasted from another scene: it keeps its own links
    else {
      const key = keyOf(original) ?? newKey();
      keys.set(original.id, key);
      changes.set(added.id, { ...fresh, key });
    }
  }
  return { changes, keys, behind };
}
