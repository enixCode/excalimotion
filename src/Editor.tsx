import { Excalidraw, MainMenu } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useState, useSyncExternalStore } from "react";
import { NAME_RULE, validName } from "../server/names.ts";
import { Grid } from "./Grid.tsx";
import { accessLink, claudeCommand, type Space } from "./space.ts";
import { openScene } from "./sync.ts";

const dark = matchMedia("(prefers-color-scheme: dark)");
const onThemeChange = (notify: () => void) => {
  dark.addEventListener("change", notify);
  return () => dark.removeEventListener("change", notify);
};

const goTo = (scene: string) => location.assign(`/edit/${encodeURIComponent(scene)}`);

function newScene() {
  const name = prompt("Nom de la nouvelle scène")?.trim();
  if (!name) return;
  if (validName(name)) goTo(name);
  else alert(NAME_RULE);
}

export function Editor({ space, scene }: { space: Space; scene: string }) {
  const [problem, setProblem] = useState("");
  const [sync] = useState(() => openScene(`/api/spaces/${space.key}/${encodeURIComponent(scene)}`, setProblem));
  const [api, setApi] = useState<ExcalidrawImperativeAPI>();
  const theme = useSyncExternalStore(onThemeChange, () => (dark.matches ? "dark" : "light"));

  async function copy(text: string, message: string) {
    await navigator.clipboard.writeText(text);
    api?.setToast({ message, closable: true, duration: 8000 });
  }
  const toggleGrid = () => api?.updateScene({ appState: { gridModeEnabled: !api.getAppState().gridModeEnabled } });

  return (
    <>
      <Excalidraw
        langCode="fr-FR"
        theme={theme}
        name={scene}
        aiEnabled={false}
        handleKeyboardGlobally
        initialData={sync.initial}
        excalidrawAPI={(excalidraw) => {
          sync.attach(excalidraw);
          setApi(excalidraw);
        }}
        onChange={sync.changed}
      >
        <MainMenu>
          <MainMenu.Group title="Mes scènes">
            {[...new Set([...space.scenes, scene])].map((name) => (
              <MainMenu.Item key={name} selected={name === scene} onSelect={() => goTo(name)}>
                {name}
              </MainMenu.Item>
            ))}
            <MainMenu.Item onSelect={newScene}>Nouvelle scène…</MainMenu.Item>
          </MainMenu.Group>
          <MainMenu.Separator />
          <MainMenu.Item
            onSelect={() =>
              copy(accessLink(space.key), "Lien d'accès copié. Garde-le : il ouvre toutes tes scènes, et lui seul permet de les retrouver dans un autre navigateur.")
            }
          >
            Copier mon lien d'accès
          </MainMenu.Item>
          <MainMenu.Item
            onSelect={() =>
              copy(claudeCommand(space.key), "Commande copiée. Colle-la dans un terminal, puis relance Claude Code. Elle contient ta clé : ne la partage pas.")
            }
          >
            Connecter Claude Code
          </MainMenu.Item>
          <MainMenu.Separator />
          <MainMenu.Item onSelect={toggleGrid} shortcut="Ctrl+'">
            Grille numérotée
          </MainMenu.Item>
          <MainMenu.Separator />
          <MainMenu.DefaultItems.LoadScene />
          <MainMenu.DefaultItems.Export />
          <MainMenu.DefaultItems.SaveAsImage />
          <MainMenu.DefaultItems.SearchMenu />
          <MainMenu.DefaultItems.Help />
          <MainMenu.DefaultItems.ClearCanvas />
          <MainMenu.Separator />
          <MainMenu.DefaultItems.ChangeCanvasBackground />
        </MainMenu>
      </Excalidraw>
      {api && <Grid api={api} />}
      {problem && (
        <p role="alert" className="notice floating">
          {problem}
        </p>
      )}
    </>
  );
}
