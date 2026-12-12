// The space key, kept in the localStorage of this browser. It replaces an account.
import type { Shared } from "./View.tsx";

const STORED = "excali-motion.key"; // the first name of the project: a new one would lose the space of every browser

export type Space = { key: string; scenes: string[]; shared: string[] };

/** The server asks for the password of the app. */
export class Locked extends Error {}
async function ask(url: string, init?: RequestInit) {
  const response = await fetch(url, init);
  if (response.status === 401) throw new Locked();
  return response;
}

async function read(key: string): Promise<Omit<Space, "key"> | undefined> {
  const response = await ask(`/api/spaces/${encodeURIComponent(key)}`);
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error("The server does not respond. Reload the page in a moment.");
  return response.json();
}

/** The space of this browser, created at the first visit. undefined: the key is known, but the folder no longer exists. */
export async function mySpace(): Promise<Space | undefined> {
  let key = localStorage.getItem(STORED);
  if (!key) {
    const response = await ask("/api/spaces", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    if (!response.ok) throw new Error("The server cannot create your space. Reload the page in a moment.");
    key = ((await response.json()) as { key: string }).key;
    localStorage.setItem(STORED, key);
  }
  const found = await read(key);
  return found && { key, ...found };
}

export const forgetSpace = () => localStorage.removeItem(STORED);

// The part after # stays in the browser: the server and its logs do not see it.
export const accessLink = (key: string) => `${location.origin}/open#${key}`;

/** A read-only link opens one single scene, without the password and without the space key. */
export const readingLink = (token: string) => `${location.origin}/view#${token}`;
/** The code to paste in the page of another site. A scene name contains nothing to escape (names.ts). */
export const embedCode = (token: string, scene: string, { width, height } = { width: 16, height: 9 }) =>
  `<iframe src="${readingLink(token)}" title="${scene}" loading="lazy" allow="autoplay; encrypted-media; fullscreen" style="width: 100%; aspect-ratio: ${Math.round(width)} / ${Math.round(height)}; border: 0"></iframe>`;
export async function readShared(token: string): Promise<Shared> {
  const url = `/api/shares/${encodeURIComponent(token)}`;
  const response = await fetch(url);
  if (response.status === 404) throw new Error("This read-only link does not work. Check that it is complete. The sharing may be stopped.");
  if (!response.ok) throw new Error("The server does not respond. Reload the page in a moment.");
  return { ...((await response.json()) as Omit<Shared, "mediaUrl">), mediaUrl: `${url}/media` };
}

export const mcpAddress = () => `${location.origin}/mcp`;

/** Type it once in a terminal: Claude Code then reaches this space, from all its projects. */
export const claudeCommand = (key: string) =>
  `claude mcp add --scope user --transport http excalimotion ${mcpAddress()} --header "Authorization: Bearer ${key}"`;

/** Paste it at the end of ~/.codex/config.toml. `codex mcp add` would need an environment variable, set in a different way on each system. */
export const codexConfig = (key: string) =>
  `[mcp_servers.excalimotion]\nurl = "${mcpAddress()}"\nhttp_headers = { Authorization = "Bearer ${key}" }\n`;

/** Opens an access link: this browser now uses this space. */
export async function openAccessLink() {
  const key = location.hash.slice(1);
  if (!key || !(await read(key))) throw new Error("This access link opens no space. Check that it is complete.");
  const current = localStorage.getItem(STORED);
  if (current && current !== key) {
    const replace = confirm(`This browser already uses another space. To come back to it later, copy its link first:\n\n${accessLink(current)}\n\nReplace this space?`);
    if (!replace) return location.replace("/");
  }
  localStorage.setItem(STORED, key);
  location.replace("/");
}
