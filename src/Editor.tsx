import { Button, Excalidraw, getCommonBounds, MainMenu, mutateElement, serializeAsJSON } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { NAME_RULE, validName } from "../server/names.ts";
import { type Effect, EFFECTS, framesOf } from "../server/short.ts";
import type { Doc } from "./doc.ts";
import { FORMATS, formatOf, sizeIn } from "./formats.ts";
import { canLink, effectOf, isObject, stepOf, twinsOf, versionsOf } from "./links.ts";
import { dropVideo, imageId } from "./media.ts";
import { Player, type Playing } from "./play/Player.tsx";
import { accessLink, claudeCommand, readingLink, type Space } from "./space.ts";
import { arriveAt, canRevert, link, resize, revert, setEffect, unlink } from "./steps.ts";
import { openScene } from "./sync.ts";
import { useTheme } from "./theme.ts";
import { Timeline } from "./Timeline.tsx";
import { Traces } from "./Traces.tsx";

const goTo = (scene: string) => location.assign(`/edit/${encodeURIComponent(scene)}`);

function newScene() {
  const name = prompt("Nom de la nouvelle scène")?.trim();
  if (!name) return;
  if (validName(name)) goTo(name);
  else alert(NAME_RULE);
}

const EFFECT_NAMES: Record<Effect, string> = { draw: "Se dessine", fade: "Fondu", flow: "Pointillés qui défilent", dot: "Point qui parcourt" };

type Selection = Pick<AppState, "selectedElementIds" | "stats">;

function duplicated(doc: Doc, next: readonly ExcalidrawElement[], before: readonly ExcalidrawElement[]) {
  const changes = doc.duplicated(next, before);
  // Modifiés sur place : après cet appel, Excalidraw continue de travailler sur ces mêmes objets.
  for (const element of next) if (changes.has(element.id)) mutateElement(element, { customData: { ...element.customData, ...changes.get(element.id) } }, false);
}

const shared = <T,>(values: T[]) => (new Set(values).size === 1 ? values[0] : "");
const sizeText = ({ width, height }: ExcalidrawElement) => `${Math.round(width)} × ${Math.round(height)}`;

const CLOSED = "excali-motion.timeline-closed";

export function Editor({ space, scene }: { space: Space; scene: string }) {
  const [problem, setProblem] = useState("");
  const mediaUrl = `/api/spaces/${space.key}/media`;
  const urlOf = (name: string) => `/api/spaces/${space.key}/${encodeURIComponent(name)}`;
  const [sync] = useState(() => openScene(urlOf(scene), mediaUrl, setProblem));
  const [scenes, setScenes] = useState(() => [...new Set([...space.scenes, scene])]);
  const [api, setApi] = useState<ExcalidrawImperativeAPI>();
  const { doc } = sync;
  const revision = useSyncExternalStore(doc.subscribe, doc.revision);
  const [playing, setPlaying] = useState<Playing>();
  const [activeId, setActiveId] = useState("");
  const [open, setOpen] = useState(() => !localStorage.getItem(CLOSED));
  const selection = useRef("");
  const outlined = useRef(false);
  const theme = useTheme();
  const [isShared, setIsShared] = useState(space.shared.includes(scene));

  useEffect(() => {
    const onDrop = async (event: DragEvent) => {
      const video = [...(event.dataTransfer?.files ?? [])].find((file) => file.type.startsWith("video/"));
      if (!api || !video) return;
      event.preventDefault();
      event.stopPropagation();
      api.setToast({ message: `Ajout de « ${video.name} »…`, duration: Infinity });
      try {
        await dropVideo(event, video, mediaUrl);
        api.setToast(null);
      } catch (error) {
        api.setToast({ message: (error as Error).message, closable: true, duration: 8000 });
      }
    };
    document.addEventListener("drop", onDrop, true); // avant Excalidraw, qui refuse les vidéos
    return () => document.removeEventListener("drop", onDrop, true);
  }, [api]);

  // L'annulation est celle de doc.ts : celle d'Excalidraw ne connaît pas les étapes cachées. Ses boutons et ses raccourcis restent.
  useEffect(() => {
    if (!api || playing) return;
    const onKey = (event: KeyboardEvent) => {
      const key = (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase();
      const action = { z: event.shiftKey ? doc.redo : doc.undo, y: doc.redo, s: save }[key || ""];
      if (!action || (key !== "s" && event.target instanceof Element && event.target.matches("input, textarea, [contenteditable]"))) return;
      event.preventDefault();
      event.stopPropagation();
      action();
    };
    const button = (name: string) => document.querySelector<HTMLButtonElement>(`[data-testid="button-${name}"]`);
    const onClick = (event: MouseEvent) => {
      const action = [["undo", doc.undo], ["redo", doc.redo]].find(([name]) => button(name as string)?.contains(event.target as Node))?.[1] as (() => void) | undefined;
      if (!action) return;
      event.stopPropagation();
      action();
    };
    const refresh = () => {
      const [undo, redo] = [button("undo"), button("redo")];
      if (undo) undo.disabled = !doc.canUndo;
      if (redo) redo.disabled = !doc.canRedo;
    };
    refresh();
    addEventListener("keydown", onKey, true);
    addEventListener("click", onClick, true);
    const leave = [doc.subscribe(refresh), api.onChange(refresh)];
    return () => {
      removeEventListener("keydown", onKey, true);
      removeEventListener("click", onClick, true);
      for (const stop of leave) stop();
    };
  }, [api, playing]);

  // Excalidraw cache ce qui sort d'une frame. Après un changement de format, un objet peut être entièrement dehors : il reste alors visible, pour le replacer.
  useEffect(() => {
    if (!api) return;
    const { frameRendering } = api.getAppState();
    const clip = !api.getSceneElements().some((element) => {
      const frame = doc.scene.get(element.frameId ?? "");
      if (!frame) return false;
      const [left, top, right, bottom] = getCommonBounds([element]);
      return right <= frame.x || bottom <= frame.y || left >= frame.x + frame.width || top >= frame.y + frame.height;
    });
    if (clip !== frameRendering.clip) api.updateScene({ appState: { frameRendering: { ...frameRendering, clip } } as AppState });
  }, [api, revision]);

  /** Excalidraw n'enregistrerait que l'étape affichée. */
  function save() {
    doc.flush();
    const text = serializeAsJSON(doc.elements, api!.getAppState(), api!.getFiles(), "local");
    const file = document.createElement("a");
    file.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    file.download = `${scene}.excalidraw`;
    file.click();
    URL.revokeObjectURL(file.href);
  }

  async function copy(text: string, message: string) {
    await navigator.clipboard.writeText(text);
    api?.setToast({ message, closable: true, duration: 8000 });
  }

  /** undefined : la demande a échoué, et c'est dit à l'écran. */
  async function ask(method: "POST" | "DELETE", url: string) {
    const response = await fetch(url, { method, headers: { "content-type": "application/json" } }).catch(() => undefined);
    if (response?.ok) return response;
    api?.setToast({ message: "Le serveur ne répond pas. Recommence dans un instant.", closable: true });
  }

  /** Les onglets ouverts sur la scène la quittent, celui-ci compris (sync.ts). */
  async function remove(name: string) {
    if (!confirm(`Supprimer la scène « ${name} » ? Son dessin, ses vidéos et son lien de lecture sont effacés pour toujours.`)) return;
    if (await ask("DELETE", urlOf(name))) setScenes((scenes) => scenes.filter((other) => other !== name));
  }

  async function share(method: "POST" | "DELETE") {
    const response = await ask(method, `${urlOf(scene)}/share`);
    if (!response) return;
    setIsShared(method === "POST");
    if (method === "DELETE") return api?.setToast({ message: "Partage arrêté : le lien de lecture ne marche plus.", closable: true });
    const { token } = (await response.json()) as { token: string };
    await copy(readingLink(token), "Lien de lecture copié. Il ouvre cette scène sans mot de passe : on peut la lire et voir le dessin, pas le modifier.");
  }

  const frames = framesOf(doc.elements);
  const active = frames.find(({ id }) => id === activeId) ?? frames[0];

  function play(api: ExcalidrawImperativeAPI) {
    doc.flush();
    if (!active) return api.setToast({ message: "Rien à lire : dessine d'abord une frame (touche F). L'animation montre les frames l'une après l'autre.", closable: true });
    setPlaying({ scene: doc.elements, files: api.getFiles(), mediaUrl, background: api.getAppState().viewBackgroundColor, start: { frame: active, step: doc.stepOfFrame(active) } });
  }

  function show(api: ExcalidrawImperativeAPI, frame: ExcalidrawElement, step: number) {
    doc.show(frame, step);
    if (frame.id === active?.id) return;
    api.updateScene({ appState: { selectedElementIds: {} } });
    api.scrollToContent(frame, { fitToViewport: true, viewportZoomFactor: 0.8, animate: !matchMedia("(prefers-reduced-motion: reduce)").matches });
    setActiveId(frame.id);
  }

  /** La frame où l'on travaille est celle du dernier objet choisi. */
  function followSelection(appState: AppState) {
    const ids = Object.keys(appState.selectedElementIds).join();
    if (ids === selection.current) return;
    selection.current = ids;
    const frameId = doc.chosen(appState.selectedElementIds).map((element) => (element.type === "frame" ? element.id : element.frameId)).find(Boolean);
    if (frameId) setActiveId(frameId);
  }

  /** Entoure les objets liés à la sélection. Excalidraw efface ce réglage à chaque clic et s'en sert aussi pour ses frames. */
  function outlineTwins(api: ExcalidrawImperativeAPI, appState: AppState) {
    const ids = new Set(twinsOf(doc.chosen(appState.selectedElementIds).filter(isObject), doc.elements).map(({ id }) => id));
    const twins = api.getSceneElements().filter(({ id }) => ids.has(id));
    const shown = appState.elementsToHighlight ?? [];
    if (twins.length ? twins.length === shown.length && twins.every((twin, i) => twin === shown[i]) : !outlined.current) return;
    outlined.current = twins.length > 0;
    api.updateScene({ appState: { elementsToHighlight: twins.length ? twins : null } as AppState });
  }

  /** Change l'étape d'arrivée, et montre cette étape si l'objet n'est pas encore là. */
  function arrive(objects: ExcalidrawElement[], step: number) {
    doc.change(() => arriveAt(doc.scene, objects, step));
    for (const frame of frames) if (doc.stepOfFrame(frame) < step && objects.some(({ frameId }) => frameId === frame.id)) doc.show(doc.scene.get(frame.id)!, step);
  }

  /** Le format des frames choisies, ou la taille d'une autre frame. */
  function frameSettings(chosen: ExcalidrawElement[]) {
    const others = frames.filter((frame) => !chosen.includes(frame));
    return (
      <div className="settings">
        <div className="size">Taille <output>{shared(chosen.map(sizeText)) || "…"}</output></div>
        <label>
          Format
          <select
            value={shared(chosen.map((frame) => formatOf(frame)?.name ?? "free"))}
            onChange={({ target }) => {
              const format = FORMATS.find(({ name }) => name === target.value)!;
              doc.change(() => chosen.forEach((frame) => resize(doc.scene, [frame], sizeIn(format, frame))));
            }}
          >
            <option value="" hidden>…</option>
            <option value="free" hidden>Libre</option>
            {FORMATS.map(({ name, use }) => <option key={name} value={name}>{name} {use}</option>)}
          </select>
        </label>
        {others.length > 0 && (
          <label>
            Même taille que
            <select value="" onChange={({ target }) => doc.change(() => resize(doc.scene, chosen, doc.scene.get(target.value)!))}>
              <option value="" hidden>Choisir…</option>
              {others.map((frame) => <option key={frame.id} value={frame.id}>{(frame.type === "frame" && frame.name) || "Frame"}, {sizeText(frame)}</option>)}
            </select>
          </label>
        )}
      </div>
    );
  }

  /** « Lire », à côté de « Bibliothèque » et avec son style. Dessous, les réglages des objets choisis dans une frame, ou des frames choisies. */
  function actions(api: ExcalidrawImperativeAPI, appState: Selection, isMobile: boolean) {
    const { scene, elements } = doc;
    const chosen = doc.chosen(appState.selectedElementIds);
    const objects = chosen.filter((element) => isObject(element) && frames.some(({ id }) => id === element.frameId));
    const changed = objects.filter((object) => canRevert(elements, object) && stepOf(object) === doc.stepOfFrame(scene.get(object.frameId!)!));
    const arrows = objects.filter(({ type }) => type === "arrow");
    const linked = objects.filter((object) => twinsOf([object], elements).length);
    return (
      <div className={isMobile ? "actions mobile" : appState.stats.open ? "actions beside" : "actions"}>
        <Button className="sidebar-trigger" onSelect={() => play(api)}>Lire</Button>
        {chosen.length > 0 && chosen.every(({ type }) => type === "frame") && frameSettings(chosen)}
        {objects.length > 0 && (
          <div className="settings">
            <label>
              Arrive à l'étape
              <input
                type="number" min={1} max={99} placeholder="…"
                aria-label="Étape où l'objet arrive"
                value={shared(objects.map((object) => stepOf(versionsOf(elements, object)[0])))}
                onFocus={(event) => event.target.select()}
                onChange={({ target }) => target.valueAsNumber >= 1 && arrive(objects, Math.min(Math.trunc(target.valueAsNumber), 99))}
              />
            </label>
            {arrows.length > 0 && (
              <label>
                Effet
                <select value={shared(arrows.map(effectOf))} onChange={({ target }) => doc.change(() => setEffect(scene, arrows, target.value as Effect))}>
                  <option value="" hidden>…</option>
                  {EFFECTS.map((effect) => <option key={effect} value={effect}>{EFFECT_NAMES[effect]}</option>)}
                </select>
              </label>
            )}
            {changed.length > 0 && <button type="button" onClick={() => doc.change(() => changed.forEach((object) => revert(scene, object)))}>Annuler le changement</button>}
            {canLink(objects, elements) && <button type="button" onClick={() => doc.change(() => link(scene, objects))}>Lier</button>}
            {linked.length > 0 && <button type="button" onClick={() => doc.change(() => unlink(scene, linked))}>Délier</button>}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="app">
      <div className="editor">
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
        onChange={(_elements, appState) => {
          sync.changed();
          if (!api) return;
          followSelection(appState);
          outlineTwins(api, appState);
        }}
        generateIdForFile={(file) => imageId(file, mediaUrl)}
        onDuplicate={(next, before) => duplicated(doc, next, before)}
        renderTopRightUI={(isMobile, appState) => (api ? actions(api, appState, isMobile) : null)}
      >
        <MainMenu>
          <MainMenu.Group title="Mes scènes">
            {scenes.map((name) => (
              <div key={name} className="scene">
                <MainMenu.Item selected={name === scene} onSelect={() => goTo(name)}>
                  {name}
                </MainMenu.Item>
                <button type="button" aria-label={`Supprimer la scène « ${name} »`} title="Supprimer" onClick={() => remove(name)}>
                  <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
                </button>
              </div>
            ))}
            <MainMenu.Item onSelect={newScene}>Nouvelle scène…</MainMenu.Item>
          </MainMenu.Group>
          <MainMenu.Separator />
          <MainMenu.Item onSelect={() => share("POST")}>Copier le lien de lecture</MainMenu.Item>
          {isShared && <MainMenu.Item onSelect={() => share("DELETE")}>Arrêter le partage</MainMenu.Item>}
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
          <MainMenu.DefaultItems.LoadScene />
          <MainMenu.Item onSelect={save} shortcut="Ctrl+S">Enregistrer dans un fichier</MainMenu.Item>
          <MainMenu.DefaultItems.SaveAsImage />
          <MainMenu.DefaultItems.SearchMenu />
          <MainMenu.DefaultItems.Help />
          <MainMenu.DefaultItems.ClearCanvas />
          <MainMenu.Separator />
          <MainMenu.DefaultItems.ChangeCanvasBackground />
        </MainMenu>
      </Excalidraw>
      {api && open && active && !playing && <Traces api={api} doc={doc} frame={active} dark={theme === "dark"} />}
      </div>
      <Timeline
        {...{ api, doc, active, open }}
        dark={theme === "dark"}
        onToggle={() => {
          if (open) localStorage.setItem(CLOSED, "1");
          else localStorage.removeItem(CLOSED);
          setOpen(!open);
        }}
        onShow={(frame, step) => api && show(api, frame, step)}
      />
      {playing && <Player {...playing} dark={theme === "dark"} onClose={() => setPlaying(undefined)} />}
      {problem && (
        <p role="alert" className="notice floating">
          {problem}
        </p>
      )}
    </div>
  );
}
