// The full scene, with all its steps, between the server and Excalidraw.
// Excalidraw receives only what is visible at the shown step. What it changes is carried back here (steps.ts).
import { CaptureUpdateAction, isInvisiblySmallElement, restoreElements } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { countSteps, isObject, keyOf, linkCopies, objectsAt, type Tags } from "./links.ts";
import { byIndex, commit, deleteStep, insertStep, link, present, type Scene, visibleIn } from "./steps.ts";

type Element = ExcalidrawElement;
/** An action to undo: each element before and after, and the steps shown before and after. */
type Action = { changes: Map<string, [Element | undefined, Element]>; shown: [Map<string, number>, Map<string, number>] };

const nonce = () => Math.floor(Math.random() * 2 ** 31);
const BOOKKEEPING = ["version", "versionNonce", "updated"];
const content = (element: Element) =>
  JSON.stringify(
    Object.entries(element)
      .filter(([name, value]) => !BOOKKEEPING.includes(name) && value !== undefined)
      .map(([name, value]) => [name, name === "boundElements" ? (value ?? []).map(({ id }: { id: string }) => id).sort() : value])
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );

export function openDoc() {
  const scene: Scene = new Map();
  let shown = new Map<string, number>(); // the step shown for a frame, if it is not the last one
  let behind = new Map<string, string>(); // see linkCopies
  const seen = new Map<string, { nonce: number; isDeleted: boolean; tags: string }>(); // the editor, the last time it agreed with the scene
  const past: Action[] = [];
  const future: Action[] = [];
  const listeners = new Set<() => void>();
  let revision = 0;
  let pressed = false;
  let api: ExcalidrawImperativeAPI | undefined;

  const stepIn = (all: readonly Element[], frame: Element) => Math.min(shown.get(frame.id) ?? Infinity, countSteps(all, frame));
  const notify = () => {
    revision++;
    for (const listener of listeners) listener();
  };

  /** Gives a new version to what changed since `before`. */
  function settle(before: Scene) {
    const changes: Action["changes"] = new Map();
    for (const [id, element] of scene) {
      const old = before.get(id);
      if (element === old) continue;
      if (old && content(old) === content(element)) {
        scene.set(id, old);
        continue;
      }
      const next = { ...element, version: Math.max(old?.version ?? 0, element.version) + 1, versionNonce: nonce(), updated: Date.now() };
      scene.set(id, next);
      changes.set(id, [old, next]);
    }
    return changes;
  }

  function record(changes: Action["changes"], before = shown) {
    if (!changes.size) return;
    past.push({ changes, shown: [before, new Map(shown)] });
    future.length = 0;
  }

  /** Shows the shown step in the editor. A hidden element stays there, marked as deleted: Excalidraw cannot remove one. */
  function project() {
    if (!api) return;
    const state = api.getAppState();
    const busy = [state.editingTextElement?.id, state.newElement?.id, state.resizingElement?.id];
    const elements = api.getSceneElementsIncludingDeleted();
    const editor = new Map(elements.map((element) => [element.id, element as Element]));
    const versionAfter = (id: string) => ({ version: (editor.get(id)?.version ?? 0) + 1, versionNonce: nonce() });
    const visible = visibleIn(scene, stepIn);
    const ids = new Set(visible.map(({ id }) => id));
    const next = visible.map((element) => {
      const own = editor.get(element.id);
      return own && (busy.includes(element.id) || content(own) === content(element)) ? own : { ...element, ...versionAfter(element.id) };
    });
    const rest = elements.filter(({ id }) => !ids.has(id));
    const drawing = rest.filter(({ id }) => !scene.has(id)); // not yet big enough to be an element
    // At the end and without a rank: two versions of an object have the same rank, and Excalidraw would change the rank of the shown version.
    // Even an object never shown is there: flush then recognizes an opened file.
    const hidden = [...rest.filter(({ id }) => scene.has(id)), ...present(scene).filter(({ id }) => !ids.has(id) && !editor.has(id))]
      .map((element) => (element.isDeleted ? element : { ...element, isDeleted: true, ...versionAfter(element.id) }))
      .map((element) => ({ ...element, index: null }));

    // A chosen object stays chosen at another step, in the version you see there.
    const chosen = Object.keys(state.selectedElementIds).map((id) => {
      const key = !ids.has(id) && scene.has(id) && keyOf(scene.get(id)!);
      return key ? (visible.find((element) => isObject(element) && keyOf(element) === key && element.frameId === scene.get(id)!.frameId)?.id ?? id) : id;
    });
    const lost = (editor?: { elementId: string } | null) => Boolean(editor && scene.has(editor.elementId) && !ids.has(editor.elementId));
    api.updateScene({
      elements: [...[...next, ...drawing].sort(byIndex), ...hidden] as Element[],
      appState: {
        selectedElementIds: Object.fromEntries(chosen.filter((id) => !scene.has(id) || ids.has(id)).map((id) => [id, true as const])),
        ...(lost(state.selectedLinearElement) && { selectedLinearElement: null }),
        ...(lost(state.editingLinearElement) && { editingLinearElement: null }),
      } as AppState,
      captureUpdate: CaptureUpdateAction.NEVER, // undo lives here: it knows the hidden steps
    });
    remember();
  }

  function remember(elements = api!.getSceneElementsIncludingDeleted()) {
    seen.clear();
    for (const { id, versionNonce: nonce, isDeleted, customData } of elements) if (scene.has(id)) seen.set(id, { nonce, isDeleted, tags: JSON.stringify(customData) });
  }

  /** Carries back what the user just did in the editor. */
  function flush() {
    if (!api || !seen.size && !api.getSceneElementsIncludingDeleted().length) return;
    const elements = api.getSceneElementsIncludingDeleted();
    const editor = new Map(elements.map((element) => [element.id, element as Element]));
    const changed = elements.filter((element) => seen.get(element.id)?.nonce !== element.versionNonce && (element.isDeleted || !isInvisiblySmallElement(element)));
    // Only a file opened in place of the scene removes an element, brings back a deleted element or changes settings. Alt+drag changes them too.
    const moved = new Set(behind.values());
    const opened = [...seen].some(([id, old]) => {
      const element = editor.get(id);
      return !element || (!element.isDeleted && !moved.has(id) && (old.isDeleted || old.tags !== JSON.stringify(element.customData)));
    });
    if (!changed.length && !opened) return;
    const before: Scene = new Map(scene);
    const shownBefore = new Map(shown);
    if (opened) {
      for (const element of present(scene)) if (!editor.has(element.id)) scene.set(element.id, { ...element, isDeleted: true });
      for (const element of elements) scene.set(element.id, { ...element });
      shown.clear();
    } else {
      commit(scene, editor, changed.map(({ id }) => id), stepIn, behind);
      for (const [copy, original] of behind) {
        if (shown.has(original)) shown.set(copy, shown.get(original)!);
        shown.delete(original);
      }
    }
    behind = new Map();
    remember(elements);
    const changes = settle(before);
    record(changes, shownBefore);
    const visible = new Set(visibleIn(scene, stepIn).map(({ id }) => id));
    if (opened || elements.some(({ id, isDeleted }) => scene.has(id) && visible.has(id) === isDeleted)) project();
    if (changes.size) notify();
  }

  /** An action from the timeline or the panel. */
  function change(action: () => void) {
    flush();
    const before: Scene = new Map(scene);
    const shownBefore = new Map(shown);
    action();
    record(settle(before), shownBefore);
    project();
    notify();
  }

  function travel(from: Action[], to: Action[], side: 0 | 1) {
    if (pressed || drafting()) return;
    flush();
    const action = from.pop();
    if (!action) return;
    to.push(action);
    const before: Scene = new Map(scene);
    for (const [id, pair] of action.changes) scene.set(id, pair[side] ?? { ...scene.get(id)!, isDeleted: true });
    settle(before);
    shown = new Map(action.shown[side]);
    project();
    notify();
  }

  /** Completes elements that came from the server or from a file. Without a rank, an element goes above everything. */
  function restore(elements: readonly Element[]) {
    const ranked = elements.filter(({ index }) => index).flatMap((element) => restoreElements([element], null));
    const others = new Set(elements.filter(({ index }) => !index).map(({ id }) => id));
    if (!others.size) return ranked;
    const below = [...new Map([...present(scene), ...ranked].map((element) => [element.id, element])).values()].filter(({ id }) => !others.has(id)).sort(byIndex);
    return [...ranked, ...restoreElements([...below, ...elements.filter(({ id }) => others.has(id))], null).filter(({ id }) => others.has(id))];
  }

  /** True while you type or while you draw a line point by point. */
  const drafting = () => Boolean(api && (api.getAppState().editingTextElement || api.getAppState().multiElement));
  // A gesture is carried back as one block, when it is finished: one single action to undo.
  const flushGesture = () => void (drafting() || flush());
  const press = () => {
    flushGesture();
    pressed = true;
  };
  const release = () => {
    pressed = false;
    setTimeout(flushGesture); // after Excalidraw, which finishes the gesture at the same time
  };
  addEventListener("pointerdown", press, true);
  for (const event of ["pointerup", "pointercancel"]) addEventListener(event, release, true);
  addEventListener("blur", release); // the window, not a button that loses the keyboard

  /** The last step stays the last one when another is added: you see what Claude draws arrive. */
  function setShown(frame: Element, step: number) {
    if (step >= countSteps(present(scene), scene.get(frame.id)!)) shown.delete(frame.id);
    else shown.set(frame.id, Math.max(step, 1));
  }

  return {
    /** The start elements. Returns what the editor shows. */
    load(elements: readonly Element[]) {
      for (const element of restore(elements)) scene.set(element.id, element);
      notify();
      return visibleIn(scene, stepIn);
    },
    /** Excalidraw has finished loading the start elements. */
    attach(excalidraw: ExcalidrawImperativeAPI) {
      api = excalidraw;
      project();
      notify();
    },
    /** Elements from the server: the highest version wins, as in Excalidraw's reconcileElements. */
    receive(elements: readonly Element[], undoable: boolean) {
      flush();
      const changes: Action["changes"] = new Map();
      for (const next of restore(elements)) {
        const old = scene.get(next.id);
        if (old && (next.version < old.version || (next.version === old.version && next.versionNonce >= old.versionNonce))) continue;
        scene.set(next.id, next);
        changes.set(next.id, [old, next]);
      }
      if (!changes.size) return;
      if (undoable) record(changes);
      project();
      notify();
    },
    flush,
    change,
    undo: () => travel(past, future, 0),
    redo: () => travel(future, past, 1),
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; },
    /** True during a gesture. */
    get busy() { return pressed || drafting(); },

    get scene() { return scene; },
    /** All present elements, of all steps, in layer order. */
    get elements() { return present(scene).sort(byIndex); },
    /** The objects that the editor shows and that are chosen. */
    chosen: (ids: Readonly<Record<string, boolean>>) => Object.keys(ids).flatMap((id) => (ids[id] && scene.has(id) && !scene.get(id)!.isDeleted ? scene.get(id)! : [])),
    stepOfFrame: (frame: Element) => stepIn(present(scene), frame),
    show(frame: Element, step: number) {
      flush();
      setShown(frame, step);
      project();
      notify();
    },
    insertStep: (frame: Element, step: number) =>
      change(() => {
        insertStep(scene, frame, step);
        setShown(frame, step + 1);
      }),
    deleteStep: (frame: Element, step: number) =>
      change(() => {
        deleteStep(scene, frame, step);
        setShown(frame, step - 1);
      }),
    /** Called by Excalidraw during a duplication. Returns the settings to give to the new elements. */
    duplicated(next: readonly Element[], before: readonly Element[]): Map<string, Tags> {
      // The editor knows neither the up-to-date settings nor the place of an object before it moved.
      const known = before.map((element) => (scene.has(element.id) ? { ...scene.get(element.id)!, isDeleted: element.isDeleted, index: element.index } : element)) as Element[];
      const copies = linkCopies(next, known);
      const prior: Scene = new Map(scene);
      for (const [id, key] of copies.keys) if (scene.has(id)) link(scene, [scene.get(id)!], key);
      settle(prior);
      behind = new Map([...behind, ...copies.behind]);
      return copies.changes;
    },
    objectsAt: (frame: Element, step: number) => objectsAt(present(scene), frame.id, step),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    revision: () => revision,
  };
}
export type Doc = ReturnType<typeof openDoc>;
