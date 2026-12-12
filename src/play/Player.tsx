import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { useEffect, useRef, useState } from "react";
import { type View, viewsOf } from "./frames.ts";
import type { Pencil } from "./pencil.ts";
import { canRecord, record } from "./record.ts";
import { openStage } from "./stage.ts";

export type Playing = { name: string; scene: readonly ExcalidrawElement[]; pencil: Pencil; background: string; start: View };

export function download(file: File) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

const READING = 2000; // between the end of a step and the next one, when it plays alone

/** The playback, over the editor, from `start`. It receives a snapshot of the scene and cannot write anything in it. Without `onClose`, it is in a web page: it plays alone, in a loop, until the visitor takes over. */
export function Player({ name, scene, pencil, background, start, dark, onClose }: Playing & { dark: boolean; onClose?: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [views] = useState(() => viewsOf(scene));
  const [index, setIndex] = useState(() => views.findLastIndex(({ frame, step }) => frame.id === start.frame.id && step <= start.step));
  const opened = useRef<ReturnType<typeof openStage>>(null);
  const [stopFilm, setStopFilm] = useState<() => void>();
  const [isFilming, setIsFilming] = useState(false);
  const filming = useRef(stopFilm);
  filming.current = stopFilm;
  const canLoop = !onClose && views.length > 1;
  const [looping, setLooping] = useState(() => canLoop && !matchMedia("(prefers-reduced-motion: reduce)").matches);
  const shown = useRef<Promise<unknown>>(null);
  const isOver = useRef(false); // the video has made a whole turn
  const go = (step: number) => {
    setLooping(false);
    setIndex((now) => Math.min(Math.max(now + step, 0), views.length - 1));
  };
  const turn = () => setIndex((now) => (now + 1) % views.length);

  useEffect(() => {
    if (onClose) dialog.current!.showModal();
    else dialog.current!.open = true; // in the page of another site: it must not take the keyboard
    const { fit } = (opened.current = openStage(stage.current!, scene, views, pencil));
    // The editor listens to the whole keyboard: without this filter, an arrow key would move the selected object and Delete would erase it.
    const onKey = (event: KeyboardEvent) => {
      event.stopPropagation();
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (event.type === "keydown" && step) go(step);
    };
    // A click in a YouTube video gives it the keyboard: the arrow keys would no longer change the step.
    const onBlur = () => setTimeout(() => document.activeElement instanceof HTMLIFrameElement && document.activeElement.blur());
    addEventListener("blur", onBlur);
    addEventListener("keydown", onKey, true);
    addEventListener("keyup", onKey, true);
    addEventListener("resize", fit);
    return () => {
      filming.current?.();
      removeEventListener("blur", onBlur);
      removeEventListener("keydown", onKey, true);
      removeEventListener("keyup", onKey, true);
      removeEventListener("resize", fit);
    };
  }, []);

  useEffect(() => void (shown.current = opened.current!.show(index)), [index]);

  useEffect(() => {
    if (!looping) return;
    let timer = 0, stopped = false;
    const next = () => {
      isOver.current = isFilming && index === views.length - 1;
      if (isOver.current && index === 0) filming.current?.(); // one single step
      else turn();
    };
    void shown.current!.then(async () => {
      if (isOver.current) return filming.current?.(); // back to the first step: the video plays in a loop without a jump
      await opened.current!.played();
      if (!stopped) timer = window.setTimeout(next, READING);
    });
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [index, looping]);

  /** A video of one whole turn, which plays alone. If the user presses an arrow key, they set the pace and stop it themselves. */
  async function film() {
    const { film, replay } = opened.current!;
    film(true);
    setIndex(0);
    isOver.current = false;
    const onStart = () => {
      replay();
      setIsFilming(true);
      setLooping(true);
    };
    try {
      const stop = await record(stage.current!.parentElement!, name, onStart, (file) => {
        film(false);
        setStopFilm(undefined);
        setIsFilming(false);
        setLooping(false);
        if (file) download(file);
      });
      if (stop) setStopFilm(() => stop);
      else film(false);
    } catch (error) {
      film(false);
      alert((error as Error).message);
    }
  }

  return (
    <dialog ref={dialog} className={`player${dark ? " dark" : ""}${onClose ? "" : " alone"}`} tabIndex={-1} style={{ background }} aria-label="Playback" onClose={onClose}>
      <div className="screen">
        <div ref={stage} className="stage" />
      </div>
      <nav>
        <button onClick={() => go(-1)} disabled={index === 0}>Previous</button>
        <output>{index + 1} / {views.length}</output>
        <button onClick={() => go(1)} disabled={index === views.length - 1}>Next</button>
        {canLoop && <button onClick={() => { setLooping(!looping); if (!looping) turn(); }}>{looping ? "Pause" : "Play"}</button>}
        {onClose && canRecord && <button onClick={stopFilm ?? film} disabled={Boolean(stopFilm) && !isFilming}>{isFilming ? "Stop and save" : stopFilm ? "Starting…" : "Record a video"}</button>}
        {onClose && <button onClick={() => dialog.current!.close()}>Close</button>}
      </nav>
    </dialog>
  );
}
