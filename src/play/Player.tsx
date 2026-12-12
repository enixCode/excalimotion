import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import { useEffect, useRef, useState } from "react";
import { type View, viewsOf } from "./frames.ts";
import { openStage } from "./stage.ts";

export type Playing = { scene: readonly ExcalidrawElement[]; files: BinaryFiles; mediaUrl: string; background: string; start: View };

/** La lecture, par-dessus l'éditeur, à partir de `start`. Elle reçoit une image de la scène et ne peut rien y écrire. */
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
    // L'éditeur écoute tout le clavier : sans ce filtre, une flèche déplacerait l'objet sélectionné et Suppr l'effacerait.
    const onKey = (event: KeyboardEvent) => {
      event.stopPropagation();
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (event.type === "keydown" && step) go(step);
    };
    // Un clic dans une vidéo YouTube lui donne le clavier : les flèches ne changeraient plus d'étape.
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
    <dialog ref={dialog} className={dark ? "player dark" : "player"} style={{ background }} aria-label="Lecture" onClose={onClose}>
      <div className="screen">
        <div ref={stage} className="stage" />
      </div>
      <nav>
        <button onClick={() => go(-1)} disabled={index === 0}>Précédente</button>
        <output>{index + 1} / {views.length}</output>
        <button onClick={() => go(1)} disabled={index === views.length - 1}>Suivante</button>
        <button onClick={() => dialog.current!.close()}>Fermer</button>
      </nav>
    </dialog>
  );
}
