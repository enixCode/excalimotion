// The formats of a frame. Changing format keeps the longest side: going back to the first format gives back the first size.
type Size = { width: number; height: number };

export const FORMATS = [
  { name: "16:9", use: "computer", ratio: 16 / 9 },
  { name: "9:16", use: "phone", ratio: 9 / 16 },
  { name: "1:1", use: "square", ratio: 1 },
  { name: "4:3", use: "projector", ratio: 4 / 3 },
] as const;
export type Format = (typeof FORMATS)[number];

/** The format of a size, within 1%: a frame drawn by hand is rarely exact. */
export const formatOf = ({ width, height }: Size) => FORMATS.find(({ ratio }) => Math.abs(width / height / ratio - 1) < 0.01);

export function sizeIn({ ratio }: Format, { width, height }: Size): Size {
  const side = Math.round(Math.max(width, height));
  return ratio >= 1 ? { width: side, height: Math.round(side / ratio) } : { width: Math.round(side * ratio), height: side };
}
