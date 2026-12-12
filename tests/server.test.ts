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

test("la version la plus haute de chaque élément est gardée", () => {
  scene.apply(change(element("1", 3, 10), element("2", 1, 10)), "tab");
  scene.apply(change(element("1", 2, 99), element("2", 2, 20)), "tab");
  assert.deepEqual(onDisk().map((e: any) => e.x), [10, 20]);
});

test("à version égale, le plus petit versionNonce gagne, quel que soit l'ordre d'arrivée", () => {
  scene.apply(change(element("1", 2, 10, 5), element("2", 2, 10, 9)), "tab");
  scene.apply(change(element("1", 2, 99, 9), element("2", 2, 99, 5)), "tab");
  assert.deepEqual(onDisk().map((e: any) => e.x), [10, 99]);
});

test("un élément changé ou retiré dans le fichier devient plus récent que celui des onglets", (t) => {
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

test("l'onglet qui envoie une modification ne la reçoit pas en retour, les autres si", (t) => {
  const own: string[] = [];
  const tab = (event: string) => void own.push(event);
  t.after(scene.join(tab));
  open(t);
  scene.apply(change(element("1", 1, 10)), "tab", tab);
  assert.deepEqual(own, ["scene"]);
  assert.deepEqual(messages.map((m) => m.event), ["scene", "change"]);
});

test("une scène supprimée prévient ses onglets, et une nouvelle scène du même nom est vide", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "space-"));
  for (const name of ["llm", "agents"]) sceneIn(folder, name).apply(change(element("1", 1, 10)), "tab");
  t.after(sceneIn(folder, "llm").join((event) => messages.push({ event, data: null })));
  deleteScene(folder, "llm");
  assert.deepEqual([listScenes(folder), messages.map((m) => m.event)], [["agents"], ["scene", "deleted"]]);
  assert.deepEqual([sceneIn(folder, "llm").read().length, sceneIn(folder, "agents").read().length], [0, 1]);
  deleteScene(folder, "jamais enregistrée");
});

test("supprimer une scène efface ses vidéos, sauf celles d'une autre scène", () => {
  const folder = mkdtempSync(join(tmpdir(), "space-"));
  const [own, removed, both] = ["1", "2", "3"].map((n) => `${n.repeat(16)}.mp4`);
  mkdirSync(join(folder, "media"));
  for (const file of [own, removed, both]) writeFileSync(join(folder, "media", file), "film");
  const film = (id: string, fileId: string, more = {}) => ({ ...element(id, 1, 10), fileId, ...more });
  sceneIn(folder, "llm").apply(change(film("1", own), film("2", removed, { isDeleted: true }), film("3", both)), "tab");
  sceneIn(folder, "agents").apply(change(film("1", both, { isDeleted: true })), "tab");
  writeFileSync(join(folder, "cassée.excalidraw"), "{ en cours");
  sceneIn(folder, "vide").apply(change(film("1", own)), "tab");
  deleteScene(folder, "vide");
  assert.equal(readdirSync(join(folder, "media")).length, 3, "une scène illisible les montre peut-être");
  deleteScene(folder, "cassée");
  deleteScene(folder, "llm");
  assert.deepEqual(readdirSync(join(folder, "media")), [both]);
});

test("la limite de place arrête un envoi, pas un dessin qui diminue", async () => {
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
  assert.equal(run("0.00001").stdout.trim(), "ok,ok,507,1,507,ok,ok", "10 Ko en tout");
  assert.match(run("10Go").stderr, /MAX_DISK_GB doit être un nombre/);
});

test("un fichier illisible n'est jamais écrasé", () => {
  scene.apply(change(element("1", 1, 10)), "tab");
  writeFileSync(path, "{ en cours");
  assert.throws(() => scene.apply(change(element("1", 2, 20)), "tab"), /n'est pas une scène/);
  assert.equal(readFileSync(path, "utf8"), "{ en cours");
});

test("un fichier réparé avec son ancien contenu prévient les onglets", (t) => {
  scene.apply(change(element("1", 1, 10)), "tab");
  open(t);
  const before = readFileSync(path, "utf8");
  writeFileSync(path, "{ en cours");
  assert.throws(() => scene.apply(change(), "tab"));
  writeFileSync(path, before);
  scene.apply(change(), "tab");
  assert.equal(messages.at(-1)!.event, "change");
  assert.equal(messages.find((m) => m.event === "change")!.data.origin, "tool");
});

test("une clé ouvre seulement son espace", () => {
  const root = mkdtempSync(join(tmpdir(), "root-"));
  writeFileSync(join(root, "demo.excalidraw"), "{}");
  const key = createSpace(root);
  assert.notEqual(key, createSpace(root));
  assert.deepEqual(listScenes(spaceFolder(root, key)!), ["demo"]);
  for (const wrong of ["", ".", "..", "demo.excalidraw", "00000000-0000-4000-8000-000000000000"]) assert.equal(spaceFolder(root, wrong), undefined);
});

test("un nom de scène ne sort jamais de son dossier", () => {
  for (const name of ["llm", "Cours 3 été", "a_b-c"]) assert.ok(validName(name), name);
  for (const name of ["", "../x", "a/b", "a\\b", ".x", "a.b", " x"]) assert.ok(!validName(name), name);
});

test("une vidéo garde le même nom pour le même contenu, et un envoi coupé ne laisse rien", async () => {
  const folder = mkdtempSync(join(tmpdir(), "space-"));
  async function* film(cut = false) {
    yield Buffer.from("début ");
    if (cut) throw new Error("coupé");
    yield Buffer.from("fin");
  }
  const name = await saveMedia(folder, "video/mp4", film());
  assert.ok(isFile(name) && name.endsWith(".mp4"));
  assert.equal(await saveMedia(folder, "video/mp4", film()), name);
  assert.equal(readFileSync(join(folder, "media", name), "utf8"), "début fin");
  await assert.rejects(saveMedia(folder, "video/mp4", film(true)), /coupé/);
  assert.deepEqual(readdirSync(join(folder, "media")), [name]);
  for (const wrong of ["", "../demo.excalidraw", `../${name}`, name.slice(0, 16), name.replace("mp4", "html")]) assert.ok(!isFile(wrong), wrong);
});

test("le mot de passe ferme tout, sauf les liens de lecture et la clé de Claude", async () => {
  const root = mkdtempSync(join(tmpdir(), "app-"));
  mkdirSync(join(root, "spaces"));
  const drawing = { type: "excalidraw", elements: [element("1", 1, 10), { ...element("2", 1, 10), fileId: "0123456789abcdef.mp4" }] };
  writeFileSync(join(root, "spaces/demo.excalidraw"), JSON.stringify(drawing));
  const key = createSpace(join(root, "spaces"));
  mkdirSync(join(root, "spaces", key, "media"));
  for (const name of ["0123456789abcdef.mp4", "aaaaaaaaaaaaaaaa.mp4"]) writeFileSync(join(root, "spaces", key, "media", name), "film");
  const here = process.cwd();
  process.chdir(root);
  process.env.APP_PASSWORD = "secret d'essai";
  const { app } = await import("../server/main.ts");
  const json = { "content-type": "application/json" };
  const ask = async (url: string, method = "GET", headers: Record<string, string> = {}, body?: string) => app.request(url, { method, headers: { ...json, ...headers }, body });
  const login = (password: unknown) => ask("/api/login", "POST", {}, JSON.stringify({ password }));

  const locked = [["/api/spaces", "POST"], [`/api/spaces/${key}`], [`/api/spaces/${key}/demo/events`], [`/api/spaces/${key}/demo/changes`, "POST"], [`/api/spaces/${key}/demo/share`, "POST"], [`/api/spaces/${key}/demo/share`, "DELETE"], [`/api/spaces/${key}/demo`, "DELETE"], [`/api/spaces/${key}/media/0123456789abcdef.mp4`], ["/api/jobs/x", "POST"], ["/api/autre"]];
  for (const [url, method] of locked) assert.equal((await ask(url, method)).status, 401, url);
  for (const wrong of ["", "secret", undefined, null, ["secret d'essai", 1]]) assert.equal((await login(wrong)).status, 401);
  assert.equal((await ask(`/api/spaces/${key}`, "GET", { cookie: `session=${Date.now() + 1e9}.faux` })).status, 401, "une session inventée");
  assert.equal((await ask("/mcp", "POST", { authorization: "Bearer faux" })).status, 401);
  assert.notEqual((await ask("/mcp", "POST", { authorization: `Bearer ${key}` }, "{}")).status, 401, "Claude entre avec sa clé");

  const opened = await login("secret d'essai");
  assert.match(opened.headers.get("set-cookie")!, /HttpOnly; SameSite=Lax/);
  const cookie = opened.headers.get("set-cookie")!.split(";")[0];
  assert.deepEqual(await (await ask(`/api/spaces/${key}`, "GET", { cookie })).json(), { scenes: ["demo"], shared: [] });

  const share = async () => ((await (await ask(`/api/spaces/${key}/demo/share`, "POST", { cookie })).json()) as { token: string }).token;
  const token = await share();
  assert.equal(await share(), token, "le même lien tant que le partage dure");
  const answer = await (await ask(`/api/shares/${token}`)).text();
  assert.deepEqual(JSON.parse(answer).elements.map((e: any) => e.id), ["1", "2"]);
  assert.ok(!answer.includes(key), "la clé de l'espace n'est pas dans le lien");
  assert.equal(await (await ask(`/api/shares/${token}/media/0123456789abcdef.mp4`)).text(), "film");
  assert.equal((await ask(`/api/shares/${token}/media/aaaaaaaaaaaaaaaa.mp4`)).status, 404, "un fichier d'une autre scène");
  for (const wrong of [key, "__proto__", "faux"]) assert.equal((await ask(`/api/shares/${wrong}`)).status, 404, wrong);
  assert.equal((await ask(`/api/spaces/${token}`, "GET", { cookie })).status, 404, "un jeton n'ouvre pas d'espace");

  assert.equal((await ask(`/api/spaces/${key}/demo/share`, "DELETE", { cookie })).status, 204);
  assert.equal((await ask(`/api/shares/${token}`)).status, 404, "partage arrêté");
  const last = await share();
  assert.notEqual(last, token);

  assert.equal((await ask(`/api/spaces/${key}/${encodeURIComponent("../demo")}`, "DELETE", { cookie })).status, 400);
  assert.equal((await ask(`/api/spaces/${key}/demo`, "DELETE", { cookie })).status, 204);
  assert.equal((await ask(`/api/shares/${last}`)).status, 404, "le lien d'une scène supprimée");
  assert.deepEqual(await (await ask(`/api/spaces/${key}`, "GET", { cookie })).json(), { scenes: [], shared: [] });
  assert.ok(existsSync(join(root, "spaces/demo.excalidraw")), "le modèle des nouveaux espaces reste");
  process.chdir(here);
});
