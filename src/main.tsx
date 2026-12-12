import "@excalidraw/excalidraw/index.css";
import { createRoot } from "react-dom/client";
import { NAME_RULE, validName } from "../server/names.ts";
import { Editor } from "./Editor.tsx";
import { Login } from "./Login.tsx";
import { forgetSpace, Locked, mySpace, openAccessLink, readShared } from "./space.ts";
import { View } from "./View.tsx";

const root = createRoot(document.getElementById("root")!);

async function start() {
  const [, page, scene = ""] = location.pathname.split("/").map(decodeURIComponent);
  if (page === "open") return openAccessLink();
  if (page === "view") {
    addEventListener("hashchange", () => location.reload()); // un autre lien collé dans le même onglet
    const shared = await readShared(location.hash.slice(1));
    document.title = `${shared.name}, excali-motion`;
    return root.render(<View {...shared} />);
  }
  if (!page) {
    const scenes = (await mySpace())?.scenes ?? [];
    return location.replace(`/edit/${encodeURIComponent(scenes.includes("demo") ? "demo" : scenes.find(validName) ?? "demo")}`);
  }
  if (page !== "edit" || !validName(scene)) throw new Error(`Cette adresse n'ouvre aucune scène. ${NAME_RULE}`);
  const space = await mySpace();
  document.title = `${scene}, excali-motion`;
  root.render(
    space ? (
      <Editor space={space} scene={scene} />
    ) : (
      <main className="page">
        <p role="alert" className="notice">
          Ton espace n'existe plus sur le serveur. Si tu as un autre lien d'accès, ouvre-le. Sinon, crée un nouvel espace.
        </p>
        <button
          onClick={() => {
            forgetSpace();
            location.assign("/");
          }}
        >
          Créer un nouvel espace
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
