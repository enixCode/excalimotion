import "@excalidraw/excalidraw/index.css";
import { createRoot } from "react-dom/client";
import { NAME_RULE, validName } from "../server/names.ts";
import { Editor } from "./Editor.tsx";
import { Login } from "./Login.tsx";
import { forgetSpace, Locked, mySpace, openAccessLink, readShared } from "./space.ts";
import "./play/player.css";
import { View } from "./View.tsx";

const root = createRoot(document.getElementById("root")!);

async function start() {
  const [, page, scene = ""] = location.pathname.split("/").map(decodeURIComponent);
  if (page === "open") return openAccessLink();
  if (page === "view") {
    addEventListener("hashchange", () => location.reload()); // another link pasted in the same tab
    const shared = await readShared(location.hash.slice(1));
    document.title = `${shared.name}, excalimotion`;
    return root.render(<View {...shared} />);
  }
  if (!page) {
    const scenes = (await mySpace())?.scenes ?? [];
    return location.replace(`/edit/${encodeURIComponent(scenes.includes("demo") ? "demo" : scenes.find(validName) ?? "demo")}`);
  }
  if (page !== "edit" || !validName(scene)) throw new Error(`This address opens no scene. ${NAME_RULE}`);
  const space = await mySpace();
  document.title = `${scene}, excalimotion`;
  root.render(
    space ? (
      <Editor space={space} scene={scene} />
    ) : (
      <main className="page">
        <p role="alert" className="notice">
          Your space no longer exists on the server. If you have another access link, open it. If not, create a new space.
        </p>
        <button
          onClick={() => {
            forgetSpace();
            location.assign("/");
          }}
        >
          Create a new space
        </button>
      </main>
    ),
  );
}

start().catch((error: Error) =>
  root.render(
    error instanceof Locked ? (
      <Login />
    ) : (
      <main className="page">
        <p role="alert" className="notice">
          {error.message}
        </p>
      </main>
    ),
  ),
);
