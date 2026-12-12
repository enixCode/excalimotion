// The short format that Claude reads: one element per line, text included, position relative to its frame. Used by the server and by the page.
import { isFile } from "./names.ts";

export type Loose = Record<string, any>;

/** How an arrow shows itself. "draw" is the normal effect. */
export const EFFECTS = ["draw", "fade", "flow", "dot"] as const;
export type Effect = (typeof EFFECTS)[number];

const round = (value: number) => Math.round(value * 10) / 10;
const unless = <T>(value: T, usual: T) => (value === usual ? undefined : value);

export const CURVES = ["linear", "easeIn", "easeOut", "easeInOut"] as const;
/** How playback arrives at a frame, and at its steps. Without a curve, what moves and what appears each keep their own. */
export type Timing = { duration: number; curve?: (typeof CURVES)[number] };
const USUAL = 700, LONGEST = 10_000; // ms
/** The timing is written at the end of the name of the frame: "03 Role [1200ms easeOut]". */
const TAG = /\s*\[(?=[^\]\s])(?:(\d+) ?ms)? ?(linear|easeInOut|easeIn|easeOut)?\]\s*$/i;

export const titleOf = (name?: string | null) => (name ?? "").replace(TAG, "");
export function timingOf(name?: string | null): Timing {
  const [, duration = USUAL, curve] = name?.match(TAG) ?? [];
  return { duration: Math.min(Number(duration), LONGEST), curve: CURVES.find((known) => known.toLowerCase() === curve?.toLowerCase()) };
}
export function withTiming(name: string | null | undefined, { duration, curve }: Timing) {
  const tag = [duration === USUAL ? "" : `${duration}ms`, curve].filter(Boolean).join(" ");
  return [titleOf(name), tag && `[${tag}]`].filter(Boolean).join(" ") || null;
}

/** The frames in playback order: 2 before 10. */
export const framesOf = <T extends Loose>(elements: readonly T[]) =>
  elements.filter((element) => element.type === "frame").sort((a, b) => titleOf(a.name).localeCompare(titleOf(b.name), "en", { numeric: true }));

/** A frame, by its id or by its name. */
export function findFrame<T extends Loose>(elements: readonly T[], ref: string): T {
  const frames = framesOf(elements);
  const frame = frames.find((f) => f.id === ref) ?? frames.find((f) => f.name === ref) ?? frames.find((f) => titleOf(f.name) === ref);
  if (!frame) throw new Error(`No frame "${ref}". Frames of this scene: ${frames.map((f) => `"${f.name ?? f.id}"`).join(", ") || "none"}.`);
  return frame;
}

function shorten(element: Loose, scene: ReadonlyMap<string, Loose>): Loose {
  const frame = scene.get(element.frameId) ?? { x: 0, y: 0 };
  const label = element.type === "text" ? element : [...scene.values()].find((e) => e.type === "text" && e.containerId === element.id);
  const end = element.type === "arrow" ? element.points.at(-1) : [element.width, element.height];
  return {
    id: element.id,
    type: element.type,
    name: element.name ?? undefined,
    key: element.customData?.key,
    step: unless(element.customData?.step, 1),
    until: element.customData?.until,
    effect: unless(element.customData?.effect, "draw"),
    file: isFile(element.fileId) ? element.fileId : undefined,
    link: element.type === "embeddable" ? element.link : undefined,
    text: label?.originalText ?? label?.text,
    x: round(element.x - frame.x),
    y: round(element.y - frame.y),
    width: round(end[0]),
    height: round(end[1]),
    from: element.startBinding?.elementId,
    to: element.endBinding?.elementId,
    fontSize: label?.fontSize,
    strokeColor: unless(element.strokeColor, ["image", "embeddable"].includes(element.type) ? "transparent" : "#1e1e1e"),
    backgroundColor: unless(element.backgroundColor, "transparent"),
    strokeStyle: unless(element.strokeStyle, "solid"),
    opacity: unless(element.opacity, 100),
  };
}

// A word with a space or an equals sign would stay ambiguous without quotes.
const word = (value: unknown) => (/^[^\s"=]+$/.test(String(value)) ? value : JSON.stringify(value));

/** The fields have the same names as in edit_scene: Claude can copy them. */
function line(element: Loose, scene: ReadonlyMap<string, Loose>) {
  const { id, type, name, text = name, x, y, width, height, ...rest } = shorten(element, scene);
  const others = Object.entries(rest).flatMap(([field, value]) => (value === undefined ? [] : `${field}=${word(value)}`));
  return [word(id), type, ...(text ? [JSON.stringify(text)] : []), `${x},${y}`, `${width}x${height}`, ...others].join(" ");
}

/** A frame with its elements. With no frame requested: the texts of each frame, then what is outside the frames. */
export function describeScene(elements: readonly Loose[], ref?: string) {
  const scene = new Map(elements.map((element) => [element.id as string, element]));
  const inside = (frameId?: string) =>
    elements.filter((e) => e.type !== "frame" && !e.containerId && (frameId ? e.frameId === frameId : !scene.has(e.frameId)));
  if (ref !== undefined) {
    const frame = findFrame(elements, ref);
    return [frame, ...inside(frame.id)].map((element) => line(element, scene)).join("\n");
  }
  const texts = (frame: Loose) => inside(frame.id).flatMap((element) => shorten(element, scene).text ?? []).map((text) => JSON.stringify(text));
  const outside = inside().map((element) => line(element, scene));
  return [
    ...framesOf(elements).map((frame) => `${word(frame.id)} frame ${JSON.stringify(frame.name ?? "")}: ${texts(frame).join(", ") || "no text"}`),
    ...(outside.length ? ["Outside frames:", ...outside] : []),
  ].join("\n") || "Empty scene.";
}

/** What the editor computed and Claude does not know: a size fitted to the text, the place of a new frame. */
export function computed(sent: Loose, before: ReadonlyMap<string, Loose>, now: ReadonlyMap<string, Loose>): string[] {
  const element = now.get(sent.id), old = before.get(sent.id);
  if (!element || element.type === "arrow") return [];
  const after = shorten(element, now), previous = old && shorten(old, before);
  const fields = ["x", "y", "width", "height"].filter((field) => after[field] !== sent[field] && after[field] !== previous?.[field]);
  return fields.length ? [`${word(sent.id)} got ${fields.map((field) => `${field}=${after[field]}`).join(" ")}`] : [];
}
