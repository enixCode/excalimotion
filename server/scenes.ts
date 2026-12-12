// Une scène : son fichier, ses éléments en mémoire (supprimés compris) et les onglets ouverts dessus.
// Une modification, d'un onglet ou du disque, est toujours une liste d'éléments : la version la plus haute de chacun gagne.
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
/** D'où vient une modification : le dessin d'un onglet, ou un outil (Claude, un éditeur de texte, git). */
export type Origin = "tab" | "tool";
export type Tab = (event: "tab" | "scene" | "change" | "deleted" | "problem" | "job", data: unknown) => void;

// La même règle que reconcileElements d'Excalidraw, pour que le serveur et les onglets gardent le même élément.
const wins = (next: Element, current?: Element) =>
  !current || next.version > current.version || (next.version === current.version && next.versionNonce < current.versionNonce);

const content = (element: Element) => JSON.stringify({ ...element, version: 0, versionNonce: 0, updated: 0 });

export class Scene {
  #path: string;
  #text?: string; // ce que nous avons lu ou écrit en dernier : tout autre texte vient d'un autre outil
  #elements = new Map<string, Element>();
  #appState: Change["appState"] = {};
  #files: Change["files"] = {};
  #tabs = new Set<Tab>();

  constructor(path: string) {
    this.#path = path;
  }

  /** Envoie la scène à l'onglet, puis toutes ses modifications. Renvoie de quoi le retirer. */
  join(tab: Tab) {
    this.#readDisk();
    tab("scene", { elements: this.#ordered(), appState: this.#appState, files: this.#files });
    // Docker Desktop ne signale pas les changements d'un dossier placé sous C:\, donc watchFile relit la date du fichier.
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

  /** Les éléments présents, dans l'ordre des calques. */
  read() {
    this.#readDisk();
    return this.#present();
  }

  /** La scène, comme dans son fichier. */
  content() {
    this.#readDisk();
    return this.#content();
  }

  /** Une modification : fusionnée, envoyée aux autres onglets, écrite. */
  apply(change: Change, origin: Origin, from?: Tab) {
    this.#readDisk();
    this.#merge({ ...change, elements: change.elements.filter((element) => wins(element, this.#elements.get(element.id))) }, origin, from);
    this.#write();
  }

  /** Les vidéos et images de media/, même retirées du dessin : Ctrl+Z peut les remettre. */
  media() {
    this.#readDisk();
    return new Set([...this.#elements.values()].map(({ fileId }) => fileId).filter(isFile));
  }

  /** Efface le fichier. Les onglets ouverts quittent la scène, sinon ils la réécriraient. */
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

  /** Transforme ce qu'un autre outil a écrit en éléments plus récents que les nôtres. */
  #readDisk() {
    const text = existsSync(this.#path) ? readFileSync(this.#path, "utf8") : undefined;
    if (text === undefined || text === this.#text) return;
    let file: Change;
    try {
      file = Change.parse(JSON.parse(text));
    } catch {
      this.#text = undefined; // le fichier réparé sera relu, même s'il est identique à l'ancien
      // Sans cet arrêt, la prochaine sauvegarde écraserait un fichier en cours de correction.
      throw new Error(`${basename(this.#path)} n'est pas une scène Excalidraw valide. Corrige le fichier ou supprime-le : rien n'est enregistré en attendant.`);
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
    // Un élément écrit à la main n'a pas d'index : on garde alors l'ordre du fichier, et l'éditeur attribue l'index.
    if (!elements.every((element) => element.index)) return elements;
    return elements.sort((a, b) => (a.index! < b.index! || (a.index === b.index && a.id < b.id) ? -1 : 1));
  }

  #present() {
    return this.#ordered().filter((element) => !element.isDeleted);
  }

  /** Ni élément supprimé, ni image qui ne sert plus. */
  #content() {
    const elements = this.#present();
    const used = new Set(elements.map((element) => element.fileId));
    return { elements, appState: this.#appState, files: Object.fromEntries(Object.entries(this.#files).filter(([id]) => used.has(id))) };
  }

  #write() {
    const text = JSON.stringify({ type: "excalidraw", version: 2, source: "excali-motion", ...this.#content() }, null, 2);
    if (text === this.#text) return;
    const added = text.length - (this.#text?.length ?? 0);
    if (added > 0) takeRoom(added); // même sans place, un dessin qui diminue est enregistré
    // Écrire à côté puis renommer : le fichier n'est jamais à moitié écrit.
    writeFileSync(`${this.#path}.tmp`, text);
    renameSync(`${this.#path}.tmp`, this.#path);
    this.#text = text;
  }
}

const scenes = new Map<string, Scene>();
const pathOf = (folder: string, name: string) => join(folder, `${name}.excalidraw`);
const idOf = (path: string) => path.toLowerCase(); // sous Windows, « LLM » et « llm » sont le même fichier

/** La scène d'un espace, la même pour tous ceux qui l'ouvrent. Le nom est déjà vérifié par validName. */
export function sceneIn(folder: string, name: string) {
  const path = pathOf(folder, name);
  const id = idOf(path);
  if (!scenes.has(id)) scenes.set(id, new Scene(path));
  return scenes.get(id)!;
}

/** Les fichiers que cette scène est seule à montrer. */
function ownMedia(folder: string, name: string) {
  try {
    const others = listScenes(folder).filter((other) => other !== name).map((other) => sceneIn(folder, other).media());
    return [...sceneIn(folder, name).media()].filter((file) => !others.some((media) => media.has(file)));
  } catch {
    return []; // une scène illisible les montre peut-être
  }
}

/** Une nouvelle scène du même nom sera vide : l'ancienne sort aussi de la mémoire. */
export function deleteScene(folder: string, name: string) {
  const media = ownMedia(folder, name);
  sceneIn(folder, name).delete();
  scenes.delete(idOf(pathOf(folder, name)));
  for (const file of media) rmSync(join(folder, "media", file), { force: true });
}
