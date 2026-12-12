// Applique à la scène une modification écrite par Claude (format : Edit dans server/mcp.ts) et renvoie les éléments changés.
// Excalidraw crée les formes et place leur texte. Ce fichier ajoute ce qu'il n'expose pas : mise à jour, flèches liées, ordre des calques.
import { convertToExcalidrawElements, getCommonBounds, ROUNDNESS } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { Edit, Item } from "../server/mcp.ts";
import { findFrame } from "../server/short.ts";
import { connect, GAP, type Point } from "./arrow.ts";

// Un élément en cours de construction : les types d'Excalidraw sont en lecture seule et différents pour chaque forme.
type Draft = Record<string, any> & { id: string; type: string };
export type Size = { width: number; height: number };

const SHAPES = ["rectangle", "ellipse", "diamond"];
const RESIZABLE = [...SHAPES, "frame", "image", "embeddable", "iframe"];
const NEW_FRAME = { width: 640, height: 360 };
const FRAME_SPACING = 120;
const NEW_MEDIA = { width: 480, height: 270 };

const convert = (skeletons: object[]) =>
  convertToExcalidrawElements(skeletons as Parameters<typeof convertToExcalidrawElements>[0], { regenerateIds: false }) as unknown as Draft[];

/** `sizes` : la taille de chaque fichier cité dans la modification. */
export function applyEdit(scene: readonly ExcalidrawElement[], { set, remove }: Edit, sizes: ReadonlyMap<string, Size>): ExcalidrawElement[] {
  const before = new Map(scene.map((element) => [element.id, element as Draft]));
  const now = new Map([...before].filter(([, element]) => !element.isDeleted));
  const put = (element: Draft) => void now.set(element.id, element);
  const get = (id: string) => {
    const element = now.get(id);
    if (!element) throw new Error(`No element "${id}" in this scene. Use read_scene to see the ids.`);
    return element;
  };
  const labelOf = (id: string) => [...now.values()].find((element) => element.type === "text" && element.containerId === id);
  const typeOf = (item: Item) => now.get(item.id)?.type ?? item.type;

  function setFrame({ id, name, x, y, width, height }: Item) {
    const old = now.get(id);
    const last = [...now.values()].findLast((element) => element.type === "frame");
    const free = now.size ? getCommonBounds([...now.values()] as unknown as ExcalidrawElement[])[2] + FRAME_SPACING : 0;
    const model = old ?? { ...convert([{ type: "rectangle", id, x: free, y: last?.y ?? 0, ...NEW_FRAME, ...(last && { width: last.width, height: last.height }) }])[0], name: null };
    const frame = { ...model, type: "frame", name: name ?? model.name, x: x ?? model.x, y: y ?? model.y, width: width ?? model.width, height: height ?? model.height };
    put(frame);
    for (const child of now.values()) if (child.frameId === id) put({ ...child, x: child.x + frame.x - model.x, y: child.y + frame.y - model.y });
  }

  function setElement({ id, type: _type, frame, name: _name, key, step, until, effect, text, x, y, width, height, from, to, fontSize, file, ...style }: Item, type: string) {
    const old = now.get(id);
    const label = labelOf(id);
    const frameId: string | null = frame === undefined ? (old?.frameId ?? null) : findFrame([...now.values()], frame).id;
    const origin = now.get(frameId ?? "") ?? { x: 0, y: 0 };
    const oldOrigin = now.get(old?.frameId) ?? { x: 0, y: 0 };
    const linked = type === "arrow" && from !== undefined && to !== undefined;
    if (!old && !linked && (x === undefined || y === undefined)) throw new Error(`"${id}" is new: give its x and y${type === "arrow" ? ", width and height, or from and to" : ""}.`);
    if (!old && type === "image" && !file) throw new Error(`"${id}" is new: give its file, a name returned by upload_url.`);
    if (!old && type === "embeddable" && !style.link) throw new Error(`"${id}" is new: give its link.`);
    const tags = { ...(key !== undefined && { key: key || undefined }), ...(step && { step }), ...(until !== undefined && { until: until || undefined }), ...(effect && { effect }) };
    const base: Draft = {
      ...old, ...style, id, type, frameId,
      ...(file && { fileId: file, status: "saved" }),
      ...(RESIZABLE.includes(type) && { width: width ?? old?.width, height: height ?? old?.height }),
      x: origin.x + (x ?? (old ? old.x - oldOrigin.x : 0)),
      y: origin.y + (y ?? (old ? old.y - oldOrigin.y : 0)),
      customData: Object.keys(tags).length ? { ...old?.customData, ...tags } : old?.customData,
    };
    const words = text ?? (type === "text" ? old?.originalText : label?.originalText) ?? "";
    // Le même texte repasse par Excalidraw après chaque changement : il reste centré et revient à la ligne au bon endroit.
    const withLabel = {
      boundElements: old?.boundElements?.filter((bound: Draft) => bound.type !== "text"),
      label: words && {
        ...label, frameId, text: words, originalText: words,
        fontSize: fontSize ?? label?.fontSize,
        strokeColor: style.strokeColor ?? label?.strokeColor ?? base.strokeColor,
        opacity: style.opacity ?? label?.opacity,
      },
    };
    if (label && !words) now.delete(label.id);

    if (type === "text") {
      if (!words.trim()) throw new Error(`"${id}" is a text: it cannot be empty. Use remove to delete it.`);
      const unchanged = old && text === undefined && fontSize === undefined;
      // Excalidraw décale un texte centré ou aligné à droite : la position demandée est remise après.
      put(unchanged ? base : { ...convert([{ ...base, text: words, originalText: words, fontSize: fontSize ?? old?.fontSize, autoResize: true }])[0], x: base.x, y: base.y });
    } else if (SHAPES.includes(type)) {
      convert([{ ...(!old && type === "rectangle" && { roundness: { type: ROUNDNESS.ADAPTIVE_RADIUS } }), ...base, ...withLabel }]).forEach(put);
    } else if (type === "arrow") {
      const redrawn = [from, to, width, height].some((value) => value !== undefined);
      const start = from ?? old?.startBinding?.elementId, end = to ?? old?.endBinding?.elementId;
      const path: Point[] = old && !redrawn ? old.points : [[0, 0], [width ?? old?.points.at(-1)[0] ?? 0, height ?? old?.points.at(-1)[1] ?? 0]];
      const absolute = path.map(([px, py]): Point => [base.x + px, base.y + py]);
      // shortcut: une flèche coudée garde son tracé quand son élément bouge, à corriger si Claude doit déplacer des éléments reliés ainsi.
      const points = old?.elbowed && !redrawn ? absolute : connect(absolute, start && get(start), end && get(end));
      const [ax, ay] = points[0];
      const relative = points.map(([px, py]): Point => [px - ax, py - ay]);
      const binding = (side: "startBinding" | "endBinding", elementId?: string) =>
        !elementId ? null : old?.elbowed && !redrawn ? old[side] : { elementId, focus: 0, gap: GAP };
      const [arrow, ...rest] = convert([{ ...base, ...withLabel, elbowed: Boolean(old?.elbowed) && !redrawn, x: ax, y: ay, points: relative }]);
      [{ ...arrow, points: relative, startBinding: binding("startBinding", start), endBinding: binding("endBinding", end) }, ...rest].forEach(put);
    } else if (old) put(base);
    else {
      const full = sizes.get(file!) ?? NEW_MEDIA;
      base.width = width ?? (height ? (height * full.width) / full.height : Math.min(full.width, NEW_MEDIA.width));
      base.height = height ?? (base.width * full.height) / full.width;
      // Excalidraw ne complète pas un embeddable : il part d'un rectangle sans trait, comme ceux de l'éditeur.
      put(type === "image" ? convert([base])[0] : { ...convert([{ strokeColor: "transparent", ...base, type: "rectangle" }])[0], type });
    }
  }

  remove.forEach(get);
  for (const id of remove) for (const element of now.values()) if ([element.id, element.frameId, element.containerId].includes(id)) now.delete(element.id);

  // Les frames d'abord et les flèches à la fin : chacune peut citer un élément ajouté dans la même demande.
  const rank = (item: Item) => ["frame", undefined, "arrow"].indexOf(typeOf(item) === "frame" || typeOf(item) === "arrow" ? typeOf(item) : undefined);
  for (const item of set.toSorted((a, b) => rank(a) - rank(b))) {
    const type = typeOf(item);
    if (!type) throw new Error(`"${item.id}" is not in this scene. To add it, give its type.`);
    if (item.type && item.type !== type) throw new Error(`"${item.id}" is already a ${type}. Remove it and add a ${item.type} with another id.`);
    if (type === "frame") setFrame(item);
    else setElement(item, type);
  }

  // Une flèche déjà là suit les éléments qui ont bougé.
  const moved = (id?: string) => id !== undefined && now.has(id) && now.get(id) !== before.get(id);
  for (const arrow of now.values()) {
    if (arrow.type !== "arrow" || set.some((item) => item.id === arrow.id)) continue;
    const links = { startBinding: now.has(arrow.startBinding?.elementId) ? arrow.startBinding : null, endBinding: now.has(arrow.endBinding?.elementId) ? arrow.endBinding : null };
    if (links.startBinding !== arrow.startBinding || links.endBinding !== arrow.endBinding) put({ ...arrow, ...links });
    if (moved(links.startBinding?.elementId) || moved(links.endBinding?.elementId)) setElement({ id: arrow.id }, "arrow");
  }

  // Chaque élément cite les flèches qui le touchent et son texte, ni plus ni moins.
  const arrows = [...now.values()].filter((element) => element.type === "arrow");
  for (const element of now.values()) {
    const touching = arrows.filter((arrow) => [arrow.startBinding?.elementId, arrow.endBinding?.elementId].includes(element.id)).map((arrow) => arrow.id);
    const bound: Draft[] = element.boundElements ?? [];
    const kept = bound.filter(({ id, type }) => now.has(id) && (type !== "arrow" || touching.includes(id)));
    const added = touching.filter((id) => !kept.some((other) => other.id === id)).map((id) => ({ id, type: "arrow" }));
    if (added.length || kept.length !== bound.length) put({ ...element, boundElements: [...kept, ...added] });
  }

  // Un élément nouveau se place juste avant sa frame, ou au-dessus de tout. Excalidraw calcule l'index entre ses voisins.
  const order = [...before.values()];
  for (const element of now.values()) {
    if (before.has(element.id)) continue;
    const at = order.findIndex((other) => other.id === element.frameId);
    order.splice(at < 0 ? order.length : at, 0, element);
  }
  const placed = convert(order.map(({ id, index }) => ({ type: "rectangle", id, x: 0, y: 0, index: before.has(id) ? index : undefined })));
  const indices = new Map(placed.map((element) => [element.id, element.index]));

  const removed = [...before.values()].filter((element) => !element.isDeleted && !now.has(element.id)).map((element) => ({ ...element, isDeleted: true }));
  return [...[...now.values()].filter((element) => element !== before.get(element.id)), ...removed].map((element) => ({
    ...element,
    index: before.get(element.id)?.index ?? indices.get(element.id),
    version: (before.get(element.id)?.version ?? 0) + 1,
    versionNonce: Math.floor(Math.random() * 2 ** 31),
    updated: Date.now(),
  })) as unknown as ExcalidrawElement[];
}
