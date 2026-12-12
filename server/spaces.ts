// Un espace est un dossier dont le nom est un UUID aléatoire. Connaître ce nom suffit pour y entrer.
import { randomUUID } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { takeRoom } from "./room.ts";

const KEY = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function createSpace(root: string) {
  const key = randomUUID();
  const demo = join(root, "demo.excalidraw");
  takeRoom(statSync(demo).size);
  mkdirSync(join(root, key));
  copyFileSync(demo, join(root, key, "demo.excalidraw"));
  return key;
}

/** Le dossier de l'espace, ou undefined si la clé n'existe pas. */
export function spaceFolder(root: string, key: string) {
  const folder = join(root, key);
  return KEY.test(key) && existsSync(folder) ? folder : undefined;
}

export const listScenes = (folder: string) =>
  readdirSync(folder)
    .filter((file) => file.endsWith(".excalidraw"))
    .map((file) => file.slice(0, -".excalidraw".length))
    .sort((a, b) => a.localeCompare(b, "fr", { numeric: true }));
