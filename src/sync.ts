// Garde la scène (doc.ts) et le serveur d'accord. Dans les deux sens, une modification est une liste d'éléments avec leur version.
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, BinaryFiles, ExcalidrawImperativeAPI, ExcalidrawInitialDataState } from "@excalidraw/excalidraw/types";
import type { Job } from "../server/jobs.ts";
import type { Origin } from "../server/scenes.ts";
import { openDoc } from "./doc.ts";
import { run } from "./jobs.ts";

type Change = { elements: ExcalidrawElement[]; appState: Partial<AppState>; files: BinaryFiles };

// Les seuls réglages qu'Excalidraw enregistre dans un fichier .excalidraw. Le passage par JSON retire ceux qui manquent.
const settingsOf = ({ viewBackgroundColor, gridSize, gridStep, gridModeEnabled }: Partial<AppState>): Partial<AppState> =>
  JSON.parse(JSON.stringify({ viewBackgroundColor, gridSize, gridStep, gridModeEnabled }));

export function openScene(url: string, mediaUrl: string, setProblem: (problem: string) => void) {
  const doc = openDoc();
  const initial = Promise.withResolvers<ExcalidrawInitialDataState>();
  const loaded = Promise.withResolvers<void>();
  const sent = new Map<string, number>(); // versionNonce des éléments que le serveur possède déjà
  const sentFiles = new Set<string>();
  let sentSettings = "";
  let api: ExcalidrawImperativeAPI;
  let isLoaded = false;
  let isDeleted = false;
  let tab = "";
  let timer: ReturnType<typeof setTimeout> | undefined;

  const remember = ({ elements, files }: Change) => {
    for (const element of elements) sent.set(element.id, element.versionNonce);
    for (const id in files) sentFiles.add(id);
  };

  function receive(change: Change, origin: Origin) {
    remember(change);
    const settings = settingsOf({ ...api.getAppState(), ...change.appState });
    sentSettings = JSON.stringify(settings);
    api.addFiles(Object.values(change.files));
    api.updateScene({ appState: settings as AppState });
    doc.receive(change.elements, origin === "tool"); // Ctrl+Z annule ce qu'un outil a changé, pas ce qu'un autre onglet a dessiné
  }

  const sendSoon = (delay = 300) => (timer ??= setTimeout(send, delay));

  async function send(leaving?: boolean) {
    clearTimeout(timer);
    timer = undefined;
    if (isDeleted) return; // une modification en attente recréerait la scène
    if (doc.busy && !leaving) return sendSoon();
    doc.flush();
    const elements = [...doc.scene.values()].filter((element) => sent.get(element.id) !== element.versionNonce);
    const files = Object.fromEntries(Object.entries(api.getFiles()).filter(([id]) => !sentFiles.has(id)));
    const settings = settingsOf(api.getAppState());
    const newSettings = JSON.stringify(settings) !== sentSettings;
    if (!elements.length && !Object.keys(files).length && !newSettings) return;
    const change: Change = { elements, files, appState: newSettings ? settings : {} };
    try {
      const response = await fetch(`${url}/changes?tab=${tab}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(change),
        keepalive: leaving, // la demande survit à la fermeture de l'onglet
      });
      if (!response.ok) throw new Error(await response.text());
      remember(change);
      if (newSettings) sentSettings = JSON.stringify(settings);
      setProblem("");
    } catch (error) {
      setProblem(`Modifications pas encore enregistrées, nouvel essai toutes les 2 s. ${(error as Error).message}`);
      sendSoon(2000);
    }
  }

  function connect() {
    const source = new EventSource(`${url}/events`);
    const on = (event: string, handle: (data: any) => void) => source.addEventListener(event, (e) => handle(JSON.parse(e.data)));
    let first = !isLoaded;
    let explained = false; // le serveur a dit pourquoi il va fermer la connexion
    const recovered = () => {
      explained = false;
      setProblem("");
    };
    on("tab", (id: string) => (tab = id));
    on("problem", (problem: string) => {
      explained = true;
      setProblem(problem);
    });
    on("scene", (scene: Change) => {
      recovered();
      if (first) {
        first = false;
        remember(scene);
        initial.resolve({ ...scene, elements: doc.load(scene.elements), appState: settingsOf(scene.appState) });
        return;
      }
      // Après une coupure, le serveur peut avoir redémarré : tout ce qu'il n'a pas lui est renvoyé.
      loaded.promise.then(() => {
        sent.clear();
        sentFiles.clear();
        receive(scene, "tab");
        sendSoon();
      });
    });
    on("change", ({ origin, ...change }: Change & { origin: Origin }) => {
      recovered();
      loaded.promise.then(() => receive(change, origin));
    });
    on("deleted", () => {
      isDeleted = true;
      location.replace("/");
    });
    on("job", async ({ id, ...job }: Job & { id: string }) => {
      await loaded.promise;
      const answer = await run(api, doc, job, mediaUrl).then((ok) => ({ ok }), (error: Error) => ({ error: error.message }));
      await fetch(`/api/jobs/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(answer) });
    });
    source.onerror = () => {
      if (!explained) setProblem("Connexion au serveur perdue, nouvel essai dans quelques secondes. Tes modifications restent dans cet onglet.");
      explained = false;
      // Après une réponse d'erreur, le navigateur ne se reconnecte pas tout seul.
      if (source.readyState === EventSource.CLOSED) setTimeout(connect, 2000);
    };
  }
  connect();
  addEventListener("pagehide", () => isLoaded && void send(true));

  return {
    doc,
    initial: initial.promise,
    attach: (excalidraw: ExcalidrawImperativeAPI) => void (api = excalidraw),
    /** Excalidraw l'appelle à chaque rendu, même pour un zoom : send() ne garde que ce qui a vraiment changé. */
    changed: () => {
      if (!isLoaded) {
        isLoaded = true;
        doc.attach(api);
        sentSettings = JSON.stringify(settingsOf(api.getAppState()));
        api.scrollToContent(undefined, { fitToContent: true });
        loaded.resolve();
      }
      sendSoon();
    },
  };
}
