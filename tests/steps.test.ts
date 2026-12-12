import assert from "node:assert/strict";
import { test } from "node:test";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { countSteps, isObject, keyOf, labelOf, linkCopies, objectsAt, stepOf, untilOf } from "../src/links.ts";
import { FORMATS, formatOf, sizeIn } from "../src/formats.ts";
import { arriveAt, commit, deleteStep, differencesAt, insertStep, link, present, resize, revert, type Scene, unlink, visibleIn } from "../src/steps.ts";

type Element = ExcalidrawElement;
type Loose = Record<string, any>;
let rank = 0;
const element = (id: string, frameId: string | null, more: Loose = {}) =>
  ({ id, type: "rectangle", frameId, x: 0, y: 0, width: 100, height: 60, index: `a${String(rank++).padStart(5, "0")}`, strokeColor: "#1e1e1e", isDeleted: false, version: 1, groupIds: [], boundElements: null, ...more }) as unknown as Element;
const frame = (id: string, more: Loose = {}) => element(id, null, { type: "frame", width: 640, height: 360, ...more });
const text = (id: string, containerId: string, frameId: string | null, words: string, more: Loose = {}) => element(id, frameId, { type: "text", containerId, text: words, originalText: words, width: 40, height: 20, x: 30, y: 20, ...more });
const arrow = (id: string, frameId: string | null, from: string, to: string, more: Loose = {}) =>
  element(id, frameId, { type: "arrow", x: 100, y: 30, width: 200, height: 0, points: [[0, 0], [200, 0]], startBinding: { elementId: from, focus: 0, gap: 1 }, endBinding: { elementId: to, focus: 0, gap: 1 }, ...more });

/** Une scène et un éditeur qui n'affiche que l'étape choisie, comme dans l'app. */
function open(...elements: Element[]) {
  const scene: Scene = new Map(elements.map((e) => [e.id, e]));
  const chosen: Record<string, number> = {};
  const stepIn = (all: readonly Element[], f: Element) => Math.min(chosen[f.id] ?? Infinity, countSteps(all, f));
  const at = (frameId: string, step: number, named = true) =>
    objectsAt(present(scene), frameId, step).map((object) => {
      const label = labelOf(present(scene), object) as Loose | undefined;
      const origin = scene.get(frameId)!;
      return `${named ? `${keyOf(object) ?? object.id}:` : ""}${Math.round(object.x - origin.x)},${Math.round(object.y - origin.y)}${label ? `:${label.originalText}` : ""}${object.strokeColor === "#1e1e1e" ? "" : `:${object.strokeColor}`}`;
    }).sort().join(" ");
  return {
    scene,
    chosen,
    at,
    get: (id: string) => scene.get(id) as Loose,
    visible: () => visibleIn(scene, stepIn),
    /** L'utilisateur change des éléments affichés, ou en ajoute. `null` : supprimé. */
    edit(changes: Record<string, Loose | null>, behind?: Map<string, string>) {
      const editor = new Map(visibleIn(scene, stepIn).map((e) => [e.id, e]));
      for (const [id, change] of Object.entries(changes)) editor.set(id, { ...editor.get(id), ...(change ?? { isDeleted: true }), id } as Element);
      commit(scene, editor, Object.keys(changes), stepIn, behind);
    },
    frame: (id = "F") => scene.get(id)!,
    count: (id = "F") => countSteps(present(scene), scene.get(id)!),
  };
}

test("un changement vaut à partir de l'étape affichée, celles d'avant ne bougent pas", () => {
  const app = open(element("a", "F"), text("ta", "a", "F", "Agent"), frame("F", { customData: { steps: 3 } }));
  app.chosen.F = 2;
  app.edit({ a: { x: 200 }, ta: { x: 230 } });
  const key = keyOf(app.get("a") as Element);
  assert.deepEqual([1, 2, 3].map((step) => app.at("F", step)), [`${key}:0,0:Agent`, `${key}:200,0:Agent`, `${key}:200,0:Agent`]);
  assert.equal(stepOf(app.get("a") as Element), 2, "l'objet de l'éditeur garde son identifiant");

  app.edit({ a: { x: 0 }, ta: { x: 30 } });
  assert.equal(present(app.scene).length, 3, "revenu à sa place, il n'y a plus de changement");
  assert.equal(app.count(), 3, "et l'étape reste");

  app.edit({ a: null, ta: null });
  assert.deepEqual([1, 2, 3].map((step) => app.at("F", step)), [`${key}:0,0:Agent`, "", ""]);
  app.chosen.F = 3;
  app.edit({ b: element("b", "F", { x: 50 }) });
  assert.deepEqual([2, 3].map((step) => app.at("F", step)), ["", "b:50,0"], "un nouvel objet arrive à l'étape affichée");
});

test("corriger une étape corrige aussi les suivantes, sauf ce qu'elles changent", () => {
  const app = open(element("a", "F"), text("ta", "a", "F", "Agnet"), frame("F", { customData: { steps: 3 } }));
  app.chosen.F = 3;
  app.edit({ a: { x: 300 }, ta: { x: 330 } });
  app.chosen.F = 1;
  const [box, label] = [app.visible().find(({ type }) => type === "rectangle")!, app.visible().find(({ type }) => type === "text")!];
  app.edit({ [label.id]: { text: "Agent", originalText: "Agent", y: 60 }, [box.id]: { strokeColor: "red", y: 40 } });
  const key = keyOf(box);
  assert.deepEqual([1, 2, 3].map((step) => app.at("F", step)), [`${key}:0,40:Agent:red`, `${key}:0,40:Agent:red`, `${key}:300,0:Agent:red`], "x et y vont ensemble");
  assert.deepEqual([app.get("ta").x, app.get("ta").y], [330, 20], "le texte reste dans sa boîte");
});

test("une flèche d'une étape cachée suit sa boîte", () => {
  const app = open(element("a", "F"), element("b", "F", { x: 300 }), arrow("go", "F", "a", "b", { customData: { step: 3 } }), frame("F"));
  app.chosen.F = 1;
  app.edit({ b: { x: 300, y: 200 } });
  const { x, y, points } = app.get("go");
  assert.deepEqual([x, y, points], [100, 30, [[0, 0], [200, 200]]]);

  app.chosen.F = 2;
  app.edit({ a: { y: 100 } });
  assert.deepEqual([app.get("go").y, app.get("go").points], [130, [[0, 0], [200, 100]]], "elle part de la place de l'étape 2");
  const first = present(app.scene).find((e) => keyOf(e) === keyOf(app.get("a") as Element) && stepOf(e) === 1)!;
  revert(app.scene, app.scene.get("a")!);
  assert.deepEqual([app.get("go").y, app.get("go").startBinding.elementId], [30, first.id]);
});

test("à chaque étape, une flèche cite la version affichée de l'objet", () => {
  const app = open(element("a", "F"), element("b", "F", { x: 300 }), arrow("go", "F", "a", "b"), frame("F", { customData: { steps: 2 } }));
  app.edit({ b: { x: 400 }, go: { width: 300, points: [[0, 0], [300, 0]] } });
  for (const step of [1, 2]) {
    app.chosen.F = step;
    const visible = app.visible() as Loose[];
    const [go, b] = [visible.find(({ type }) => type === "arrow")!, visible.find(({ x }) => x >= 300)!];
    assert.equal(go.endBinding.elementId, b.id);
    assert.ok(b.boundElements.some(({ id }: Loose) => id === go.id));
    assert.equal(visible.length, 4);
  }
});

test("déplacer, vider et supprimer une frame touche aussi ses étapes cachées", () => {
  const start = () => open(element("a", "F"), element("b", "F", { customData: { step: 2 }, x: 10 }), element("out", null), frame("F"));
  const moved = start();
  moved.chosen.F = 1;
  moved.edit({ F: { x: 1000, y: 50 }, a: { x: 1000, y: 50 } });
  assert.deepEqual([moved.get("b").x, moved.get("b").y, moved.get("a").customData], [1010, 50, undefined]);
  const deleted = start();
  deleted.chosen.F = 1;
  deleted.edit({ F: null, a: { frameId: null } });
  assert.deepEqual(present(deleted.scene).map(({ id }) => id), ["a", "out"], "ce que l'éditeur garde hors de la frame reste");
});

test("sortir un objet de sa frame le retire à partir de l'étape affichée", () => {
  const app = open(element("a", "F", { customData: { key: "k" } }), element("twin", "G", { customData: { key: "k" } }), frame("F", { customData: { steps: 2 } }), frame("G", { x: 1000 }));
  app.edit({ a: { frameId: "G", x: 1200 } });
  assert.deepEqual([app.at("F", 1), app.at("F", 2)], ["k:0,0", ""]);
  assert.equal(keyOf(app.get("a") as Element), undefined, "la frame a déjà cet objet : celui-ci est un autre");
});

test("mettre un texte dans une boîte, puis l'en sortir", () => {
  const app = open(element("a", "F"), element("t", "F", { type: "text", text: "Oui", originalText: "Oui", x: 300, containerId: null }), frame("F", { customData: { steps: 2 } }));
  app.edit({ t: { containerId: "a", x: 30 } });
  assert.deepEqual(objectsAt(present(app.scene), "F", 1).map((e) => `${e.type} ${e.x}`).sort(), ["rectangle 0", "text 300"]);
  assert.match(app.at("F", 2), /^\w+:0,0:Oui$/);
  app.edit({ t: { containerId: null, x: 500 } });
  assert.equal(objectsAt(present(app.scene), "F", 2).length, 2);
  assert.equal(present(app.scene).filter(({ type }) => type === "text").length, 2);
});

test("ajouter et supprimer une étape", () => {
  const app = open(element("a", "F", { customData: { key: "k" } }), element("a2", "F", { x: 9, customData: { key: "k", step: 2 } }), element("bye", "F", { customData: { until: 2 } }), element("z", "F", { customData: { step: 4 } }), frame("F"));
  const states = () => Array.from({ length: app.count() }, (_, i) => app.at("F", i + 1));
  const before = states();
  assert.deepEqual(before, ["bye:0,0 k:0,0", "bye:0,0 k:9,0", "k:9,0", "k:9,0 z:0,0"]);
  for (const step of [1, 2, 3, 4]) {
    insertStep(app.scene, app.frame(), step);
    assert.deepEqual(states(), before.toSpliced(step, 0, before[step - 1]), `étape ajoutée après ${step}`);
    deleteStep(app.scene, app.frame(), step + 1);
    assert.deepEqual(states(), before, `puis supprimée`);
  }
  for (const step of [1, 2, 3, 4]) {
    const copy = open(...present(app.scene));
    deleteStep(copy.scene, copy.frame(), step);
    assert.deepEqual(Array.from({ length: copy.count() }, (_, i) => copy.at("F", i + 1)), before.toSpliced(step - 1, 1), `sans l'étape ${step}`);
  }
});

test("une étape supprimée n'efface pas le départ d'un objet", () => {
  const app = open(element("a", "F", { customData: { key: "k" } }), element("a2", "F", { x: 9, customData: { key: "k", step: 2, until: 2 } }), element("b", "F", { customData: { step: 3 } }), frame("F"));
  deleteStep(app.scene, app.frame(), 2);
  assert.deepEqual([app.at("F", 1), app.at("F", 2)], ["k:0,0", "b:0,0"]);
});

test("changer l'étape d'arrivée, lier et délier un objet qui a plusieurs versions", () => {
  const app = open(element("a", "F", { customData: { key: "k" } }), element("a2", "F", { x: 9, customData: { key: "k", step: 2 } }), element("b", "G"), element("old", "G", { x: 5, customData: { key: "k" } }), frame("F"), frame("G"));
  link(app.scene, [app.scene.get("a2")!, app.scene.get("b")!]);
  assert.deepEqual([app.at("F", 1), app.at("F", 2), app.at("G", 1)], ["k:0,0", "k:9,0", "k:0,0 old:5,0"]);
  unlink(app.scene, [app.scene.get("a2")!]);
  const key = keyOf(app.get("a") as Element);
  assert.ok(key && key !== "k" && key === keyOf(app.get("a2") as Element), "ses versions restent liées entre elles");
  arriveAt(app.scene, [app.scene.get("a2")!], 2);
  assert.deepEqual([app.at("F", 1), app.at("F", 2)], ["", `${key}:9,0`]);
  arriveAt(app.scene, [app.scene.get("a2")!], 1);
  assert.deepEqual([app.at("F", 1), app.count()], [`${key}:9,0`, 2]);
});

test("ce qui change entre deux étapes", () => {
  const scene = [
    element("a", "F", { customData: { key: "k" } }), element("a2", "F", { x: 9, customData: { key: "k", step: 2 } }), element("a3", "F", { x: 9, strokeColor: "red", customData: { key: "k", step: 3 } }),
    element("bye", "F", { customData: { until: 1 } }), element("new", "F", { customData: { step: 2 } }),
  ];
  const kinds = (step: number) => differencesAt(scene, "F", step).map(({ kind, object }) => `${object.id} ${kind}`);
  assert.deepEqual([kinds(1), kinds(2), kinds(3)], [[], ["bye leaves", "a2 moves", "new arrives"], ["a3 changes"]]);
});

test("dupliquer une frame copie l'étape affichée, dupliquer un objet en donne un autre", () => {
  // Excalidraw donne à la copie le rang de l'original. Avec Alt+glisser, elle est aussi à sa place, et c'est l'original qui bouge.
  for (const alt of [false, true]) {
    const app = open(element("a", "F", { customData: { key: "k" } }), element("a2", "F", { x: 9, customData: { key: "k", step: 2 } }), element("z", "F", { customData: { step: 3 } }), element("u", "F", { x: 300, customData: { key: "u" } }), text("ut", "u", "F", "U"), frame("F"));
    app.chosen.F = 2;
    const before = app.visible();
    const copies = before.map((e) => ({ ...e, id: `${e.id}+`, seed: 99, frameId: e.frameId && (alt ? "F" : "F+"), x: e.x + (alt ? 0 : 10), ...("containerId" in e && { containerId: `${e.containerId}+` }) }) as Element);
    const { changes, keys, behind } = linkCopies([...before, ...copies], before);
    assert.deepEqual([...keys], [["a2", "k"], ["u", "u"]]);
    const [added, kept] = alt ? ["F", "F+"] : ["F+", "F"];
    const edits: Record<string, Loose> = {};
    for (const e of [...before, ...copies]) {
      const isNew = alt ? before.includes(e) : !before.includes(e);
      edits[e.id] = { ...e, frameId: e.type === "frame" ? null : isNew ? added : kept, x: e.x + (isNew ? 700 : 0), customData: { ...e.customData, ...changes.get(e.id) } };
    }
    app.edit(edits, behind);
    assert.deepEqual([1, 2, 3].map((step) => app.at(kept, step)), ["k:0,0 u:300,0:U", "k:9,0 u:300,0:U", "k:9,0 u:300,0:U z:0,0"], "l'ancienne garde ses étapes");
    assert.deepEqual([app.count(added), app.at(added, 1)], [1, "k:9,0 u:300,0:U"], "la nouvelle commence où l'autre était");
    assert.equal(present(app.scene).filter((e) => keyOf(e) === "u").length, 2, "une boîte qui n'a pas changé n'a pas de seconde version");
  }
  const app = open(element("a", "F", { customData: { key: "k", step: 2 } }), frame("F"));
  const { changes } = linkCopies([...app.visible(), element("b", "F", { index: app.get("a").index, x: 10, customData: { key: "k", step: 2 } })], app.visible());
  assert.deepEqual([...changes], [["b", { step: undefined, until: undefined, steps: undefined, key: undefined }]]);
});

test("changer le format d'une frame garde son plus grand côté et ne bouge pas son contenu", () => {
  const start = { width: 800, height: 450 };
  assert.deepEqual(FORMATS.map((format) => Object.values(sizeIn(format, start)).join("x")), ["800x450", "450x800", "800x800", "800x600"]);
  for (const format of FORMATS) {
    assert.equal(formatOf(sizeIn(format, { width: 333, height: 777 })), format);
    assert.deepEqual(sizeIn(FORMATS[0], sizeIn(format, start)), start, "revenir rend la première taille");
  }
  assert.deepEqual([formatOf({ width: 803, height: 450 })?.name, formatOf({ width: 700, height: 450 })], ["16:9", undefined]);
  const app = open(element("a", "F", { x: 500 }), element("b", "F", { x: 500, customData: { step: 2 } }), frame("F"));
  resize(app.scene, [app.frame()], sizeIn(FORMATS[1], app.frame()));
  assert.deepEqual([app.frame().width, app.at("F", 2)], [360, "a:500,0 b:500,0"]);
});

test("au hasard : l'éditeur montre l'étape affichée, et celles d'avant ne bougent jamais", () => {
  let seed = 7;
  const random = (max: number) => (seed = (seed * 48271) % 2147483647) % max;
  for (let round = 0; round < 150; round++) {
    const app = open(
      ...[0, 1, 2].flatMap((i) => [element(`b${i}`, "F", { x: i * 150 }), text(`t${i}`, `b${i}`, "F", `T${i}`, { x: i * 150 + 30 })]),
      arrow("go", "F", "b0", "b1", { width: 50, points: [[0, 0], [50, 0]] }), arrow("on", "F", "b1", "b2", { x: 250, width: 50, points: [[0, 0], [50, 0]] }), frame("F", { customData: { steps: 4 } }),
    );
    const done: string[] = [];
    for (let turn = 0; turn < 12; turn++) {
      const step = (app.chosen.F = 1 + random(4));
      const shown = app.visible();
      const object = shown.filter((e) => isObject(e) && e.type !== "arrow")[random(3)];
      const before = Array.from({ length: step - 1 }, (_, i) => app.at("F", i + 1, false));
      const changes: Record<string, Loose | null> = {};
      const action = object ? random(5) : 4;
      const label = object && labelOf(shown, object);
      done.push(`étape ${step}, ${["déplace", "couleur", "texte", "supprime", "ajoute"][action]} ${object?.id ?? ""}`);
      if (action === 0) {
        changes[object.id] = { x: random(5) * 100, y: random(3) * 100 };
        if (label) changes[label.id] = { x: changes[object.id]!.x + 30, y: changes[object.id]!.y + 20 };
      } else if (action === 1) changes[object.id] = { strokeColor: ["red", "blue", "#1e1e1e"][random(3)] };
      else if (action === 2 && label) changes[label.id] = { text: `M${turn}`, originalText: `M${turn}` };
      else if (action === 3) {
        changes[object.id] = null;
        if (label) changes[label.id] = null;
      } else changes[`n${turn}`] = element(`n${turn}`, "F", { x: random(5) * 100 });

      const expected = new Map(shown.map((e) => [e.id, e as Loose]));
      for (const [id, change] of Object.entries(changes)) change ? expected.set(id, { ...expected.get(id), ...change }) : expected.delete(id);
      app.edit(changes);
      const story = done.join(" ; ");
      const view = (elements: Iterable<Loose>) => [...elements].map((e) => `${e.id} ${e.x},${e.y} ${e.strokeColor} ${e.originalText ?? ""}`).sort();
      assert.deepEqual(view(app.visible()), view(expected.values()), story);
      assert.deepEqual(before, Array.from({ length: step - 1 }, (_, i) => app.at("F", i + 1, false)), story);
      assert.equal(app.count(), 4, story);

      const all = present(app.scene);
      for (const e of all as Loose[]) {
        if (e.containerId) assert.ok(all.some(({ id }) => id === e.containerId), `texte sans boîte : ${story}`);
        for (const side of [e.startBinding, e.endBinding]) if (side) assert.ok(all.some(({ id }) => id === side.elementId), `flèche sans objet : ${story}`);
        if (isObject(e as Element)) assert.ok(untilOf(e as Element) >= stepOf(e as Element), story);
      }
    }
  }
});
