import { expect, mock, test } from "bun:test";
import { greetingSegment } from "./firm-manual-video";
const slot = {
  sourceStartMs: 250,
  sourceDurationMs: 400,
  outputStartMs: 250,
  outputDurationMs: 700,
};
test("the source and preview cut back into the same untouched audio after the whole name", () => {
  const s = greetingSegment([slot], 467_000);
  expect(s.videoSeconds).toBe(0.81);
  expect(s.audioSeconds).toBe(1.11);
  expect(s.quotedSeconds).toBe(34 / 30);
});
test("missing, distant, overlapping or full-length timing cannot produce a quote", () => {
  for (const slots of [
    undefined,
    [],
    [slot, slot],
    [{ ...slot, sourceStartMs: 9000 }],
    [{ ...slot, outputStartMs: 1400 }],
    [{ ...slot, outputDurationMs: Infinity }],
    [{ ...slot, sourceDurationMs: 400_000 }],
    [{ ...slot, outputDurationMs: 467_000 }],
  ]) {
    expect(() => greetingSegment(slots, 467_000)).toThrow();
  }
});
const app = "00000000-0000-4000-8000-000000000001";
const actor = "peter";
let submitted: Record<string, any> | undefined;
let seconds = 0;
const calls: string[] = [];
const storage = {
  download: async () => ({ data: new Blob(["video"]) }),
  info: async (path: string) => ({
    data: path === "manual/" + app + "/reviewed.mp4" ? { size: 100 } : null,
  }),
};
mock.module("@/legal/runtime/env", () => ({
  legalEnv: { SYNC_API_KEY: "test-fixture" },
}));
mock.module("./firm-final-video.server", () => ({
  videoSettings: async () => ({ reviewer: actor }),
  videoDb: { storage: { from: () => storage } },
  result: (row: { data: unknown }) => row.data,
}));
mock.module("./firm-watch.server", () => ({
  watchLink: async (firm: string, path: string) => firm + path,
}));
mock.module("./firm-final-render.server", () => ({
  hostedVideo: async () => "https://example.com/original.mp4",
  sync: async (path: string, _key: string, body: Record<string, any>) => {
    calls.push(path);
    if (path === "transcriptions") return { id: "transcript" };
    if (path === "transcriptions/transcript")
      return {
        status: "COMPLETED",
        id: "transcript",
        speakerCount: 1,
        transcript: {
          segments: [
            {
              words: [
                { id: "0", text: "Hey,", startMs: 0 },
                { id: "1", text: "Justin.", startMs: 250 },
              ],
            },
          ],
        },
      };
    if (path === "dialogue-edits") return { id: "edit" };
    if (path === "dialogue-edits/edit")
      return {
        status: "COMPLETED",
        resultSlots: [slot],
        previewAudioUrl: "https://example.com/preview.wav",
        previewDurationMs: 467000,
        segmentLipsyncEnabled: true,
        sectionExpansionEnabled: true,
      };
    if (path === "generations/estimate") {
      seconds = body.duration;
      return {
        estimatedGenerationCost: 0.181,
        durationCheck: { allowed: true },
      };
    }
    if (path === "generate") {
      submitted = body;
      return { id: "paid-render" };
    }
    throw Error("Unexpected request");
  },
}));
const { manualVideo } = await import("./firm-manual-video.server");
test("only explicit approval submits the exact signed greeting segment and preview", async () => {
  const start = await manualVideo(actor, {
    action: "start",
    app,
    name: "Pippa",
    pronunciation: "",
    master: "walkthrough",
    attempt: app,
  });
  const previewing = await manualVideo(actor, {
    action: "poll",
    app,
    ticket: start.take!.ticket,
  });
  const preview = await manualVideo(actor, {
    action: "poll",
    app,
    ticket: previewing.take!.ticket,
  });
  expect(seconds).toBe(34 / 30);
  expect(preview.take?.greetingPrice).toBe(0.19);
  expect(calls).not.toContain("generate");
  const data = {
    action: "generate" as const,
    app,
    ticket: preview.take!.ticket,
    price: 0.19,
  };
  await expect(manualVideo(actor, { ...data, price: 0.01 })).rejects.toThrow();
  await expect(
    manualVideo(actor, { ...data, app: "wrong firm" }),
  ).rejects.toThrow();
  await expect(manualVideo("other", data)).rejects.toThrow();
  expect(calls).not.toContain("generate");
  await manualVideo(actor, data);
  expect(submitted?.input).toEqual([
    { type: "video", url: "https://example.com/original.mp4" },
    {
      type: "audio",
      url: "https://example.com/preview.wav",
      refId: "greeting",
    },
  ]);
  expect(submitted?.segments).toEqual([
    {
      startTime: 0,
      endTime: 0.81,
      audioInput: { refId: "greeting", startTime: 0, endTime: 1.11 },
    },
  ]);
  expect(submitted?.dialogueEdit).toBeUndefined();
});
test("a WhatsApp draft can only use a reviewed file from its own card", async () => {
  expect(
    (await manualVideo(actor, { action: "message", app, clip: "reviewed" }))
      .watchUrl,
  ).toContain("/manual-reviewed.mp4");
  await expect(
    manualVideo(actor, { action: "message", app: "other", clip: "reviewed" }),
  ).rejects.toThrow();
  await expect(
    manualVideo("other", { action: "message", app, clip: "reviewed" }),
  ).rejects.toThrow();
});
