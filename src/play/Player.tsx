import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import { useEffect, useRef, useState } from "react";
import { type View, viewsOf } from "./frames.ts";
import { canRecord, record } from "./record.ts";
import { openStage } from "./stage.ts";

export type Playing = { name: string; scene: readonly ExcalidrawElement[]; files: BinaryFiles; mediaUrl: string; background: string; start: View };

function download(file: File) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/** The playback, over the editor, from `start`. It receives a snapshot of the scene and cannot write anything in it. Without `onClose`, it stays open. */
export function Player({ name, scene, files, mediaUrl, background, start, dark, onClose }: Playing & { dark: boolean; onClose?: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [views] = useState(() => viewsOf(scene));
  const [index, setIndex] = useState(() => views.findLastIndex(({ frame, step }) => frame.id === start.frame.id && step <= start.step));
  const opened = useRef<ReturnType<typeof openStage>>(null);
  const [stopFilm, setStopFilm] = useState<() => void>();
  const [isFilming, setIsFilming] = useState(false);
  const filming = useRef(stopFilm);
  filming.current = stopFilm;
  const go = (step: number) => setIndex((now) => Math.min(Math.max(now + step, 0), views.length - 1));

  useEffect(() => {
    if (onClose) dialog.current!.showModal();
    else dialog.current!.open = true; // in the page of another site: it must not take the keyboard
    const { fit } = (opened.current = openStage(stage.current!, scene, views, files, mediaUrl, dark));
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

  useEffect(() => void opened.current!.show(index), [index]);

  async function film() {
    const { film } = opened.current!;
    film(true);
    try {
      const stop = await record(stage.current!.parentElement!, name, () => setIsFilming(true), (file) => {
        film(false);
        setStopFilm(undefined);
        setIsFilming(false);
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
    <dialog ref={dialog} className={dark ? "player dark" : "player"} style={{ background }} aria-label="Playback" onClose={onClose}>
      <div className="screen">
        <div ref={stage} className="stage" />
      </div>
      <nav>
        <button onClick={() => go(-1)} disabled={index === 0}>Previous</button>
        <output>{index + 1} / {views.length}</output>
        <button onClick={() => go(1)} disabled={index === views.length - 1}>Next</button>
        {onClose && canRecord && <button onClick={stopFilm ?? film} disabled={Boolean(stopFilm) && !isFilming}>{isFilming ? "Stop and save" : stopFilm ? "Starting…" : "Record a video"}</button>}
        {onClose && <button onClick={() => dialog.current!.close()}>Close</button>}
      </nav>
    </dialog>
  );
}
