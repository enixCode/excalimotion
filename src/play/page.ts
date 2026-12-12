// The page that plays a scene alone. Its data is in it, as JSON.
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { FilmSource } from "./pencil.ts";

/** A sketch by element id. In an SVG, an image is only `fileMark(id)`: the same image in ten frames is in the page once. */
export type Packed = {
  name: string;
  background: string;
  dark: boolean;
  scene: ExcalidrawElement[];
  sketches: Record<string, { bounds: readonly number[]; svg?: string; film?: FilmSource }>;
  images: Record<string, string>;
  films: Record<string, string>;
};
export const fileMark = (id: string) => `file:${id}`;

/** A text of the drawing must not be able to close the script that contains it. A scene name contains nothing to escape (names.ts). */
export const pageHtml = (packed: Packed, fonts: string, script: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${packed.name}</title>
<style>${fonts}</style>
</head>
<body>
<script id="scene" type="application/json">${JSON.stringify(packed).replaceAll("<", "\\u003c")}</script>
<script>${script.replaceAll("</script", "<\\/script")}</script>
</body>
</html>
`;
