// The files uploaded to a space, in its media/ folder. A scene keeps only their name and first image.
// The server never opens them and downloads nothing: only the browser reads them.
// shortcut: a file removed from a scene stays on the disk until the scene is deleted, because Ctrl+Z can put it back. Clean it up if space often runs out.
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, renameSync, rmSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { FILES } from "./names.ts";
import { takeRoom } from "./room.ts";

/** Writes the file as it arrives, without keeping it in memory, and returns its name. The same file always has the same name. */
export async function saveMedia(folder: string, type: string, body: AsyncIterable<Uint8Array>) {
  const media = join(folder, "media");
  mkdirSync(media, { recursive: true });
  const temporary = join(media, `${randomUUID()}.tmp`);
  const hash = createHash("sha256");
  async function* hashed() {
    for await (const chunk of body) {
      takeRoom(chunk.length);
      hash.update(chunk);
      yield chunk;
    }
  }
  try {
    // writeFile creates the file before it reads the upload: an upload cut at once is therefore deleted.
    await writeFile(temporary, hashed());
    const name = `${hash.digest("hex").slice(0, 16)}.${FILES.get(type)}`;
    renameSync(temporary, join(media, name));
    return name;
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

const uploads = new Map<string, string>();

/** An upload address for Claude, valid for ten minutes. It does not give the space key and does not allow reading anything. */
export function openUpload(folder: string) {
  const id = randomUUID();
  uploads.set(id, folder);
  setTimeout(() => uploads.delete(id), 10 * 60_000).unref();
  return id;
}
export const uploadFolder = (id: string) => uploads.get(id);
