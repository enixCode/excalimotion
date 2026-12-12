// Les outils de Claude Code. Lire se fait ici, modifier et dessiner se font dans un onglet ouvert (voir jobs.ts).
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { misplaced } from "./check.ts";
import { GRID_RULE } from "./grid.ts";
import { ask } from "./jobs.ts";
import { NAME_RULE, validName } from "./names.ts";
import { Change, sceneIn } from "./scenes.ts";
import { computed, describeScene, framesOf } from "./short.ts";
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
const reply = (text: string) => ({ content: [{ type: "text" as const, text }] });

function toolsFor(folder: string, origin: string) {
  const server = new McpServer(
    { name: "excali-motion", version: "0.1.0" },
    { instructions: `Excalidraw scenes of the user. A scene holds frames, and each frame is one step of an animation. The user sees your edits live and can undo them. After an edit, fix the warnings of edit_scene, unless the user asked for that placement. An image costs many tokens: use view_scene only if the user asks, or for a crowded frame, a photo or a freehand drawing. ${GRID_RULE}` },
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
        listScenes(folder)
          .map((name) => {
            try {
              return `${name}: ${framesOf(sceneIn(folder, name).read()).map((frame) => JSON.stringify(frame.name ?? frame.id)).join(", ") || "no frame"}`;
            } catch (error) {
              return `${name}: ${(error as Error).message}`;
            }
          })
          .join("\n") || "No scene.",
      ),
  );

  server.registerTool(
    "read_scene",
    {
      description: "Read the elements of one frame, one per line: id, type, text, x,y, widthxheight, then the same fields as edit_scene. Positions are relative to the frame, in pixels.",
      inputSchema: z.object({ scene, frame: z.string().optional().describe("Id or name of one frame. Omit it to get only the texts of each frame, and the elements outside frames.") }),
      annotations: { readOnlyHint: true },
    },
    async ({ scene, frame }) => reply(describeScene(sceneIn(folder, scene).read(), frame)),
  );

  server.registerTool(
    "edit_scene",
    {
      description: "Add, modify or remove shapes, texts, arrows and frames. All changes apply together, or none if one is wrong. Use arrows with from and to instead of coordinates. The reply gives only what the editor computed, such as a size that fits a text, and warnings about misplaced elements.",
      inputSchema: Edit.extend({ scene }),
    },
    async ({ scene, ...edit }) => {
      const tabs = tabsOf(scene);
      const byId = () => new Map(sceneIn(folder, scene).read().map((element) => [element.id, element]));
      const before = byId();
      sceneIn(folder, scene).apply(Change.parse({ elements: await ask(tabs, { type: "edit", edit }) }), "tool");
      const now = byId();
      const warnings = misplaced([...now.values()], edit.set.map(({ id }) => id));
      return reply(["Done.", ...edit.set.flatMap((item) => computed(item, before, now)), ...warnings.map((warning) => `Warning: ${warning}`)].join("\n"));
    },
  );

  server.registerTool(
    "view_scene",
    {
      description: "See a frame, or the whole scene, as an image. Rarely needed: edit_scene already warns about misplaced elements.",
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
