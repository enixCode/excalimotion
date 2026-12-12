// Les fichiers envoyés dans un espace, dans son dossier media/. Une scène n'en garde que le nom et la première image.
// Le serveur ne les ouvre jamais et ne télécharge rien : seul le navigateur les lit.
// shortcut: un fichier retiré d'une scène reste sur le disque jusqu'à la suppression de la scène, car Ctrl+Z peut le remettre. À nettoyer si la place manque souvent.
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, renameSync, rmSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { FILES } from "./names.ts";
import { takeRoom } from "./room.ts";

/** Écrit le fichier au fur et à mesure, sans le garder en mémoire, et renvoie son nom. Le même fichier a toujours le même nom. */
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
    // writeFile crée le fichier avant de lire l'envoi : un envoi coupé aussitôt est donc bien effacé.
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

/** Une adresse d'envoi pour Claude, valable dix minutes. Elle ne donne pas la clé de l'espace et ne permet de rien lire. */
export function openUpload(folder: string) {
  const id = randomUUID();
  uploads.set(id, folder);
  setTimeout(() => uploads.delete(id), 10 * 60_000).unref();
  return id;
}
export const uploadFolder = (id: string) => uploads.get(id);
