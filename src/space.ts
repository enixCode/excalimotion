// La clé de l'espace, gardée dans le localStorage de ce navigateur. Elle remplace un compte.
import type { Shared } from "./View.tsx";

const STORED = "excali-motion.key";

export type Space = { key: string; scenes: string[]; shared: string[] };

/** Le serveur demande le mot de passe de l'app. */
export class Locked extends Error {}
async function ask(url: string, init?: RequestInit) {
  const response = await fetch(url, init);
  if (response.status === 401) throw new Locked();
  return response;
}

async function read(key: string): Promise<Omit<Space, "key"> | undefined> {
  const response = await ask(`/api/spaces/${encodeURIComponent(key)}`);
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error("Le serveur ne répond pas. Recharge la page dans un instant.");
  return response.json();
}

/** L'espace de ce navigateur, créé à la première visite. undefined : la clé est connue, mais le dossier n'existe plus. */
export async function mySpace(): Promise<Space | undefined> {
  let key = localStorage.getItem(STORED);
  if (!key) {
    const response = await ask("/api/spaces", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    if (!response.ok) throw new Error("Le serveur ne peut pas créer ton espace. Recharge la page dans un instant.");
    key = ((await response.json()) as { key: string }).key;
    localStorage.setItem(STORED, key);
  }
  const found = await read(key);
  return found && { key, ...found };
}

export const forgetSpace = () => localStorage.removeItem(STORED);

// La partie après # reste dans le navigateur : le serveur et ses journaux ne la voient pas.
export const accessLink = (key: string) => `${location.origin}/open#${key}`;

/** Un lien de lecture ouvre une seule scène, sans le mot de passe et sans la clé de l'espace. */
export const readingLink = (token: string) => `${location.origin}/view#${token}`;
export async function readShared(token: string): Promise<Shared> {
  const url = `/api/shares/${encodeURIComponent(token)}`;
  const response = await fetch(url);
  if (response.status === 404) throw new Error("Ce lien de lecture ne marche pas. Vérifie qu'il est complet. Le partage est peut-être arrêté.");
  if (!response.ok) throw new Error("Le serveur ne répond pas. Recharge la page dans un instant.");
  return { ...((await response.json()) as Omit<Shared, "mediaUrl">), mediaUrl: `${url}/media` };
}

/** À taper une fois dans un terminal : Claude Code accède alors à cet espace, depuis tous ses projets. */
export const claudeCommand = (key: string) =>
  `claude mcp add --scope user --transport http excali-motion ${location.origin}/mcp --header "Authorization: Bearer ${key}"`;

/** Ouvre un lien d'accès : ce navigateur utilise désormais cet espace. */
export async function openAccessLink() {
  const key = location.hash.slice(1);
  if (!key || !(await read(key))) throw new Error("Ce lien d'accès n'ouvre aucun espace. Vérifie qu'il est complet.");
  const current = localStorage.getItem(STORED);
  if (current && current !== key) {
    const replace = confirm(`Ce navigateur utilise déjà un autre espace. Pour y revenir plus tard, copie d'abord son lien :\n\n${accessLink(current)}\n\nRemplacer cet espace ?`);
    if (!replace) return location.replace("/");
  }
  localStorage.setItem(STORED, key);
  location.replace("/");
}
