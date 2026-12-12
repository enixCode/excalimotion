// Le format court que Claude lit : un élément par objet, texte inclus, position relative à sa frame. Utilisé par le serveur et par la page.
type Loose = Record<string, any>;

const round = (value: number) => Math.round(value * 10) / 10;
const unless = <T>(value: T, usual: T) => (value === usual ? undefined : value);

/** L'ordre de lecture des frames : 2 avant 10. */
const byName = (a: Loose, b: Loose) => (a.name ?? "").localeCompare(b.name ?? "", "fr", { numeric: true });

/** Une frame, par son identifiant ou par son nom. */
export function findFrame<T extends Loose>(elements: readonly T[], ref: string): T {
  const frames = elements.filter((element) => element.type === "frame").sort(byName);
  const frame = frames.find((f) => f.id === ref) ?? frames.find((f) => f.name === ref);
  if (!frame) throw new Error(`No frame "${ref}". Frames of this scene: ${frames.map((f) => `"${f.name ?? f.id}"`).join(", ") || "none"}.`);
  return frame;
}

export function shorten(element: Loose, scene: ReadonlyMap<string, Loose>): Loose {
  const frame = scene.get(element.frameId) ?? { x: 0, y: 0 };
  const label = element.type === "text" ? element : [...scene.values()].find((e) => e.type === "text" && e.containerId === element.id);
  const end = element.type === "arrow" ? element.points.at(-1) : [element.width, element.height];
  return {
    id: element.id,
    type: element.type,
    name: element.name ?? undefined,
    key: element.customData?.key,
    text: label?.originalText ?? label?.text,
    x: round(element.x - frame.x),
    y: round(element.y - frame.y),
    width: round(end[0]),
    height: round(end[1]),
    from: element.startBinding?.elementId,
    to: element.endBinding?.elementId,
    fontSize: label?.fontSize,
    strokeColor: unless(element.strokeColor, "#1e1e1e"),
    backgroundColor: unless(element.backgroundColor, "transparent"),
    strokeStyle: unless(element.strokeStyle, "solid"),
    opacity: unless(element.opacity, 100),
  };
}

/** Les frames dans l'ordre de lecture, avec leurs éléments, puis ce qui est hors des frames. */
export function shortScene(elements: readonly Loose[], ref?: string) {
  const scene = new Map(elements.map((element) => [element.id as string, element]));
  const inside = (frameId?: string) =>
    elements
      .filter((e) => e.type !== "frame" && !e.containerId && (frameId ? e.frameId === frameId : !scene.has(e.frameId)))
      .map((e) => shorten(e, scene));
  const frames = ref === undefined ? elements.filter((e) => e.type === "frame").sort(byName) : [findFrame(elements, ref)];
  return {
    frames: frames.map((f) => ({ id: f.id, name: f.name, x: round(f.x), y: round(f.y), width: round(f.width), height: round(f.height), elements: inside(f.id) })),
    outsideFrames: ref === undefined ? inside() : undefined,
  };
}
