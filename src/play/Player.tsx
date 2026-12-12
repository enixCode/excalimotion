import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import { useEffect, useRef, useState } from "react";
import { type View, viewsOf } from "./frames.ts";
import { openStage } from "./stage.ts";

export type Playing = { scene: readonly ExcalidrawElement[]; files: BinaryFiles; mediaUrl: string; background: string; start: View };

/** The playback, over the editor, from `start`. It receives a snapshot of the scene and cannot write anything in it. */
export function Player({ scene, files, mediaUrl, background, start, dark, onClose }: Playing & { dark: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [views] = useState(() => viewsOf(scene));
  const [index, setIndex] = useState(() => views.findLastIndex(({ frame, step }) => frame.id === start.frame.id && step <= start.step));
  const opened = useRef<ReturnType<typeof openStage>>(null);
  const go = (step: number) => setIndex((now) => Math.min(Math.max(now + step, 0), views.length - 1));

  useEffect(() => {
    dialog.current!.showModal();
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
      removeEventListener("blur", onBlur);
      removeEventListener("keydown", onKey, true);
      removeEventListener("keyup", onKey, true);
      removeEventListener("resize", fit);
    };
  }, []);

  useEffect(() => void opened.current!.show(index), [index]);

  return (
    <dialog ref={dialog} className={dark ? "player dark" : "player"} style={{ background }} aria-label="Playback" onClose={onClose}>
      <div className="screen">
        <div ref={stage} className="stage" />
      </div>
      <nav>
        <button onClick={() => go(-1)} disabled={index === 0}>Previous</button>
        <output>{index + 1} / {views.length}</output>
        <button onClick={() => go(1)} disabled={index === views.length - 1}>Next</button>
        <button onClick={() => dialog.current!.close()}>Close</button>
      </nav>
    </dialog>
  );
}
