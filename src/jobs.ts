// Ce que le serveur demande à cet onglet pour Claude (voir server/jobs.ts). Rien n'est changé ici : la modification revient par le serveur, comme pour tout autre outil.
import { exportToCanvas } from "@excalidraw/excalidraw";
import type { ExcalidrawFrameElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { Job } from "../server/jobs.ts";
import { findFrame } from "../server/short.ts";
import { applyEdit } from "./edit.ts";

export async function run(api: ExcalidrawImperativeAPI, job: Job): Promise<unknown> {
  if (job.type === "edit") {
    // Sans la police, les textes sont mesurés trop larges ou trop étroits.
    await document.fonts.load("20px Excalifont", job.edit.set.map((item) => item.text ?? "").join("") || "a");
    return applyEdit(api.getSceneElementsIncludingDeleted(), job.edit);
  }
  const elements = api.getSceneElements();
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
