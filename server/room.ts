// The disk size that all spaces can use together. Without a limit, one person alone would fill the disk.
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { HTTPException } from "hono/http-exception";

export const ROOT = "spaces";
const MAX_GB = Number(process.env.MAX_DISK_GB || 10);
if (!(MAX_GB > 0)) throw new Error(`MAX_DISK_GB must be a number of GB, not "${process.env.MAX_DISK_GB}".`);

const sizeOf = (folder: string): number =>
  existsSync(folder) ? readdirSync(folder, { withFileTypes: true }).reduce((sum, entry) => {
    const path = join(folder, entry.name);
    return sum + (entry.isDirectory() ? sizeOf(path) : (statSync(path, { throwIfNoEntry: false })?.size ?? 0));
  }, 0) : 0;

let used: number | undefined;

/** To call before writing more bytes. The disk is measured at the start, then only when the limit seems reached: files may have been deleted. */
export function takeRoom(bytes: number) {
  if (used === undefined || used + bytes > MAX_GB * 1e9) used = sizeOf(ROOT);
  if (used + bytes > MAX_GB * 1e9) throw new HTTPException(507, { message: `No space left: all scenes and videos together are limited to ${MAX_GB} GB. Delete a scene, or raise MAX_DISK_GB.` });
  used += bytes;
}
