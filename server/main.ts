// L'API derrière nginx : les espaces et leurs scènes. Les fichiers et la fusion sont dans scenes.ts.
import { randomUUID } from "node:crypto";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { type Context, Hono, type Next } from "hono";
import { getSignedCookie, setSignedCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { streamSSE } from "hono/streaming";
import { timingSafeEqual } from "hono/utils/buffer";
import { getMimeType } from "hono/utils/mime";
import { Answer, answerJob } from "./jobs.ts";
import { serveMcp } from "./mcp.ts";
import { saveMedia, uploadFolder } from "./media.ts";
import { FILES, isFile, NAME_RULE, validName } from "./names.ts";
import { Change, deleteScene, sceneIn, type Tab } from "./scenes.ts";
import { ROOT } from "./room.ts";
import { closeShare, findShare, openShare, sharedScenes } from "./shares.ts";
import { createSpace, listScenes, spaceFolder } from "./spaces.ts";

/** Le mot de passe de toute l'app. Vide : elle s'ouvre sans. */
const PASSWORD = process.env.APP_PASSWORD ?? "";
const SESSION = "session";
const SESSION_SECONDS = 30 * 24 * 3600;
const tabs = new Map<string, Tab>();

function folderOf(c: Context) {
  const folder = spaceFolder(ROOT, c.req.param("key")!);
  if (!folder) throw new HTTPException(404, { message: "Cet espace n'existe pas." });
  return folder;
}

function sceneOf(c: Context) {
  const name = c.req.param("scene")!;
  const folder = folderOf(c);
  if (!validName(name)) throw new HTTPException(400, { message: NAME_RULE });
  return sceneIn(folder, name);
}

export const app = new Hono();

async function receive(c: Context, folder: string, type = "") {
  if (!FILES.has(type) || !c.req.raw.body) throw new HTTPException(415, { message: "Il faut un fichier MP4, WebM, GIF, PNG, JPEG ou WebP." });
  return c.text(await saveMedia(folder, type, c.req.raw.body), 201);
}

// serveStatic envoie aussi une partie de fichier à la fois : sans cela, un navigateur ne peut pas se déplacer dans une vidéo.
function sendMedia(c: Context, next: Next, folder: string, name: string) {
  if (!isFile(name)) throw new HTTPException(404, { message: "Ce fichier n'existe pas." });
  c.header("cache-control", "private, max-age=31536000, immutable"); // le nom change avec le contenu
  c.header("x-content-type-options", "nosniff"); // une page web renommée en .mp4 ne s'ouvre jamais comme une page
  return serveStatic({ root: `${folder}/media`, rewriteRequestPath: () => `/${name}` })(c, next);
}

// Un navigateur n'envoie ni JSON ni vidéo à un autre site sans sa permission, que nous ne donnons jamais.
app.use("*", async (c, next) => {
  const type = c.req.header("content-type") ?? "";
  if (c.req.method === "POST" && !type.startsWith("application/json") && !FILES.has(type)) {
    throw new HTTPException(415, { message: "Le corps de la demande doit être du JSON ou un fichier accepté." });
  }
  await next();
});

// ---------- sans mot de passe ----------

app.post("/api/login", async (c) => {
  const { password } = await c.req.json<{ password?: unknown }>();
  if (!PASSWORD || !(await timingSafeEqual(String(password), PASSWORD))) throw new HTTPException(401, { message: "Ce mot de passe n'est pas le bon." });
  const secure = c.req.header("x-forwarded-proto") === "https";
  // Signé avec le mot de passe : le changer ferme toutes les sessions.
  await setSignedCookie(c, SESSION, String(Date.now() + SESSION_SECONDS * 1000), PASSWORD, { httpOnly: true, sameSite: "Lax", secure, path: "/", maxAge: SESSION_SECONDS });
  return c.body(null, 204);
});

// L'adresse donnée à Claude par upload_url. « curl -T fichier » y ajoute le nom du fichier, donc son type.
app.put("/api/uploads/:id/:name", (c) => {
  const folder = uploadFolder(c.req.param("id"));
  if (!folder) throw new HTTPException(404, { message: "Upload address expired: call upload_url again." });
  return receive(c, folder, getMimeType(c.req.param("name").toLowerCase()));
});

function shareOf(c: Context) {
  const share = findShare(ROOT, c.req.param("token")!);
  const folder = share && spaceFolder(ROOT, share.space);
  if (!folder) throw new HTTPException(404, { message: "Ce partage n'existe pas." });
  return { name: share.scene, folder, content: sceneIn(folder, share.scene).content() };
}

app.get("/api/shares/:token", (c) => {
  const { name, content } = shareOf(c);
  return c.json({ name, ...content });
});

app.get("/api/shares/:token/media/:name", (c, next) => {
  const { folder, content } = shareOf(c);
  const name = c.req.param("name");
  if (!content.elements.some(({ fileId }) => fileId === name)) throw new HTTPException(404, { message: "Ce fichier n'existe pas." });
  return sendMedia(c, next, folder, name);
});

// ---------- avec le mot de passe ----------

app.use("/api/*", async (c, next) => {
  const until = PASSWORD ? await getSignedCookie(c, PASSWORD, SESSION) : Infinity;
  if (!(Number(until) > Date.now())) throw new HTTPException(401, { message: "Il faut le mot de passe : ouvre l'app dans un autre onglet pour l'entrer." });
  await next();
});

app.post("/api/spaces", (c) => c.json({ key: createSpace(ROOT) }, 201));

app.get("/api/spaces/:key", (c) => c.json({ scenes: listScenes(folderOf(c)), shared: sharedScenes(ROOT, c.req.param("key")) }));

app.post("/api/spaces/:key/media", (c) => receive(c, folderOf(c), c.req.header("content-type")));

app.get("/api/spaces/:key/media/:name", (c, next) => sendMedia(c, next, folderOf(c), c.req.param("name")));

app.post("/api/spaces/:key/:scene/share", (c) => {
  sceneOf(c);
  return c.json({ token: openShare(ROOT, c.req.param("key"), c.req.param("scene")) });
});
app.delete("/api/spaces/:key/:scene/share", (c) => {
  sceneOf(c);
  closeShare(ROOT, c.req.param("key"), c.req.param("scene"));
  return c.body(null, 204);
});

app.delete("/api/spaces/:key/:scene", (c) => {
  const folder = folderOf(c);
  const name = c.req.param("scene");
  if (!validName(name)) throw new HTTPException(400, { message: NAME_RULE });
  closeShare(ROOT, c.req.param("key"), name);
  deleteScene(folder, name);
  return c.body(null, 204);
});

app.get("/api/spaces/:key/:scene/events", (c) => {
  const scene = sceneOf(c);
  return streamSSE(c, async (stream) => {
    const closed = new Promise<void>((resolve) => stream.onAbort(resolve));
    const id = randomUUID();
    const tab: Tab = (event, data) => void stream.writeSSE({ event, data: JSON.stringify(data) });
    tab("tab", id);
    let leave: () => void;
    try {
      leave = scene.join(tab);
    } catch (error) {
      tab("problem", (error as Error).message);
      return; // l'onglet se reconnecte tout seul quelques secondes plus tard
    }
    tabs.set(id, tab);
    await closed;
    tabs.delete(id);
    leave();
  });
});

app.post("/api/spaces/:key/:scene/changes", async (c) => {
  const scene = sceneOf(c);
  const change = Change.safeParse(await c.req.json());
  if (!change.success) throw new HTTPException(400, { message: "Modification illisible." });
  scene.apply(change.data, "tab", tabs.get(c.req.query("tab") ?? ""));
  return c.body(null, 204);
});

app.post("/api/jobs/:id", async (c) => {
  const answer = Answer.safeParse(await c.req.json());
  if (!answer.success) throw new HTTPException(400, { message: "Réponse illisible." });
  answerJob(c.req.param("id"), answer.data);
  return c.body(null, 204);
});

app.all("/mcp", (c) => {
  const key = c.req.header("authorization")?.replace(/^Bearer /i, "") ?? "";
  const folder = spaceFolder(ROOT, key);
  if (!folder) throw new HTTPException(401, { message: "Unknown space key. In the editor, use the menu to copy the Claude Code command again." });
  return serveMcp(c.req.raw, key, folder);
});

app.onError((error, c) => {
  if (error instanceof HTTPException) return c.text(error.message, error.status);
  console.error(error);
  return c.text(error.message, 500);
});

if (import.meta.main) serve({ fetch: app.fetch, port: 3000 }, () => console.log("excali-motion : serveur prêt"));
