// The script of a page downloaded for a website: the player of the app, with sketches made in advance.
import { createRoot } from "react-dom/client";
import { viewsOf } from "./frames.ts";
import { fileMark, type Packed } from "./page.ts";
import type { Pencil } from "./pencil.ts";
import { Player } from "./Player.tsx";
import css from "./player.css?inline";

const { sketches, images, films, ...look } = JSON.parse(document.getElementById("scene")!.textContent!) as Packed;

async function start() {
  await Promise.all([...document.fonts].map((font) => font.load()));
  // Safari does not play a video written in the page, but it plays a blob.
  const urls = new Map(await Promise.all(Object.entries(films).map(async ([id, film]) => [id, URL.createObjectURL(await (await fetch(film)).blob())] as const)));
  const pencil: Pencil = async ({ object, elements }) => {
    const { bounds, svg = "", film } = sketches[elements[0].id];
    const id = (object.type === "image" && object.fileId) || "";
    const image = images[id] ?? "";
    if (film) return { bounds, film: film.kind === "youtube" ? film : { kind: film.kind, src: urls.get(id) ?? image, poster: image } };
    const holder = document.createElement("div");
    holder.innerHTML = id ? svg.replaceAll(fileMark(id), () => image) : svg;
    return { bounds, svg: holder.firstElementChild as SVGSVGElement };
  };
  createRoot(document.body.appendChild(document.createElement("div"))).render(
    <>
      <style>{css}</style>
      <Player {...look} pencil={pencil} start={viewsOf(look.scene)[0]} />
    </>,
  );
}
void start();
