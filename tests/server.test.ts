import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, test } from "node:test";
import { createSpace, listScenes, spaceFolder } from "../server/spaces.ts";
import { saveMedia } from "../server/media.ts";
import { isFile, validName } from "../server/names.ts";
import { Change, deleteScene, Scene, sceneIn } from "../server/scenes.ts";

let path: string;
let scene: Scene;
const messages: { event: string; data: any }[] = [];

const element = (id: string, version: number, x: number, versionNonce = 1) => ({ id, version, versionNonce, x, index: `a${id}` });
const change = (...elements: object[]) => Change.parse({ elements });
const onDisk = () => JSON.parse(readFileSync(path, "utf8")).elements;

beforeEach(() => {
  path = join(mkdtempSync(join(tmpdir(), "scene-")), "llm.excalidraw");
  scene = new Scene(path);
  messages.length = 0;
});
const open = (t: { after(fn: () => void): void }) => t.after(scene.join((event, data) => messages.push({ event, data })));

test("the highest version of each element is kept", () => {
  scene.apply(change(element("1", 3, 10), element("2", 1, 10)), "tab");
  scene.apply(change(element("1", 2, 99), element("2", 2, 20)), "tab");
  assert.deepEqual(onDisk().map((e: any) => e.x), [10, 20]);
});

test("at equal version, the smallest versionNonce wins, whatever the arrival order", () => {
  scene.apply(change(element("1", 2, 10, 5), element("2", 2, 10, 9)), "tab");
  scene.apply(change(element("1", 2, 99, 9), element("2", 2, 99, 5)), "tab");
  assert.deepEqual(onDisk().map((e: any) => e.x), [10, 99]);
});

test("an element changed or removed in the file becomes newer than the one in the tabs", (t) => {
  scene.apply(change(element("1", 4, 10), element("2", 7, 10)), "tab");
  open(t);
  const file = JSON.parse(readFileSync(path, "utf8"));
  file.elements = [{ ...file.elements[0], x: 50 }];
  writeFileSync(path, JSON.stringify(file));
  scene.apply(change(), "tab");
  const { origin, elements } = messages.find((m) => m.event === "change")!.data;
  assert.equal(origin, "tool");
  assert.deepEqual(elements.map((e: any) => [e.id, e.version, e.isDeleted, e.x]), [["1", 5, false, 50], ["2", 8, true, 10]]);
});

test("the tab that sends a change does not receive it back, the others do", (t) => {
  const own: string[] = [];
  const tab = (event: string) => void own.push(event);
  t.after(scene.join(tab));
  open(t);
  scene.apply(change(element("1", 1, 10)), "tab", tab);
  assert.deepEqual(own, ["scene"]);
  assert.deepEqual(messages.map((m) => m.event), ["scene", "change"]);
});

test("a deleted scene notifies its tabs, and a new scene with the same name is empty", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "space-"));
  for (const name of ["llm", "agents"]) sceneIn(folder, name).apply(change(element("1", 1, 10)), "tab");
  t.after(sceneIn(folder, "llm").join((event) => messages.push({ event, data: null })));
  deleteScene(folder, "llm");
  assert.deepEqual([listScenes(folder), messages.map((m) => m.event)], [["agents"], ["scene", "deleted"]]);
  assert.deepEqual([sceneIn(folder, "llm").read().length, sceneIn(folder, "agents").read().length], [0, 1]);
  deleteScene(folder, "never saved");
});

test("deleting a scene deletes its videos, except those of another scene", () => {
  const folder = mkdtempSync(join(tmpdir(), "space-"));
  const [own, removed, both] = ["1", "2", "3"].map((n) => `${n.repeat(16)}.mp4`);
  mkdirSync(join(folder, "media"));
  for (const file of [own, removed, both]) writeFileSync(join(folder, "media", file), "film");
  const film = (id: string, fileId: string, more = {}) => ({ ...element(id, 1, 10), fileId, ...more });
  sceneIn(folder, "llm").apply(change(film("1", own), film("2", removed, { isDeleted: true }), film("3", both)), "tab");
  sceneIn(folder, "agents").apply(change(film("1", both, { isDeleted: true })), "tab");
  writeFileSync(join(folder, "broken.excalidraw"), "{ in progress");
  sceneIn(folder, "empty").apply(change(film("1", own)), "tab");
  deleteScene(folder, "empty");
  assert.equal(readdirSync(join(folder, "media")).length, 3, "an unreadable scene may show them");
  deleteScene(folder, "broken");
  deleteScene(folder, "llm");
  assert.deepEqual(readdirSync(join(folder, "media")), [both]);
});

test("the size limit stops an upload, not a drawing that shrinks", async () => {
  const root = mkdtempSync(join(tmpdir(), "room-"));
  const run = (max: string) => spawnSync(process.execPath, ["--input-type=module", "-e", `
    import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
    const { saveMedia } = await import(${JSON.stringify(new URL("../server/media.ts", import.meta.url).href)});
    const { Change, sceneIn } = await import(${JSON.stringify(new URL("../server/scenes.ts", import.meta.url).href)});
    mkdirSync("spaces/a", { recursive: true });
    async function* film(n) { for (let i = 0; i < n; i++) yield Buffer.alloc(1000, i); }
    const said = [];
    const attempt = async (work) => said.push(await (async () => work())().then(() => "ok", (error) => error.status));
    const draw = (words, version) => sceneIn("spaces/a", "llm").apply(Change.parse({ elements: [{ id: "1", version, text: "x".repeat(words) }] }), "tab");
    await attempt(() => draw(2000, 1));
    await attempt(() => saveMedia("spaces/a", "video/mp4", film(6)));
    await attempt(() => saveMedia("spaces/a", "video/webm", film(6)));
    said.push(readdirSync("spaces/a/media").length);
    await attempt(() => draw(5000, 2));
    await attempt(() => draw(10, 3));
    rmSync("spaces/a/media", { recursive: true });
    await attempt(() => saveMedia("spaces/a", "video/webm", film(6)));
    console.log(said.join());
  `], { cwd: root, env: { ...process.env, MAX_DISK_GB: max }, encoding: "utf8" });
  assert.equal(run("0.00001").stdout.trim(), "ok,ok,507,1,507,ok,ok", "10 KB in total");
  assert.match(run("10GB").stderr, /MAX_DISK_GB must be a number/);
});

test("an unreadable file is never overwritten", () => {
  scene.apply(change(element("1", 1, 10)), "tab");
  writeFileSync(path, "{ in progress");
  assert.throws(() => scene.apply(change(element("1", 2, 20)), "tab"), /is not a valid Excalidraw scene/);
  assert.equal(readFileSync(path, "utf8"), "{ in progress");
});

test("a file repaired with its old content notifies the tabs", (t) => {
  scene.apply(change(element("1", 1, 10)), "tab");
  open(t);
  const before = readFileSync(path, "utf8");
  writeFileSync(path, "{ in progress");
  assert.throws(() => scene.apply(change(), "tab"));
  writeFileSync(path, before);
  scene.apply(change(), "tab");
  assert.equal(messages.at(-1)!.event, "change");
  assert.equal(messages.find((m) => m.event === "change")!.data.origin, "tool");
});

test("a key opens only its space", () => {
  const root = mkdtempSync(join(tmpdir(), "root-"));
  writeFileSync(join(root, "demo.excalidraw"), "{}");
  const key = createSpace(root);
  assert.notEqual(key, createSpace(root));
  assert.deepEqual(listScenes(spaceFolder(root, key)!), ["demo"]);
  for (const wrong of ["", ".", "..", "demo.excalidraw", "00000000-0000-4000-8000-000000000000"]) assert.equal(spaceFolder(root, wrong), undefined);
});

test("a scene name never leaves its folder", () => {
  for (const name of ["llm", "Cours 3 été", "a_b-c"]) assert.ok(validName(name), name);
  for (const name of ["", "../x", "a/b", "a\\b", ".x", "a.b", " x"]) assert.ok(!validName(name), name);
});

test("a video keeps the same name for the same content, and a cut upload leaves nothing", async () => {
  const folder = mkdtempSync(join(tmpdir(), "space-"));
  async function* film(cut = false) {
    yield Buffer.from("start ");
    if (cut) throw new Error("cut");
    yield Buffer.from("end");
  }
  const name = await saveMedia(folder, "video/mp4", film());
  assert.ok(isFile(name) && name.endsWith(".mp4"));
  assert.equal(await saveMedia(folder, "video/mp4", film()), name);
  assert.equal(readFileSync(join(folder, "media", name), "utf8"), "start end");
  await assert.rejects(saveMedia(folder, "video/mp4", film(true)), /cut/);
  assert.deepEqual(readdirSync(join(folder, "media")), [name]);
  for (const wrong of ["", "../demo.excalidraw", `../${name}`, name.slice(0, 16), name.replace("mp4", "html")]) assert.ok(!isFile(wrong), wrong);
});

test("the password closes everything, except the read-only links and the key of Claude", async () => {
  const root = mkdtempSync(join(tmpdir(), "app-"));
  mkdirSync(join(root, "spaces"));
  const drawing = { type: "excalidraw", elements: [element("1", 1, 10), { ...element("2", 1, 10), fileId: "0123456789abcdef.mp4" }] };
  writeFileSync(join(root, "spaces/demo.excalidraw"), JSON.stringify(drawing));
  const key = createSpace(join(root, "spaces"));
  mkdirSync(join(root, "spaces", key, "media"));
  for (const name of ["0123456789abcdef.mp4", "aaaaaaaaaaaaaaaa.mp4"]) writeFileSync(join(root, "spaces", key, "media", name), "film");
  const here = process.cwd();
  process.chdir(root);
  process.env.APP_PASSWORD = "test secret";
  const { app } = await import("../server/main.ts");
  const json = { "content-type": "application/json" };
  const ask = async (url: string, method = "GET", headers: Record<string, string> = {}, body?: string) => app.request(url, { method, headers: { ...json, ...headers }, body });
  const login = (password: unknown) => ask("/api/login", "POST", {}, JSON.stringify({ password }));

  const locked = [["/api/spaces", "POST"], [`/api/spaces/${key}`], [`/api/spaces/${key}/demo/events`], [`/api/spaces/${key}/demo/changes`, "POST"], [`/api/spaces/${key}/demo/share`, "POST"], [`/api/spaces/${key}/demo/share`, "DELETE"], [`/api/spaces/${key}/demo`, "DELETE"], [`/api/spaces/${key}/media/0123456789abcdef.mp4`], ["/api/jobs/x", "POST"], ["/api/autre"]];
  for (const [url, method] of locked) assert.equal((await ask(url, method)).status, 401, url);
  for (const wrong of ["", "secret", undefined, null, ["test secret", 1]]) assert.equal((await login(wrong)).status, 401);
  assert.equal((await ask(`/api/spaces/${key}`, "GET", { cookie: `session=${Date.now() + 1e9}.fake` })).status, 401, "a forged session");
  assert.equal((await ask("/mcp", "POST", { authorization: "Bearer wrong" })).status, 401);
  assert.notEqual((await ask("/mcp", "POST", { authorization: `Bearer ${key}` }, "{}")).status, 401, "Claude gets in with its key");

  const opened = await login("test secret");
  assert.match(opened.headers.get("set-cookie")!, /HttpOnly; SameSite=Lax/);
  const cookie = opened.headers.get("set-cookie")!.split(";")[0];
  assert.deepEqual(await (await ask(`/api/spaces/${key}`, "GET", { cookie })).json(), { scenes: ["demo"], shared: [] });

  const share = async () => ((await (await ask(`/api/spaces/${key}/demo/share`, "POST", { cookie })).json()) as { token: string }).token;
  const token = await share();
  assert.equal(await share(), token, "the same link while the share lasts");
  const answer = await (await ask(`/api/shares/${token}`)).text();
  assert.deepEqual(JSON.parse(answer).elements.map((e: any) => e.id), ["1", "2"]);
  assert.ok(!answer.includes(key), "the space key is not in the link");
  assert.equal(await (await ask(`/api/shares/${token}/media/0123456789abcdef.mp4`)).text(), "film");
  assert.equal((await ask(`/api/shares/${token}/media/aaaaaaaaaaaaaaaa.mp4`)).status, 404, "a file of another scene");
  for (const wrong of [key, "__proto__", "unknown"]) assert.equal((await ask(`/api/shares/${wrong}`)).status, 404, wrong);
  assert.equal((await ask(`/api/spaces/${token}`, "GET", { cookie })).status, 404, "a token does not open a space");

  assert.equal((await ask(`/api/spaces/${key}/demo/share`, "DELETE", { cookie })).status, 204);
  assert.equal((await ask(`/api/shares/${token}`)).status, 404, "share stopped");
  const last = await share();
  assert.notEqual(last, token);

  assert.equal((await ask(`/api/spaces/${key}/${encodeURIComponent("../demo")}`, "DELETE", { cookie })).status, 400);
  assert.equal((await ask(`/api/spaces/${key}/demo`, "DELETE", { cookie })).status, 204);
  assert.equal((await ask(`/api/shares/${last}`)).status, 404, "the link of a deleted scene");
  assert.deepEqual(await (await ask(`/api/spaces/${key}`, "GET", { cookie })).json(), { scenes: [], shared: [] });
  assert.ok(existsSync(join(root, "spaces/demo.excalidraw")), "the template of new spaces stays");
  process.chdir(here);
});
