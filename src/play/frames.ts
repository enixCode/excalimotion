// Ce que la lecture montre, étape par étape : des pièces, dans l'ordre des calques, et un cadrage.
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { framesOf } from "../../server/short.ts";
import { changesAt, isObject, keyOf, labelOf, objectsAt, stepOf } from "../links.ts";

type Elements = readonly ExcalidrawElement[];
export type View = { frame: ExcalidrawElement; step: number };
/** Ce qui bouge d'un seul bloc. Le texte d'une boîte est une pièce à part : il ne se déforme pas quand elle grandit. */
export type Piece = { key: string; object: ExcalidrawElement; elements: ExcalidrawElement[] };
export type Box = { x: number; y: number; width: number; height: number };

const stepsOf = (scene: Elements, frame: ExcalidrawElement) =>
  [...new Set([1, ...scene.filter((element) => element.frameId === frame.id && isObject(element)).flatMap(changesAt)])].sort((a, b) => a - b);

/** Toute la lecture : les étapes de chaque frame, sauf celles où rien ne change. */
export const viewsOf = (scene: Elements): View[] => framesOf(scene).flatMap((frame) => stepsOf(scene, frame).map((step) => ({ frame, step })));

/** Un rectangle nommé « caméra » ne se dessine pas : il donne le cadrage. */
function isCamera(scene: Elements, object: ExcalidrawElement) {
  const label = object.type === "rectangle" && labelOf(scene, object);
  return Boolean(label && label.type === "text" && label.originalText.trim().toLowerCase() === "caméra");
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
      // Le texte d'une flèche reste avec elle : Excalidraw interrompt le trait derrière lui.
      if (object.type === "arrow") return [{ key, object, elements: [object, text] }];
      return [{ key, object, elements: [object] }, { key: `${key} texte`, object, elements: [text] }];
    });
}

/** Les objets qui arrivent entrent de haut en bas, puis de gauche à droite. Les flèches passent en dernier. */
export const entranceOrder = (pieces: Piece[]) =>
  [...new Set(pieces.map(({ object }) => object))].sort((a, b) => Number(a.type === "arrow") - Number(b.type === "arrow") || a.y - b.y || a.x - b.x);
