// Read only the opening of Sync's WAV. Compare the synthesised name with the
// untouched speech that follows it, on the same audio track and gain setting.
import type { EditSlot } from "./firm-manual-video";

const prefixSize = 2 * 1024 * 1024;
type Frame = { rms: number; clipped: number; pitch: number };

function median(values: number[]) {
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)] || 0;
}

function measure(samples: Float32Array, rate: number): Frame {
  let energy = 0,
    peaks = 0;
  for (const s of samples) {
    energy += s * s;
    if (Math.abs(s) >= 0.995) peaks++;
  }
  const rms = Math.sqrt(energy / samples.length);
  let pitch = 0;
  if (rms > 0.008) {
    const correlations: number[] = [];
    const low = Math.ceil(rate / 430),
      high = Math.floor(rate / 65);
    let best = 0;
    for (let lag = low; lag <= high; lag++) {
      let xy = 0,
        xx = 0,
        yy = 0;
      for (let i = high; i < samples.length; i++) {
        const a = samples[i],
          b = samples[i - lag];
        xy += a * b;
        xx += a * a;
        yy += b * b;
      }
      const c = xy / (Math.sqrt(xx * yy) || 1);
      correlations[lag] = c;
      best = Math.max(best, c);
    }
    for (let k = low + 1; k < high; k++) {
      if (
        correlations[k] > 0.8 &&
        correlations[k] >= best * 0.97 &&
        correlations[k] >= correlations[k - 1] &&
        correlations[k] > correlations[k + 1]
      ) {
        pitch = rate / k;
        break;
      }
    }
  }
  return { rms, clipped: peaks / samples.length, pitch };
}

export function openingAudioIssue(
  bytes: Uint8Array,
  slot: EditSlot,
): string | undefined {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (p: number) => String.fromCharCode(...bytes.subarray(p, p + 4));
  if (bytes.length < 44 || tag(0) !== "RIFF" || tag(8) !== "WAVE") return;
  let format = 0,
    channels = 0,
    hz = 0,
    bits = 0,
    stride = 0;
  for (let p = 12; p + 8 <= bytes.length; ) {
    const size = v.getUint32(p + 4, true),
      start = p + 8;
    if (tag(p) === "fmt " && size >= 16 && start + size <= bytes.length) {
      format = v.getUint16(start, true);
      channels = v.getUint16(start + 2, true);
      hz = v.getUint32(start + 4, true);
      stride = v.getUint16(start + 12, true);
      bits = v.getUint16(start + 14, true);
      if (format === 65534 && size >= 40)
        format = v.getUint16(start + 24, true);
    }
    if (tag(p) === "data") {
      if (
        !(
          (format === 1 && [16, 24, 32].includes(bits)) ||
          (format === 3 && bits === 32)
        ) ||
        channels < 1 ||
        channels > 8 ||
        hz < 8000 ||
        hz > 192000 ||
        stride !== (channels * bits) / 8
      )
        return;
      const length = Math.floor(Math.min(size, bytes.length - start) / stride);
      const step = Math.max(1, Math.round(hz / 8000)),
        rate = hz / step;
      const frameSize = Math.round(0.04 * rate);
      function frames(from: number, to: number) {
        const out: Frame[] = [];
        const limit = Math.min(length, Math.floor((to * hz) / 1000));
        for (
          let pos = Math.max(0, Math.ceil((from * hz) / 1000));
          pos + frameSize * step <= limit;
          pos += frameSize * step
        ) {
          const samples = new Float32Array(frameSize);
          for (let i = 0; i < frameSize; i++) {
            const k = start + (pos + i * step) * stride;
            if (format === 3) samples[i] = v.getFloat32(k, true);
            else if (bits === 16) samples[i] = v.getInt16(k, true) / 32768;
            else if (bits === 24)
              samples[i] =
                (v.getInt8(k + 2) * 65536 + v.getUint16(k, true)) / 8388608;
            else samples[i] = v.getInt32(k, true) / 2147483648;
          }
          out.push(measure(samples, rate));
        }
        return out;
      }
      const end = slot.outputStartMs + slot.outputDurationMs;
      const reference = frames(end + 100, end + 2600).filter(
        (f) => f.rms > 0.015,
      );
      const name = frames(slot.outputStartMs, end);
      if (reference.length < 5 || name.length < 3) return;
      const baseline = median(reference.map((f) => f.rms));
      if (Math.max(...name.map((f) => f.rms)) < baseline / 12)
        return "The name was too quiet.";
      const speech = name.filter((f) => f.rms > 0.008);
      if (speech.length < 3) return;
      if (
        median(speech.map((f) => f.clipped)) > 0.06 &&
        median(reference.map((f) => f.clipped)) < 0.01
      )
        return "The greeting audio was distorted.";
      const voiced = speech.map((f) => f.pitch).filter(Boolean);
      const refVoiced = reference.map((f) => f.pitch).filter(Boolean);
      if (voiced.length >= 5 && refVoiced.length >= 8) {
        const ratio = median(voiced) / median(refVoiced);
        if (ratio > 2.2 || ratio < 0.45)
          return "The name changed pitch sharply compared with your recording.";
      }
      return;
    }
    p = start + size + (size % 2);
  }
}

export async function checkGreetingAudio(url: string, slot: EditSlot) {
  try {
    const r = await fetch(url, {
      headers: { Range: "bytes=0-" + (prefixSize - 1) },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok || !r.body) return;
    const reader = r.body.getReader(),
      bytes = new Uint8Array(prefixSize);
    let n = 0;
    try {
      while (n < prefixSize) {
        const { value, done } = await reader.read();
        if (done) break;
        const chunk = value.subarray(0, prefixSize - n);
        bytes.set(chunk, n);
        n += chunk.length;
      }
    } finally {
      void reader.cancel().catch(() => {});
    }
    return openingAudioIssue(bytes.subarray(0, n), slot);
  } catch {
    // Unsupported media or a range request failure still goes through the
    // independent transcript check and Peter's listening approval.
    return;
  }
}
