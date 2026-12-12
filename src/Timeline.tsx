// La barre du bas : une vignette par étape, frame après frame. Cliquer une vignette montre cette étape dans l'éditeur.
import { exportToCanvas } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, ExcalidrawFrameElement, NonDeletedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { BinaryFiles, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { framesOf } from "../server/short.ts";
import type { Doc } from "./doc.ts";
import { countSteps } from "./links.ts";
import { type Difference, differencesAt } from "./steps.ts";

type Elements = readonly ExcalidrawElement[];
export const CHANGED = "#e8590c";
const HEIGHT = 64;
const KINDS: Record<Difference["kind"], [string, string]> = { arrives: ["arrive", "arrivent"], leaves: ["part", "partent"], moves: ["bouge", "bougent"], changes: ["change", "changent"] };

/** Ce qui change à une étape, en mots : « 1 arrive, 2 bougent ». */
function summary(differences: Difference[]) {
  const counts = Object.entries(KINDS).map(([kind, words]) => [differences.filter((difference) => difference.kind === kind).length, words] as const);
  return counts.filter(([count]) => count).map(([count, [one, many]]) => `${count} ${count > 1 ? many : one}`).join(", ") || "rien ne change";
}

let queue = Promise.resolve(); // une vignette à la fois : l'éditeur reste fluide

function Thumbnail({ elements, frame, differences, files, background }: { elements: Elements; frame: ExcalidrawElement; differences: Difference[]; files: () => BinaryFiles; background: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const signature = [background, ...[...elements, ...differences.map(({ object }) => object)].map(({ id, versionNonce }) => `${id} ${versionNonce}`)].join();
  useEffect(() => {
    let wanted = true;
    async function draw() {
      const context = canvas.current?.getContext("2d");
      if (!wanted || !context) return;
      const scale = (2 * HEIGHT) / frame.height;
      const picture = await exportToCanvas({
        elements: elements as NonDeletedExcalidrawElement[],
        files: files(),
        exportingFrame: frame as ExcalidrawFrameElement,
        exportPadding: 0,
        appState: { exportBackground: true, viewBackgroundColor: background },
        getDimensions: (width: number, height: number) => ({ width: width * scale, height: height * scale, scale }),
      });
      if (!wanted) return;
      Object.assign(context.canvas, { width: picture.width, height: picture.height });
      context.drawImage(picture, 0, 0);
      context.strokeStyle = CHANGED;
      for (const { kind, object } of differences) {
        const [x, y] = [(object.x - frame.x) * scale, (object.y - frame.y) * scale];
        context.setLineDash(kind === "leaves" ? [8, 6] : []);
        context.lineWidth = 4;
        context.beginPath();
        if ("points" in object) for (const [px, py] of object.points) context.lineTo(x + px * scale, y + py * scale);
        else context.rect(x - 4, y - 4, object.width * scale + 8, object.height * scale + 8);
        context.stroke();
      }
    }
    const timer = setTimeout(() => (queue = queue.then(draw).catch(console.error)), 150);
    return () => {
      wanted = false;
      clearTimeout(timer);
    };
  }, [signature]);
  return <canvas ref={canvas} style={{ aspectRatio: `${frame.width} / ${frame.height}`, height: HEIGHT }} aria-hidden />;
}

const Chevron = ({ turn }: { turn: number }) => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" style={{ transform: `rotate(${turn}deg)` }} aria-hidden>
    <path d="M5 2.5 9.5 7 5 11.5" />
  </svg>
);

export function Timeline({ api, doc, active, open, dark, onToggle, onShow }: { api?: ExcalidrawImperativeAPI; doc: Doc; active?: ExcalidrawElement; open: boolean; dark: boolean; onToggle: () => void; onShow: (frame: ExcalidrawElement, step: number) => void }) {
  const list = useRef<HTMLOListElement>(null);
  const [background, setBackground] = useState("#ffffff");
  useEffect(() => api?.onChange((_elements, appState) => setBackground(appState.viewBackgroundColor)), [api]);

  const all = doc.elements;
  const views = framesOf(all).flatMap((frame) => Array.from({ length: countSteps(all, frame) }, (_, i) => ({ frame, step: i + 1 })));
  const step = active && doc.stepOfFrame(active);
  const index = views.findIndex((view) => view.frame === active && view.step === step);
  const count = active ? countSteps(all, active) : 0;
  const go = (by: number) => views[index + by] && onShow(views[index + by].frame, views[index + by].step);

  // La vignette choisie reste visible, et le clavier la suit.
  useEffect(() => {
    const current = list.current?.querySelector<HTMLElement>("[aria-current]");
    current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (list.current?.contains(document.activeElement)) current?.focus();
  }, [active?.id, step, open]);

  function onKeyDown(event: KeyboardEvent) {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    // Sans cela, Excalidraw déplacerait aussi l'objet choisi, ou changerait d'outil.
    if (by || event.key === " " || event.key === "Enter") event.stopPropagation();
    if (by) go(by);
  }

  return (
    <section className={dark ? "timeline dark" : "timeline"} aria-label="Étapes" onKeyDown={onKeyDown}>
      <header>
        <button type="button" onClick={onToggle} aria-expanded={open} aria-label="Étapes" title={open ? "Replier les vignettes" : "Ouvrir les vignettes"}>
          <Chevron turn={open ? 90 : -90} />
          <span className="wide">Étapes</span>
        </button>
        {active ? (
          <>
            <output title={active.type === "frame" ? (active.name ?? "Frame") : ""}>
              <span className="wide">{(active.type === "frame" && active.name) || "Frame"}</span>
              <span className="wide">,&nbsp;</span>étape {step} sur {count}
            </output>
            <button type="button" className="icon" onClick={() => go(-1)} disabled={index <= 0} aria-label="Étape précédente" title="Étape précédente"><Chevron turn={180} /></button>
            <button type="button" className="icon" onClick={() => go(1)} disabled={index === views.length - 1} aria-label="Étape suivante" title="Étape suivante"><Chevron turn={0} /></button>
            <button type="button" className="add" onClick={() => doc.insertStep(active, step!)} title="Ajouter une étape après celle-ci. Elle garde tout ce qui est affiché.">Ajouter<span className="wide"> une étape</span></button>
            <button type="button" onClick={() => doc.deleteStep(active, step!)} disabled={count < 2} title="Supprimer cette étape. Les suivantes gardent leur dessin.">Supprimer<span className="wide"> l'étape</span></button>
          </>
        ) : (
          <span className="empty">Dessine une frame (touche F) : ses étapes s'affichent ici.</span>
        )}
      </header>
      {open && active && (
        <ol ref={list}>
          {framesOf(all).map((frame) => (
            <li key={frame.id}>
              <span className="name">{(frame.type === "frame" && frame.name) || "Frame"}</span>
              <div>
                {views.filter((view) => view.frame === frame).map(({ step: at }) => {
                  const differences = differencesAt(all, frame.id, at);
                  const shown = new Set(doc.objectsAt(frame, at).map(({ id }) => id));
                  const current = frame === active && at === step;
                  const label = `Étape ${at} : ${at === 1 ? "départ" : summary(differences)}`;
                  return (
                    <button key={at} type="button" aria-current={current ? "step" : undefined} data-shown={(countSteps(all, frame) > 1 && at === doc.stepOfFrame(frame)) || undefined} tabIndex={current ? 0 : -1} aria-label={label} title={label} onClick={() => onShow(frame, at)}>
                      <Thumbnail
                        elements={all.filter((element) => element === frame || shown.has(element.id) || (element.type === "text" && shown.has(element.containerId ?? "")))}
                        {...{ frame, differences, background }}
                        files={() => api?.getFiles() ?? {}}
                      />
                      <span>{at}</span>
                    </button>
                  );
                })}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
