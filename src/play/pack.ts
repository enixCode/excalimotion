// Makes one HTML file that plays a scene alone: without the server, without Excalidraw, with nothing to load.
import { exportToSvg } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import { isFilm } from "../../server/names.ts";
import { insideFrames, piecesOf, viewsOf } from "./frames.ts";
import offline from "./offline.tsx?worker&url"; // not a worker: it is how Vite puts a script and all it imports in one file
import { fileMark, type Packed, pageHtml } from "./page.ts";
import { openPencil } from "./pencil.ts";

const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

type Source = Pick<Packed, "name" | "background" | "dark"> & { scene: readonly ExcalidrawElement[]; files: BinaryFiles; mediaUrl: string };

export async function pack({ scene, files, mediaUrl, ...look }: Source) {
  const draw = openPencil(files, mediaUrl, look.dark);
  const packed: Packed = { ...look, scene: insideFrames(scene), sketches: {}, images: {}, films: {} };
  const { sketches, images, films } = packed;
  const texts = new Set<ExcalidrawElement>();
  for (const piece of viewsOf(scene).flatMap((view) => piecesOf(scene, view))) {
    const { object, elements } = piece;
    if (sketches[elements[0].id]) continue; // it stays for several steps
    for (const element of elements) if (element.type === "text") texts.add(element);
    const sketch = await draw(piece);
    const { bounds, film } = sketch;
    const id = object.type === "image" && object.fileId;
    const image = id && files[id]?.dataURL;
    if (image) images[id] = image;
    if (film) sketches[elements[0].id] = { bounds, film: film.kind === "youtube" ? film : { ...film, src: "", poster: "" } };
    else sketches[elements[0].id] = { bounds, svg: image ? sketch.svg.outerHTML.replaceAll(image, fileMark(id)) : sketch.svg.outerHTML };
    if (!isFilm(id || "") || films[id as string]) continue;
    const response = await fetch(`${mediaUrl}/${id}`);
    if (response.ok) films[id as string] = await dataUrl(await response.blob()); // file missing: the first frame stays
  }
  // Excalidraw keeps only the letters used in these texts.
  const lettering = await exportToSvg({ elements: [...texts] as Parameters<typeof exportToSvg>[0]["elements"], files: null });
  const script = await (await fetch(offline)).text();
  return new File([pageHtml(packed, lettering.querySelector("style")?.textContent ?? "", script)], `${look.name}.html`, { type: "text/html" });
}
