import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { misplaced } from "../server/check.ts";
import { column, gridImage } from "../server/grid.ts";
import { answerJob } from "../server/jobs.ts";
import { serveMcp } from "../server/mcp.ts";
import { sceneIn } from "../server/scenes.ts";
import { connect, GAP } from "../src/arrow.ts";

const frame = (id: string, name: string, x: number) => ({ type: "frame", id, name, x, y: 100, width: 640, height: 360 });
const box = { type: "rectangle", id: "box", frameId: "f1", x: 130, y: 120, width: 100, height: 50, strokeColor: "#1e1e1e", backgroundColor: "#a5d8ff", opacity: 100, customData: { key: "sys" } };
const label = { type: "text", id: "box-label", containerId: "box", frameId: "f1", x: 140, y: 130, width: 80, height: 25, text: "System\nprompt", originalText: "System prompt", fontSize: 16 };

function space() {
  const folder = mkdtempSync(join(tmpdir(), "space-"));
  writeFileSync(join(folder, "llm.excalidraw"), JSON.stringify({ elements: [box, label, frame("f10", "10 Fin", 900), frame("f1", "2 Début", 100)] }));
  const call = async (name: string, args: object = {}) => {
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
    const headers = { "content-type": "application/json", accept: "application/json, text/event-stream" };
    const text = await (await serveMcp(new Request("http://localhost:8095/mcp", { method: "POST", headers, body }), "key", folder)).text();
    const { result } = JSON.parse(text.match(/^data: (.*)$/m)?.[1] ?? text);
    return { failed: result.isError === true, content: result.content[0] };
  };
  return { folder, call };
}

test("Claude lit les frames dans l'ordre, avec des positions relatives et le texte des boîtes", async () => {
  const { call } = space();
  assert.equal((await call("list_scenes")).content.text, 'llm: "2 Début", "10 Fin"');
  assert.equal(
    (await call("read_scene", { scene: "llm", frame: "2 Début" })).content.text,
    'f1 frame "2 Début" 100,100 640x360\nbox rectangle "System prompt" 30,20 100x50 key=sys fontSize=16 backgroundColor=#a5d8ff',
  );
  assert.equal((await call("read_scene", { scene: "llm" })).content.text, 'f1 frame "2 Début": "System prompt"\nf10 frame "10 Fin": no text');
});

test("seuls les défauts presque toujours involontaires des éléments changés sont signalés", () => {
  const shape = (id: string, x: number, y: number, width = 100, height = 50) => ({ type: "rectangle", id, frameId: "f", x, y, width, height });
  const words = (id: string, x: number, y: number, containerId?: string) => ({ type: "text", id, containerId, frameId: "f", x, y, width: 80, height: 20 });
  const check = (elements: object[], ...ids: string[]) => misplaced([{ type: "frame", id: "f", x: 0, y: 0, width: 640, height: 360 }, ...elements], ids);

  assert.deepEqual(check([shape("a", 280, 280, 170, 80)], "a"), ['"a" touches or crosses the bottom edge of its frame.']);
  assert.deepEqual(check([shape("a", 20, 100), words("t", 30, 110, "a"), words("b", 60, 120)], "a", "b"), ['The texts of "a" and "b" overlap.']);
  assert.deepEqual(check([shape("a", 20, 103), shape("b", 200, 100)], "a", "b"), ['Almost aligned: the top of "a" is 3 px below the top of "b".']);

  const crossing = { type: "arrow", id: "arrow", frameId: "f", x: 20, y: 120, width: 500, height: 0, points: [[0, 0], [500, 0]] };
  assert.deepEqual(check([shape("a", 100, 100), shape("b", 150, 120), crossing], "a", "b", "arrow"), [], "flèche sur des boîtes, boîtes qui se chevauchent");
  assert.deepEqual(check([shape("back", 0, 0, 640, 360), shape("a", 100, 100), shape("in", 103, 103, 40, 20)], "back", "a", "in"), [], "fond, boîte dans une boîte");
  assert.deepEqual(check([shape("a", 20, 103, 100, 44), shape("b", 200, 100)], "a"), [], "centres alignés");
  assert.deepEqual(check([shape("a", 600, 340), shape("b", 20, 20)], "b"), [], "élément non changé");
});

test("une erreur dit à Claude quoi faire", async () => {
  const { call } = space();
  const unknown = await call("read_scene", { scene: "llm", frame: "3" });
  assert.ok(unknown.failed);
  assert.match(unknown.content.text, /"2 Début", "10 Fin"/);
  assert.match((await call("edit_scene", { scene: "llm", remove: ["box"] })).content.text, /open http:\/\/localhost:8095\/edit\/llm/);
  assert.ok((await call("read_scene", { scene: "../llm" })).failed);
});

test("une modification de Claude passe par un onglet, puis arrive partout comme celle d'un outil", async (t) => {
  const { folder, call } = space();
  const origins: string[] = [];
  t.after(
    sceneIn(folder, "llm").join((event, data: any) => {
      if (event === "change") origins.push(data.origin);
      if (event === "job") answerJob(data.id, { ok: [{ ...box, x: 180, height: 60, version: 2 }] });
    }),
  );
  const { content } = await call("edit_scene", { scene: "llm", set: [{ id: "box", x: 80 }] });
  assert.equal(content.text, "Done.\nbox got height=60", "Claude reçoit seulement ce qu'il n'a pas écrit");
  assert.deepEqual(origins, ["tool"]);
});

test("une flèche va d'un bord à l'autre, et garde ses points du milieu", () => {
  const left = { type: "rectangle", x: 0, y: 0, width: 100, height: 50 };
  const right = { type: "ellipse", x: 200, y: 0, width: 100, height: 50 };
  const round = (points: number[][]) => points.map((point) => point.map(Math.round));
  assert.deepEqual(round(connect([[0, 0], [1, 1]], left, right)), [[100 + GAP, 25], [200 - GAP, 25]]);
  assert.deepEqual(round(connect([[0, 0], [50, 200], [9, 9]], left)), [[50, 50 + GAP], [50, 200], [9, 9]]);
  assert.deepEqual(round(connect([[0, 0], [1, 1]], { ...left, type: "diamond" }, { ...left, y: 200 })), [[50, 50 + GAP], [50, 200 - GAP]]);
});

test("les cases de la grille vont de A1 à P9 dans une frame de 640 par 360", () => {
  assert.deepEqual([0, 25, 26, 51, 52].map(column), ["A", "Z", "AA", "AZ", "BA"]);
  const labels = [...decodeURIComponent(gridImage(640, 360)).matchAll(/<text[^>]*>(\w+)</g)].map((match) => match[1]);
  assert.deepEqual([labels[0], labels[15], labels[16], labels.at(-1)], ["A", "P", "1", "9"]);
});
