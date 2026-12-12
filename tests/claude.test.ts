import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { misplaced } from "../server/check.ts";
import { answerJob } from "../server/jobs.ts";
import { serveMcp } from "../server/mcp.ts";
import { uploadFolder } from "../server/media.ts";
import { sceneIn } from "../server/scenes.ts";
import { connect, GAP } from "../src/arrow.ts";

const frame = (id: string, name: string, x: number) => ({ type: "frame", id, name, x, y: 100, width: 640, height: 360 });
const go = { type: "arrow", id: "go", frameId: "f10", x: 910, y: 120, width: 50, height: 0, points: [[0, 0], [50, 0]], customData: { step: 2, effect: "dot" } };
const box = { type: "rectangle", id: "box", frameId: "f1", x: 130, y: 120, width: 100, height: 50, strokeColor: "#1e1e1e", backgroundColor: "#a5d8ff", opacity: 100, customData: { key: "sys" } };
const label = { type: "text", id: "box-label", containerId: "box", frameId: "f1", x: 140, y: 130, width: 80, height: 25, text: "System\nprompt", originalText: "System prompt", fontSize: 16 };

function space() {
  const folder = mkdtempSync(join(tmpdir(), "space-"));
  writeFileSync(join(folder, "llm.excalidraw"), JSON.stringify({ elements: [box, label, go, frame("f10", "10 End", 900), frame("f1", "2 Start", 100)] }));
  const call = async (name: string, args: object = {}, proxy: Record<string, string> = {}) => {
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
    const headers = { "content-type": "application/json", accept: "application/json, text/event-stream", ...proxy };
    const text = await (await serveMcp(new Request("http://localhost:8095/mcp", { method: "POST", headers, body }), "key", folder)).text();
    const { result } = JSON.parse(text.match(/^data: (.*)$/m)?.[1] ?? text);
    return { failed: result.isError === true, content: result.content[0] };
  };
  return { folder, call };
}

test("Claude reads the frames in order, with relative positions and the text of the boxes", async () => {
  const { call } = space();
  assert.equal((await call("list_scenes")).content.text, 'llm: "2 Start", "10 End"');
  assert.equal(
    (await call("read_scene", { scene: "llm", frame: "2 Start" })).content.text,
    'f1 frame "2 Start" 100,100 640x360\nbox rectangle "System prompt" 30,20 100x50 key=sys fontSize=16 backgroundColor=#a5d8ff',
  );
  assert.equal((await call("read_scene", { scene: "llm", frame: "f10" })).content.text, 'f10 frame "10 End" 900,100 640x360\ngo arrow 10,20 50x0 step=2 effect=dot');
  assert.equal((await call("read_scene", { scene: "llm" })).content.text, 'f1 frame "2 Start": "System prompt"\nf10 frame "10 End": no text');
});

test("only the defects that are almost always unintended, in the changed elements, are reported", () => {
  const shape = (id: string, x: number, y: number, width = 100, height = 50) => ({ type: "rectangle", id, frameId: "f", x, y, width, height });
  const words = (id: string, x: number, y: number, containerId?: string) => ({ type: "text", id, containerId, frameId: "f", x, y, width: 80, height: 20 });
  const check = (elements: object[], ...ids: string[]) => misplaced([{ type: "frame", id: "f", x: 0, y: 0, width: 640, height: 360 }, ...elements], ids);

  assert.deepEqual(check([shape("a", 280, 280, 170, 80)], "a"), ['"a" touches or crosses the bottom edge of its frame.']);
  assert.deepEqual(check([shape("a", 20, 100), words("t", 30, 110, "a"), words("b", 60, 120)], "a", "b"), ['The texts of "a" and "b" overlap.']);
  assert.deepEqual(check([shape("a", 20, 103), shape("b", 200, 100)], "a", "b"), ['Almost aligned: the top of "a" is 3 px below the top of "b".']);

  const crossing = { type: "arrow", id: "arrow", frameId: "f", x: 20, y: 120, width: 500, height: 0, points: [[0, 0], [500, 0]] };
  assert.deepEqual(check([shape("a", 100, 100), shape("b", 150, 120), crossing], "a", "b", "arrow"), [], "arrow over boxes, overlapping boxes");
  assert.deepEqual(check([shape("back", 0, 0, 640, 360), shape("a", 100, 100), shape("in", 103, 103, 40, 20)], "back", "a", "in"), [], "background, box in a box");
  assert.deepEqual(check([shape("a", 20, 103, 100, 44), shape("b", 200, 100)], "a"), [], "centers aligned");
  assert.deepEqual(check([shape("a", 600, 340), shape("b", 20, 20)], "b"), [], "unchanged element");

  const linked = (id: string, step: number) => ({ ...shape(id, 20 + step, 100), customData: { key: "k", step } });
  assert.deepEqual(check([linked("a", 1), linked("b", 2)], "a", "b"), [], "the second takes the place of the first");
  const steps = (id: string, x: number, customData: object) => ({ ...shape(id, x, 100), customData });
  assert.deepEqual(check([steps("a", 20, { until: 2 }), steps("b", 23, { step: 3 })], "a", "b"), [], "one leaves before the other arrives");
  assert.equal(check([linked("a", 1), linked("b", 3), steps("c", 23, { step: 2, until: 2 })], "c").length, 1, "still there at step 2");
});

test("an error tells Claude what to do", async () => {
  const { call } = space();
  const unknown = await call("read_scene", { scene: "llm", frame: "3" });
  assert.ok(unknown.failed);
  assert.match(unknown.content.text, /"2 Start", "10 End"/);
  assert.match((await call("edit_scene", { scene: "llm", remove: ["box"] })).content.text, /open http:\/\/localhost:8095\/edit\/llm/);
  assert.ok((await call("read_scene", { scene: "../llm" })).failed);
});

test("a change from Claude goes through a tab, then arrives everywhere like one from a tool", async (t) => {
  const { folder, call } = space();
  const origins: string[] = [];
  t.after(
    sceneIn(folder, "llm").join((event, data: any) => {
      if (event === "change") origins.push(data.origin);
      if (event === "job") answerJob(data.id, { ok: { elements: [{ ...box, x: 180, height: 60, version: 2 }] } });
    }),
  );
  const { content } = await call("edit_scene", { scene: "llm", set: [{ id: "box", x: 80 }] });
  assert.equal(content.text, "Done.\nbox got height=60", "Claude receives only what it did not write");
  assert.deepEqual(origins, ["tool"]);
});

test("Claude receives an upload address without the space key, and only YouTube is allowed as a link", async () => {
  const { folder, call } = space();
  const { text } = (await call("upload_url")).content;
  const id = text.match(/curl -T FILE http:\/\/localhost:8095\/api\/uploads\/([0-9a-f-]{36})\/$/)[1];
  assert.equal(uploadFolder(id), folder);
  assert.match((await call("upload_url", {}, { "x-forwarded-proto": "https" })).content.text, /curl -T FILE https:/, "behind an HTTPS proxy");
  const add = (item: object) => call("edit_scene", { scene: "llm", set: [{ id: "v", x: 0, y: 0, ...item }] });
  for (const link of ["javascript:alert(1)", "https://evil.example/watch?v=aaaaaaaaaaa", "https://www.youtube.com.evil.example/watch?v=aaaaaaaaaaa"]) {
    assert.match((await add({ type: "embeddable", link })).content.text, /youtube\.com\/watch/, link);
  }
  assert.match((await add({ type: "image", file: "../llm.excalidraw" })).content.text, /upload_url/);
  assert.match((await add({ type: "embeddable", link: "https://www.youtube.com/watch?v=aaaaaaaaaaa&t=90" })).content.text, /open http/, "valid: only a tab is missing");
});

test("an arrow goes from one edge to the other, and keeps its middle points", () => {
  const left = { type: "rectangle", x: 0, y: 0, width: 100, height: 50 };
  const right = { type: "ellipse", x: 200, y: 0, width: 100, height: 50 };
  const round = (points: number[][]) => points.map((point) => point.map(Math.round));
  assert.deepEqual(round(connect([[0, 0], [1, 1]], left, right)), [[100 + GAP, 25], [200 - GAP, 25]]);
  assert.deepEqual(round(connect([[0, 0], [50, 200], [9, 9]], left)), [[50, 50 + GAP], [50, 200], [9, 9]]);
  assert.deepEqual(round(connect([[0, 0], [1, 1]], { ...left, type: "diamond" }, { ...left, y: 200 })), [[50, 50 + GAP], [50, 200 - GAP]]);
});
