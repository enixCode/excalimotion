// La place que tous les espaces peuvent prendre ensemble. Sans limite, une seule personne remplirait le disque.
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { HTTPException } from "hono/http-exception";

export const ROOT = "spaces";
const MAX_GB = Number(process.env.MAX_DISK_GB || 10);
if (!(MAX_GB > 0)) throw new Error(`MAX_DISK_GB doit être un nombre de Go, pas « ${process.env.MAX_DISK_GB} ».`);

const sizeOf = (folder: string): number =>
  existsSync(folder) ? readdirSync(folder, { withFileTypes: true }).reduce((sum, entry) => {
    const path = join(folder, entry.name);
    return sum + (entry.isDirectory() ? sizeOf(path) : (statSync(path, { throwIfNoEntry: false })?.size ?? 0));
  }, 0) : 0;

let used: number | undefined;

/** À appeler avant d'écrire des octets de plus. Le disque est mesuré au départ, puis seulement quand la limite semble atteinte : des fichiers ont pu être supprimés. */
export function takeRoom(bytes: number) {
  if (used === undefined || used + bytes > MAX_GB * 1e9) used = sizeOf(ROOT);
  if (used + bytes > MAX_GB * 1e9) throw new HTTPException(507, { message: `Plus de place : toutes les scènes et vidéos réunies sont limitées à ${MAX_GB} Go. Supprime une scène, ou augmente MAX_DISK_GB.` });
  used += bytes;
}
