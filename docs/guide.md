# Guide

## Steps

A frame holds one or more steps. Playback shows all the steps of a frame, then moves to the next frame. It never changes your drawing.

| You want to | You do |
|---|---|
| See or change a step | Click its thumbnail in the bottom bar |
| See what changes | Look at the orange: a dashed box for the old place, an outline for what arrives, a line through what leaves |
| Fix an object in all steps | Change it at step 1. The next steps follow, except for what they already change |
| Put an object back as it was at the previous step | Select it, then "Undo the change" at the top right |
| Make an object arrive at another step | Select it, then change "Arrives at step" |
| Animate an arrow | Select it, then "Effect": draw, fade, moving dashes, moving dot |
| Zoom in on one part | Draw a rectangle that contains the text "camera": it is hidden, and the view zooms in on it |
| Save space | Click "Steps" to fold the bar |

## Frames

Frames play in the order of their names: 01, 02, 03.

| You want to | You do |
|---|---|
| Change the whole view | Select the frame and duplicate it with Ctrl+D, then change the copy |
| Choose a format: computer, phone, square, projector | Click the edge of the frame, then change "Format" at the top right. The drawing does not move: put back inside what is now outside |
| Give a frame the size of another | Select the frame, then "Same size as" |
| Type an exact size | Select the frame, then Alt+/, then change W (width) and H (height) |
| Change the speed of the animation | Select the frame, then change "Animation" and "Curve" at the top right. "Same animation for all frames" copies them everywhere |

**The speed is written in the name of the frame**: `03 Role [1200ms easeOut]`. You can also type it there: a time from 0 to 10000 ms, a curve, or both. The curves are `linear`, `easeIn`, `easeOut` and `easeInOut`. It applies when playback arrives at this frame and at each of its steps. Without it, an animation lasts 700 ms.

A duplicated frame is a copy of the step you are viewing: a change made later in one does not pass to the other.

**From one frame to the next**, a linked object slides, and changes size and color. An object with no link fades in or out.

- Duplicating a frame creates the links. Duplicating a single object gives a new object, with no link.
- **See a link**: select an object, and its linked copies are outlined.
- **Link by hand**: select an object, then Shift+click another one, in another frame, and click "Link".
- **Remove a link**: select the object and click "Unlink".

## Videos and GIFs

| You want to | You do |
|---|---|
| Show a video or a GIF | Drag the MP4, WebM or GIF file into the frame. The drawing shows its first image, and it starts when its step arrives |
| Show a YouTube video | Copy its address and paste it into the drawing with Ctrl+V. It also starts when its step arrives |

A file is 500 MB at most. YouTube needs the Internet, the rest does not.

## Scenes

- **Nothing to save**: every change is saved by itself.
- **Have several scenes**: menu, then "New scene…". The cross next to a name deletes the scene for good.
- **Keep a copy**: Ctrl+S downloads the scene with all its steps. "Open" puts it back in place of the drawing.
- **Keep your scenes private**: each browser has its own space, with no account.
- **Find your space in another browser**: menu, then "Copy my access link". Do not give this link to anyone, because it allows every change.
- **Change a scene with another tool**: the open editor updates by itself, and Ctrl+Z undoes the change.

## The read-only link

- The person who opens it does not need a password. They see your changes when they reload the page.
- Anyone who receives the link sees the scene, even if someone else passed it on.
- "Stop sharing", in the menu, cuts the link for everyone. A new share gives a different link.
- The link works only on this PC, until you [use your own domain](#use-your-own-domain).

## Put a scene in your website

1. Menu, then "Download for a website". You get one HTML file, and the code to show it is copied.
2. Put the file next to your page, in the folder of your website.
3. Paste the code in the HTML of your page.

- The app can be off: the drawings, the fonts, the images and the videos are in the file. Only YouTube needs the Internet.
- The animation plays alone, in a loop, with 2 seconds to read each step. The buttons are hidden: they show when the mouse is on the animation, or after a tap. "Pause", "Next", "Previous" or an arrow key stops the loop, and the visitor then goes at their own pace. "Play" starts it again.
- The loop waits for the end of a video. It stops at a YouTube video.
- A video plays without its sound until the visitor clicks in the animation: browsers require it.
- The file keeps the theme of the editor, light or dark, and contains only what is in the frames.
- After a change in the scene, download the file again.
- Videos and GIFs make the file heavier. A YouTube video plays once the file is on a website, not when you open it from your disk.

## Show the latest version of a scene in a page

1. Menu, then "Copy the embed code".
2. Paste it in the HTML of your page.

- It plays in a loop, like the downloaded file. Visitors need no password, and see your changes when they reload the page.
- The app must stay on, at an address that they can reach: with `localhost` or a home network, only you see the animation. See [use your own domain](#use-your-own-domain).
- "Stop sharing" also cuts these pages.

## Record a video

1. Click "Play", then "Record a video", and accept to share this tab, with its sound.
2. Keep this tab on screen. The scene plays alone, from the first step to the last, with 2 seconds to read each step.
3. The MP4 file is downloaded at the end.

- The video ends on the first step, as it started: played in a loop, it has no jump.
- To set the pace yourself, press an arrow key once "Starting…" has become "Stop and save". Then go forward with the arrow keys, and click "Stop and save" at the end. A YouTube video needs it too.
- The video contains only the drawing, in the format of the frame, in 1080p if the window is big enough.
- You need Chrome or Edge on a computer. The button does not show in another browser.
- Close heavy programs first: a busy computer loses images.

## Put a scene in PowerPoint

1. [Record a video](#record-a-video) of the scene.
2. In PowerPoint: Insert, Video, This Device, then choose the file.
3. In the Playback tab: Start "Automatically", and tick "Loop until Stopped".

## Connect an AI

- Keep the scene open in a tab while the AI works: the editor does the drawing.
- To add a media file, give the AI the path of an image, a GIF or a video, or a YouTube address.
- Menu, then "Connect an AI…", gives the address and the token (a bearer token) for any tool that supports MCP over HTTP, the command for Claude Code, and the lines for Codex.
- The token is the key of your space, and the command and the lines contain it: do not share them.

## Set a password

1. In the project folder, create a `.env` file with this line:

	```
	APP_PASSWORD='your password'
	```

2. Run `docker compose up -d` again.

Each browser asks for it once, then every 30 days. Changing the password signs out every browser. Read-only links and Claude Code work without it.

## Change the disk limit

All scenes and videos together take 10 GB at most. To change this limit, add a line to the same `.env` file, in GB, then run `docker compose up -d` again:

```
MAX_DISK_GB=50
```

Deleting a scene frees the space of its videos, unless another scene also shows them. Removing a video from the drawing frees nothing, because Ctrl+Z can bring it back.

## Use your own domain

You need a proxy that handles HTTPS, such as Traefik or Caddy, on the machine that runs the app.

1. [Set a password](#set-a-password): anyone who finds the address can create scenes otherwise.
2. Add your domain to the same `.env` file, then run `docker compose up -d` again:

	```
	DOMAIN=excalimotion.example.com
	```

3. Send the domain to `127.0.0.1:8095` in the settings of your proxy.

Then read-only links work for everyone who can reach this address.

## Troubleshooting

| Problem | Solution |
|---|---|
| "No space left" | Delete a scene, or change the disk limit |
| Port 8095 is already in use | Replace `8095` in `compose.yaml`, then run `docker compose up -d` again |
| On Linux, "The server cannot create your space" | The server writes as user 1000: `sudo chown -R 1000:1000 spaces` |
| "Your space no longer exists on the server" | The `spaces/` folder was emptied or moved. Put your backup back, or create a new space |
| Claude asks you to open a tab | Open the scene in your browser, then ask again |
