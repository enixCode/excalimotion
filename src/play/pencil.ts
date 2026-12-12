// Draws the pieces with Excalidraw. A page downloaded for a website has no Excalidraw: these sketches are made in advance for it (pack.ts).
import { exportToSvg, getCommonBounds } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import { isFilm } from "../../server/names.ts";
import { effectOf } from "../links.ts";
import type { Piece } from "./frames.ts";

type Elements = Parameters<typeof exportToSvg>[0]["elements"];
/** `poster`: the first frame. */
export type FilmSource = { kind: "video" | "gif" | "youtube"; src: string; poster: string };
/** A drawing or a film, and its place in the scene: left, top, right, bottom. */
export type Sketch = { bounds: readonly number[]; svg: SVGSVGElement; film?: undefined } | { bounds: readonly number[]; film: FilmSource };
export type Pencil = (piece: Piece) => Promise<Sketch>;

async function filmIn(object: ExcalidrawElement, files: BinaryFiles, mediaUrl: string): Promise<FilmSource | undefined> {
  if (object.type === "embeddable") {
    const svg = await exportToSvg({ elements: [object] as Elements, files: null, renderEmbeddables: true, skipInliningFonts: true });
    const src = svg.querySelector("iframe")?.src;
    // Another site is never opened: it stays a link.
    return src?.startsWith("https://www.youtube.com/embed/") ? { kind: "youtube", src: `${src}&autoplay=1`, poster: "" } : undefined;
  }
  if (object.type !== "image" || !isFilm(object.fileId)) return;
  return { kind: object.fileId.endsWith(".gif") ? "gif" : "video", src: `${mediaUrl}/${object.fileId}`, poster: files[object.fileId]?.dataURL ?? "" };
}

export function openPencil(files: BinaryFiles, mediaUrl: string, dark: boolean): Pencil {
  const seeds = new Map<string, number>();
  return async ({ key, object, elements }) => {
    const bounds = getCommonBounds(elements);
    const film = await filmIn(object, files, mediaUrl);
    if (film) return { bounds, film };
    // A copy does not have the same wobble as its original. Here it keeps it: only what really changes moves.
    const seed = seeds.get(key) ?? object.seed;
    seeds.set(key, seed);
    const strokeStyle = effectOf(object) === "flow" && object.strokeStyle === "solid" ? { strokeStyle: "dashed" } : {};
    const svg = await exportToSvg({
      elements: elements.map((element) => ({ ...element, ...strokeStyle, seed })) as Elements,
      files,
      exportPadding: 0,
      skipInliningFonts: true, // the page already has the fonts
      appState: { exportBackground: false, exportWithDarkMode: dark },
    });
    svg.removeAttribute("filter"); // the dark theme is applied only once, to the whole page (see .player.dark)
    return { bounds, svg };
  };
}
