// The read-only links. A token opens one scene only, without a password, and allows only reading it. It does not give the space key.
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

/** The token of the scene, the same while the share lasts. */
export function openShare(root: string, space: string, scene: string) {
  const shares = read(root);
  const known = Object.entries(shares).find(isOf(space, scene))?.[0];
  if (known) return known;
  const token = randomUUID();
  write(root, { ...shares, [token]: { space, scene } });
  return token;
}

/** The link stops working. A new share gives another link. */
export function closeShare(root: string, space: string, scene: string) {
  const ofScene = isOf(space, scene);
  write(root, Object.fromEntries(Object.entries(read(root)).filter((entry) => !ofScene(entry))));
}

export const findShare = (root: string, token: string) => new Map(Object.entries(read(root))).get(token);
export const sharedScenes = (root: string, space: string) => Object.values(read(root)).filter((share) => share.space === space).map(({ scene }) => scene);
