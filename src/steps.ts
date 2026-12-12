// The model of the steps, without a browser. A `Scene` contains all the elements, of all the steps. These functions change it.
// A change holds from the step where it is made, until the next change of the same thing. The earlier steps do not move.
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { type Effect, type Timing, timingOf, withTiming } from "../server/short.ts";
import { countSteps, isObject, keyOf, labelOf, newKey, objectsAt, stepOf, type Tags, untilOf, versionsOf } from "./links.ts";

type Element = ExcalidrawElement;
export type Scene = Map<string, Element>;
/** The step shown in a frame. */
export type StepIn = (scene: readonly Element[], frame: Element) => number;
const SIDES = ["startBinding", "endBinding"] as const;

export const present = (scene: Scene) => [...scene.values()].filter((element) => !element.isDeleted);
/** The layer order, the same as the server's. */
export const byIndex = (a: Element, b: Element) => (a.index === b.index ? (a.id < b.id ? -1 : 1) : (a.index ?? "") < (b.index ?? "") ? -1 : 1);
const isFrame = ({ type }: Element) => type === "frame";

const patch = (scene: Scene, { id }: Element, changes: object) => void scene.set(id, { ...scene.get(id)!, ...changes });
const erase = (scene: Scene, object: Element) => [object, labelOf(present(scene), object)].forEach((element) => element && patch(scene, element, { isDeleted: true }));
function tag(scene: Scene, element: Element, tags: Tags) {
  const all = Object.entries({ ...scene.get(element.id)!.customData, ...tags }).filter(([name, value]) => value !== undefined && !(name === "step" && value === 1));
  patch(scene, element, { customData: all.length ? Object.fromEntries(all) : undefined });
}

/** The elements, where each one names the arrows that touch it and its text, no more and no less. Excalidraw needs it. */
function bind(elements: readonly Element[]) {
  const bound = new Map<string, { id: string; type: "arrow" | "text" }[]>();
  const add = (to: string | null | undefined, id: string, type: "arrow" | "text") => to && bound.set(to, [...(bound.get(to) ?? []), { id, type }]);
  for (const element of elements) {
    if (element.type === "text") add(element.containerId, element.id, "text");
    if (element.type === "arrow") for (const to of new Set(SIDES.map((side) => element[side]?.elementId))) add(to, element.id, "arrow");
  }
  return elements.map((element) => {
    const [own, old] = [bound.get(element.id) ?? [], element.boundElements ?? []];
    return own.length === old.length && own.every(({ id }) => old.some((other) => other.id === id)) ? element : { ...element, boundElements: own };
  });
}

/** What you see, in layer order. An arrow there names the shown version of the object it is attached to. */
export function visibleIn(scene: Scene, stepIn: StepIn): Element[] {
  const all = present(scene);
  const frames = all.filter(isFrame);
  const shown = new Set(frames.flatMap((frame) => objectsAt(all, frame.id, stepIn(all, frame)).map(({ id }) => id)));
  const inFrames = new Set<string | null>(frames.map(({ id }) => id));
  const visible = all.filter((element) => {
    const object = (element.type === "text" && scene.get(element.containerId ?? "")) || element;
    return isFrame(object) || !inFrames.has(object.frameId) || shown.has(object.id);
  });
  const ids = new Set(visible.map(({ id }) => id));
  const standIn = new Map(visible.filter((element) => isObject(element) && keyOf(element)).map((element) => [`${element.frameId} ${keyOf(element)}`, element.id]));
  const resolve = (binding: any) => {
    const target = binding && !ids.has(binding.elementId) && scene.get(binding.elementId);
    const id = target && standIn.get(`${target.frameId} ${keyOf(target)}`);
    return id ? { ...binding, elementId: id } : binding;
  };
  return bind(visible.map((element) => (element.type === "arrow" ? { ...element, startBinding: resolve(element.startBinding), endBinding: resolve(element.endBinding) } : element))).sort(byIndex);
}

// Touching them does not create a change at the shown step: it cannot be seen, or it holds for the object at all its steps (everywhere).
const UNSEEN = new Set(["id", "version", "versionNonce", "updated", "isDeleted", "boundElements", "customData", "containerId", "frameId", "index", "groupIds", "locked", "status", "lastCommittedPoint", "seed"]);
const everywhere = (element: Element) => ({ index: element.index, groupIds: element.groupIds, locked: element.locked, ...("status" in element && { status: element.status }) });
const seen = (element: Element) => Object.entries(element).filter(([name, value]) => !UNSEEN.has(name) && value !== undefined).sort(([a], [b]) => (a < b ? -1 : 1));

/** What you see of an object and its text, to compare two versions. Excalidraw leaves gaps of a billionth of a pixel. */
const looks = (scene: Scene, object: Element, label = labelOf(present(scene), object)) =>
  JSON.stringify([seen(object), label && seen(label)], (name, value) => {
    if (name === "elementId") return (scene.has(value) && keyOf(scene.get(value)!)) || value;
    return typeof value === "number" ? Math.round(value * 100) / 100 : value;
  });

/** Keeps the earlier state under another id. The object keeps its own, so the editor loses neither its selection nor its arrows. */
function keepBefore(scene: Scene, object: Element, step: number) {
  const label = labelOf(present(scene), object);
  const id = newKey() + newKey();
  tag(scene, object, { key: keyOf(object) ?? newKey() });
  scene.set(id, { ...scene.get(object.id)!, id, version: 0 });
  if (label) scene.set(`${id}-text`, { ...label, id: `${id}-text`, containerId: id, version: 0 } as Element);
  for (const arrow of present(scene)) {
    if (arrow.type !== "arrow" || arrow.frameId !== object.frameId || stepOf(arrow) >= step) continue;
    for (const side of SIDES) if (arrow[side]?.elementId === object.id) patch(scene, arrow, { [side]: { ...arrow[side], elementId: id } });
  }
}

/** Two identical versions in a row make only one. */
function merge(scene: Scene, id: string) {
  const object = scene.get(id)!;
  const versions = versionsOf(present(scene), object);
  const previous = versions[versions.findIndex((version) => version.id === id) - 1];
  if (!previous || untilOf(previous) < stepOf(object) - 1) return;
  tag(scene, previous, { until: undefined });
  if (looks(scene, previous) !== looks(scene, object)) return;
  erase(scene, previous);
  tag(scene, object, { step: stepOf(previous) });
}

/** A step disappears only if you delete it, even when nothing changes in it any more. */
function holdSteps(scene: Scene, before: Scene, except: string[] = []) {
  for (const old of present(before).filter((element) => isFrame(element) && !except.includes(element.id))) {
    const frame = scene.get(old.id)!;
    const count = countSteps(present(before), old);
    if (!frame.isDeleted && countSteps(present(scene), frame) < count) tag(scene, frame, { steps: count });
  }
}

/** Removes an object from a step on. */
function leave(scene: Scene, object: Element, step: number) {
  const versions = versionsOf(present(scene), object);
  const last = versions.findLast((version) => stepOf(version) < step);
  for (const version of versions) if (stepOf(version) >= step) erase(scene, version);
  if (last) tag(scene, last, { until: Math.min(untilOf(last), step - 1) });
}

const centre = (element: Element) => {
  const [ax, ay, bx, by] = element.type === "arrow" ? [...element.points[0], ...element.points.at(-1)!] : [0, 0, element.width, element.height];
  return { x: element.x + (ax + bx) / 2, y: element.y + (ay + by) / 2 };
};
/** The place of a text when its box `from` becomes `to`. */
const placed = (label: Element, from: Element, to: Element) => ({ x: label.x + centre(to).x - centre(from).x, y: label.y + centre(to).y - centre(from).y });

/** A later version keeps what it changes and takes over the rest. Answers true if it takes over the place of the object. */
function inherit(scene: Scene, later: Element, [from, oldLabel]: [Element, Element?], [to, label]: [Element, Element?]) {
  const valueOf = (element: Element, name: string) => (element as unknown as Record<string, unknown>)[name];
  const places = "points" in to ? [["x", "y", "width", "height", "points", "pressures", ...SIDES]] : [["x", "y"], ["width", "height"]];
  const others = seen(to).filter(([name]) => !places.flat().includes(name)).map(([name]) => [name]);
  const taken = [...places, ...others].filter((names) => names.every((name) => JSON.stringify(valueOf(from, name)) === JSON.stringify(valueOf(later, name))));
  patch(scene, later, Object.fromEntries(taken.flat().map((name) => [name, valueOf(to, name)])));

  const own = labelOf(present(scene), later);
  const now = scene.get(later.id)!;
  // shortcut: in a box of another width, the text is not re-wrapped, Excalidraw does it when you touch the box.
  const words = (text?: Element) => text && JSON.stringify(seen(text).filter(([name]) => !["x", "y", "width", "height", "text"].includes(name)));
  if (words(own) !== words(oldLabel)) own && patch(scene, own, placed(own, later, now));
  else if (label) {
    const id = own?.id ?? `${later.id}-text`;
    scene.set(id, { ...label, ...placed(label, to, now), id, containerId: later.id, version: own?.version ?? 0 } as Element);
  } else if (own) patch(scene, own, { isDeleted: true });
  return taken.includes(places[0]);
}

/**
 * Brings back into agreement what depends on a changed object, also at the hidden steps: Excalidraw moves only the arrows it shows.
 * `settled`: the arrows already in place.
 */
function finish(scene: Scene, before: Scene, settled: ReadonlySet<string> = new Set()) {
  /** The object an arrow is attached to, when it arrives. */
  const targetOf = (from: Scene, all: Element[], arrow: Element, id = "") => {
    const target = from.get(id);
    if (target && keyOf(target) && arrow.frameId && target.frameId === arrow.frameId) return objectsAt(all, arrow.frameId, stepOf(arrow)).find((object) => keyOf(object) === keyOf(target));
    return target && !target.isDeleted ? target : undefined;
  };
  const originIn = (from: Scene, { frameId }: Element) => from.get(frameId ?? "") ?? { x: 0, y: 0 };
  const allBefore = present(before);
  for (const { id } of present(scene).filter(({ type }) => type === "arrow")) {
    const all = present(scene);
    const arrow = scene.get(id)!, old = before.get(id);
    if (arrow.type !== "arrow" || arrow.isDeleted) continue;
    const targets = SIDES.map((side) => targetOf(scene, all, arrow, arrow[side]?.elementId));
    SIDES.forEach((side, i) => {
      const bound = scene.get(arrow[side]?.elementId ?? "");
      if (arrow[side] && (!bound || bound.isDeleted)) patch(scene, arrow, { [side]: targets[i] ? { ...arrow[side], elementId: targets[i].id } : null });
    });

    // shortcut: a hidden elbow arrow keeps its path, to fix if courses use it with steps.
    if (old?.type !== "arrow" || old.isDeleted || (arrow as { elbowed?: boolean }).elbowed || settled.has(id)) continue;
    const [origin, oldOrigin] = [originIn(scene, arrow), originIn(before, old)];
    const gaps = SIDES.map((side, i) => {
      const to = targets[i], from = targetOf(before, allBefore, old, old[side]?.elementId);
      if (!to || !from) return [0, 0];
      const [px, py] = arrow.points.at(-i)!;
      const x = arrow.x + px - origin.x, y = arrow.y + py - origin.y;
      return [
        to.x - origin.x + ((x - from.x + oldOrigin.x) * to.width) / (from.width || 1) - x,
        to.y - origin.y + ((y - from.y + oldOrigin.y) * to.height) / (from.height || 1) - y,
      ];
    });
    if (gaps.flat().every((gap) => Math.abs(gap) < 0.01)) continue;
    const last = arrow.points.length - 1;
    const points = arrow.points.map(([px, py], i) => [px + (gaps[0][0] * (last - i) + gaps[1][0] * i) / last, py + (gaps[0][1] * (last - i) + gaps[1][1] * i) / last]);
    const [xs, ys] = [points.map(([px]) => px), points.map(([, py]) => py)];
    const label = labelOf(all, arrow);
    patch(scene, arrow, {
      x: arrow.x + xs[0], y: arrow.y + ys[0], points: points.map(([px, py]) => [px - xs[0], py - ys[0]]),
      width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys),
    });
    if (label) patch(scene, label, placed(label, arrow, scene.get(id)!));
    merge(scene, id);
  }
  for (const element of bind(present(scene))) scene.set(element.id, element);
}

// ---------- the actions of the timeline and the panel ----------

/** The object becomes again what it was at the step before. */
export function revert(scene: Scene, object: Element) {
  const before = new Map(scene);
  const versions = versionsOf(present(scene), object);
  tag(scene, versions[versions.findIndex(({ id }) => id === object.id) - 1], { until: object.customData?.until });
  erase(scene, object);
  finish(scene, before);
  holdSteps(scene, before);
}
export const canRevert = (scene: readonly Element[], object: Element) => versionsOf(scene, object)[0]?.id !== object.id;

/** Changes the step where an object arrives. Its changes before this step no longer happen. */
export function arriveAt(scene: Scene, objects: readonly Element[], step: number) {
  const before = new Map(scene);
  for (const object of objects) {
    const versions = versionsOf(present(scene), object);
    const first = versions.findLast((version) => stepOf(version) <= step) ?? versions[0];
    for (const version of versions.slice(0, versions.indexOf(first))) erase(scene, version);
    tag(scene, first, { step, ...(untilOf(first) < step && { until: undefined }) });
  }
  finish(scene, before);
  holdSteps(scene, before);
}

/** Holds for the object at all its steps. */
export const setEffect = (scene: Scene, objects: readonly Element[], effect: Effect) =>
  objects.forEach((object) => versionsOf(present(scene), object).forEach((version) => tag(scene, version, { effect })));

/** Without a key, versions of the same object get one of their own: they stay linked to each other. */
function setKey(scene: Scene, versions: readonly Element[], key = versions.length > 1 ? newKey() : undefined) {
  for (const version of versions) tag(scene, version, { key });
}
/** The objects become the same one, at all their steps. In their frames, another object that had this link loses it. */
export function link(scene: Scene, objects: readonly Element[], key = objects.map(keyOf).find(Boolean) ?? newKey()) {
  const before = new Map(scene);
  const versions = objects.flatMap((object) => versionsOf(present(scene), object));
  for (const frameId of new Set(versions.map((version) => version.frameId))) {
    setKey(scene, present(scene).filter((other) => isObject(other) && other.frameId === frameId && keyOf(other) === key && !versions.includes(other)));
  }
  setKey(scene, versions, key);
  finish(scene, before);
}
export const unlink = (scene: Scene, objects: readonly Element[]) => objects.forEach((object) => setKey(scene, versionsOf(present(scene), object)));

/** Changes the size of the frames. Their content does not move. */
export const resize = (scene: Scene, frames: readonly Element[], { width, height }: { width: number; height: number }) =>
  frames.forEach((frame) => patch(scene, frame, { width, height }));

export const timingIn = (frame: Element) => timingOf(frame.type === "frame" ? frame.name : null);
/** Changes how playback arrives at the frames. It is written in their names. */
export const setTiming = (scene: Scene, frames: readonly Element[], timing: Partial<Timing>) =>
  frames.forEach((frame) => frame.type === "frame" && patch(scene, frame, { name: withTiming(frame.name, { ...timingIn(frame), ...timing }) }));

const insideOf = (scene: Scene, frame: Element) => present(scene).filter((element) => element.frameId === frame.id && isObject(element));

/** Adds a step after `step`. It starts with everything that `step` contains. */
export function insertStep(scene: Scene, frame: Element, step: number) {
  const count = countSteps(present(scene), frame);
  for (const object of insideOf(scene, frame)) {
    const [from, until] = [stepOf(object), untilOf(object)];
    tag(scene, object, { ...(from > step && { step: from + 1 }), ...(until >= step && until < Infinity && { until: until + 1 }) });
  }
  tag(scene, frame, { steps: count + 1 });
}

/** Deletes a step and what changes only for it. The next ones keep their drawing. */
export function deleteStep(scene: Scene, frame: Element, step: number) {
  const before = new Map(scene);
  const objects = insideOf(scene, frame);
  const count = countSteps(present(scene), frame);
  for (const object of objects) {
    const [from, until] = [stepOf(object), untilOf(object)];
    const versions = versionsOf(objects, object);
    if (from === step && (step === count || until === step || versions.some((version) => stepOf(version) === step + 1))) {
      erase(scene, object);
      const previous = versions[versions.indexOf(object) - 1];
      if (previous && until === step) tag(scene, previous, { until: step - 1 });
    } else tag(scene, object, { ...(from > step && { step: from - 1 }), ...(until < Infinity && until >= Math.min(step, count - 1) && { until: step === count ? undefined : until - 1 }) });
  }
  tag(scene, frame, { steps: count > 2 ? count - 1 : undefined });
  finish(scene, before);
}

export type Difference = { kind: "arrives" | "leaves" | "moves" | "changes"; object: Element; before?: Element };

/** What changes between the step before and this one. */
export function differencesAt(scene: readonly Element[], frameId: string, step: number): Difference[] {
  if (step < 2) return [];
  const [before, now] = [objectsAt(scene, frameId, step - 1), objectsAt(scene, frameId, step)];
  const same = (a: Element) => (b: Element) => a === b || (keyOf(a) !== undefined && keyOf(a) === keyOf(b));
  return [
    ...before.filter((object) => !now.some(same(object))).map((object) => ({ kind: "leaves" as const, object })),
    ...now.flatMap((object): Difference[] => {
      const old = before.find(same(object));
      if (!old) return [{ kind: "arrives", object }];
      if (old === object) return [];
      const moved = [object.x - old.x, object.y - old.y, object.width - old.width, object.height - old.height].some((gap) => Math.abs(gap) > 0.5);
      return [{ kind: moved ? "moves" : "changes", object, before: old }];
    }),
  ];
}

// ---------- what the user draws ----------

/**
 * Carries into the scene what the user did in the editor, at the shown step of each frame.
 * `editor`: what the editor contains, `changed`: the elements it changed, `behind`: see linkCopies.
 */
export function commit(scene: Scene, editor: ReadonlyMap<string, Element>, changed: Iterable<string>, stepIn: StepIn, behind: ReadonlyMap<string, string> = new Map()) {
  const before = new Map(scene);
  const all = present(scene);
  const shown = new Set(visibleIn(scene, stepIn).map(({ id }) => id));
  const hidden = new Set(all.filter(({ id }) => !shown.has(id)).map(({ id }) => id));
  const settled = new Set(shown);
  const steps = new Map<string | null, number>(all.filter(isFrame).map((frame) => [frame.id, stepIn(all, frame)]));
  const stepOfFrame = (frameId: string | null) => steps.get(frameId) ?? 1;
  const labelIn = (id: string) => [...editor.values()].find((element) => element.type === "text" && element.containerId === id && !element.isDeleted);

  // Alt+drag: the copy left in place takes the role of the original, with its steps. The original, which moves, is the new one.
  const copyOf = new Map([...behind].map(([copy, original]) => [original, copy]));
  for (const [copy, original] of behind) {
    const left = editor.get(copy);
    if (left?.type === "text" && left.containerId) continue; // the text of a box goes with the box
    const old = before.get(original)!, oldLabel = labelOf(all, old), label = labelIn(copy);
    const frameId = copyOf.get(old.frameId ?? "") ?? old.frameId;
    erase(scene, old);
    scene.set(copy, { ...old, id: copy, frameId, version: 0 });
    if (oldLabel && label) scene.set(label.id, { ...oldLabel, id: label.id, containerId: copy, frameId, version: 0 } as Element);
    for (const id of hidden) {
      const element = scene.get(id)!;
      if (isFrame(old) && element.frameId === original) patch(scene, element, { frameId: copy });
      if (element.type === "arrow") for (const side of SIDES) if (element[side]?.elementId === original) patch(scene, element, { [side]: { ...element[side], elementId: copy } });
    }
    if (isFrame(old)) {
      steps.set(copy, stepOfFrame(original));
      steps.delete(original);
    }
    for (const id of [copy, label?.id]) if (id) shown.add(id);
    for (const id of [original, oldLabel?.id]) if (id) shown.delete(id);
  }

  const touched = [...new Set([...changed, ...behind.keys(), ...behind.values()])].map((id) => editor.get(id)!).filter(({ id, isDeleted }) => !isDeleted || shown.has(id));
  for (const frame of touched.filter(isFrame)) {
    const old = shown.has(frame.id) && scene.get(frame.id);
    const children = old ? present(scene).filter((element) => element.frameId === frame.id) : [];
    if (frame.isDeleted) for (const child of children) patch(scene, child, { isDeleted: true });
    // Moved, and not enlarged by an edge: its objects follow it, even those of the other steps.
    else if (old && old.width === frame.width && old.height === frame.height) {
      for (const child of children) patch(scene, child, { x: child.x + frame.x - old.x, y: child.y + frame.y - old.y });
    }
    scene.set(frame.id, { ...frame, customData: old ? old.customData : frame.customData });
    tag(scene, frame, {});
  }

  function write(object: Element, label: Element | undefined, tags: Tags) {
    for (const text of present(scene)) if (text.type === "text" && text.containerId === object.id && text.id !== label?.id) patch(scene, text, { isDeleted: true });
    scene.set(object.id, { ...object, customData: undefined });
    tag(scene, object, tags);
    if (label) scene.set(label.id, { ...label, customData: undefined });
  }

  // The text of a box changes with its box. Single texts go last: one of them may have just left a box.
  const owners = new Set(touched.filter((element) => !isFrame(element)).map((element) => (element.type === "text" && element.containerId && editor.has(element.containerId) ? element.containerId : element.id)));
  for (const object of [...owners].map((id) => editor.get(id)!).sort((a, b) => Number(a.type === "text") - Number(b.type === "text"))) {
    const { id } = object;
    const label = labelIn(id);
    const old = scene.get(id);
    const known = old && shown.has(id) && !old.isDeleted && isObject(old);
    if (object.isDeleted) {
      if (known) leave(scene, old, stepOfFrame(old.frameId));
      continue;
    }
    // A single text put in a box is no longer an object: it stays alone at the earlier steps.
    const alone = label && shown.has(label.id) && scene.get(label.id);
    if (alone && isObject(alone)) {
      const from = stepOfFrame(alone.frameId);
      if (stepOf(alone) < from) keepBefore(scene, alone, from);
      tag(scene, alone, { step: from });
      leave(scene, scene.get(alone.id)!, from);
    }

    const step = stepOfFrame(object.frameId);
    if (!known) {
      const { step: own, ...tags }: Tags = object.customData ?? {};
      write(object, label, object.frameId ? { ...tags, step: own ?? step } : { ...tags, until: undefined });
      continue;
    }
    for (const version of versionsOf(present(scene), old)) {
      patch(scene, version, everywhere(object));
      const text = label && labelOf(present(scene), version);
      if (text) patch(scene, text, everywhere(label));
    }
    const current = scene.get(id)!, words = labelOf(present(scene), current);
    if (object.frameId !== current.frameId) {
      // Out of its frame, or moved to another one: it is no longer in the first one from its shown step on.
      const from = stepOfFrame(current.frameId);
      if (stepOf(current) < from) keepBefore(scene, current, from);
      tag(scene, current, { step: from });
      leave(scene, scene.get(id)!, from);
      const { key, effect }: Tags = scene.get(id)!.customData ?? {};
      const taken = present(scene).some((other) => isObject(other) && other.frameId === object.frameId && keyOf(other) === key && untilOf(other) >= step);
      write(object, label, { effect, key: taken ? undefined : key, step: object.frameId ? step : undefined });
    } else if (looks(scene, current, words) !== looks(scene, object, label)) {
      const from = Math.max(step, stepOf(current));
      const later = versionsOf(present(scene), current).filter((version) => stepOf(version) > from);
      if (stepOf(current) < step) keepBefore(scene, current, step);
      for (const version of later) if (inherit(scene, version, [current, words], [object, label])) settled.add(version.id);
      write(object, label, { ...scene.get(id)!.customData, step: from });
    }
    merge(scene, id);
  }

  finish(scene, before, settled);
  holdSteps(scene, before, [...behind.values()]);
}
