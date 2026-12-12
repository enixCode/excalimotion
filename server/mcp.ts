// The tools of Claude Code. Reading happens here, editing and drawing happen in an open tab (see jobs.ts).
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { misplaced } from "./check.ts";
import { ask } from "./jobs.ts";
import { openUpload } from "./media.ts";
import { isFile, NAME_RULE, validName } from "./names.ts";
import { Change, sceneIn } from "./scenes.ts";
import { computed, describeScene, EFFECTS, framesOf } from "./short.ts";
import { listScenes } from "./spaces.ts";

const Item = z.object({
  id: z.string().min(1).describe("An id of the scene: that element is modified, and the fields you omit keep their value. Any other id: a new element is added with this id."),
  type: z.enum(["frame", "rectangle", "ellipse", "diamond", "text", "arrow", "image", "embeddable"]).optional().describe("Required for a new element."),
  frame: z.string().optional().describe("Id or name of the frame that holds the element."),
  name: z.string().optional().describe("Frames only. Frames play in the order of their names: 01, 02, 03. The name can end with the timing of the animation in this frame, such as 03 Role [1200ms easeOut]: 0 to 10000 ms (700 by default), then linear, easeIn, easeOut or easeInOut. Use it only if the user asks for a speed."),
  key: z.string().optional().describe("Same key in two frames = same object: the animation moves it from one frame to the next. Without a key, it fades in and out. An empty string removes the link."),
  step: z.number().int().min(1).max(99).optional().describe("The step of its frame where the element appears, 1 by default. The user clicks through the steps of a frame, then goes to the next frame. To move, resize or recolor an element inside its frame, add a second element with the same key and frame, at its new place and at a later step: it replaces the first one, which slides to it. Do the same for the arrows bound to it."),
  until: z.number().int().min(0).max(99).optional().describe("The last step of its frame where the element is visible. Without it, the element stays until the last step. 0 removes it."),
  effect: z.enum(EFFECTS).optional().describe("Arrows only. draw: traced from start to end (default). fade: fades in, for a secondary link. flow: moving dashes, for a continuous stream. dot: a dot runs along it, for something that travels."),
  file: z.string().refine(isFile, "Use a name given by upload_url.").optional().describe("Images only. A name given by upload_url: a picture, a GIF (loops) or a video (starts with its sound when its step arrives). With width only, a new image keeps its proportions."),
  link: z.string().regex(/^https:\/\/(www\.youtube\.com\/(watch\?v=|shorts\/)|youtu\.be\/)[\w-]{11}([?&]\S*)?$/, "Use https://www.youtube.com/watch?v=ID").optional().describe("Embeddables only. A YouTube video, such as https://www.youtube.com/watch?v=ID&t=90 (t: start, in seconds). It starts when its step arrives."),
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
    { name: "excalimotion", version: "0.1.0" },
    { instructions: `Excalidraw scenes of the user. A scene holds frames, played in order as an animation. To add, move or animate a few elements, use steps in the same frame. Add a frame only when the whole view changes. The user sees your edits live and can undo them. After an edit, fix the warnings of edit_scene, unless the user asked for that placement. An image costs many tokens: use view_scene only if the user asks, or for a crowded frame, a photo or a freehand drawing.` },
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
      description: "Add, modify or remove shapes, texts, arrows, images, videos and frames. All changes apply together, or none if one is wrong. Use arrows with from and to instead of coordinates. The reply gives only what the editor computed, such as a size that fits a text, and warnings about misplaced elements.",
      inputSchema: Edit.extend({ scene }),
    },
    async ({ scene, ...edit }) => {
      const tabs = tabsOf(scene);
      const byId = () => new Map(sceneIn(folder, scene).read().map((element) => [element.id, element]));
      const before = byId();
      sceneIn(folder, scene).apply(Change.parse(await ask(tabs, { type: "edit", edit })), "tool");
      const now = byId();
      const warnings = misplaced([...now.values()], edit.set.map(({ id }) => id));
      return reply(["Done.", ...edit.set.flatMap((item) => computed(item, before, now)), ...warnings.map((warning) => `Warning: ${warning}`)].join("\n"));
    },
  );

  server.registerTool(
    "upload_url",
    { description: "Get an address to send files of this computer: GIF, MP4, WebM, PNG, JPEG or WebP, 500 MB at most. Then use the name it returns as the file of an image in edit_scene. A file from the web must be downloaded first. YouTube needs no file: use link." },
    async () => reply(`Run this for each file, within 10 minutes. The output is its name.\ncurl -T FILE ${origin}/api/uploads/${openUpload(folder)}/`),
  );

  server.registerTool(
    "view_scene",
    {
      description: "See a frame, or the whole scene, as an image. Rarely needed: edit_scene already warns about misplaced elements.",
      inputSchema: z.object({ scene, frame: z.string().optional().describe("Id or name of one frame. Omit it to see the whole scene."), step: z.number().int().min(1).optional().describe("The step to show, the last one by default.") }),
      annotations: { readOnlyHint: true },
    },
    async ({ scene, frame, step }) => ({
      content: [{ type: "image" as const, mimeType: "image/png", data: z.string().parse(await ask(tabsOf(scene), { type: "image", frame, step })) }],
    }),
  );
  return server;
}

const handler = createMcpHandler(({ authInfo, requestInfo }) => {
  const { url, headers } = requestInfo!;
  // Behind an HTTPS proxy, the request arrives here in plain HTTP.
  const origin = `${headers.get("x-forwarded-proto") === "https" ? "https:" : "http:"}//${new URL(url).host}`;
  return toolsFor(authInfo!.extra!.folder as string, origin);
});

/** Answers Claude Code for a space whose key is already checked. */
export const serveMcp = (request: Request, key: string, folder: string) =>
  handler.fetch(request, { authInfo: { token: key, clientId: "claude-code", scopes: [], extra: { folder } } });
