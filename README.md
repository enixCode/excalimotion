# excalimotion

> [!WARNING]
> I do not plan to develop or maintain this project long term, unless there is demand.
>
> It was built with AI, under light human supervision, and its only purpose is to be a personal, internal tool.

**Want it to continue?** Star the project. **Need something?** Feel free to [open an issue](https://github.com/enixCode/excalimotion/issues).

Draw in Excalidraw, add steps, click "Play": your diagram is animated. For a course, a presentation or a video.

![A question leaves the user, goes through the agent, the LLM and the tool, then the answer comes back](docs/demo.gif)

- **The full Excalidraw editor**, with a steps bar at the bottom.
- **Animation with no setup**: move an object in the next step, and it slides to its new place.
- **Animated arrows**: they draw themselves, show moving dashes, or carry a moving dot.
- **Videos, GIFs and YouTube** inside the drawing, which start at their step.
- **One HTML file for your website**: it plays the animation in a loop, without the app and without a server.
- **A read-only link** to show a scene that nobody else can change.
- **A video file** of the animation, for PowerPoint, Google Slides or your editing software.
- **Claude, Codex or another AI that supports MCP**, can draw and animate for you while you watch.
- **Your drawings stay on your PC**: no account, no online service.

## Install

You need [Docker](https://docs.docker.com/get-started/get-docker/) and Git.

```
git clone https://github.com/enixCode/excalimotion.git
cd excalimotion
docker compose up -d --build
```

Open http://localhost:8095. An example scene is waiting for you: click "Play".

| You want to | In the project folder |
|---|---|
| Stop the app | `docker compose down` |
| Update it | `git pull`, then `docker compose up -d --build` |
| Back up your scenes | Copy the `spaces/` folder |

## Your first animation

1. Draw a frame (press F) and what it contains. This is step 1.
2. In the bottom bar, click "Add a step". It keeps everything that is shown.
3. Move, recolor, add or delete what you want. Step 1 does not change.
4. Click "Play". The arrow keys go forward and back, and Esc returns to the drawing.

![The editor at step 2. The steps are at the bottom. What changes is in orange](docs/editor.png)

Orange shows what changes at the step you are viewing. It does not appear during playback.

Speed, sizes, zoom, links between two frames, videos: everything is in the [guide](docs/guide.md).

## Share

| You want to | You do |
|---|---|
| Show a scene to someone | Menu, then "Copy the read-only link". They see the presentation, then the drawing, without a password, and cannot change anything |
| Put it in your website | Menu, then "Download for a website". Put the file next to your page, and paste the copied code in the HTML of your page |
| Show the latest version of a scene in a page | Menu, then "Copy the embed code", and paste it in the HTML of your page. The app must stay on, at an address that your visitors can reach |
| Put it in PowerPoint, Google Slides or your editing software | "Play", then "Record a video". The scene plays alone, then the MP4 file is downloaded |

"Stop sharing", in the menu, cuts the link and the embedded pages.

## Draw with an AI

1. Menu, then "Connect an AI…".
2. Copy what your tool needs: the command for Claude Code, the lines for Codex, or the address and the token for another tool. Then restart the tool.
3. Keep the scene open in a tab and ask, for example: "In the demo scene, add a frame that explains RAG in 4 steps."

Ctrl+Z undoes what the AI did.

## Good to know

- **The app and its read-only links work only on your PC.** To open them elsewhere, [use your own domain](docs/guide.md#use-your-own-domain).
- **Your scenes and videos take 10 GB at most**, a limit you can [change](docs/guide.md#change-the-disk-limit).
- **Several people on this PC**: set a [password](docs/guide.md#set-a-password).
- **Your access link** (menu, "Copy my access link"): keep it, because it is the only way to get your scenes back in another browser.
- **A scene received from someone** can contain text written to fool Claude. Look at it before you ask Claude to work on it.

## Learn more

- [Guide](docs/guide.md): everything you can do, the password, troubleshooting.
- [Architecture](docs/architecture.md): how it works inside, the design choices and the limits.

Independent project, built with [Excalidraw](https://github.com/excalidraw/excalidraw) and not affiliated with its team. [MIT license](LICENSE).
