import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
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
  assert.deepEqual(JSON.parse((await call("list_scenes")).content.text), [{ name: "llm", frames: ["2 Début", "10 Fin"] }]);
  const { frames } = JSON.parse((await call("read_scene", { scene: "llm", frame: "2 Début" })).content.text);
  assert.deepEqual(frames[0].elements, [{ id: "box", type: "rectangle", key: "sys", text: "System prompt", x: 30, y: 20, width: 100, height: 50, fontSize: 16, backgroundColor: "#a5d8ff" }]);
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
      if (event === "job") answerJob(data.id, { ok: [{ ...box, x: 180, version: 2 }] });
    }),
  );
  const { content } = await call("edit_scene", { scene: "llm", set: [{ id: "box", x: 80 }] });
  assert.equal(JSON.parse(content.text).set[0].x, 80);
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
