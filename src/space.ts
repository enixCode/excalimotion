// La clé de l'espace, gardée dans le localStorage de ce navigateur. Elle remplace le compte et le mot de passe.
const STORED = "excali-motion.key";

export type Space = { key: string; scenes: string[] };

async function read(key: string): Promise<string[] | undefined> {
  const response = await fetch(`/api/spaces/${encodeURIComponent(key)}`);
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error("Le serveur ne répond pas. Recharge la page dans un instant.");
  return response.json();
}

/** L'espace de ce navigateur, créé à la première visite. undefined : la clé est connue, mais le dossier n'existe plus. */
export async function mySpace(): Promise<Space | undefined> {
  let key = localStorage.getItem(STORED);
  if (!key) {
    const response = await fetch("/api/spaces", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    if (!response.ok) throw new Error("Le serveur ne peut pas créer ton espace. Recharge la page dans un instant.");
    key = ((await response.json()) as { key: string }).key;
    localStorage.setItem(STORED, key);
  }
  const scenes = await read(key);
  return scenes && { key, scenes };
}

export const forgetSpace = () => localStorage.removeItem(STORED);

// La partie après # reste dans le navigateur : le serveur et ses journaux ne la voient pas.
export const accessLink = (key: string) => `${location.origin}/open#${key}`;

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
