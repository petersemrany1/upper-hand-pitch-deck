import { expect, test } from "bun:test";
import { openingAudioIssue } from "./firm-greeting-audio";

const slot = {
  sourceStartMs: 250,
  outputStartMs: 250,
  sourceDurationMs: 450,
  outputDurationMs: 450,
};
function wav(nameHz: number, nameLevel: number, distort = false) {
  const hz = 16000,
    count = hz * 3;
  const out = new Uint8Array(44 + count * 2),
    v = new DataView(out.buffer);
  const put = (pos: number, text: string) =>
    out.set(new TextEncoder().encode(text), pos);
  put(0, "RIFF");
  v.setUint32(4, out.length - 8, true);
  put(8, "WAVE");
  put(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, hz, true);
  v.setUint32(28, hz * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  put(36, "data");
  v.setUint32(40, count * 2, true);
  for (let i = 0; i < count; i++) {
    const t = i / hz,
      name = t >= 0.25 && t < 0.7;
    const sample =
      Math.sin(t * 2 * Math.PI * (name ? nameHz : 130)) *
      (name ? nameLevel : 0.2);
    v.setInt16(
      44 + i * 2,
      Math.round(
        Math.max(-1, Math.min(1, distort && name ? sample * 20 : sample)) *
          32767,
      ),
      true,
    );
  }
  return out;
}
test("flags severe differences in the edited word, allowing normal variation and unsupported formats", () => {
  expect(openingAudioIssue(wav(145, 0.18), slot)).toBeUndefined();
  expect(openingAudioIssue(wav(145, 0.0008), slot)).toContain("quiet");
  expect(openingAudioIssue(wav(340, 0.2), slot)).toContain("pitch");
  expect(openingAudioIssue(wav(145, 0.2, true), slot)).toContain("distorted");
  expect(openingAudioIssue(new Uint8Array(10), slot)).toBeUndefined();
});
