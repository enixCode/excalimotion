// The bottom bar: one thumbnail per step, frame after frame. Clicking a thumbnail shows this step in the editor.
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
const KINDS: Record<Difference["kind"], [string, string]> = { arrives: ["arrives", "arrive"], leaves: ["leaves", "leave"], moves: ["moves", "move"], changes: ["changes", "change"] };

/** What changes at a step, in words: "1 arrives, 2 move". */
function summary(differences: Difference[]) {
  const counts = Object.entries(KINDS).map(([kind, words]) => [differences.filter((difference) => difference.kind === kind).length, words] as const);
  return counts.filter(([count]) => count).map(([count, [one, many]]) => `${count} ${count > 1 ? many : one}`).join(", ") || "nothing changes";
}

let queue = Promise.resolve(); // one thumbnail at a time: the editor stays smooth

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

  // The chosen thumbnail stays visible, and the keyboard follows it.
  useEffect(() => {
    const current = list.current?.querySelector<HTMLElement>("[aria-current]");
    current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (list.current?.contains(document.activeElement)) current?.focus();
  }, [active?.id, step, open]);

  function onKeyDown(event: KeyboardEvent) {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    // Without this, Excalidraw would also move the chosen object, or change tool.
    if (by || event.key === " " || event.key === "Enter") event.stopPropagation();
    if (by) go(by);
  }

  return (
    <section className={dark ? "timeline dark" : "timeline"} aria-label="Steps" onKeyDown={onKeyDown}>
      <header>
        <button type="button" onClick={onToggle} aria-expanded={open} aria-label="Steps" title={open ? "Collapse the thumbnails" : "Open the thumbnails"}>
          <Chevron turn={open ? 90 : -90} />
          <span className="wide">Steps</span>
        </button>
        {active ? (
          <>
            <output title={active.type === "frame" ? (active.name ?? "Frame") : ""}>
              <span className="wide">{(active.type === "frame" && active.name) || "Frame"}</span>
              <span className="wide">,&nbsp;</span>step {step} of {count}
            </output>
            <button type="button" className="icon" onClick={() => go(-1)} disabled={index <= 0} aria-label="Previous step" title="Previous step"><Chevron turn={180} /></button>
            <button type="button" className="icon" onClick={() => go(1)} disabled={index === views.length - 1} aria-label="Next step" title="Next step"><Chevron turn={0} /></button>
            <button type="button" className="add" onClick={() => doc.insertStep(active, step!)} title="Add a step after this one. It keeps everything that is shown.">Add<span className="wide"> a step</span></button>
            <button type="button" onClick={() => doc.deleteStep(active, step!)} disabled={count < 2} title="Delete this step. The next ones keep their drawing.">Delete<span className="wide"> the step</span></button>
          </>
        ) : (
          <span className="empty">Draw a frame (key F): its steps show here.</span>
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
                  const label = `Step ${at}: ${at === 1 ? "start" : summary(differences)}`;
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
