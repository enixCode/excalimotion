// Les formats d'une frame. Changer de format garde le plus grand côté : revenir au premier format rend la première taille.
type Size = { width: number; height: number };

export const FORMATS = [
  { name: "16:9", use: "ordinateur", ratio: 16 / 9 },
  { name: "9:16", use: "téléphone", ratio: 9 / 16 },
  { name: "1:1", use: "carré", ratio: 1 },
  { name: "4:3", use: "projecteur", ratio: 4 / 3 },
] as const;
export type Format = (typeof FORMATS)[number];

/** Le format d'une taille, à 1 % près : une frame tracée à la main tombe rarement juste. */
export const formatOf = ({ width, height }: Size) => FORMATS.find(({ ratio }) => Math.abs(width / height / ratio - 1) < 0.01);

export function sizeIn({ ratio }: Format, { width, height }: Size): Size {
  const side = Math.round(Math.max(width, height));
  return ratio >= 1 ? { width: side, height: Math.round(side / ratio) } : { width: Math.round(side * ratio), height: side };
}
