// Numérote les cases de chaque frame quand la grille d'Excalidraw est active.
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useState } from "react";
import { gridImage } from "../server/grid.ts";

const read = (api: ExcalidrawImperativeAPI) => {
  const { gridModeEnabled, scrollX, scrollY, zoom } = api.getAppState();
  const frames = gridModeEnabled ? api.getSceneElements().filter((element) => element.type === "frame") : [];
  return frames.map(({ id, x, y, width, height }) => ({ id, x: (x + scrollX) * zoom.value, y: (y + scrollY) * zoom.value, width, height, zoom: zoom.value }));
};

/** Les lettres gardent la même taille à l'écran quand on dézoome, dans la limite d'une case. */
export function Grid({ api }: { api: ExcalidrawImperativeAPI }) {
  const [frames, setFrames] = useState(() => read(api));
  // Excalidraw appelle onChange à chaque rendu : la grille suit le zoom et le défilement.
  useEffect(() => api.onChange(() => setFrames((old) => (old.length || api.getAppState().gridModeEnabled ? read(api) : old))), [api]);
  return frames.map(({ id, x, y, width, height, zoom }) => (
    <img key={id} alt="" className="grid" src={gridImage(width, height, Math.min(22, Math.round(11 / zoom)))} style={{ width, height, transform: `translate(${x}px, ${y}px) scale(${zoom})` }} />
  ));
}
