// Passe d'une étape à l'autre, puis d'une frame à l'autre. Excalidraw dessine chaque pièce en SVG, le navigateur l'anime (Web Animations). Rien n'est écrit dans la scène.
import { exportToSvg, getCommonBounds } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, ExcalidrawLinearElement } from "@excalidraw/excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import { isFilm } from "../../server/names.ts";
import { effectOf } from "../links.ts";
import { type Box, entranceOrder, framingOf, type Piece, piecesOf, type View } from "./frames.ts";

type Film = HTMLVideoElement | HTMLImageElement | HTMLIFrameElement;
/** Une pièce dessinée. Un film (vidéo, GIF, YouTube) a un cadre vide, rempli quand il est à l'écran. */
type Drawn = Piece & { node: SVGSVGElement | HTMLElement; box: Box; film?: Film };

const TIMING = { duration: 700, easing: "cubic-bezier(0.65, 0, 0.35, 1)", fill: "backwards" } as const;
const CASCADE = 400; // ms entre la première et la dernière entrée
const LOOP = "loop"; // le nom des animations sans fin
const STYLES = ["d", "fill", "stroke", "strokeWidth", "fillOpacity", "strokeOpacity", "opacity", "transform", "x", "y", "width", "height"] as const;

const partsOf = (node: Drawn["node"]) => [...node.querySelectorAll<SVGElement>("g, path, rect, text, use")];
const formOf = (part: SVGElement) => part.tagName + (part.getAttribute("d")?.replace(/[^A-Z]/g, "") ?? part.textContent);
const hasPath = ({ node }: Drawn) => node.querySelector("path") !== null;

/** Deux dessins qui ne diffèrent que par des nombres et des couleurs : le navigateur sait passer de l'un à l'autre. */
function sameForm(a: Drawn, b: Drawn) {
  const [from, to] = [partsOf(a.node), partsOf(b.node)];
  return from.length === to.length && from.every((part, i) => formOf(part) === formOf(to[i])) && (!hasPath(b) || CSS.supports("d", 'path("M0 0")'));
}

/** La transformation qui pose un dessin, fait pour `to`, à l'emplacement de `from`. */
const place = (from: Box, to: Box, stretch: boolean) =>
  stretch
    ? `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${to.width ? from.width / to.width : 1}, ${to.height ? from.height / to.height : 1})`
    : `translate(${from.x - to.x + (from.width - to.width) / 2}px, ${from.y - to.y + (from.height - to.height) / 2}px)`;

/** Le trait et ses couleurs, de l'ancien dessin au nouveau. Les deux sont dans la page. */
function reshape(a: Drawn, b: Drawn) {
  const from = partsOf(a.node);
  partsOf(b.node).forEach((part, i) => {
    const [before, after] = [getComputedStyle(from[i]), getComputedStyle(part)];
    const changed = STYLES.filter((style) => before[style] !== after[style]);
    if (changed.length) part.animate(Object.fromEntries(changed.map((style) => [style, [before[style], after[style]]])), TIMING);
  });
  // Le point reste sur sa flèche pendant qu'elle bouge.
  const tracks = [a, b].map(({ node, object }) => object.type === "arrow" && `path("${arrowParts(node, object).track}")`);
  if (tracks[0] && tracks[1]) b.node.querySelector("circle")?.animate({ offsetPath: tracks as string[] }, TIMING);
}

function svgNode(tag: string, attributes: Record<string, string | number>) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const name in attributes) node.setAttribute(name, String(attributes[name]));
  return node;
}

/** Le trait d'une flèche, ses pointes, et le tracé que suivent les effets. */
function arrowParts(node: Drawn["node"], object: ExcalidrawLinearElement) {
  const group = node.querySelector("path")!.closest<SVGElement>("g[stroke-linecap]")!;
  const [line, ...heads] = group.children as unknown as SVGElement[];
  const sketched = line.querySelector("path")!.getAttribute("d")!;
  // Excalidraw trace une courbe d'un seul trait, mais une ligne droite segment par segment.
  const track = object.roundness && object.points.length > 2 ? sketched.match(/^M[^M]*/)![0] : `M${object.points.join("L")}`;
  return { line, heads, track };
}

/** Une animation sans fin. Toutes partent du même instant : un point ne saute pas quand sa flèche change de frame. */
function loop(node: Element, keyframes: Keyframe[], duration: number) {
  const animation = node.animate(keyframes, { duration, iterations: Infinity });
  animation.id = LOOP;
  animation.startTime = 0;
}

/** Les effets qui tournent tant que la flèche est là : pointillés qui défilent, point qui la parcourt. */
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

/** La flèche se dessine du départ à l'arrivée, puis sa pointe et son texte apparaissent. */
function drawArrow({ node, object }: Drawn, delay: number) {
  if (object.type !== "arrow") return;
  const { line, heads, track } = arrowParts(node, object);
  // Un masque suit le tracé et découvre le trait : un trait pointillé garde ainsi ses pointillés.
  const mask = svgNode("mask", { id: `trace-${++traces}`, maskUnits: "userSpaceOnUse", x: -9999, y: -9999, width: 19999, height: 19999 });
  const trace = svgNode("path", { d: track, fill: "none", stroke: "#fff", "stroke-width": object.strokeWidth * 2 + 20, pathLength: 1, "stroke-dasharray": "1 2" });
  mask.append(trace);
  line.before(mask);
  line.setAttribute("mask", `url(#${mask.id})`);
  const done = () => {
    mask.remove();
    line.removeAttribute("mask");
  };
  trace.animate({ strokeDashoffset: [1, 0] }, { ...TIMING, delay }).finished.then(done, done);
  const text = node.querySelector("text");
  for (const part of text ? [...heads, text] : heads) part.animate({ opacity: [0, 1] }, { duration: 150, delay: delay + TIMING.duration * 0.8, fill: "backwards" });
}

function enter(piece: Drawn, delay: number) {
  if (effectOf(piece.object) === "fade") piece.node.animate({ opacity: [0, 1] }, { ...TIMING, delay });
  else if (piece.object.type === "arrow") drawArrow(piece, delay);
  else piece.node.animate({ opacity: [0, 1], transform: ["translateY(18px)", "none"] }, { ...TIMING, easing: "ease-out", delay });
}

function leave({ node }: Drawn, duration = 400, transform = "none") {
  const animation = node.animate({ opacity: [1, 0], transform: ["none", transform] }, { ...TIMING, duration, fill: "both" });
  const done = () => {
    node.remove();
    animation.cancel(); // ce dessin resservira si on revient à sa frame
  };
  animation.finished.then(done, () => {});
}

function change(a: Drawn, b: Drawn) {
  b.node.before(a.node);
  if (sameForm(a, b)) {
    reshape(a, b);
    a.node.remove();
    const from = hasPath(b) ? `translate(${a.box.x - b.box.x}px, ${a.box.y - b.box.y}px)` : place(a.box, b.box, true);
    b.node.animate({ transform: [from, "none"] }, TIMING);
  } else {
    const stretch = hasPath(a) && hasPath(b);
    b.node.animate({ opacity: [0, 1], transform: [place(a.box, b.box, stretch), "none"] }, TIMING);
    leave(a, TIMING.duration, place(b.box, a.box, stretch));
  }
}

/** Déplace sans décrocher, si le navigateur sait le faire : une vidéo YouTube décrochée de la page recommence. */
const insert = (parent: Element, child: Element, next: Node | null = null) =>
  child.isConnected && "moveBefore" in parent ? parent.moveBefore(child, next) : parent.insertBefore(child, next);

export function openStage(stage: HTMLElement, scene: readonly ExcalidrawElement[], views: readonly View[], files: BinaryFiles, mediaUrl: string, dark: boolean) {
  const drawings = new Map<ExcalidrawElement, Promise<Pick<Drawn, "node" | "box" | "film">>>();
  const films = new Map<string, Promise<Film | undefined>>();
  const seeds = new Map<string, number>();
  let shown = new Map<string, Drawn>();
  let framing: Box | undefined;
  let last = 0;
  const passing = () => stage.getAnimations({ subtree: true }).filter((animation) => animation.id !== LOOP);

  async function openFilm(object: ExcalidrawElement): Promise<Film | undefined> {
    if (object.type === "embeddable") {
      const svg = await exportToSvg({ elements: [object as Parameters<typeof exportToSvg>[0]["elements"][0]], files: null, renderEmbeddables: true, skipInliningFonts: true });
      const page = svg.querySelector("iframe");
      if (!page?.src.startsWith("https://www.youtube.com/embed/")) return; // un autre site n'est jamais ouvert : il reste un lien
      page.setAttribute("sandbox", "allow-scripts allow-same-origin allow-presentation allow-popups");
      // YouTube refuse de lire sans l'adresse du site. Il ne reçoit que son début, sans le nom de la scène.
      return Object.assign(page, { title: "YouTube", src: `${page.src}&autoplay=1`, allow: "autoplay; encrypted-media", referrerPolicy: "strict-origin-when-cross-origin" });
    }
    if (object.type !== "image" || !isFilm(object.fileId)) return;
    const image = files[object.fileId]?.dataURL ?? "", src = `${mediaUrl}/${object.fileId}`;
    if (!object.fileId.endsWith(".gif")) return Object.assign(document.createElement("video"), { poster: image, preload: "auto", playsInline: true, src });
    const gif = new Image();
    gif.onerror = () => { gif.onerror = null; gif.src = image; }; // fichier absent : la première image reste
    gif.src = src;
    return gif;
  }

  /** Les copies liées d'un objet ont le même film : il continue pendant qu'elles se remplacent. */
  function filmOf({ key, object }: Piece) {
    const id = `${key} ${object.type === "image" ? object.fileId : object.link}`;
    if (!films.has(id)) films.set(id, openFilm(object));
    return films.get(id)!;
  }

  /** Met le film dans le cadre de sa pièce, et le lance si l'objet vient d'arriver. */
  function project({ film, node, elements, object }: Drawn, before?: Drawn) {
    if (!film) return;
    const { x, y, width, height, angle, opacity, roundness } = object;
    const [left, top] = getCommonBounds(elements);
    // shortcut: une vidéo recadrée dans l'éditeur se lit en entier, à corriger si le recadrage sert.
    Object.assign(film.style, {
      left: `${x - left}px`, top: `${y - top}px`, width: `${width}px`, height: `${height}px`,
      rotate: `${angle}rad`, scale: object.type === "image" ? object.scale.join(" ") : "none", opacity: opacity / 100,
      borderRadius: roundness ? `${Math.min(32, width / 4, height / 4)}px` : "0",
    });
    insert(node, film);
    if (film instanceof HTMLVideoElement && before?.film !== film) {
      film.currentTime = 0;
      film.play().catch(() => {}); // le navigateur peut refuser le son : la première image reste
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
    // Une copie n'a pas le même tremblé que son original. Ici elle le garde : seul ce qui change vraiment bouge.
    const seed = seeds.get(piece.key) ?? object.seed;
    seeds.set(piece.key, seed);
    const strokeStyle = effectOf(object) === "flow" && object.strokeStyle === "solid" ? { strokeStyle: "dashed" } : {};
    const svg = await exportToSvg({
      elements: piece.elements.map((element) => ({ ...element, ...strokeStyle, seed })) as Parameters<typeof exportToSvg>[0]["elements"],
      files,
      exportPadding: 0,
      skipInliningFonts: true, // la page a déjà les polices
      appState: { exportBackground: false, exportWithDarkMode: dark },
    });
    svg.removeAttribute("filter"); // le thème sombre est appliqué une seule fois, à toute la page (voir .player.dark)
    Object.assign(svg.style, at);
    if (object.type === "arrow") addLoop(svg, object);
    return { node: svg, box };
  }

  /** Chaque pièce est dessinée une seule fois, même si elle reste pendant plusieurs étapes. */
  const drawingOf = (view: View): Promise<Drawn[]> =>
    Promise.all(
      piecesOf(scene, view).map(async (piece) => {
        const [element] = piece.elements;
        if (!drawings.has(element)) drawings.set(element, draw(piece, view.frame));
        return { ...piece, ...(await drawings.get(element)!) };
      }),
    );

  /** Met le cadrage au centre de l'écran, aussi grand que possible. */
  function fit() {
    if (!framing) return "none";
    const { clientWidth, clientHeight } = stage.parentElement!;
    const zoom = Math.min(clientWidth / framing.width, clientHeight / framing.height) * 0.94;
    return (stage.style.transform = `scale(${zoom}) translate(${-framing.x - framing.width / 2}px, ${-framing.y - framing.height / 2}px)`);
  }

  async function show(index: number) {
    const turn = ++last;
    const { frame } = views[index];
    const pieces = await drawingOf(views[index]);
    if (turn !== last) return; // une autre étape a été demandée entre-temps
    const before = shown, first = !framing;
    shown = new Map(pieces.map((piece) => [piece.key, piece]));

    // Une animation en cours saute à sa fin, qui est l'état normal de chaque pièce.
    for (const animation of passing()) animation.cancel();
    const together = [...before.values(), ...pieces].map(({ node }) => node);
    for (const node of [...stage.children]) if (!together.includes(node as Drawn["node"])) node.remove();
    for (const node of together) insert(stage, node);
    for (const piece of pieces) project(piece, before.get(piece.key));
    const from = fit();
    framing = framingOf(scene, views[index]);
    Object.assign(stage.style, { width: `${frame.width}px`, height: `${frame.height}px` });
    const to = fit();
    // L'étape suivante est dessinée d'avance, une fois l'animation finie.
    const prepareNext = () => void (turn === last && views[index + 1] && drawingOf(views[index + 1]));
    if (first) return prepareNext();
    stage.animate({ transform: [from, to] }, TIMING);

    // Une pièce qui part garde son calque : juste au-dessus de celle qui la précédait.
    let below: Element | undefined;
    const entering = new Set(pieces);
    for (const old of before.values()) {
      const now = shown.get(old.key);
      if (now?.node === old.node) {
        entering.delete(now);
        below = now.node;
        continue; // le même objet, d'une étape à l'autre : rien ne bouge
      }
      // Une flèche qui change de forme est redessinée : la déformer fausserait son tracé.
      if (now && (now.object.type !== "arrow" || sameForm(old, now))) {
        entering.delete(now);
        change(old, now);
      } else {
        insert(stage, old.node, below ? below.nextSibling : stage.firstChild);
        leave(old);
      }
      below = now?.node ?? old.node;
    }
    const order = entranceOrder([...entering]);
    for (const piece of entering) enter(piece, (order.indexOf(piece.object) / order.length) * CASCADE);
    Promise.allSettled(passing().map((animation) => animation.finished)).then(prepareNext);
  }

  return { show, fit };
}
