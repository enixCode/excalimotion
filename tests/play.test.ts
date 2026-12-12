import assert from "node:assert/strict";
import { test } from "node:test";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { framesOf, timingOf, titleOf, withTiming } from "../server/short.ts";
import { canLink, linkCopies, twinsOf } from "../src/links.ts";
import { entranceOrder, framingOf, insideFrames, piecesOf, viewsOf } from "../src/play/frames.ts";
import { pageHtml } from "../src/play/page.ts";

const element = (id: string, frameId: string | null, more: object = {}) =>
  ({ id, type: "rectangle", frameId, x: 0, y: 0, width: 100, height: 60, index: id, customData: undefined, ...more }) as unknown as ExcalidrawElement;
const frame = (id: string, more: object = {}) => element(id, null, { type: "frame", width: 640, height: 360, ...more });
const key = (value: string) => ({ customData: { key: value } });
const at = (step: number, k?: string) => ({ customData: { step, ...(k && { key: k }) } });

test("link by hand: objects from different frames, or from different steps", () => {
  const [a, b, old, free] = [element("a", "F1", key("hist")), element("b", "F2"), element("old", "F2", key("hist")), element("free", null)];
  const scene = [a, b, old, free];
  assert.ok(canLink([a, b], scene));
  assert.ok(!canLink([a], scene) && !canLink([b, old], scene) && !canLink([a, free], scene) && !canLink([a, old], scene), "alone, same frame, outside a frame, already linked");
  assert.ok(canLink([element("x", "F1"), element("y", "F1", at(2))], []), "in the same frame, at two steps");
  assert.deepEqual(twinsOf([a], scene), [old]);
});

test("a frame pasted from another scene keeps its links and creates none with this one", () => {
  const before = [frame("F1", { width: 500 }), element("a", "F1", { width: 33 })];
  const { changes, keys } = linkCopies([...before, frame("F9", { index: "F1" }), element("z", "F9", { index: "a", ...key("hist") })], before);
  assert.deepEqual([keys.size, changes.has("a"), "key" in changes.get("z")!], [0, false, false]);
});

test("the pieces of a frame: links, texts, camera", () => {
  const scene = [
    frame("F1", { x: 1000, y: 500 }),
    element("a", "F1", { ...key("hist"), y: 10 }), element("ta", "F1", { type: "text", containerId: "a", originalText: "History" }),
    element("twice", "F1", { ...key("hist"), y: 5 }),
    element("plain", "F1", { y: 5, x: -1 }),
    element("go", "F1", { type: "arrow", y: 0 }), element("tg", "F1", { type: "text", containerId: "go", originalText: "oui" }),
    element("cam", "F1", { x: 1040, y: 650, width: 560, height: 180 }), element("tc", "F1", { type: "text", containerId: "cam", originalText: "Camera" }),
    element("elsewhere", "F2"),
  ];
  const view = { frame: scene[0], step: 1 };
  const pieces = piecesOf(scene, view);
  assert.deepEqual(pieces.map((piece) => [piece.key, piece.elements.map(({ id }) => id).join("+")]), [["hist", "a"], ["hist text", "ta"], ["twice", "twice"], ["plain", "plain"], ["go", "go+tg"]]);
  assert.deepEqual(entranceOrder(pieces).map(({ id }) => id), ["plain", "twice", "a", "go"], "top to bottom, left to right, arrows last");
  assert.deepEqual(framingOf(scene, view), { x: 40, y: 150, width: 560, height: 180 });
  assert.deepEqual(framingOf([], view), { x: 0, y: 0, width: 640, height: 360 });
});

test("the steps of a frame: an object arrives at its own, a linked copy takes the place of the original", () => {
  const scene = [
    element("a", "F1", key("box")), element("b", "F1", at(3, "box")), element("tb", "F1", { type: "text", containerId: "b", originalText: "Box" }),
    element("go", "F1", { type: "arrow", ...at(2) }), element("late", "F1", at(5)),
    element("bye", "F2", { customData: { until: 2 } }), frame("F1", { name: "01" }), frame("F2", { name: "02", customData: { steps: 9 } }),
  ];
  assert.deepEqual(viewsOf(scene).map((view) => `${view.frame.id} ${view.step}`), ["F1 1", "F1 2", "F1 3", "F1 5", "F2 1", "F2 3"], "a step where nothing changes is not played");
  const shown = viewsOf(scene).map((view) => piecesOf(scene, view).map((piece) => `${piece.key}=${piece.elements[0].id}`).join(" "));
  assert.deepEqual(shown, ["box=a", "box=a go=go", "box=b box text=tb go=go", "box=b box text=tb go=go late=late", "bye=bye", ""]);
});

test("the timing at the end of the name of a frame", () => {
  const read = (name: string | null) => { const { duration, curve } = timingOf(name); return `${titleOf(name)}|${duration}|${curve ?? ""}`; };
  assert.deepEqual(
    ["03 Role [1200ms easeOut]", "03 Role [1200 ms]", "Role [EASEIN]", "Role[0ms]", "Role [99999ms]", "[300ms]", "Role", null].map(read),
    ["03 Role|1200|easeOut", "03 Role|1200|", "Role|700|easeIn", "Role|0|", "Role|10000|", "|300|", "Role|700|", "|700|"],
  );
  for (const name of ["Role []", "Role [draft]", "Role [1200ms bounce]", "[300ms] Role", "Role [1200]"]) assert.equal(read(name), `${name}|700|`, "an ordinary name");
  assert.equal(withTiming("03 Role [1200ms easeOut]", { duration: 300 }), "03 Role [300ms]");
  assert.equal(withTiming("03 Role [1200ms easeOut]", { duration: 700 }), "03 Role", "the usual timing writes nothing");
  assert.deepEqual([withTiming(null, { duration: 700 }), withTiming(null, { duration: 300, curve: "linear" })], [null, "[300ms linear]"]);
  const frames = [frame("b", { name: "Role 2" }), frame("a", { name: "Role [300ms]" }), frame("none", { name: "[300ms]" }), frame("c", { name: "Role 10 [linear]" })];
  assert.deepEqual(framesOf(frames).map(({ id }) => id), ["none", "a", "b", "c"], "the timing does not change the order");
});

test("a page downloaded for a website: no draft in it, and a text cannot close its script", () => {
  const label = element("label", null, { type: "text", containerId: "a", originalText: "</script><script>alert(1)</script>" });
  const scene = [frame("F"), element("a", "F"), label, element("draft", null), element("lost", "deleted frame")];
  const inside = insideFrames(scene);
  assert.deepEqual(inside.map(({ id }) => id), ["F", "a", "label"]);
  const html = pageHtml({ name: "demo", background: "#fff", dark: false, scene: inside, sketches: {}, images: {}, films: {} }, "", 'const end = "</script>";');
  const scripts = [...html.matchAll(/<script[^>]*>(.*?)<\/script>/gs)].map(([, text]) => text);
  assert.equal(scripts.length, 2);
  assert.deepEqual(JSON.parse(scripts[0]).scene, JSON.parse(JSON.stringify(inside)));
  assert.equal(scripts[1], 'const end = "<\\/script>";');
});
