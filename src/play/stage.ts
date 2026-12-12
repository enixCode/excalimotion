// Goes from one step to the next, then from one frame to the next. Excalidraw draws each piece in SVG, the browser animates it (Web Animations). Nothing is written in the scene.
import { exportToSvg, getCommonBounds } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, ExcalidrawLinearElement } from "@excalidraw/excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import { isFilm } from "../../server/names.ts";
import type { Timing } from "../../server/short.ts";
import { effectOf } from "../links.ts";
import { timingIn } from "../steps.ts";
import { type Box, entranceOrder, framingOf, type Piece, piecesOf, type View } from "./frames.ts";

type Film = HTMLVideoElement | HTMLImageElement | HTMLIFrameElement;
/** A drawn piece. A film (video, GIF, YouTube) has an empty frame, filled when it is on screen. */
type Drawn = Piece & { node: SVGSVGElement | HTMLElement; box: Box; film?: Film };

const EASINGS = { linear: "linear", easeIn: "ease-in", easeOut: "ease-out", easeInOut: "ease-in-out" };
/** `moves` for what goes from one place to another, `enters` for what appears. */
const effectsOf = ({ duration, curve }: Timing) => ({
  moves: { duration, easing: curve ? EASINGS[curve] : "cubic-bezier(0.65, 0, 0.35, 1)", fill: "backwards" as const },
  enters: { duration, easing: curve ? EASINGS[curve] : "ease-out", fill: "backwards" as const },
  cascade: duration * 0.57, // between the first and the last entrance
});
type Effects = ReturnType<typeof effectsOf>;
const LOOP = "loop"; // the name of the endless animations
const STYLES = ["d", "fill", "stroke", "strokeWidth", "fillOpacity", "strokeOpacity", "opacity", "transform", "x", "y", "width", "height"] as const;

const partsOf = (node: Drawn["node"]) => [...node.querySelectorAll<SVGElement>("g, path, rect, text, use")];
const formOf = (part: SVGElement) => part.tagName + (part.getAttribute("d")?.replace(/[^A-Z]/g, "") ?? part.textContent);
const hasPath = ({ node }: Drawn) => node.querySelector("path") !== null;

/** Two drawings that differ only by numbers and colors: the browser can go from one to the other. */
function sameForm(a: Drawn, b: Drawn) {
  const [from, to] = [partsOf(a.node), partsOf(b.node)];
  return from.length === to.length && from.every((part, i) => formOf(part) === formOf(to[i])) && (!hasPath(b) || CSS.supports("d", 'path("M0 0")'));
}

/** The transform that puts a drawing, made for `to`, at the place of `from`. */
const place = (from: Box, to: Box, stretch: boolean) =>
  stretch
    ? `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${to.width ? from.width / to.width : 1}, ${to.height ? from.height / to.height : 1})`
    : `translate(${from.x - to.x + (from.width - to.width) / 2}px, ${from.y - to.y + (from.height - to.height) / 2}px)`;

/** The stroke and its colors, from the old drawing to the new one. Both are in the page. */
function reshape(a: Drawn, b: Drawn, { moves }: Effects) {
  const from = partsOf(a.node);
  partsOf(b.node).forEach((part, i) => {
    const [before, after] = [getComputedStyle(from[i]), getComputedStyle(part)];
    const changed = STYLES.filter((style) => before[style] !== after[style]);
    if (changed.length) part.animate(Object.fromEntries(changed.map((style) => [style, [before[style], after[style]]])), moves);
  });
  // The dot stays on its arrow while it moves.
  const tracks = [a, b].map(({ node, object }) => object.type === "arrow" && `path("${arrowParts(node, object).track}")`);
  if (tracks[0] && tracks[1]) b.node.querySelector("circle")?.animate({ offsetPath: tracks as string[] }, moves);
}

function svgNode(tag: string, attributes: Record<string, string | number>) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const name in attributes) node.setAttribute(name, String(attributes[name]));
  return node;
}

/** The line of an arrow, its heads, and the path that the effects follow. */
function arrowParts(node: Drawn["node"], object: ExcalidrawLinearElement) {
  const group = node.querySelector("path")!.closest<SVGElement>("g[stroke-linecap]")!;
  const [line, ...heads] = group.children as unknown as SVGElement[];
  const sketched = line.querySelector("path")!.getAttribute("d")!;
  // Excalidraw draws a curve in one single stroke, but a straight line segment by segment.
  const track = object.roundness && object.points.length > 2 ? sketched.match(/^M[^M]*/)![0] : `M${object.points.join("L")}`;
  return { line, heads, track };
}

/** An endless animation. All start at the same instant: a dot does not jump when its arrow changes frame. */
function loop(node: Element, keyframes: Keyframe[], duration: number) {
  const animation = node.animate(keyframes, { duration, iterations: Infinity });
  animation.id = LOOP;
  animation.startTime = 0;
}

/** The effects that run as long as the arrow is there: moving dashes, a dot that travels along it. */
function addLoop(svg: SVGSVGElement, arrow: ExcalidrawLinearElement) {
  const { line, track } = arrowParts(svg, arrow);
  if (effectOf(arrow) === "flow") {
    for (const path of line.querySelectorAll("path")) {
      const period = path.getAttribute("stroke-dasharray")!.split(" ").reduce((sum, length) => sum + Number(length), 0);
      loop(path, [{ strokeDashoffset: period }, { strokeDashoffset: 0 }], period * 35);
    }
  }
  if (effectOf(arrow) === "dot") {
    const dot = svgNode("circle", { r: 3 + arrow.strokeWidth * 1.5, fill: "#1971c2" });
    dot.style.offsetPath = `path("${track}")`;
    line.append(dot);
    loop(dot, [{ offsetDistance: "0%", opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1, offset: 0.88 }, { offsetDistance: "100%", opacity: 0 }], 1500);
  }
}

let traces = 0;

/** The arrow is drawn from its start to its end, then its head and its text appear. */
function drawArrow({ node, object }: Drawn, delay: number, { moves }: Effects) {
  if (object.type !== "arrow") return;
  const { line, heads, track } = arrowParts(node, object);
  // A mask follows the path and uncovers the line: a dashed line thus keeps its dashes.
  const mask = svgNode("mask", { id: `trace-${++traces}`, maskUnits: "userSpaceOnUse", x: -9999, y: -9999, width: 19999, height: 19999 });
  const trace = svgNode("path", { d: track, fill: "none", stroke: "#fff", "stroke-width": object.strokeWidth * 2 + 20, pathLength: 1, "stroke-dasharray": "1 2" });
  mask.append(trace);
  line.before(mask);
  line.setAttribute("mask", `url(#${mask.id})`);
  const done = () => {
    mask.remove();
    line.removeAttribute("mask");
  };
  trace.animate({ strokeDashoffset: [1, 0] }, { ...moves, delay }).finished.then(done, done);
  const text = node.querySelector("text");
  for (const part of text ? [...heads, text] : heads) part.animate({ opacity: [0, 1] }, { duration: moves.duration * 0.2, delay: delay + moves.duration * 0.8, fill: "backwards" });
}

function enter(piece: Drawn, delay: number, effects: Effects) {
  if (effectOf(piece.object) === "fade") piece.node.animate({ opacity: [0, 1] }, { ...effects.moves, delay });
  else if (piece.object.type === "arrow") drawArrow(piece, delay, effects);
  else piece.node.animate({ opacity: [0, 1], transform: ["translateY(18px)", "none"] }, { ...effects.enters, delay });
}

function leave({ node }: Drawn, { moves }: Effects, duration = moves.duration * 0.57, transform = "none") {
  const animation = node.animate({ opacity: [1, 0], transform: ["none", transform] }, { ...moves, duration, fill: "both" });
  const done = () => {
    node.remove();
    animation.cancel(); // this drawing will be used again if you come back to its frame
  };
  animation.finished.then(done, () => {});
}

function change(a: Drawn, b: Drawn, effects: Effects) {
  b.node.before(a.node);
  if (sameForm(a, b)) {
    reshape(a, b, effects);
    a.node.remove();
    const from = hasPath(b) ? `translate(${a.box.x - b.box.x}px, ${a.box.y - b.box.y}px)` : place(a.box, b.box, true);
    b.node.animate({ transform: [from, "none"] }, effects.moves);
  } else {
    const stretch = hasPath(a) && hasPath(b);
    b.node.animate({ opacity: [0, 1], transform: [place(a.box, b.box, stretch), "none"] }, effects.moves);
    leave(a, effects, effects.moves.duration, place(b.box, a.box, stretch));
  }
}

/** Moves without detaching, if the browser can do it: a YouTube video detached from the page starts again. */
const insert = (parent: Element, child: Element, next: Node | null = null) =>
  child.isConnected && "moveBefore" in parent ? parent.moveBefore(child, next) : parent.insertBefore(child, next);

export function openStage(stage: HTMLElement, scene: readonly ExcalidrawElement[], views: readonly View[], files: BinaryFiles, mediaUrl: string, dark: boolean) {
  const drawings = new Map<ExcalidrawElement, Promise<Pick<Drawn, "node" | "box" | "film">>>();
  const films = new Map<string, Promise<Film | undefined>>();
  const seeds = new Map<string, number>();
  let shown = new Map<string, Drawn>();
  let framing: Box | undefined;
  let last = 0;
  let filling = 0.94; // the part of the screen that the framing takes
  const passing = () => stage.getAnimations({ subtree: true }).filter((animation) => animation.id !== LOOP);

  async function openFilm(object: ExcalidrawElement): Promise<Film | undefined> {
    if (object.type === "embeddable") {
      const svg = await exportToSvg({ elements: [object as Parameters<typeof exportToSvg>[0]["elements"][0]], files: null, renderEmbeddables: true, skipInliningFonts: true });
      const page = svg.querySelector("iframe");
      if (!page?.src.startsWith("https://www.youtube.com/embed/")) return; // another site is never opened: it stays a link
      page.setAttribute("sandbox", "allow-scripts allow-same-origin allow-presentation allow-popups");
      // YouTube refuses to play without the address of the site. It receives only its start, without the name of the scene.
      return Object.assign(page, { title: "YouTube", src: `${page.src}&autoplay=1`, allow: "autoplay; encrypted-media", referrerPolicy: "strict-origin-when-cross-origin" });
    }
    if (object.type !== "image" || !isFilm(object.fileId)) return;
    const image = files[object.fileId]?.dataURL ?? "", src = `${mediaUrl}/${object.fileId}`;
    if (!object.fileId.endsWith(".gif")) return Object.assign(document.createElement("video"), { poster: image, preload: "auto", playsInline: true, src });
    const gif = new Image();
    gif.onerror = () => { gif.onerror = null; gif.src = image; }; // file missing: the first frame stays
    gif.src = src;
    return gif;
  }

  /** The linked copies of an object have the same film: it continues while they replace each other. */
  function filmOf({ key, object }: Piece) {
    const id = `${key} ${object.type === "image" ? object.fileId : object.link}`;
    if (!films.has(id)) films.set(id, openFilm(object));
    return films.get(id)!;
  }

  /** Puts the film in the frame of its piece, and starts it if the object has just arrived. */
  function project({ film, node, elements, object }: Drawn, before?: Drawn) {
    if (!film) return;
    const { x, y, width, height, angle, opacity, roundness } = object;
    const [left, top] = getCommonBounds(elements);
    // shortcut: a video cropped in the editor plays in full, to fix if the cropping is used.
    Object.assign(film.style, {
      left: `${x - left}px`, top: `${y - top}px`, width: `${width}px`, height: `${height}px`,
      rotate: `${angle}rad`, scale: object.type === "image" ? object.scale.join(" ") : "none", opacity: opacity / 100,
      borderRadius: roundness ? `${Math.min(32, width / 4, height / 4)}px` : "0",
    });
    insert(node, film);
    if (film instanceof HTMLVideoElement && before?.film !== film) {
      film.currentTime = 0;
      film.play().catch(() => {}); // the browser may refuse the sound: the first frame stays
    }
  }

  async function draw(piece: Piece, frame: ExcalidrawElement) {
    const [left, top, right, bottom] = getCommonBounds(piece.elements);
    const box = { x: left - frame.x, y: top - frame.y, width: right - left, height: bottom - top };
    const at = { left: `${box.x}px`, top: `${box.y}px` };
    const { object } = piece;
    const film = await filmOf(piece);
    if (film) {
      const node = document.createElement("div");
      Object.assign(node.style, at, { width: `${box.width}px`, height: `${box.height}px` });
      return { node, box, film };
    }
    // A copy does not have the same wobble as its original. Here it keeps it: only what really changes moves.
    const seed = seeds.get(piece.key) ?? object.seed;
    seeds.set(piece.key, seed);
    const strokeStyle = effectOf(object) === "flow" && object.strokeStyle === "solid" ? { strokeStyle: "dashed" } : {};
    const svg = await exportToSvg({
      elements: piece.elements.map((element) => ({ ...element, ...strokeStyle, seed })) as Parameters<typeof exportToSvg>[0]["elements"],
      files,
      exportPadding: 0,
      skipInliningFonts: true, // the page already has the fonts
      appState: { exportBackground: false, exportWithDarkMode: dark },
    });
    svg.removeAttribute("filter"); // the dark theme is applied only once, to the whole page (see .player.dark)
    Object.assign(svg.style, at);
    if (object.type === "arrow") addLoop(svg, object);
    return { node: svg, box };
  }

  /** Each piece is drawn only once, even if it stays for several steps. */
  const drawingOf = (view: View): Promise<Drawn[]> =>
    Promise.all(
      piecesOf(scene, view).map(async (piece) => {
        const [element] = piece.elements;
        if (!drawings.has(element)) drawings.set(element, draw(piece, view.frame));
        return { ...piece, ...(await drawings.get(element)!) };
      }),
    );

  /** Puts the framing at the center of the screen, as big as possible. */
  function fit() {
    if (!framing) return "none";
    const { clientWidth, clientHeight } = stage.parentElement!;
    const zoom = Math.min(clientWidth / framing.width, clientHeight / framing.height) * filling;
    return (stage.style.transform = `scale(${zoom}) translate(${-framing.x - framing.width / 2}px, ${-framing.y - framing.height / 2}px)`);
  }

  /** For a video: the screen takes the format of the framing, as big as possible, with no margin. */
  function film(on: boolean) {
    const screen = stage.parentElement!;
    screen.removeAttribute("style");
    if (on && framing) {
      const zoom = Math.min(screen.clientWidth / framing.width, screen.clientHeight / framing.height);
      const even = (size: number) => `${2 * Math.floor((size * zoom) / 2)}px`; // the video formats need it
      Object.assign(screen.style, { flex: "none", margin: "auto", width: even(framing.width), height: even(framing.height) });
    }
    filling = on ? 1 : 0.94;
    fit();
  }

  async function show(index: number) {
    const turn = ++last;
    const { frame } = views[index];
    const pieces = await drawingOf(views[index]);
    if (turn !== last) return; // another step was requested in the meantime
    const before = shown, first = !framing;
    shown = new Map(pieces.map((piece) => [piece.key, piece]));

    // An animation in progress jumps to its end, which is the normal state of each piece.
    for (const animation of passing()) animation.cancel();
    const together = [...before.values(), ...pieces].map(({ node }) => node);
    for (const node of [...stage.children]) if (!together.includes(node as Drawn["node"])) node.remove();
    for (const node of together) insert(stage, node);
    for (const piece of pieces) project(piece, before.get(piece.key));
    const from = fit();
    framing = framingOf(scene, views[index]);
    Object.assign(stage.style, { width: `${frame.width}px`, height: `${frame.height}px` });
    const to = fit();
    // The next step is drawn in advance, once the animation is finished.
    const prepareNext = () => void (turn === last && views[index + 1] && drawingOf(views[index + 1]));
    if (first) return prepareNext();
    const effects = effectsOf(timingIn(frame));
    stage.animate({ transform: [from, to] }, effects.moves);

    // A piece that leaves keeps its layer: just above the one that was before it.
    let below: Element | undefined;
    const entering = new Set(pieces);
    for (const old of before.values()) {
      const now = shown.get(old.key);
      if (now?.node === old.node) {
        entering.delete(now);
        below = now.node;
        continue; // the same object, from one step to the next: nothing moves
      }
      // An arrow that changes shape is redrawn: distorting it would distort its path.
      if (now && (now.object.type !== "arrow" || sameForm(old, now))) {
        entering.delete(now);
        change(old, now, effects);
      } else {
        insert(stage, old.node, below ? below.nextSibling : stage.firstChild);
        leave(old, effects);
      }
      below = now?.node ?? old.node;
    }
    const order = entranceOrder([...entering]);
    for (const piece of entering) enter(piece, (order.indexOf(piece.object) / order.length) * effects.cascade, effects);
    Promise.allSettled(passing().map((animation) => animation.finished)).then(prepareNext);
  }

  return { show, fit, film };
}
