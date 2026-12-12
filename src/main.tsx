import "@excalidraw/excalidraw/index.css";
import { createRoot } from "react-dom/client";
import { NAME_RULE, validName } from "../server/names.ts";
import { Editor } from "./Editor.tsx";
import { forgetSpace, mySpace, openAccessLink } from "./space.ts";

const root = createRoot(document.getElementById("root")!);

async function start() {
  const [, page, scene = ""] = location.pathname.split("/").map(decodeURIComponent);
  if (page === "open") return openAccessLink();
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
    <main className="page">
      <p role="alert" className="notice">
        {error.message}
      </p>
    </main>,
  ),
);
