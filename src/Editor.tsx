import { Button, Excalidraw, getCommonBounds, MainMenu, mutateElement, serializeAsJSON } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { NAME_RULE, validName } from "../server/names.ts";
import { CURVES, type Effect, EFFECTS, framesOf, type Timing } from "../server/short.ts";
import { Connect } from "./Connect.tsx";
import type { Doc } from "./doc.ts";
import { FORMATS, formatOf, sizeIn } from "./formats.ts";
import { canLink, effectOf, isObject, stepOf, twinsOf, versionsOf } from "./links.ts";
import { dropVideo, imageId } from "./media.ts";
import { pack } from "./play/pack.ts";
import { openPencil } from "./play/pencil.ts";
import { download, Player, type Playing } from "./play/Player.tsx";
import { accessLink, embedCode, readingLink, type Space } from "./space.ts";
import { arriveAt, canRevert, link, resize, revert, setEffect, setTiming, timingIn, unlink } from "./steps.ts";
import { openScene } from "./sync.ts";
import { useTheme } from "./theme.ts";
import { Timeline } from "./Timeline.tsx";
import { Traces } from "./Traces.tsx";

const goTo = (scene: string) => location.assign(`/edit/${encodeURIComponent(scene)}`);

function newScene() {
  const name = prompt("Name of the new scene")?.trim();
  if (!name) return;
  if (validName(name)) goTo(name);
  else alert(NAME_RULE);
}

const DURATIONS = [300, 500, 700, 1000, 1500, 2000, 3000];
const CURVE_NAMES: Record<(typeof CURVES)[number], string> = { linear: "Constant speed", easeIn: "Slow start", easeOut: "Slow end", easeInOut: "Slow start and end" };
const EFFECT_NAMES: Record<Effect, string> = { draw: "Draw", fade: "Fade", flow: "Moving dashes", dot: "Moving dot" };

type Selection = Pick<AppState, "selectedElementIds" | "stats">;

function duplicated(doc: Doc, next: readonly ExcalidrawElement[], before: readonly ExcalidrawElement[]) {
  const changes = doc.duplicated(next, before);
  // Changed in place: after this call, Excalidraw keeps working on these same objects.
  for (const element of next) if (changes.has(element.id)) mutateElement(element, { customData: { ...element.customData, ...changes.get(element.id) } }, false);
}

const shared = <T,>(values: T[]) => (new Set(values).size === 1 ? values[0] : "");
const sizeText = ({ width, height }: ExcalidrawElement) => `${Math.round(width)} × ${Math.round(height)}`;

const CLOSED = "excali-motion.timeline-closed";
const NO_FRAME = { message: "Nothing to play: draw a frame first (key F). The animation shows the frames one after the other.", closable: true };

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
  const [connecting, setConnecting] = useState(false);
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
      api.setToast({ message: `Adding "${video.name}"…`, duration: Infinity });
      try {
        await dropVideo(event, video, mediaUrl);
        api.setToast(null);
      } catch (error) {
        api.setToast({ message: (error as Error).message, closable: true, duration: 8000 });
      }
    };
    document.addEventListener("drop", onDrop, true); // before Excalidraw, which refuses videos
    return () => document.removeEventListener("drop", onDrop, true);
  }, [api]);

  // Undo is the one of doc.ts: the one of Excalidraw does not know the hidden steps. Its buttons and its shortcuts stay.
  useEffect(() => {
    if (!api || playing || connecting) return;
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
  }, [api, playing, connecting]);

  // Excalidraw hides what goes out of a frame. After a format change, an object can be entirely outside: it then stays visible, so you can put it back.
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

  /** Excalidraw would save only the shown step. */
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

  /** undefined: the request failed, and the screen says so. */
  async function ask(method: "POST" | "DELETE", url: string) {
    const response = await fetch(url, { method, headers: { "content-type": "application/json" } }).catch(() => undefined);
    if (response?.ok) return response;
    api?.setToast({ message: "The server does not respond. Try again in a moment.", closable: true });
  }

  /** The tabs open on the scene leave it, this one included (sync.ts). */
  async function remove(name: string) {
    if (!confirm(`Delete the scene "${name}"? Its drawing, its videos and its read-only link are erased for good.`)) return;
    if (await ask("DELETE", urlOf(name))) setScenes((scenes) => scenes.filter((other) => other !== name));
  }

  async function share() {
    const response = await ask("POST", `${urlOf(scene)}/share`);
    if (!response) return;
    setIsShared(true);
    return ((await response.json()) as { token: string }).token;
  }
  async function copyLink() {
    const token = await share();
    if (token) await copy(readingLink(token), "Read-only link copied. It opens this scene without a password: you can play it and see the drawing, not change it.");
  }
  async function copyEmbed() {
    const token = await share();
    if (token) await copy(embedCode(readingLink(token), scene, frames[0]), "Code copied. Paste it in the HTML of your page: the animation plays there, without a password.");
  }
  async function stopSharing() {
    if (!(await ask("DELETE", `${urlOf(scene)}/share`))) return;
    setIsShared(false);
    api?.setToast({ message: "Sharing stopped: the read-only link and the embedded pages no longer work.", closable: true });
  }

  const frames = framesOf(doc.elements);
  const active = frames.find(({ id }) => id === activeId) ?? frames[0];

  function play(api: ExcalidrawImperativeAPI) {
    doc.flush();
    if (!active) return api.setToast(NO_FRAME);
    setPlaying({ name: scene, scene: doc.elements, pencil: openPencil(api.getFiles(), mediaUrl, theme === "dark"), background: api.getAppState().viewBackgroundColor, start: { frame: active, step: doc.stepOfFrame(active) } });
  }

  async function downloadPage() {
    if (!api) return;
    doc.flush();
    if (!active) return api.setToast(NO_FRAME);
    api.setToast({ message: "Making the page…", duration: Infinity });
    try {
      const file = await pack({ name: scene, scene: doc.elements, files: api.getFiles(), mediaUrl, background: api.getAppState().viewBackgroundColor, dark: theme === "dark" });
      download(file);
      await copy(embedCode(encodeURIComponent(file.name), scene, frames[0]), `"${file.name}" downloaded, and its code copied. Put the file next to your page, then paste the code in the HTML of your page.`);
    } catch (error) {
      api.setToast({ message: (error as Error).message, closable: true });
    }
  }

  function show(api: ExcalidrawImperativeAPI, frame: ExcalidrawElement, step: number) {
    doc.show(frame, step);
    if (frame.id === active?.id) return;
    api.updateScene({ appState: { selectedElementIds: {} } });
    api.scrollToContent(frame, { fitToViewport: true, viewportZoomFactor: 0.8, animate: !matchMedia("(prefers-reduced-motion: reduce)").matches });
    setActiveId(frame.id);
  }

  /** The frame you work in is the one of the last chosen object. */
  function followSelection(appState: AppState) {
    const ids = Object.keys(appState.selectedElementIds).join();
    if (ids === selection.current) return;
    selection.current = ids;
    const frameId = doc.chosen(appState.selectedElementIds).map((element) => (element.type === "frame" ? element.id : element.frameId)).find(Boolean);
    if (frameId) setActiveId(frameId);
  }

  /** Outlines the objects linked to the selection. Excalidraw clears this setting at each click and also uses it for its frames. */
  function outlineTwins(api: ExcalidrawImperativeAPI, appState: AppState) {
    const ids = new Set(twinsOf(doc.chosen(appState.selectedElementIds).filter(isObject), doc.elements).map(({ id }) => id));
    const twins = api.getSceneElements().filter(({ id }) => ids.has(id));
    const shown = appState.elementsToHighlight ?? [];
    if (twins.length ? twins.length === shown.length && twins.every((twin, i) => twin === shown[i]) : !outlined.current) return;
    outlined.current = twins.length > 0;
    api.updateScene({ appState: { elementsToHighlight: twins.length ? twins : null } as AppState });
  }

  /** Changes the arrival step, and shows this step if the object is not there yet. */
  function arrive(objects: ExcalidrawElement[], step: number) {
    doc.change(() => arriveAt(doc.scene, objects, step));
    for (const frame of frames) if (doc.stepOfFrame(frame) < step && objects.some(({ frameId }) => frameId === frame.id)) doc.show(doc.scene.get(frame.id)!, step);
  }

  /** The format of the chosen frames or the size of another frame, then how playback arrives at them. */
  function frameSettings(chosen: ExcalidrawElement[]) {
    const others = frames.filter((frame) => !chosen.includes(frame));
    const timings = chosen.map(timingIn);
    const duration = shared(timings.map((timing) => timing.duration));
    const time = (to: readonly ExcalidrawElement[], timing: Partial<Timing>) => doc.change(() => setTiming(doc.scene, to, timing));
    const isSame = (frame: ExcalidrawElement) => JSON.stringify(timingIn(frame)) === JSON.stringify(timings[0]);
    return (
      <div className="settings">
        <div className="size">Size <output>{shared(chosen.map(sizeText)) || "…"}</output></div>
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
            <option value="free" hidden>Custom</option>
            {FORMATS.map(({ name, use }) => <option key={name} value={name}>{name} {use}</option>)}
          </select>
        </label>
        {others.length > 0 && (
          <label>
            Same size as
            <select value="" onChange={({ target }) => doc.change(() => resize(doc.scene, chosen, doc.scene.get(target.value)!))}>
              <option value="" hidden>Choose…</option>
              {others.map((frame) => <option key={frame.id} value={frame.id}>{(frame.type === "frame" && frame.name) || "Frame"}, {sizeText(frame)}</option>)}
            </select>
          </label>
        )}
        <label>
          Animation
          <select value={duration} onChange={({ target }) => time(chosen, { duration: Number(target.value) })}>
            <option value="" hidden>…</option>
            {[...new Set([...DURATIONS, ...timings.map((timing) => timing.duration)])].sort((a, b) => a - b).map((ms) => <option key={ms} value={ms}>{ms / 1000} s</option>)}
          </select>
        </label>
        <label>
          Curve
          <select value={shared(timings.map(({ curve = "usual" }) => curve))} onChange={({ target }) => time(chosen, { curve: CURVES.find((curve) => curve === target.value) })}>
            <option value="" hidden>…</option>
            <option value="usual">Usual</option>
            {CURVES.map((curve) => <option key={curve} value={curve}>{CURVE_NAMES[curve]}</option>)}
          </select>
        </label>
        {chosen.every(isSame) && !others.every(isSame) && <button type="button" onClick={() => time(frames, { curve: undefined, ...timings[0] })}>Same animation for all frames</button>}
      </div>
    );
  }

  /** "Play", next to "Library" and with its style. Below it, the settings of the objects chosen in a frame, or of the chosen frames. */
  function actions(api: ExcalidrawImperativeAPI, appState: Selection, isMobile: boolean) {
    const { scene, elements } = doc;
    const chosen = doc.chosen(appState.selectedElementIds);
    const objects = chosen.filter((element) => isObject(element) && frames.some(({ id }) => id === element.frameId));
    const changed = objects.filter((object) => canRevert(elements, object) && stepOf(object) === doc.stepOfFrame(scene.get(object.frameId!)!));
    const arrows = objects.filter(({ type }) => type === "arrow");
    const linked = objects.filter((object) => twinsOf([object], elements).length);
    return (
      <div className={isMobile ? "actions mobile" : appState.stats.open ? "actions beside" : "actions"}>
        <Button className="sidebar-trigger" onSelect={() => play(api)}>Play</Button>
        {chosen.length > 0 && chosen.every(({ type }) => type === "frame") && frameSettings(chosen)}
        {objects.length > 0 && (
          <div className="settings">
            <label>
              Arrives at step
              <input
                type="number" min={1} max={99} placeholder="…"
                aria-label="Step where the object arrives"
                value={shared(objects.map((object) => stepOf(versionsOf(elements, object)[0])))}
                onFocus={(event) => event.target.select()}
                onChange={({ target }) => target.valueAsNumber >= 1 && arrive(objects, Math.min(Math.trunc(target.valueAsNumber), 99))}
              />
            </label>
            {arrows.length > 0 && (
              <label>
                Effect
                <select value={shared(arrows.map(effectOf))} onChange={({ target }) => doc.change(() => setEffect(scene, arrows, target.value as Effect))}>
                  <option value="" hidden>…</option>
                  {EFFECTS.map((effect) => <option key={effect} value={effect}>{EFFECT_NAMES[effect]}</option>)}
                </select>
              </label>
            )}
            {changed.length > 0 && <button type="button" onClick={() => doc.change(() => changed.forEach((object) => revert(scene, object)))}>Undo the change</button>}
            {canLink(objects, elements) && <button type="button" onClick={() => doc.change(() => link(scene, objects))}>Link</button>}
            {linked.length > 0 && <button type="button" onClick={() => doc.change(() => unlink(scene, linked))}>Unlink</button>}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="app">
      <div className="editor">
      <Excalidraw
        langCode="en"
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
          <MainMenu.Group title="My scenes">
            {scenes.map((name) => (
              <div key={name} className="scene">
                <MainMenu.Item selected={name === scene} onSelect={() => goTo(name)}>
                  {name}
                </MainMenu.Item>
                <button type="button" aria-label={`Delete the scene "${name}"`} title="Delete" onClick={() => remove(name)}>
                  <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
                </button>
              </div>
            ))}
            <MainMenu.Item onSelect={newScene}>New scene…</MainMenu.Item>
          </MainMenu.Group>
          <MainMenu.Separator />
          <MainMenu.Item onSelect={copyLink}>Copy the read-only link</MainMenu.Item>
          <MainMenu.Item onSelect={copyEmbed}>Copy the embed code</MainMenu.Item>
          <MainMenu.Item onSelect={downloadPage}>Download for a website</MainMenu.Item>
          {isShared && <MainMenu.Item onSelect={stopSharing}>Stop sharing</MainMenu.Item>}
          <MainMenu.Separator />
          <MainMenu.Item
            onSelect={() =>
              copy(accessLink(space.key), "Access link copied. Keep it: it opens all your scenes, and only it lets you find them again in another browser.")
            }
          >
            Copy my access link
          </MainMenu.Item>
          <MainMenu.Item onSelect={() => setConnecting(true)}>Connect an AI…</MainMenu.Item>
          <MainMenu.Separator />
          <MainMenu.DefaultItems.LoadScene />
          <MainMenu.Item onSelect={save} shortcut="Ctrl+S">Save to a file</MainMenu.Item>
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
      {connecting && <Connect token={space.key} dark={theme === "dark"} onClose={() => setConnecting(false)} />}
      {problem && (
        <p role="alert" className="notice floating">
          {problem}
        </p>
      )}
    </div>
  );
}
