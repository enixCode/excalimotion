// La grille numérotée des frames : A, B, C… puis 1, 2, 3…, comme sur une carte. L'utilisateur et Claude voient la même.
export const CELL = 40;

export const GRID_RULE = `When the user names a cell such as C4, it is a cell of the numbered grid of a frame: ${CELL} px cells, column A starts at x 0 and row 1 at y 0, so C4 starts at x ${2 * CELL}, y ${3 * CELL}.`;

/** 0 donne A, 25 donne Z, 26 donne AA. */
export const column = (index: number): string => (index < 26 ? "" : column(Math.floor(index / 26) - 1)) + String.fromCharCode(65 + (index % 26));

/** La grille d'une frame, en image SVG. */
export function gridImage(width: number, height: number, fontSize = 11) {
  const across = Array.from({ length: Math.ceil(width / CELL) }, (_, i) => i);
  const down = Array.from({ length: Math.ceil(height / CELL) }, (_, i) => i);
  const lines = [...across.map((i) => `M${i * CELL} 0V${height}`), ...down.map((i) => `M0 ${i * CELL}H${width}`)].join("");
  const label = (x: number, y: number, text: string | number) => `<text x="${x}" y="${y}">${text}</text>`;
  // Le contour des lettres reste lisible sur un fond clair, sombre ou coloré.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><path d="${lines}" stroke="#1971c2" stroke-opacity=".35" fill="none"/><g font-family="sans-serif" font-size="${fontSize}" font-weight="700" text-anchor="middle" dominant-baseline="central" fill="#1971c2" stroke="#fff" stroke-width="${fontSize / 4}" paint-order="stroke">${across.map((i) => label(i * CELL + Math.max(CELL / 2, fontSize * 1.3), fontSize * 0.7, column(i))).join("")}${down.map((i) => label(fontSize * 0.7, (i + 0.5) * CELL, i + 1)).join("")}</g></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
