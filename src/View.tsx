import { Excalidraw, MainMenu } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";
import { useState } from "react";
import { framesOf } from "../server/short.ts";
import { openDoc } from "./doc.ts";
import { openPencil } from "./play/pencil.ts";
import { Player } from "./play/Player.tsx";
import { useTheme } from "./theme.ts";

export type Shared = { name: string; elements: ExcalidrawElement[]; appState: Partial<AppState>; files: BinaryFiles; mediaUrl: string };

/** A shared scene: the presentation first, then the drawing, without being able to change anything in it. In the page of another site, only the presentation. */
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
  const embedded = Boolean(first) && window.parent !== window;
  return (
    <div className="app">
      {/* Even hidden, Excalidraw loads the fonts of the drawing. */}
      <div className="editor" style={embedded ? { visibility: "hidden" } : undefined}>
        <Excalidraw
          langCode="en"
          theme={theme}
          name={name}
          viewModeEnabled
          initialData={{ elements: drawing, files, appState: { viewBackgroundColor: background } }}
          excalidrawAPI={(api) => {
            const stop = api.onChange(() => {
              stop(); // the first call: the drawing is loaded
              api.scrollToContent(undefined, { fitToContent: true });
            });
          }}
        >
          <MainMenu>
            <MainMenu.DefaultItems.SaveAsImage />
            <MainMenu.DefaultItems.Help />
          </MainMenu>
        </Excalidraw>
        {/* On mobile, Excalidraw does not show renderTopRightUI in read-only mode. */}
        {first && <button type="button" className={theme === "dark" ? "read dark" : "read"} onClick={() => setPlaying(true)}>Play</button>}
      </div>
      {playing && <Player {...{ name, scene, background }} pencil={openPencil(files, mediaUrl, theme === "dark")} start={{ frame: first, step: 1 }} dark={theme === "dark"} onClose={embedded ? undefined : () => setPlaying(false)} />}
    </div>
  );
}
