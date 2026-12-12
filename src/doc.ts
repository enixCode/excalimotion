// La scène complète, avec toutes ses étapes, entre le serveur et Excalidraw.
// Excalidraw reçoit seulement ce qui est visible à l'étape affichée. Ce qu'il change est reporté ici (steps.ts).
import { CaptureUpdateAction, isInvisiblySmallElement, restoreElements } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { countSteps, isObject, keyOf, linkCopies, objectsAt, type Tags } from "./links.ts";
import { byIndex, commit, deleteStep, insertStep, link, present, type Scene, visibleIn } from "./steps.ts";

type Element = ExcalidrawElement;
/** Une action à annuler : chaque élément avant et après, et les étapes affichées avant et après. */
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
  let shown = new Map<string, number>(); // l'étape affichée d'une frame, si ce n'est pas la dernière
  let behind = new Map<string, string>(); // voir linkCopies
  const seen = new Map<string, { nonce: number; isDeleted: boolean; tags: string }>(); // l'éditeur, la dernière fois qu'il était d'accord avec la scène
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

  /** Donne une nouvelle version à ce qui a changé depuis `before`. */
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

  /** Montre dans l'éditeur l'étape affichée. Un élément caché y reste, marqué supprimé : Excalidraw ne sait pas en retirer un. */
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
    const drawing = rest.filter(({ id }) => !scene.has(id)); // pas encore assez grand pour être un élément
    // À la fin et sans rang : deux versions d'un objet ont le même rang, et Excalidraw changerait celui de la version affichée.
    // Même un objet jamais affiché y est : flush reconnaît ainsi un fichier ouvert.
    const hidden = [...rest.filter(({ id }) => scene.has(id)), ...present(scene).filter(({ id }) => !ids.has(id) && !editor.has(id))]
      .map((element) => (element.isDeleted ? element : { ...element, isDeleted: true, ...versionAfter(element.id) }))
      .map((element) => ({ ...element, index: null }));

    // Un objet choisi le reste à une autre étape, dans la version qu'on y voit.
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
      captureUpdate: CaptureUpdateAction.NEVER, // l'annulation est ici : elle connaît les étapes cachées
    });
    remember();
  }

  function remember(elements = api!.getSceneElementsIncludingDeleted()) {
    seen.clear();
    for (const { id, versionNonce: nonce, isDeleted, customData } of elements) if (scene.has(id)) seen.set(id, { nonce, isDeleted, tags: JSON.stringify(customData) });
  }

  /** Reporte ce que l'utilisateur vient de faire dans l'éditeur. */
  function flush() {
    if (!api || !seen.size && !api.getSceneElementsIncludingDeleted().length) return;
    const elements = api.getSceneElementsIncludingDeleted();
    const editor = new Map(elements.map((element) => [element.id, element as Element]));
    const changed = elements.filter((element) => seen.get(element.id)?.nonce !== element.versionNonce && (element.isDeleted || !isInvisiblySmallElement(element)));
    // Seul un fichier ouvert à la place de la scène retire un élément, fait revenir un élément supprimé ou change des réglages. Alt+glisser aussi les change.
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

  /** Une action de la timeline ou du panneau. */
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

  /** Complète des éléments venus du serveur ou d'un fichier. Sans rang, un élément se place au-dessus de tout. */
  function restore(elements: readonly Element[]) {
    const ranked = elements.filter(({ index }) => index).flatMap((element) => restoreElements([element], null));
    const others = new Set(elements.filter(({ index }) => !index).map(({ id }) => id));
    if (!others.size) return ranked;
    const below = [...new Map([...present(scene), ...ranked].map((element) => [element.id, element])).values()].filter(({ id }) => !others.has(id)).sort(byIndex);
    return [...ranked, ...restoreElements([...below, ...elements.filter(({ id }) => others.has(id))], null).filter(({ id }) => others.has(id))];
  }

  /** Vrai pendant une saisie ou le tracé d'une ligne point par point. */
  const drafting = () => Boolean(api && (api.getAppState().editingTextElement || api.getAppState().multiElement));
  // Un geste est reporté d'un bloc, quand il est fini : une seule action à annuler.
  const flushGesture = () => void (drafting() || flush());
  const press = () => {
    flushGesture();
    pressed = true;
  };
  const release = () => {
    pressed = false;
    setTimeout(flushGesture); // après Excalidraw, qui finit le geste au même moment
  };
  addEventListener("pointerdown", press, true);
  for (const event of ["pointerup", "pointercancel"]) addEventListener(event, release, true);
  addEventListener("blur", release); // la fenêtre, et non un bouton qui perd le clavier

  /** La dernière étape le reste quand une autre s'ajoute : on voit arriver ce que Claude dessine. */
  function setShown(frame: Element, step: number) {
    if (step >= countSteps(present(scene), scene.get(frame.id)!)) shown.delete(frame.id);
    else shown.set(frame.id, Math.max(step, 1));
  }

  return {
    /** Les éléments de départ. Renvoie ce que l'éditeur affiche. */
    load(elements: readonly Element[]) {
      for (const element of restore(elements)) scene.set(element.id, element);
      notify();
      return visibleIn(scene, stepIn);
    },
    /** Excalidraw a fini de charger les éléments de départ. */
    attach(excalidraw: ExcalidrawImperativeAPI) {
      api = excalidraw;
      project();
      notify();
    },
    /** Des éléments venus du serveur : la version la plus haute gagne, comme dans reconcileElements d'Excalidraw. */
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
    /** Vrai pendant un geste. */
    get busy() { return pressed || drafting(); },

    get scene() { return scene; },
    /** Tous les éléments présents, de toutes les étapes, dans l'ordre des calques. */
    get elements() { return present(scene).sort(byIndex); },
    /** Les objets que l'éditeur affiche et qui sont choisis. */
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
    /** Appelé par Excalidraw pendant une duplication. Renvoie les réglages à donner aux éléments nouveaux. */
    duplicated(next: readonly Element[], before: readonly Element[]): Map<string, Tags> {
      // L'éditeur ne connaît ni les réglages à jour, ni la place d'un objet avant son déplacement.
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
