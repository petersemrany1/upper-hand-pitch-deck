// Review the centre of these portrait selfie takes, where the speaker's face is framed.
// Motion is a freeze check. Voice, pronunciation and lip alignment still need a listener.
export class OpeningMotion {
  private previous?: Uint8ClampedArray;
  private previousTime = 0;
  private stillSince = 0;
  private frames = 0;
  failed = false;

  frame(pixels: Uint8ClampedArray, time: number) {
    if (this.failed || !Number.isFinite(time)) return;
    if (!this.previous) {
      if (time > 0.15) this.failed = true;
      this.stillSince = time;
    } else {
      const gap = time - this.previousTime;
      if (gap <= 0 || gap > 0.115) {
        this.failed = true;
        return;
      }
      let difference = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        difference +=
          Math.abs(pixels[i] - this.previous[i]) +
          Math.abs(pixels[i + 1] - this.previous[i + 1]) +
          Math.abs(pixels[i + 2] - this.previous[i + 2]);
      }
      const mean = difference / (pixels.length * 0.75);
      // A nearly stationary camera still has sensor motion. Only flag frames
      // that are near-identical after compression (mean channel units out of 255).
      if (mean > 0.25) this.stillSince = time;
      else if (time - this.stillSince >= 0.125) this.failed = true;
    }
    this.frames++;
    this.previous = pixels;
    this.previousTime = time;
  }

  get passed() {
    return !this.failed && this.frames >= 55 && this.previousTime >= 3.95;
  }
}

export function observeOpening(
  video: HTMLVideoElement,
  finished: (passed: boolean) => void,
) {
  if (video.currentTime > 0.15 || !video.requestVideoFrameCallback) return;
  const canvas = document.createElement("canvas");
  canvas.width = 96;
  canvas.height = 64;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    finished(false);
    return;
  }
  const motion = new OpeningMotion();
  let callback = 0;
  function stop() {
    video.cancelVideoFrameCallback(callback);
    video.removeEventListener("pause", stop);
    video.removeEventListener("seeking", stop);
    video.removeEventListener("emptied", stop);
    video.removeEventListener("volumechange", volume);
    video.removeEventListener("ratechange", rate);
  }
  function volume() {
    if (video.muted || !video.volume) {
      stop();
      finished(false);
    }
  }
  function rate() {
    if (video.playbackRate !== 1) {
      stop();
      finished(false);
    }
  }
  const frame: VideoFrameRequestCallback = (_, info) => {
    if (
      video.paused ||
      video.muted ||
      !video.volume ||
      video.playbackRate !== 1
    ) {
      stop();
      finished(false);
      return;
    }
    try {
      ctx!.drawImage(
        video,
        video.videoWidth * 0.2,
        video.videoHeight * 0.4,
        video.videoWidth * 0.55,
        video.videoHeight * 0.35,
        0,
        0,
        canvas.width,
        canvas.height,
      );
      motion.frame(
        ctx!.getImageData(0, 0, canvas.width, canvas.height).data,
        info.mediaTime,
      );
    } catch {
      stop();
      finished(false);
      return;
    }
    if (motion.failed || info.mediaTime >= 3.95) {
      stop();
      finished(motion.passed);
      return;
    }
    callback = video.requestVideoFrameCallback(frame);
  };
  video.addEventListener("pause", stop);
  video.addEventListener("seeking", stop);
  video.addEventListener("emptied", stop);
  video.addEventListener("volumechange", volume);
  video.addEventListener("ratechange", rate);
  callback = video.requestVideoFrameCallback(frame);
}
