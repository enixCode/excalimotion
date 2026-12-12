// Les outils de Claude Code. Lire se fait ici, modifier et dessiner se font dans un onglet ouvert (voir jobs.ts).
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { GRID_RULE } from "./grid.ts";
import { ask } from "./jobs.ts";
import { NAME_RULE, validName } from "./names.ts";
import { Change, sceneIn } from "./scenes.ts";
import { shorten, shortScene } from "./short.ts";
import { listScenes } from "./spaces.ts";

const Item = z.object({
  id: z.string().min(1).describe("An id of the scene: that element is modified, and the fields you omit keep their value. Any other id: a new element is added with this id."),
  type: z.enum(["frame", "rectangle", "ellipse", "diamond", "text", "arrow"]).optional().describe("Required for a new element."),
  frame: z.string().optional().describe("Id or name of the frame that holds the element."),
  name: z.string().optional().describe("Frames only. Frames play in the order of their names: 01, 02, 03."),
  key: z.string().optional().describe("Same key in two frames = same object: the animation moves it from one frame to the next. Without a key, the text is compared."),
  text: z.string().optional().describe("The text, or the label centered in a shape or on an arrow. An empty string removes a label."),
  x: z.number().optional().describe("Left edge, relative to the frame if there is one. For an arrow, its start."),
  y: z.number().optional().describe("Top edge, relative to the frame if there is one. For an arrow, its start."),
  width: z.number().optional().describe("Omit it for a new shape to fit its text. For an arrow, horizontal distance to its end. Ignored for a text."),
  height: z.number().optional().describe("Same rules as width."),
  from: z.string().optional().describe("Arrows only. Id of the element where the arrow starts. Its position is then computed and follows the element."),
  to: z.string().optional().describe("Arrows only. Id of the element where the arrow ends."),
  fontSize: z.number().positive().optional().describe("20 by default."),
  strokeColor: z.string().optional().describe("Line and text color, such as #1971c2."),
  backgroundColor: z.string().optional().describe("Fill color, such as #a5d8ff, or transparent."),
  strokeStyle: z.enum(["solid", "dashed", "dotted"]).optional(),
  opacity: z.number().min(0).max(100).optional(),
});
const Edit = z.object({
  set: z.array(Item).default([]).describe("Elements to add or modify."),
  remove: z.array(z.string()).default([]).describe("Ids to remove. Removing a frame removes its elements."),
});
export type Item = z.infer<typeof Item>;
export type Edit = z.infer<typeof Edit>;

const scene = z.string().refine(validName, NAME_RULE).describe("Name of the scene, as given by list_scenes.");
const reply = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data) }] });

function toolsFor(folder: string, origin: string) {
  const server = new McpServer(
    { name: "excali-motion", version: "0.1.0" },
    { instructions: `Excalidraw scenes of the user. A scene holds frames, and each frame is one step of an animation. The user sees your edits live and can undo them. After an edit, check the result with view_scene. ${GRID_RULE}` },
  );
  const tabsOf = (name: string) => {
    const { tabs } = sceneIn(folder, name);
    if (!tabs.size) throw new Error(`Ask the user to open ${origin}/edit/${encodeURIComponent(name)} in a browser, then try again: only an open tab can measure text and draw.`);
    return tabs;
  };

  server.registerTool(
    "list_scenes",
    { description: "List the scenes of the user and the frames of each scene.", annotations: { readOnlyHint: true } },
    async () =>
      reply(
        listScenes(folder).map((name) => {
          try {
            return { name, frames: shortScene(sceneIn(folder, name).read()).frames.map((frame) => frame.name) };
          } catch (error) {
            return { name, error: (error as Error).message };
          }
        }),
      ),
  );

  server.registerTool(
    "read_scene",
    {
      description: "Read the elements of a scene, or of one frame. Positions are relative to the frame, in pixels.",
      inputSchema: z.object({ scene, frame: z.string().optional().describe("Id or name of one frame. Omit it to read the whole scene.") }),
      annotations: { readOnlyHint: true },
    },
    async ({ scene, frame }) => reply(shortScene(sceneIn(folder, scene).read(), frame)),
  );

  server.registerTool(
    "edit_scene",
    {
      description: "Add, modify or remove shapes, texts, arrows and frames. All changes apply together, or none if one is wrong. Use arrows with from and to instead of coordinates.",
      inputSchema: Edit.extend({ scene }),
    },
    async ({ scene, ...edit }) => {
      const tabs = tabsOf(scene);
      sceneIn(folder, scene).apply(Change.parse({ elements: await ask(tabs, { type: "edit", edit }) }), "tool");
      const now = new Map(sceneIn(folder, scene).read().map((element) => [element.id, element]));
      return reply({ set: edit.set.flatMap(({ id }) => now.get(id) ?? []).map((element) => shorten(element, now)), removed: edit.remove });
    },
  );

  server.registerTool(
    "view_scene",
    {
      description: "See a frame, or the whole scene, as an image.",
      inputSchema: z.object({ scene, frame: z.string().optional().describe("Id or name of one frame. Omit it to see the whole scene.") }),
      annotations: { readOnlyHint: true },
    },
    async ({ scene, frame }) => ({
      content: [{ type: "image" as const, mimeType: "image/png", data: z.string().parse(await ask(tabsOf(scene), { type: "image", frame })) }],
    }),
  );
  return server;
}

const handler = createMcpHandler(({ authInfo, requestInfo }) => toolsFor(authInfo!.extra!.folder as string, new URL(requestInfo!.url).origin));

/** Répond à Claude Code pour un espace dont la clé est déjà vérifiée. */
export const serveMcp = (request: Request, key: string, folder: string) =>
  handler.fetch(request, { authInfo: { token: key, clientId: "claude-code", scopes: [], extra: { folder } } });
