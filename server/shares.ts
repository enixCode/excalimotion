// Les liens de lecture. Un jeton ouvre une seule scène, sans mot de passe, et ne permet que de la lire. Il ne donne pas la clé de l'espace.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

type Share = { space: string; scene: string };
type Shares = Record<string, Share>;

const fileIn = (root: string) => join(root, "shares.json");
const read = (root: string): Shares => (existsSync(fileIn(root)) ? JSON.parse(readFileSync(fileIn(root), "utf8")) : {});
function write(root: string, shares: Shares) {
  writeFileSync(`${fileIn(root)}.tmp`, JSON.stringify(shares, null, 2));
  renameSync(`${fileIn(root)}.tmp`, fileIn(root));
}
const isOf = (space: string, scene: string) => ([, share]: [string, Share]) => share.space === space && share.scene === scene;

/** Le jeton de la scène, le même tant que le partage dure. */
export function openShare(root: string, space: string, scene: string) {
  const shares = read(root);
  const known = Object.entries(shares).find(isOf(space, scene))?.[0];
  if (known) return known;
  const token = randomUUID();
  write(root, { ...shares, [token]: { space, scene } });
  return token;
}

/** Le lien ne marche plus. Un nouveau partage donnera un autre lien. */
export function closeShare(root: string, space: string, scene: string) {
  const ofScene = isOf(space, scene);
  write(root, Object.fromEntries(Object.entries(read(root)).filter((entry) => !ofScene(entry))));
}

export const findShare = (root: string, token: string) => new Map(Object.entries(read(root))).get(token);
export const sharedScenes = (root: string, space: string) => Object.values(read(root)).filter((share) => share.space === space).map(({ scene }) => scene);
