// Videos and GIFs. In the drawing, it is an ordinary Excalidraw image: the first frame of the film. When it plays, the real file takes its place.
// What links them is the id of this image: the name of the file on the server.
import type { DataURL } from "@excalidraw/excalidraw/types";
import { isFilm } from "../server/names.ts";

const MAX_MB = 500; // the limit of nginx.conf
const MAX_SIZE = 1440; // the one Excalidraw applies to dropped images

async function upload(file: File, url: string) {
  if (file.size > MAX_MB * 2 ** 20) throw new Error(`"${file.name}" is too big: ${MAX_MB} MB at most.`);
  const response = await fetch(url, { method: "POST", headers: { "content-type": file.type }, body: file });
  if (!response.ok) throw new Error(await response.text());
  return response.text();
}

async function load(src: string, isVideo: boolean) {
  if (isVideo) {
    const video = Object.assign(document.createElement("video"), { muted: true, preload: "auto" });
    await new Promise((resolve, reject) => Object.assign(video, { onloadeddata: resolve, onerror: reject, src }));
    return { source: video, width: video.videoWidth, height: video.videoHeight };
  }
  const image = Object.assign(new Image(), { src });
  await image.decode();
  return { source: image, width: image.naturalWidth, height: image.naturalHeight };
}

/** The first frame of a file, and the size of that file. */
export async function firstImage(src: string, isVideo: boolean) {
  const { source, width, height } = await load(src, isVideo);
  const ratio = Math.min(1, MAX_SIZE / Math.max(width, height));
  const canvas = Object.assign(document.createElement("canvas"), { width: width * ratio, height: height * ratio });
  canvas.getContext("2d")!.drawImage(source, 0, 0, canvas.width, canvas.height);
  return { dataURL: canvas.toDataURL("image/webp", 0.9) as DataURL, width, height };
}

/** The id that Excalidraw gives to the file of an image. Empty: Excalidraw computes its own. */
export const imageId = (file: File, url: string) => (isFilm(file.name) ? file.name : file.type === "image/gif" ? upload(file, url) : "");

/** Excalidraw refuses a video. In its place, it receives the first frame, under the name of the file sent to the server. */
export async function dropVideo({ target, clientX, clientY }: DragEvent, video: File, url: string) {
  const local = URL.createObjectURL(video);
  const { dataURL } = await firstImage(local, true)
    .catch(() => { throw new Error("This browser cannot read this video. Convert it to MP4 (H.264)."); })
    .finally(() => URL.revokeObjectURL(local));
  const image = await (await fetch(dataURL)).blob();
  const dataTransfer = new DataTransfer();
  dataTransfer.items.add(new File([image], await upload(video, url), { type: image.type }));
  target!.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, clientX, clientY, dataTransfer }));
}
