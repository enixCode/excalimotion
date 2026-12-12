import { Excalidraw, MainMenu } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";
import { useState } from "react";
import { framesOf } from "../server/short.ts";
import { openDoc } from "./doc.ts";
import { Player } from "./play/Player.tsx";
import { useTheme } from "./theme.ts";

export type Shared = { name: string; elements: ExcalidrawElement[]; appState: Partial<AppState>; files: BinaryFiles; mediaUrl: string };

/** Une scène partagée : la présentation d'abord, puis le dessin, sans pouvoir rien y changer. */
export function View({ name, elements, appState, files, mediaUrl }: Shared) {
  const theme = useTheme();
  const [{ scene, drawing }] = useState(() => {
    const doc = openDoc();
    const drawing = doc.load(elements);
    return { scene: doc.elements, drawing };
  });
  const first = framesOf(scene)[0];
  const [playing, setPlaying] = useState(Boolean(first));
  const background = appState.viewBackgroundColor ?? "#ffffff";
  return (
    <div className="app">
      <div className="editor">
        <Excalidraw
          langCode="fr-FR"
          theme={theme}
          name={name}
          viewModeEnabled
          initialData={{ elements: drawing, files, appState: { viewBackgroundColor: background } }}
          excalidrawAPI={(api) => {
            const stop = api.onChange(() => {
              stop(); // le premier appel : le dessin est chargé
              api.scrollToContent(undefined, { fitToContent: true });
            });
          }}
        >
          <MainMenu>
            <MainMenu.DefaultItems.SaveAsImage />
            <MainMenu.DefaultItems.Help />
          </MainMenu>
        </Excalidraw>
        {/* Sur mobile, Excalidraw n'affiche pas renderTopRightUI en lecture seule. */}
        {first && <button type="button" className={theme === "dark" ? "read dark" : "read"} onClick={() => setPlaying(true)}>Lire</button>}
      </div>
      {playing && <Player {...{ scene, files, mediaUrl, background }} start={{ frame: first, step: 1 }} dark={theme === "dark"} onClose={() => setPlaying(false)} />}
    </div>
  );
}
