// Ce que le serveur demande à cet onglet pour Claude (voir server/jobs.ts). Rien n'est changé ici : la modification revient par le serveur, comme pour tout autre outil.
import { exportToCanvas } from "@excalidraw/excalidraw";
import type { ExcalidrawFrameElement } from "@excalidraw/excalidraw/element/types";
import type { BinaryFileData, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { Job } from "../server/jobs.ts";
import { findFrame } from "../server/short.ts";
import type { Doc } from "./doc.ts";
import { applyEdit, type Size } from "./edit.ts";
import { firstImage } from "./media.ts";
import { byIndex, visibleIn } from "./steps.ts";

export async function run(api: ExcalidrawImperativeAPI, doc: Doc, job: Job, mediaUrl: string): Promise<unknown> {
  doc.flush();
  if (job.type === "edit") {
    // Sans la police, les textes sont mesurés trop larges ou trop étroits.
    await document.fonts.load("20px Excalifont", job.edit.set.map((item) => item.text ?? "").join("") || "a");
    const sizes = new Map<string, Size>();
    const files: Record<string, Omit<BinaryFileData, "id">> = {};
    for (const name of new Set(job.edit.set.flatMap((item) => item.file ?? []))) {
      const image = await firstImage(`${mediaUrl}/${name}`, /(mp4|webm)$/.test(name)).catch(() => {
        throw new Error(`The browser cannot read "${name}". Send the file again with upload_url. A video must be MP4 (H.264) or WebM.`);
      });
      sizes.set(name, image);
      files[name] = Object.assign({ id: name }, { dataURL: image.dataURL, mimeType: image.dataURL.slice(5, image.dataURL.indexOf(";")) as BinaryFileData["mimeType"], created: Date.now() });
    }
    return { elements: applyEdit([...doc.scene.values()].sort(byIndex), job.edit, sizes), files };
  }
  const elements = visibleIn(doc.scene, () => job.step ?? Infinity);
  if (!elements.length) throw new Error("The scene is empty.");
  const canvas = await exportToCanvas({
    elements,
    files: api.getFiles(),
    exportingFrame: job.frame === undefined ? null : (findFrame(elements, job.frame) as ExcalidrawFrameElement),
    exportPadding: 0,
    maxWidthOrHeight: 1600,
    appState: { exportBackground: true, exportScale: 2, viewBackgroundColor: api.getAppState().viewBackgroundColor },
  });
  return canvas.toDataURL("image/png").split(",")[1];
}
