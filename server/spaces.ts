// A space is a folder whose name is a random UUID. Knowing this name is enough to enter it.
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

/** The folder of the space, or undefined if the key does not exist. */
export function spaceFolder(root: string, key: string) {
  const folder = join(root, key);
  return KEY.test(key) && existsSync(folder) ? folder : undefined;
}

export const listScenes = (folder: string) =>
  readdirSync(folder)
    .filter((file) => file.endsWith(".excalidraw"))
    .map((file) => file.slice(0, -".excalidraw".length))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
