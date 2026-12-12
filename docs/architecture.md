# excalimotion: architecture

The diagram of the services is in [`services.svg`](../services.svg).

- **Written**: the editor and its steps bar, the spaces and their access link, the password, the read-only link, the sync with the files, the Claude Code connection, the animated playback and its recording, its display in another site, the page that plays a scene without the app, the videos, GIFs and YouTube.
- **Still to write**: sharing a scene for editing.

## Principle

- **The browser draws everything**: editing, animation, element conversion, text measuring.
- **The server keeps the files**: it merges the changes, writes `spaces/` and notifies the open tabs.
- **No account**: a password opens the app, then a UUID opens a space.
- **One `.excalidraw` file per scene**: excalidraw.com can still read it.

## Services

| Container | Image | Role |
|---|---|---|
| `web` | `nginx:1.30.6-alpine` | Serves the page and the fonts, relays `/api` and `/mcp`. The only open port: `127.0.0.1:8095`. Variable `DOMAIN`: the domain of a proxy placed in front |
| `server` | `node:26-slim` | Checks access, reads, merges and writes the scenes, notifies the tabs, answers Claude Code |

The project folder `spaces/` is mounted in `server`. The image also holds the example scene, for a setup that uses a Docker volume.

## Files

```
spaces/
  demo.excalidraw          copied into each new space
  shares.json              read-only links
  7f3a…/                   one folder per user, named by its key
    demo.excalidraw
    llm.excalidraw
    media/                 videos and GIFs of its scenes
```

Only `demo.excalidraw` is in git. The rest of `spaces/` is ignored, because a folder name is an access key.

## Access

| Access | It opens | Where it is kept |
|---|---|---|
| **Password** | The app. Without it, no data leaves, except through a read-only link | Variable `APP_PASSWORD` of the `server` container. When empty, the app opens without it |
| **Space key** (UUID) | All the scenes of a user, to read and to change | localStorage of their browser, MCP setting of their AI tool |
| **Read-only link** (UUID) | One scene only, without a password and without any way to change it | `shares.json` |

- **Session**: a correct password sets a cookie signed with it (`HttpOnly`, `SameSite=Lax`), valid for 30 days. Changing the password closes all sessions.
- **Repeated attempts**: `web` accepts 6 attempts in a row per IP address, then 10 per minute.
- **Claude Code** does not have the password: its space key is enough for `/mcp`, and an address from `upload_url` for an upload.
- **First visit**: the server creates the space and returns the key. The browser keeps it.
- **Another browser or erased data**: the link `/open#<key>` gives access back. The editor offers to copy this link.
- **Read-only link**: `/view#<token>`. The response contains no space key, no deleted element and no file of the other scenes.
- **Stop a share**: the link no longer works. A page that is already open keeps what it shows. A new share gives a different link.
- **Logs**: the part of an address after `#` is never sent to the server, and `web` does not log the addresses of `/api`.
- **Guess a key**: no route lists the spaces or the links, and a random UUID has 2^122 possible values.
- **Another site open in the same browser**: `web` refuses any domain other than `localhost` and the one in `DOMAIN`, and `server` refuses any request that is not JSON. So another site can neither read nor write a scene.

`shares.json` holds one line per link:

```json
{ "c41d…": { "space": "7f3a…", "scene": "llm" } }
```

Limits:

- Anyone who receives a link or a key can use it and pass it on.
- The port stays limited to this PC, so a read-only link does too. For access from another machine, put an HTTPS proxy in front and set `DOMAIN`: without HTTPS, the password and the key can be read on the network.
- Behind a proxy, `web` sees one address for everybody: the limit on password attempts is then shared by all visitors.

## One form of change

Every change is a list of elements with their version number, whatever its origin.

| Origin | Path |
|---|---|
| The editor | Tab, then `server` |
| Claude Code, through MCP | `server`, then the open tabs, which compute the elements without changing anything. The first answer returns to `server` |
| A tool that changes the file (VS Code, git) | File, then `server` |

For each change, `server` always does the same thing:

1. Keep the highest version of each element. This is the merge rule of Excalidraw (`reconcileElements`).
2. Write the file.
3. Notify all the other tabs open on the scene.

Consequences:

- Two tabs change a scene without overwriting each other. If they change the same element, the highest version wins.
- A tab never reloads its own save.
- Ctrl+Z undoes a change by Claude, but not a change by another tab.

Docker Desktop does not report the changes of a folder placed under `C:\`. So `server` rereads the date of the file every 300 ms.

If a tool leaves an unreadable file, `server` does not overwrite it. The editor shows the problem and keeps the changes until the file is repaired or deleted.

## Modules

```
excalimotion/
  compose.yaml
  Dockerfile           page built by Vite, nginx image, node image
  nginx.conf
  index.html
  src/                 in the browser
    main.tsx           /edit, /view and /open
    space.ts           key in localStorage, links, command for Claude Code
    theme.ts           light or dark, from the computer
    Login.tsx          asks for the password
    View.tsx           page of a read-only link
    Editor.tsx         the Excalidraw editor, its menu, the animation panel
    Connect.tsx        address and token for an AI tool
    Timeline.tsx       steps bar and its thumbnails
    Traces.tsx         what changes at the step shown, in orange on the drawing
    doc.ts             the full scene, the step shown, undo and redo
    steps.ts           rules of the steps, without a browser
    sync.ts            sends and receives the changes
    jobs.ts            runs the requests of Claude: change, image
    edit.ts            turns the short format of Claude into Excalidraw elements
    arrow.ts           path of an arrow between two elements
    links.ts           link, steps and effect of each object
    formats.ts         formats of the frames and computation of their size
    media.ts           adds a video or a GIF, extracts its first image
    play/
      frames.ts        list of steps, pieces and framing of each one
      pencil.ts        draws each piece with Excalidraw
      stage.ts         transition from one step to the next
      Player.tsx       playback window, keyboard and buttons
      player.css       its style
      record.ts        films the playback in an MP4 file
      pack.ts          makes the page that plays a scene without the app
      page.ts          the HTML of this page and the format of its data
      offline.tsx      the script of this page
  server/
    main.ts            HTTP routes
    spaces.ts          spaces
    shares.ts          read-only links
    room.ts            limit of disk space
    names.ts           allowed scene and file names
    media.ts           saves the files, gives Claude an upload address
    scenes.ts          files, merge, watching
    mcp.ts             tools of Claude Code
    jobs.ts            asks the open tabs for a job
    short.ts           short format read by Claude
    check.ts           placement defects reported to Claude
  tests/
  spaces/
```

## Steps, links and effects

Everything is in `customData`, the field that Excalidraw reserves for applications. So an `.excalidraw` file holds all the steps.

| Field | Meaning | Without this field |
|---|---|---|
| `key` | Two objects with the same key are the same object, at two moments | No link |
| `step` | The step of the frame where the object arrives | Step 1 |
| `until` | The last step where the object is there | It stays until the end |
| `effect` | For an arrow: `draw`, `fade`, `flow` or `dot` | `draw` |
| `steps` | On a frame: its number of steps, even if nothing changes at the last one | The last step where an object changes |

**An object that changes has two versions**: two elements with the same key in the same frame. At its step, the second takes the place of the first. Nothing is written for an object that does not change.

`doc.ts` keeps the full scene. The editor receives only what is visible at the step shown, and what it changes is carried back into the scene at the end of each gesture:

| The user | The scene |
|---|---|
| Changes an object at step n | The previous state becomes a separate version, for steps 1 to n - 1 |
| Changes an object at a step where it has already changed | This version is changed |
| Changes an object that changes again later | The next versions take the correction, except for what they change themselves |
| Deletes an object at step n | It receives `until` = n - 1 |
| Adds an object at step n | It receives `step` = n |
| Moves a frame | All its objects follow it, at all steps |
| Adds or deletes a step | The next steps are shifted and keep their drawing |

- **Arrows**: an arrow of a hidden step also follows the moved box. A hidden elbow arrow keeps its path.
- **Undo and redo**: `doc.ts` has its own history, because the history of Excalidraw does not know the hidden steps. The buttons and the shortcuts are those of Excalidraw, and the editor returns to the step of the change.
- **Save and open**: Ctrl+S is replaced, because Excalidraw would save only the step shown. An opened file replaces the whole scene.

A link between two frames is never guessed, neither from the text nor from the position.

| Action | Effect on the key |
|---|---|
| Duplicate a frame (Ctrl+D, Alt+drag, copy and paste) | The copy contains the step shown, as a single step. Each object and its copy have the same key |
| Duplicate a single object | The copy has no key |
| "Link" | The selected objects take the same key. In one frame and at one step, a key names a single object: the old one loses it |
| "Unlink" | The selected object is no longer linked to the other frames. Its own versions stay linked |
| `key` in `edit_scene` | Claude sets the key, or removes it with an empty text |

## Animated playback

1. Excalidraw draws each object as SVG (`exportToSvg`), only once. The text of a box is a separate piece, so it does not get distorted.
2. The browser moves from one step to the next with Web Animations, in 0.7 s or in the time written in the name of the frame.
3. The next step is drawn in advance.

| Piece | Transition |
|---|---|
| Linked, same shape | The path, the colors, the place and the size pass from one to the other |
| Linked, other shape (hatching, other text) | Fade from one to the other, while moving |
| New | Fades in, from top to bottom then from left to right. An arrow comes in last, with its effect |
| Removed | Fades out |

| Arrow effect | Means |
|---|---|
| `draw` | A mask follows the path and uncovers the stroke |
| `fade` | Opacity |
| `flow` | Dashed stroke, `stroke-dashoffset` in a loop |
| `dot` | A circle follows the path (`offset-path`), in a loop |

- **Timing in the name of the frame**: `03 Role [1200ms easeOut]`. No other storage: the user sees it, Claude can write it, excalidraw.com keeps it, and Ctrl+Z undoes it. The order of the frames ignores it. A tag with an unknown word is an ordinary name.
- **Same wobble everywhere**: Excalidraw changes the freehand stroke at each duplication. Playback keeps the one of the first frame played, so an object that did not change stays still.
- **Nothing is written**: the player receives the elements and has no access to `sync.ts`. It also holds the keyboard, which the editor listens to on the whole page.
- **Smoothness measured** at 1920 × 1080 on an Intel Iris Xe, with 30 moving objects: 60 frames per second as long as at most 10 objects change shape at the same time, about 30 beyond that.
- **Browser without the CSS property `d`**: an object that changes size fades instead of transforming.

## A page without the app

"Download for a website" makes one HTML file. It asks nothing of any server, except YouTube for its videos.

1. `pack.ts` draws all the pieces in advance, with the same `pencil.ts` as the playback. It writes in the page the frames, these SVGs, the images and the videos.
2. Excalidraw gives the fonts of the texts, reduced to the letters used.
3. `offline.tsx` is the same `Player.tsx` as in the app. Only its pencil changes: it reads the SVGs of the page. Vite makes one complete script of it (`?worker&url`), without Excalidraw.

- **Measured**: 234 kB for the script, against 1.4 MB with Excalidraw. A scene of 9 steps with an image, a GIF and a short video makes 400 kB.
- **Checked**: each step is identical to the app, to the pixel, in light and in dark.
- **In a loop**: in a web page, `Player.tsx` goes to the next step 2 s after the end of the animations and of the videos, until the visitor takes over. It does not start alone if the system asks for reduced motion.
- **Nothing private**: neither the space key, nor what is outside the frames.
- **No code from a text**: in the page, the data is JSON where `<` is written `\u003c`.
- **The same image in several frames** is in the file once.

## Playback in another site

`/view#<token>` in an iframe shows only the playback, in a loop, without "Close".

- **No password and no space key**: the page reads only the shared scene.
- **The keyboard stays in the host page** until the visitor clicks in the animation.
- **Excalidraw is still loaded, hidden**: it brings the fonts of the drawing.

## Recording

`record.ts` uses only the browser: `getDisplayMedia` captures the tab, Region Capture cuts it to the drawing, `MediaRecorder` writes the MP4 (H.264 and AAC).

| Problem measured in Chrome 158 | Answer |
|---|---|
| The first encoder of a tab starts in about 5 s and loses the images meanwhile | A first film is thrown away. The button shows "Starting…" |
| A still tab is filmed at a few images per second, and the start of an animation is lost | A pixel that always changes keeps the capture at 60 |
| PowerPoint cuts the last second: it takes the final index of the file (`mfra`) for the duration | `record.ts` removes this index |
| The size of the video is the one of the window | The capture asks for 1080p, and Chrome draws the page up to twice finer |

- **Measured** at 1920 × 1080: 60 images per second, and about 50 on a busy computer.
- **Limits**: Chrome and Edge on a computer only. The recording runs in real time, for one whole turn of the scene.

## Videos, GIFs and YouTube

1. A dropped video is sent to the server, which writes it in `media/` under the hash of its content: `<hash>.mp4`.
2. Excalidraw receives an ordinary image, the first one of the film, with this name as file identifier (`generateIdForFile`).
3. During playback, an image whose identifier ends in `.mp4`, `.webm` or `.gif` is replaced by the real file.

- In the editor, it is an image: layers, size, rotation, steps and links work with no extra code.
- **YouTube**: Excalidraw keeps the address in an `embeddable` element. Playback takes the page that its export makes, and only if it comes from `https://www.youtube.com/embed/`. Any other site stays a simple link.
- **Claude** sends its files with `curl` to the address given by `upload_url`. The open tab extracts the first image, then `edit_scene` adds the element.
- The film of a linked object is the same at each step: it continues while the object moves (`moveBefore` for YouTube, otherwise the video would restart).
- A video starts when it arrives, with sound, only once. If the browser refuses the sound because nobody has clicked yet, it plays without it. It stops when it leaves. A GIF loops.
- 500 MB at most per file. The server writes it as it arrives, without keeping it in memory.
- **Limits**: Ctrl+Z does not remove a dropped image or video (behavior of Excalidraw 0.18, Delete removes it), a crop is ignored during playback, and a file removed from a scene stays in `media/` until the scene is deleted. YouTube needs the Internet, and restarts at each move in a browser without `moveBefore`.

## File security

| Risk | Protection |
|---|---|
| Malicious file that attacks a conversion program | The server never opens a file: only the browser reads it, in its sandbox |
| Web page or script disguised as a video | Six allowed types, SVG refused, type forced by the extension and `nosniff` |
| File name that leaves the folder | The name is the hash of the content, never the one given by the user |
| Server used to reach the local network | The server downloads nothing: Claude downloads the file, then uploads it |
| Space key seen by Claude during an upload | Separate upload address, valid for 10 minutes, that cannot read anything |
| Website that calls the local server | Port limited to this PC, domain name checked, no right given to other sites |
| Malicious address in a received scene | Only YouTube is opened during playback, in an isolated window (`sandbox`) |
| Disk filled by one person | `spaces/` is limited to `MAX_DISK_GB` (10 GB by default), all spaces together. Once full, a drawing that gets smaller is still saved |

Before going online: an HTTPS proxy and a password, otherwise a stranger can create spaces and take all this space.

## Pages

| Address | Role |
|---|---|
| `/edit/<scene>` | The editor, on a scene of its own space, with the key from localStorage |
| `/view#<token>` | A shared scene: the presentation, then the drawing in read-only mode. In an iframe, only the presentation |
| `/open#<key>` | Saves the key in this browser |

## Routes

Without a password: `login`, `uploads`, `shares` and `/mcp`. All the others answer 401 without a session.

| Route | Role |
|---|---|
| `POST /api/login` | Checks the password and opens a session |
| `POST /api/spaces` | Creates a space and returns its key |
| `GET /api/spaces/:key` | The scenes of the space, and those that are shared |
| `POST /api/spaces/:key/media` | Saves a file and returns its name |
| `PUT /api/uploads/:id/:name` | The same for Claude, with an address valid for 10 minutes |
| `GET /api/spaces/:key/media/:name` | The file, whole or in part (`Range`) |
| `GET /api/spaces/:key/:scene/events` | Stream to the tab: full scene, then changes, requests from Claude and deletion |
| `POST /api/spaces/:key/:scene/changes` | Changes from a tab |
| `DELETE /api/spaces/:key/:scene` | Deletes the scene, its read-only link and the files that only it shows. Its open tabs move to another scene |
| `POST` and `DELETE /api/spaces/:key/:scene/share` | Gives the read-only token of the scene, or stops its sharing |
| `GET /api/shares/:token` | The shared scene |
| `GET /api/shares/:token/media/:name` | A file, only if it is in this scene |
| `POST /api/jobs/:id` | Answer of a tab to a request from Claude. `:id` is a single-use UUID |
| `/mcp` | Claude Code connection, with the space key in the `Authorization` header |

## Claude Code connection

The editor menu, "Connect an AI…", gives the address of `/mcp` and the space key as a bearer token, for any MCP client over HTTP. It also gives the lines for the `config.toml` of Codex, and this command for Claude Code:

```
claude mcp add --scope user --transport http excalimotion http://localhost:8095/mcp --header "Authorization: Bearer <key>"
```

| Tool | What Claude gets |
|---|---|
| `list_scenes` | The scenes of the space and their frames |
| `read_scene` | The elements of a frame, one per line: identifier, type, text, position in the frame, size, style. With no frame given: the texts of each frame |
| `upload_url` | An address to upload an image, a GIF or a video from this PC |
| `edit_scene` | Add, change or delete boxes, texts, arrows, images, videos and frames, without Excalidraw JSON. The response gives only the values computed by the editor and the placement defects |
| `view_scene` | The PNG image of a frame or of the whole scene. Reserved for cases that the computation does not see: a very crowded frame, a photo, a freehand drawing |

Rules of `edit_scene`:

- A known identifier changes the element, and the missing fields keep their value. A new identifier adds an element.
- A request is applied in full, or not at all if a part is wrong.
- A linked arrow (`from`, `to`) follows its elements. The text of a box stays centered.
- `key`, `step`, `until` and `effect` set the animation. The same `key` names the same object, in two frames or at two steps.
- `view_scene` shows the last step, or the one in the `step` parameter.

Defects reported, on the changed elements only. These are warnings: the drawing is still made as requested.

| Reported | Not reported, because often intended |
|---|---|
| An element touches or goes past the edge of its frame | A background that fills the whole frame |
| Two texts overlap | Boxes that overlap |
| Two boxes are offset by 1 to 5 px | An arrow that passes over boxes |

## Limits of Claude Code

`edit_scene` and `view_scene` need an open tab. Without a tab, the tool answers with the address to open.

## Dependencies

| Need | Choice | Alternatives | Reason |
|---|---|---|---|
| HTTP server | Hono 4.13 and `@hono/node-server` 2.1 | Fastify 5.12, Express 5.3 | No dependency, streams included |
| MCP | `@modelcontextprotocol/server` 2.5 | `fastmcp` 4.30, `@modelcontextprotocol/sdk` 1.32 | Current official SDK, plugs into Hono without an adapter |
| Validation | `zod` 4.6 | Valibot, ArkType | Already brought by the MCP SDK |
| Drawing during playback | `exportToSvg` of Excalidraw | `excalidraw-animate` 0.7, a second read-only editor | Same strokes as the editor. `excalidraw-animate` draws a scene stroke by stroke, with no transition between frames |
| Video | `getDisplayMedia` and `MediaRecorder`, included in the browser | Chromium and FFmpeg in a container, WebCodecs with an MP4 package | No package, and the videos, GIFs and YouTube are filmed with their sound |
| Access | Signed cookie and constant-time comparison, included in Hono | Authelia, oauth2-proxy, nginx `auth_basic` | No package. `auth_basic` would block Claude Code and the read-only links |
| Notify the browser | Server-Sent Events, included in Hono | WebSocket (`ws`), Socket.IO | No package, automatic reconnection |
| Animation | Web Animations, included in the browser | anime.js 5, GSAP 3.15, Motion 15 | No package. These libraries do neither the links between objects nor the order of the layers, and GSAP is not under a free license |
| Tests | `node --test` | Vitest, Jest | Included in Node |
| Node version | 26, maintained until April 2029 | 24 (April 2028), 22 (April 2027) | Runs TypeScript without a build step |

Packages pinned by the project: `@excalidraw/excalidraw` 0.18.1 (exact version), React 19, Vite 8 with `@vitejs/plugin-react`, TypeScript 7 and the types `@types/node`, `@types/react`, `@types/react-dom`.

All the packages install inside the containers. The fonts are served by `web`, so the editor works without the Internet.
