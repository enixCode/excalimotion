// Ce que l'animation sait d'un objet, dans customData : le même objet ailleurs (key), l'étape où il arrive (step), la dernière où il est là (until), son effet (effect).
// Un objet qui change à une étape a deux versions, deux éléments de même clé : la seconde, à cette étape, prend la place de la première.
// Un lien entre deux frames n'est jamais deviné : il vient de la duplication d'une frame, de « Lier » ou de Claude.
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { Effect } from "../server/short.ts";

type Elements = readonly ExcalidrawElement[];
/** Les réglages d'un élément. `steps` est celui d'une frame. Une valeur « undefined » est retirée. */
export type Tags = { key?: string; step?: number; until?: number; effect?: Effect; steps?: number };

export const keyOf = (element: ExcalidrawElement): string | undefined => element.customData?.key || undefined;
export const stepOf = (element: ExcalidrawElement): number => element.customData?.step ?? 1;
export const untilOf = (element: ExcalidrawElement): number => element.customData?.until ?? Infinity;
export const effectOf = (element: ExcalidrawElement): Effect => element.customData?.effect ?? "draw";
export const newKey = () => Math.random().toString(36).slice(2, 8);

/** Ce qui a une étape et des liens : ni une frame, ni le texte d'une boîte, qui suit sa boîte. */
export const isObject = (element: ExcalidrawElement) => element.type !== "frame" && !(element.type === "text" && element.containerId);
export const labelOf = (scene: Elements, object: ExcalidrawElement) => scene.find((element) => element.type === "text" && element.containerId === object.id);

/** Toutes les versions d'un objet dans sa frame, dans l'ordre des étapes. */
export const versionsOf = (scene: Elements, object: ExcalidrawElement) =>
  keyOf(object) && object.frameId
    ? scene.filter((other) => isObject(other) && other.frameId === object.frameId && keyOf(other) === keyOf(object)).sort((a, b) => stepOf(a) - stepOf(b))
    : scene.filter(({ id }) => id === object.id);

/** Les étapes où un élément arrive ou part. */
export const changesAt = (object: ExcalidrawElement) => (untilOf(object) < Infinity ? [stepOf(object), untilOf(object) + 1] : [stepOf(object)]);

/** Le nombre d'étapes d'une frame. Une étape ajoutée où rien ne change encore compte aussi (steps). */
export const countSteps = (scene: Elements, frame: ExcalidrawElement) =>
  Math.max(frame.customData?.steps ?? 1, ...scene.filter((element) => element.frameId === frame.id && isObject(element)).flatMap(changesAt));

/** Les objets d'une frame à une étape. */
export function objectsAt(scene: Elements, frameId: string, step: number) {
  const there = scene.filter((element) => element.frameId === frameId && isObject(element) && stepOf(element) <= step);
  return there.filter((object) => untilOf(object) >= step && (!keyOf(object) || !there.some((other) => keyOf(other) === keyOf(object) && stepOf(other) > stepOf(object))));
}

/** Le même objet, dans les autres frames. */
export const twinsOf = (objects: Elements, scene: Elements) =>
  scene.filter((element) => element.frameId && isObject(element) && objects.some((object) => keyOf(object) && keyOf(object) === keyOf(element) && object.frameId !== element.frameId));

/** On lie des objets qui ne sont jamais là en même temps : chacun dans sa frame, ou à son étape. */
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
 * Ce que deviennent une frame ou un objet dupliqués.
 * - Frame : la nouvelle contient ce qui était affiché, en une seule étape, et chaque objet y est lié à celui d'origine (keys).
 * - Objet seul : un nouvel objet, sans lien.
 *
 * Avec Alt+glisser, Excalidraw laisse la copie sur place et déplace l'original : c'est alors l'original qui est le nouveau. `behind` donne l'original de chaque copie laissée.
 */
export function linkCopies(next: Elements, before: Elements) {
  const known = new Set(before.map(({ id }) => id));
  const behind = new Map<string, string>();
  const pairs = next.filter(({ id }) => !known.has(id)).map((copy) => {
    // Excalidraw ne dit pas d'où vient une copie. Au moment de l'appel, elle a encore le rang et la taille de son original.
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
    else if (!original) changes.set(added.id, fresh); // collée depuis une autre scène : elle garde ses propres liens
    else {
      const key = keyOf(original) ?? newKey();
      keys.set(original.id, key);
      changes.set(added.id, { ...fresh, key });
    }
  }
  return { changes, keys, behind };
}
