// The API behind nginx: spaces and their scenes. Files and merging are in scenes.ts.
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

/** The password of the whole app. Empty: it opens without one. */
const PASSWORD = process.env.APP_PASSWORD ?? "";
const SESSION = "session";
const SESSION_SECONDS = 30 * 24 * 3600;
const tabs = new Map<string, Tab>();

function folderOf(c: Context) {
  const folder = spaceFolder(ROOT, c.req.param("key")!);
  if (!folder) throw new HTTPException(404, { message: "This space does not exist." });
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
  if (!FILES.has(type) || !c.req.raw.body) throw new HTTPException(415, { message: "A MP4, WebM, GIF, PNG, JPEG or WebP file is required." });
  return c.text(await saveMedia(folder, type, c.req.raw.body), 201);
}

// serveStatic also sends one part of a file at a time: without it, a browser cannot seek in a video.
function sendMedia(c: Context, next: Next, folder: string, name: string) {
  if (!isFile(name)) throw new HTTPException(404, { message: "This file does not exist." });
  c.header("cache-control", "private, max-age=31536000, immutable"); // the name changes with the content
  c.header("x-content-type-options", "nosniff"); // a web page renamed to .mp4 never opens as a page
  return serveStatic({ root: `${folder}/media`, rewriteRequestPath: () => `/${name}` })(c, next);
}

// A browser sends neither JSON nor video to another site without its permission, which we never give.
app.use("*", async (c, next) => {
  const type = c.req.header("content-type") ?? "";
  if (c.req.method === "POST" && !type.startsWith("application/json") && !FILES.has(type)) {
    throw new HTTPException(415, { message: "The request body must be JSON or an accepted file." });
  }
  await next();
});

// ---------- without password ----------

app.post("/api/login", async (c) => {
  const { password } = await c.req.json<{ password?: unknown }>();
  if (!PASSWORD || !(await timingSafeEqual(String(password), PASSWORD))) throw new HTTPException(401, { message: "This password is wrong." });
  const secure = c.req.header("x-forwarded-proto") === "https";
  // Signed with the password: changing it closes all sessions.
  await setSignedCookie(c, SESSION, String(Date.now() + SESSION_SECONDS * 1000), PASSWORD, { httpOnly: true, sameSite: "Lax", secure, path: "/", maxAge: SESSION_SECONDS });
  return c.body(null, 204);
});

// The address that upload_url gives to Claude. "curl -T file" adds the file name to it, so its type.
app.put("/api/uploads/:id/:name", (c) => {
  const folder = uploadFolder(c.req.param("id"));
  if (!folder) throw new HTTPException(404, { message: "Upload address expired: call upload_url again." });
  return receive(c, folder, getMimeType(c.req.param("name").toLowerCase()));
});

function shareOf(c: Context) {
  const share = findShare(ROOT, c.req.param("token")!);
  const folder = share && spaceFolder(ROOT, share.space);
  if (!folder) throw new HTTPException(404, { message: "This share does not exist." });
  return { name: share.scene, folder, content: sceneIn(folder, share.scene).content() };
}

app.get("/api/shares/:token", (c) => {
  const { name, content } = shareOf(c);
  return c.json({ name, ...content });
});

app.get("/api/shares/:token/media/:name", (c, next) => {
  const { folder, content } = shareOf(c);
  const name = c.req.param("name");
  if (!content.elements.some(({ fileId }) => fileId === name)) throw new HTTPException(404, { message: "This file does not exist." });
  return sendMedia(c, next, folder, name);
});

// ---------- with password ----------

app.use("/api/*", async (c, next) => {
  const until = PASSWORD ? await getSignedCookie(c, PASSWORD, SESSION) : Infinity;
  if (!(Number(until) > Date.now())) throw new HTTPException(401, { message: "The password is required: open the app in another tab to enter it." });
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
      return; // the tab reconnects by itself a few seconds later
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
  if (!change.success) throw new HTTPException(400, { message: "Unreadable change." });
  scene.apply(change.data, "tab", tabs.get(c.req.query("tab") ?? ""));
  return c.body(null, 204);
});

app.post("/api/jobs/:id", async (c) => {
  const answer = Answer.safeParse(await c.req.json());
  if (!answer.success) throw new HTTPException(400, { message: "Unreadable answer." });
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

if (import.meta.main) serve({ fetch: app.fetch, port: 3000 }, () => console.log("excalimotion: server ready"));
