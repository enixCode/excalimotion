// A scene: its file, its elements in memory (deleted ones included) and the tabs open on it.
// A change, from a tab or from the disk, is always a list of elements: the highest version of each one wins.
import { randomInt } from "node:crypto";
import { existsSync, readFileSync, renameSync, rmSync, unwatchFile, watchFile, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { z } from "zod";
import { isFile } from "./names.ts";
import { takeRoom } from "./room.ts";
import { listScenes } from "./spaces.ts";

const nonce = () => randomInt(2 ** 31);

const Element = z.looseObject({
  id: z.string(),
  version: z.number().default(1),
  versionNonce: z.number().default(nonce),
  isDeleted: z.boolean().default(false),
  index: z.string().nullish(),
  fileId: z.string().nullish(),
});
export const Change = z.object({
  elements: z.array(Element),
  appState: z.record(z.string(), z.unknown()).default({}),
  files: z.record(z.string(), z.unknown()).default({}),
});
type Element = z.infer<typeof Element>;
export type Change = z.infer<typeof Change>;
/** Where a change comes from: the drawing of a tab, or a tool (Claude, a text editor, git). */
export type Origin = "tab" | "tool";
export type Tab = (event: "tab" | "scene" | "change" | "deleted" | "problem" | "job", data: unknown) => void;

// The same rule as Excalidraw's reconcileElements, so the server and the tabs keep the same element.
const wins = (next: Element, current?: Element) =>
  !current || next.version > current.version || (next.version === current.version && next.versionNonce < current.versionNonce);

const content = (element: Element) => JSON.stringify({ ...element, version: 0, versionNonce: 0, updated: 0 });

export class Scene {
  #path: string;
  #text?: string; // what we last read or wrote: any other text comes from another tool
  #elements = new Map<string, Element>();
  #appState: Change["appState"] = {};
  #files: Change["files"] = {};
  #tabs = new Set<Tab>();

  constructor(path: string) {
    this.#path = path;
  }

  /** Sends the scene to the tab, then all its changes. Returns a way to remove the tab. */
  join(tab: Tab) {
    this.#readDisk();
    tab("scene", { elements: this.#ordered(), appState: this.#appState, files: this.#files });
    // Docker Desktop does not report the changes of a folder placed under C:\, so watchFile rereads the date of the file.
    if (!this.#tabs.size) watchFile(this.#path, { interval: 300 }, this.#onDisk);
    this.#tabs.add(tab);
    return () => {
      this.#tabs.delete(tab);
      if (!this.#tabs.size) unwatchFile(this.#path, this.#onDisk);
    };
  }

  get tabs(): ReadonlySet<Tab> {
    return this.#tabs;
  }

  /** The present elements, in layer order. */
  read() {
    this.#readDisk();
    return this.#present();
  }

  /** The scene, as in its file. */
  content() {
    this.#readDisk();
    return this.#content();
  }

  /** A change: merged, sent to the other tabs, written. */
  apply(change: Change, origin: Origin, from?: Tab) {
    this.#readDisk();
    this.#merge({ ...change, elements: change.elements.filter((element) => wins(element, this.#elements.get(element.id))) }, origin, from);
    this.#write();
  }

  /** The videos and images of media/, even removed from the drawing: Ctrl+Z can put them back. */
  media() {
    this.#readDisk();
    return new Set([...this.#elements.values()].map(({ fileId }) => fileId).filter(isFile));
  }

  /** Deletes the file. The open tabs leave the scene, otherwise they would write it again. */
  delete() {
    rmSync(this.#path, { force: true });
    for (const tab of this.#tabs) tab("deleted", null);
  }

  #onDisk = () => {
    try {
      this.#readDisk();
    } catch (error) {
      for (const tab of this.#tabs) tab("problem", (error as Error).message);
    }
  };

  /** Turns what another tool wrote into elements newer than ours. */
  #readDisk() {
    const text = existsSync(this.#path) ? readFileSync(this.#path, "utf8") : undefined;
    if (text === undefined || text === this.#text) return;
    let file: Change;
    try {
      file = Change.parse(JSON.parse(text));
    } catch {
      this.#text = undefined; // the repaired file will be read again, even if it is identical to the old one
      // Without this stop, the next save would overwrite a file that is being fixed.
      throw new Error(`${basename(this.#path)} is not a valid Excalidraw scene. Fix the file or delete it: nothing is saved in the meantime.`);
    }
    const onDisk = new Set(file.elements.map((element) => element.id));
    const changed = file.elements.flatMap((element) => {
      const current = this.#elements.get(element.id);
      if (!current) return [element];
      if (!current.isDeleted && content(element) === content(current)) return [];
      return [{ ...element, version: Math.max(current.version, element.version) + 1, versionNonce: nonce() }];
    });
    const removed = [...this.#elements.values()]
      .filter((element) => !element.isDeleted && !onDisk.has(element.id))
      .map((element) => ({ ...element, isDeleted: true, version: element.version + 1, versionNonce: nonce() }));
    this.#text = text;
    this.#merge({ ...file, elements: [...changed, ...removed] }, "tool");
  }

  #merge(change: Change, origin: Origin, from?: Tab) {
    for (const element of change.elements) this.#elements.set(element.id, element);
    Object.assign(this.#appState, change.appState);
    Object.assign(this.#files, change.files);
    for (const tab of this.#tabs) if (tab !== from) tab("change", { ...change, origin });
  }

  #ordered() {
    const elements = [...this.#elements.values()];
    // An element written by hand has no index: the order of the file is kept, and the editor assigns the index.
    if (!elements.every((element) => element.index)) return elements;
    return elements.sort((a, b) => (a.index! < b.index! || (a.index === b.index && a.id < b.id) ? -1 : 1));
  }

  #present() {
    return this.#ordered().filter((element) => !element.isDeleted);
  }

  /** No deleted element, no image that is no longer used. */
  #content() {
    const elements = this.#present();
    const used = new Set(elements.map((element) => element.fileId));
    return { elements, appState: this.#appState, files: Object.fromEntries(Object.entries(this.#files).filter(([id]) => used.has(id))) };
  }

  #write() {
    const text = JSON.stringify({ type: "excalidraw", version: 2, source: "excalimotion", ...this.#content() }, null, 2);
    if (text === this.#text) return;
    const added = text.length - (this.#text?.length ?? 0);
    if (added > 0) takeRoom(added); // even with no space left, a drawing that shrinks is saved
    // Write next to it, then rename: the file is never half written.
    writeFileSync(`${this.#path}.tmp`, text);
    renameSync(`${this.#path}.tmp`, this.#path);
    this.#text = text;
  }
}

const scenes = new Map<string, Scene>();
const pathOf = (folder: string, name: string) => join(folder, `${name}.excalidraw`);
const idOf = (path: string) => path.toLowerCase(); // on Windows, "LLM" and "llm" are the same file

/** The scene of a space, the same for everyone who opens it. The name is already checked by validName. */
export function sceneIn(folder: string, name: string) {
  const path = pathOf(folder, name);
  const id = idOf(path);
  if (!scenes.has(id)) scenes.set(id, new Scene(path));
  return scenes.get(id)!;
}

/** The files that only this scene shows. */
function ownMedia(folder: string, name: string) {
  try {
    const others = listScenes(folder).filter((other) => other !== name).map((other) => sceneIn(folder, other).media());
    return [...sceneIn(folder, name).media()].filter((file) => !others.some((media) => media.has(file)));
  } catch {
    return []; // an unreadable scene may show them
  }
}

/** A new scene with the same name will be empty: the old one also leaves the memory. */
export function deleteScene(folder: string, name: string) {
  const media = ownMedia(folder, name);
  sceneIn(folder, name).delete();
  scenes.delete(idOf(pathOf(folder, name)));
  for (const file of media) rmSync(join(folder, "media", file), { force: true });
}
