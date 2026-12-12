import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, test } from "node:test";
import { createSpace, listScenes, spaceFolder } from "../server/spaces.ts";
import { validName } from "../server/names.ts";
import { Change, Scene } from "../server/scenes.ts";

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
