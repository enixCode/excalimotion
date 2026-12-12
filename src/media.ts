// Vidéos et GIF. Dans le dessin, c'est une image ordinaire d'Excalidraw : la première image du film. À la lecture, le vrai fichier prend sa place.
// Ce qui les relie est l'identifiant de cette image : le nom du fichier sur le serveur.
import type { DataURL } from "@excalidraw/excalidraw/types";
import { isFilm } from "../server/names.ts";

const MAX_MB = 500; // la limite de nginx.conf
const MAX_SIZE = 1440; // celle qu'Excalidraw applique aux images déposées

async function upload(file: File, url: string) {
  if (file.size > MAX_MB * 2 ** 20) throw new Error(`« ${file.name} » est trop gros : ${MAX_MB} Mo au plus.`);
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

/** La première image d'un fichier, et la taille de ce fichier. */
export async function firstImage(src: string, isVideo: boolean) {
  const { source, width, height } = await load(src, isVideo);
  const ratio = Math.min(1, MAX_SIZE / Math.max(width, height));
  const canvas = Object.assign(document.createElement("canvas"), { width: width * ratio, height: height * ratio });
  canvas.getContext("2d")!.drawImage(source, 0, 0, canvas.width, canvas.height);
  return { dataURL: canvas.toDataURL("image/webp", 0.9) as DataURL, width, height };
}

/** L'identifiant qu'Excalidraw donne au fichier d'une image. Vide : Excalidraw calcule le sien. */
export const imageId = (file: File, url: string) => (isFilm(file.name) ? file.name : file.type === "image/gif" ? upload(file, url) : "");

/** Excalidraw refuse une vidéo. À sa place, il reçoit la première image, sous le nom du fichier envoyé au serveur. */
export async function dropVideo({ target, clientX, clientY }: DragEvent, video: File, url: string) {
  const local = URL.createObjectURL(video);
  const { dataURL } = await firstImage(local, true)
    .catch(() => { throw new Error("Ce navigateur ne sait pas lire cette vidéo. Convertis-la en MP4 (H.264)."); })
    .finally(() => URL.revokeObjectURL(local));
  const image = await (await fetch(dataURL)).blob();
  const dataTransfer = new DataTransfer();
  dataTransfer.items.add(new File([image], await upload(video, url), { type: image.type }));
  target!.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, clientX, clientY, dataTransfer }));
}
