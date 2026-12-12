// L'API derrière nginx : les espaces et leurs scènes. Les fichiers et la fusion sont dans scenes.ts.
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { type Context, Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { streamSSE } from "hono/streaming";
import { createSpace, listScenes, spaceFolder } from "./spaces.ts";
import { NAME_RULE, validName } from "./names.ts";
import { Change, Scene, type Tab } from "./scenes.ts";

const ROOT = "spaces";
const scenes = new Map<string, Scene>();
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
  const path = join(folder, `${name}.excalidraw`);
  const id = path.toLowerCase(); // sous Windows, « LLM » et « llm » sont le même fichier
  if (!scenes.has(id)) scenes.set(id, new Scene(path));
  return scenes.get(id)!;
}

const app = new Hono();

// Un navigateur n'envoie pas de JSON à un autre site sans sa permission, que nous ne donnons jamais.
app.use("*", async (c, next) => {
  if (c.req.method === "POST" && !c.req.header("content-type")?.startsWith("application/json")) {
    throw new HTTPException(415, { message: "Le corps de la demande doit être du JSON." });
  }
  await next();
});

app.post("/api/spaces", (c) => c.json({ key: createSpace(ROOT) }, 201));

app.get("/api/spaces/:key", (c) => c.json(listScenes(folderOf(c))));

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
  scene.apply(change.data, tabs.get(c.req.query("tab") ?? ""));
  return c.body(null, 204);
});

app.onError((error, c) => {
  if (error instanceof HTTPException) return c.text(error.message, error.status);
  console.error(error);
  return c.text(error.message, 500);
});

serve({ fetch: app.fetch, port: 3000 }, () => console.log("excali-motion : serveur prêt"));
