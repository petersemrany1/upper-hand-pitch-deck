export type Caption = { start: number; end: number; text: string };
export type Clip = {
  url: string;
  start: number;
  end: number;
  captions?: Caption[];
  overlay?: string;
  broll?: string;
};
function ready(video: HTMLVideoElement, event: string, signal: AbortSignal) {
  return new Promise<void>((ok, fail) => {
    const onError = () => {
        clear();
        fail(Error("Video could not be read. Try a local H.264 MP4."));
      },
      onReady = () => {
        clear();
        ok();
      },
      onAbort = () => {
        clear();
        fail(Error("Stopped."));
      };
    const clear = () => {
      clearTimeout(timer);
      video.removeEventListener(event, onReady);
      video.removeEventListener("error", onError);
      signal.removeEventListener("abort", onAbort);
    };
    const timer = setTimeout(onError, 20000);
    video.addEventListener(event, onReady);
    video.addEventListener("error", onError);
    signal.addEventListener("abort", onAbort);
    if (signal.aborted) onAbort();
  });
}
export async function metadata(url: string) {
  const video = document.createElement("video");
  video.preload = "metadata";
  video.muted = true;
  const p = ready(video, "loadedmetadata", new AbortController().signal);
  video.src = url;
  await p;
  const length = video.duration;
  video.removeAttribute("src");
  video.load();
  if (!Number.isFinite(length) || length <= 0)
    throw Error("Duration unavailable.");
  return length;
}
export function validate(clips: Clip[], durations: number[]) {
  if (
    !clips.length ||
    clips.some(
      (c, i) =>
        !c.url ||
        !Number.isFinite(c.start) ||
        !Number.isFinite(c.end) ||
        c.start < 0 ||
        c.end - c.start < 0.15 ||
        !durations[i] ||
        c.end > durations[i] + 0.01,
    )
  )
    throw Error("Check each clip’s start and end against its duration.");
}
export async function render(
  clips: Clip[],
  signal: AbortSignal,
  progress: (n: number) => void,
  preview = false,
) {
  if (!window.MediaRecorder || !window.AudioContext)
    throw Error("Open Creative studio in a current desktop browser.");
  const canvas = document.createElement("canvas");
  canvas.width = 720;
  canvas.height = 1280;
  const ctx = canvas.getContext("2d")!,
    audio = new AudioContext(),
    out = audio.createMediaStreamDestination();
  const stream = canvas.captureStream(30);
  stream.addTrack(out.stream.getAudioTracks()[0]);
  const mime = [
    "video/mp4;codecs=avc1.42E01F,mp4a.40.2",
    "video/mp4",
    "video/webm;codecs=vp9,opus",
    "video/webm",
  ].find((t) => MediaRecorder.isTypeSupported(t));
  const players: HTMLVideoElement[] = [];
  const parts: Blob[] = [];
  const recorder = new MediaRecorder(stream, {
    mimeType: mime,
    videoBitsPerSecond: preview ? 680000 : 4600000,
    audioBitsPerSecond: 128000,
  });
  const stopped = new Promise<void>((resolve, reject) => {
    recorder.ondataavailable = (e) => {
      if (e.data.size) parts.push(e.data);
    };
    recorder.onstop = () => resolve();
    recorder.onerror = () => reject(Error("Encoding failed."));
  });
  const total = clips.reduce((s, c) => s + c.end - c.start, 0);
  let elapsed = 0;
  const inserts = new Map<Clip, HTMLVideoElement>();
  try {
    await audio.resume();
    for (const c of clips) {
      const v = document.createElement("video");
      players.push(v);
      v.playsInline = true;
      v.preload = "auto";
      const loaded = ready(v, "loadeddata", signal);
      v.src = c.url;
      await loaded;
      if (c.start > 0) {
        const seek = ready(v, "seeked", signal);
        v.currentTime = c.start;
        await seek;
      }
      if (c.broll) {
        const cutaway = document.createElement("video");
        cutaway.playsInline = true;
        cutaway.muted = true;
        cutaway.preload = "auto";
        inserts.set(c, cutaway);
        const waiting = ready(cutaway, "loadeddata", signal);
        cutaway.src = c.broll;
        await waiting;
      }
      audio.createMediaElementSource(v).connect(out);
    }
    for (let i = 0; i < clips.length; i++) {
      const v = players[i],
        c = clips[i];
      const cut = inserts.get(c);
      const draw = () => {
        ctx.fillStyle = "#101012";
        ctx.fillRect(0, 0, 720, 1280);
        const shot = cut && !cut.ended ? cut : v;
        const scale = Math.min(720 / shot.videoWidth, 1280 / shot.videoHeight),
          w = shot.videoWidth * scale,
          h = shot.videoHeight * scale;
        ctx.drawImage(shot, (720 - w) / 2, (1280 - h) / 2, w, h);
        const text =
          c.overlay ||
          c.captions?.find(
            (t) => t.start <= v.currentTime && t.end > v.currentTime,
          )?.text;
        if (text) {
          ctx.font = "bold 38px Arial";
          ctx.textAlign = "center";
          ctx.fillStyle = "#101012ec";
          ctx.fillRect(32, 947, 656, 82);
          ctx.fillStyle = "white";
          ctx.fillText(text, 360, 1002, 620);
        }
      };
      draw();
      if (!i) recorder.start(500);
      await Promise.all([v.play(), cut?.play()]);
      await new Promise<void>((resolve, reject) => {
        const started = performance.now();
        function frame() {
          if (
            signal.aborted ||
            v.error ||
            performance.now() - started > 1000 * (c.end - c.start + 15)
          ) {
            reject(
              Error(
                signal.aborted
                  ? "Stopped."
                  : "Playback stalled. Keep this tab visible.",
              ),
            );
            return;
          }
          draw();
          progress(Math.min(1, (elapsed + v.currentTime - c.start) / total));
          if (v.ended || v.currentTime >= c.end) {
            v.pause();
            resolve();
            return;
          }
          requestAnimationFrame(frame);
        }
        frame();
      });
      cut?.pause();
      elapsed += c.end - c.start;
    }
    recorder.stop();
    await stopped;
    if (!parts.length) throw Error("No frames were recorded.");
    return new Blob(parts, { type: recorder.mimeType.split(";")[0] });
  } finally {
    if (recorder.state !== "inactive") recorder.stop();
    for (const v of [...players, ...inserts.values()]) {
      v.pause();
      v.removeAttribute("src");
      v.load();
    }
    stream.getTracks().forEach((t) => t.stop());
    await audio.close();
  }
}
