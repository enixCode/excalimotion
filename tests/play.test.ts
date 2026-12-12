import assert from "node:assert/strict";
import { test } from "node:test";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { canLink, linkCopies, twinsOf } from "../src/links.ts";
import { entranceOrder, framingOf, piecesOf, viewsOf } from "../src/play/frames.ts";

const element = (id: string, frameId: string | null, more: object = {}) =>
  ({ id, type: "rectangle", frameId, x: 0, y: 0, width: 100, height: 60, index: id, customData: undefined, ...more }) as unknown as ExcalidrawElement;
const frame = (id: string, more: object = {}) => element(id, null, { type: "frame", width: 640, height: 360, ...more });
const key = (value: string) => ({ customData: { key: value } });
const at = (step: number, k?: string) => ({ customData: { step, ...(k && { key: k }) } });

test("lier à la main : des objets de frames différentes, ou d'étapes différentes", () => {
  const [a, b, old, free] = [element("a", "F1", key("hist")), element("b", "F2"), element("old", "F2", key("hist")), element("free", null)];
  const scene = [a, b, old, free];
  assert.ok(canLink([a, b], scene));
  assert.ok(!canLink([a], scene) && !canLink([b, old], scene) && !canLink([a, free], scene) && !canLink([a, old], scene), "seul, même frame, hors frame, déjà liés");
  assert.ok(canLink([element("x", "F1"), element("y", "F1", at(2))], []), "dans une même frame, à deux étapes");
  assert.deepEqual(twinsOf([a], scene), [old]);
});

test("une frame collée depuis une autre scène garde ses liens et n'en crée pas avec celle-ci", () => {
  const before = [frame("F1", { width: 500 }), element("a", "F1", { width: 33 })];
  const { changes, keys } = linkCopies([...before, frame("F9", { index: "F1" }), element("z", "F9", { index: "a", ...key("hist") })], before);
  assert.deepEqual([keys.size, changes.has("a"), "key" in changes.get("z")!], [0, false, false]);
});

test("les pièces d'une frame : liens, textes, caméra", () => {
  const scene = [
    frame("F1", { x: 1000, y: 500 }),
    element("a", "F1", { ...key("hist"), y: 10 }), element("ta", "F1", { type: "text", containerId: "a", originalText: "Historique" }),
    element("twice", "F1", { ...key("hist"), y: 5 }),
    element("plain", "F1", { y: 5, x: -1 }),
    element("go", "F1", { type: "arrow", y: 0 }), element("tg", "F1", { type: "text", containerId: "go", originalText: "oui" }),
    element("cam", "F1", { x: 1040, y: 650, width: 560, height: 180 }), element("tc", "F1", { type: "text", containerId: "cam", originalText: "Caméra" }),
    element("elsewhere", "F2"),
  ];
  const view = { frame: scene[0], step: 1 };
  const pieces = piecesOf(scene, view);
  assert.deepEqual(pieces.map((piece) => [piece.key, piece.elements.map(({ id }) => id).join("+")]), [["hist", "a"], ["hist texte", "ta"], ["twice", "twice"], ["plain", "plain"], ["go", "go+tg"]]);
  assert.deepEqual(entranceOrder(pieces).map(({ id }) => id), ["plain", "twice", "a", "go"], "de haut en bas, de gauche à droite, les flèches en dernier");
  assert.deepEqual(framingOf(scene, view), { x: 40, y: 150, width: 560, height: 180 });
  assert.deepEqual(framingOf([], view), { x: 0, y: 0, width: 640, height: 360 });
});

test("les étapes d'une frame : un objet arrive à la sienne, une copie liée prend la place de l'original", () => {
  const scene = [
    element("a", "F1", key("box")), element("b", "F1", at(3, "box")), element("tb", "F1", { type: "text", containerId: "b", originalText: "Boîte" }),
    element("go", "F1", { type: "arrow", ...at(2) }), element("late", "F1", at(5)),
    element("bye", "F2", { customData: { until: 2 } }), frame("F1", { name: "01" }), frame("F2", { name: "02", customData: { steps: 9 } }),
  ];
  assert.deepEqual(viewsOf(scene).map((view) => `${view.frame.id} ${view.step}`), ["F1 1", "F1 2", "F1 3", "F1 5", "F2 1", "F2 3"], "une étape où rien ne change n'est pas lue");
  const shown = viewsOf(scene).map((view) => piecesOf(scene, view).map((piece) => `${piece.key}=${piece.elements[0].id}`).join(" "));
  assert.deepEqual(shown, ["box=a", "box=a go=go", "box=b box texte=tb go=go", "box=b box texte=tb go=go late=late", "bye=bye", ""]);
});
