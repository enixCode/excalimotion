// Ce que le serveur demande à cet onglet pour Claude (voir server/jobs.ts). Rien n'est changé ici : la modification revient par le serveur, comme pour tout autre outil.
import { exportToCanvas } from "@excalidraw/excalidraw";
import type { ExcalidrawFrameElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { gridImage } from "../server/grid.ts";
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
  const { viewBackgroundColor, gridModeEnabled } = api.getAppState();
  const exportingFrame = job.frame === undefined ? null : (findFrame(elements, job.frame) as ExcalidrawFrameElement);
  const canvas = await exportToCanvas({
    elements,
    files: api.getFiles(),
    exportingFrame,
    exportPadding: 0,
    maxWidthOrHeight: 1600,
    appState: { exportBackground: true, exportScale: 2, viewBackgroundColor },
  });
  // Claude voit la même grille que l'utilisateur. Sur la scène entière, elle serait trop petite pour être lue.
  if (gridModeEnabled && exportingFrame) {
    const grid = new Image();
    grid.src = gridImage(exportingFrame.width, exportingFrame.height);
    await grid.decode();
    canvas.getContext("2d")!.setTransform(1, 0, 0, 1, 0, 0);
    canvas.getContext("2d")!.drawImage(grid, 0, 0, canvas.width, canvas.height);
  }
  return canvas.toDataURL("image/png").split(",")[1];
}
