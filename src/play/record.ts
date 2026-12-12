// Films the playback as it runs: the browser captures this tab, cut to the drawing, with the sound of the videos.
declare global {
  var CropTarget: { fromElement(element: Element): Promise<object> } | undefined; // Chrome and Edge, on a computer
}

export const canRecord = Boolean(globalThis.CropTarget && navigator.mediaDevices);

/** Films until the tracks end, or only until the encoder gives something. */
const film = (stream: MediaStream, mimeType: string, wakeUp = false) =>
  new Promise<Blob[]>((done) => {
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 16_000_000 });
    const parts: Blob[] = [];
    recorder.ondataavailable = ({ data }) => {
      parts.push(data);
      if (wakeUp && data.size && recorder.state === "recording") recorder.stop();
    };
    recorder.onstop = () => done(parts);
    recorder.start(wakeUp ? 100 : undefined);
  });

/** Chrome ends an MP4 with an index (mfra) that PowerPoint takes for the duration: the last second would be cut. */
async function withoutIndex(film: Blob) {
  const size = new DataView(await film.slice(-4).arrayBuffer()).getUint32(0);
  return (await film.slice(-size + 4, -size + 8).text()) === "mfra" ? film.slice(0, -size) : film;
}

/** Asks to share the tab, then films `screen`. Returns how to stop, or undefined if the user refused. `onEnd` receives the file, also when the user stops the sharing. */
export async function record(screen: HTMLElement, name: string, onStart: () => void, onEnd: (file?: File) => void) {
  // 1080p whatever the size of the window: Chrome then draws the page finer, up to twice its size.
  const scale = 1080 / Math.min(screen.clientWidth, screen.clientHeight);
  const size = { width: { ideal: Math.round(innerWidth * scale) }, height: { ideal: Math.round(innerHeight * scale) } };
  const options = { video: { ...size, frameRate: 60, cursor: "never" }, audio: true, preferCurrentTab: true };
  const stream = await navigator.mediaDevices.getDisplayMedia(options).catch(() => undefined);
  if (!stream) return;
  const [picture] = stream.getVideoTracks();
  const stop = () => stream.getTracks().forEach((track) => track.stop());
  try {
    await (picture as MediaStreamTrack & { cropTo(target: object): Promise<void> }).cropTo(await CropTarget!.fromElement(screen));
  } catch {
    stop();
    throw new Error("Choose this tab when the browser asks what to share.");
  }
  // Chrome films a still tab at a few images per second, and misses the start of what moves next. A pixel that always changes keeps it at 60.
  const pixel = document.createElement("i");
  Object.assign(pixel.style, { position: "absolute", width: "1px", height: "1px", background: "#808080" });
  pixel.animate({ opacity: [0.01, 0.03] }, { duration: 1000, iterations: Infinity });
  screen.append(pixel);

  // H.264 and AAC, for the editing software. By default, Chrome puts VP9 in an MP4.
  const type = ["video/mp4;codecs=avc1.640033,mp4a.40.2", "video/webm"].find((type) => MediaRecorder.isTypeSupported(type))!;
  // The first encoder of a tab takes about 5 s to start and loses the images meanwhile: a film thrown away wakes it up.
  void film(stream, type, true).then(async () => {
    let file: File | undefined;
    if (picture.readyState === "live") {
      onStart();
      file = new File([await withoutIndex(new Blob(await film(stream, type)))], `${name}.${type.match(/mp4|webm/)}`, { type });
    }
    pixel.remove();
    onEnd(file);
  });
  return stop;
}
