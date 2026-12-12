// Sur le dessin, ce qui change à l'étape affichée : l'ancienne place en pointillé, un contour autour de ce qui arrive, une barre sur ce qui part.
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useReducer } from "react";
import type { Doc } from "./doc.ts";
import { labelOf } from "./links.ts";
import { type Difference, differencesAt } from "./steps.ts";
import { CHANGED } from "./Timeline.tsx";

const DASHED = { strokeDasharray: "6 6" };
const line = (object: ExcalidrawElement) => ("points" in object ? object.points.map(([x, y]) => `${object.x + x},${object.y + y}`).join(" ") : undefined);
const middle = ({ x, y, width, height }: ExcalidrawElement) => [x + width / 2, y + height / 2] as const;

function Outline({ object, gap = 0, ...style }: { object: ExcalidrawElement; gap?: number } & React.SVGProps<SVGRectElement>) {
  const [cx, cy] = middle(object);
  return <rect x={object.x - gap} y={object.y - gap} width={object.width + 2 * gap} height={object.height + 2 * gap} rx={6} transform={`rotate(${(object.angle * 180) / Math.PI} ${cx} ${cy})`} {...style} />;
}

function Trace({ kind, object, before, all }: Difference & { all: readonly ExcalidrawElement[] }) {
  const points = line(object);
  if (kind === "arrives") return points ? <polyline points={points} strokeWidth={10} strokeOpacity={0.3} /> : <Outline object={object} gap={8} />;
  if (kind === "leaves") {
    if (points) return <polyline points={points} {...DASHED} />;
    return (
      <>
        <Outline object={object} {...DASHED} />
        <path d={`M ${object.x} ${object.y + object.height} L ${object.x + object.width} ${object.y}`} />
      </>
    );
  }
  if (!before) return null;
  if (points) return <polyline points={line(before)} {...DASHED} />;
  if (kind === "moves") {
    // Une flèche de bord à bord : elle ne couvre pas le texte.
    const [from, to] = [middle(before), middle(object)];
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    const edge = ({ width, height }: ExcalidrawElement) => Math.min(width / 2 / Math.abs(dx), height / 2 / Math.abs(dy));
    const [start, end] = [edge(before), 1 - edge(object)];
    const [ax, ay, bx, by] = [from[0] + dx * start, from[1] + dy * start, from[0] + dx * end, from[1] + dy * end];
    const length = (end - start) * Math.hypot(dx, dy);
    const [ux, uy] = [(bx - ax) / length, (by - ay) / length];
    return (
      <>
        <Outline object={before} {...DASHED} />
        {length > 16 && <path d={`M ${ax} ${ay} L ${bx} ${by} M ${bx - ux * 12 - uy * 7} ${by - uy * 12 + ux * 7} L ${bx} ${by} L ${bx - ux * 12 + uy * 7} ${by - uy * 12 - ux * 7}`} />}
      </>
    );
  }
  const [now, was] = [labelOf(all, object) ?? object, labelOf(all, before) ?? before];
  const words = was.type === "text" && now.type === "text" && was.originalText !== now.originalText && was.originalText;
  const color = before.backgroundColor !== object.backgroundColor ? before.backgroundColor : before.strokeColor !== object.strokeColor && before.strokeColor;
  return (
    <>
      <Outline object={object} gap={4} strokeOpacity={0.6} />
      {color && <rect x={object.x + object.width - 8} y={object.y - 12} width={20} height={20} rx={4} fill={color === "transparent" ? "#fff" : color} />}
      {words && <text x={object.x} y={object.y - 10} fill={CHANGED} stroke="none" fontSize={14} fontFamily="system-ui, sans-serif" textDecoration="line-through">{words.length > 40 ? `${words.slice(0, 40)}…` : words}</text>}
    </>
  );
}

export function Traces({ api, doc, frame, dark }: { api: ExcalidrawImperativeAPI; doc: Doc; frame: ExcalidrawElement; dark: boolean }) {
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  useEffect(() => api.onChange(() => refresh()), [api]);

  const { scrollX, scrollY, zoom } = api.getAppState();
  const all = doc.elements;
  // Pendant un glisser, l'éditeur a la vraie place de l'objet.
  const live = new Map(api.getSceneElements().map((element) => [element.id, element]));
  return (
    <svg className={dark ? "traces dark" : "traces"} aria-hidden>
      <g transform={`scale(${zoom.value}) translate(${scrollX} ${scrollY})`} fill="none" stroke={CHANGED} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        {differencesAt(all, frame.id, doc.stepOfFrame(frame)).map((difference) => (
          <Trace key={difference.object.id} {...difference} object={live.get(difference.object.id) ?? difference.object} all={all} />
        ))}
      </g>
    </svg>
  );
}
