import { expect, mock, test } from "bun:test";
import { greetingSegment, inspectOpening } from "./firm-manual-video";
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
let previewSpoken = "Pippa";
let videoSpoken = "Pippa";
const spoken = (name: string) => [
  { id: "0", text: "Hey,", startMs: 0 },
  { id: "1", text: name + ".", startMs: 250 },
  { id: "2", text: "It’s", startMs: 1500 },
  { id: "3", text: "Peter.", startMs: 1700 },
];
test("a later mention or an original name cannot confirm a greeting", () => {
  const original = "Hey Justin it's Peter";
  expect(
    inspectOpening(
      [...spoken("Justin"), ...spoken("Sefike")],
      original,
      "Sefike",
      "Justin",
      "justin",
    ).originalHeard,
  ).toBe(true);
  expect(
    inspectOpening(spoken("Şefike"), original, "Sefike", "Justin", "").matches,
  ).toBe(true);
  expect(
    inspectOpening(spoken("Sefike Anne"), original, "Sefike", "Justin", "")
      .matches,
  ).toBe(false);
});
const edits: { body: Record<string, any>; id: string }[] = [];
const realAudio = { ...(await import("./firm-greeting-audio")) };
let badAudio: string | undefined;
mock.module("./firm-greeting-audio", () => ({
  ...realAudio,
  checkGreetingAudio: async () => badAudio,
}));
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
  approvedVoiceForSource: async () => "approved-original-voice",
  hostedVideo: async () => "https://example.com/original.mp4",
  sync: async (
    path: string,
    _key: string,
    body: Record<string, any>,
    id: string,
  ) => {
    calls.push(path);
    if (path === "transcriptions") {
      if (
        body.sourceAudioUrl === "https://example.com/preview.wav" &&
        body.endMs === 5000
      )
        return { id: "voice-check" };
      if (
        body.sourceVideoUrl === "https://example.com/finished.mp4" &&
        body.endMs === 5000
      )
        return { id: "output-check" };
      if (
        body.sourceVideoUrl === "https://example.com/original.mp4" &&
        !body.endMs
      )
        return { id: "transcript" };
      throw Error("Wrong media supplied for transcription.");
    }
    if (
      path === "transcriptions/voice-check" ||
      path === "transcriptions/output-check"
    )
      return {
        status: "COMPLETED",
        transcript: {
          segments: [
            {
              words: spoken(
                path.endsWith("voice-check") ? previewSpoken : videoSpoken,
              ),
            },
          ],
        },
      };
    if (path === "generate/paid-render")
      return {
        status: "COMPLETED",
        outputUrl: "https://example.com/finished.mp4",
      };
    if (path === "transcriptions/transcript")
      return {
        status: "COMPLETED",
        id: "transcript",
        speakerCount: 1,
        transcript: {
          segments: [
            {
              words: spoken("Justin"),
            },
          ],
        },
      };
    if (path === "dialogue-edits") {
      edits.push({ body, id });
      return { id: "edit" };
    }
    if (path === "dialogue-edits/edit")
      return {
        status: "COMPLETED",
        voiceId: "used-voice",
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
  const checking = await manualVideo(actor, {
    action: "poll",
    app,
    ticket: previewing.take!.ticket,
  });
  expect(checking.take?.stage).toBe("checking-preview");
  const poll = (ticket: string) =>
    manualVideo(actor, { action: "poll", app, ticket });
  previewSpoken = "Justin";
  const wrong = await poll(checking.take!.ticket);
  expect(wrong.take?.stage).toBe("transcribing");
  expect(edits[0].body.voiceId).toBe("approved-original-voice");
  expect(wrong.take?.retryReason).toContain("Justin");
  expect(wrong.take?.greetingPrice).toBeUndefined();
  let attempt = wrong;
  for (let n = 0; n < 2; n++) {
    attempt = await poll(attempt.take!.ticket);
    attempt = await poll(attempt.take!.ticket);
    attempt = await poll(attempt.take!.ticket);
  }
  expect(attempt.take?.stage).toBe("blocked");
  expect(new Set(edits.map((e) => e.id)).size).toBe(3);
  expect(edits[1].body.rerunOfJobId).toBe("edit");
  expect(edits[1].body.voiceId).toBeUndefined();
  const redo = await manualVideo(actor, {
    action: "redo",
    app,
    ticket: attempt.take!.ticket,
    attempt: "manual-redo",
  });
  expect(redo.take?.name).toBe("Pippa");
  expect(redo.take?.takeNumber).toBe(4);
  const newEdit = await poll(redo.take!.ticket);
  expect(edits.at(-1)?.body.sourceVideoUrl).toBe(
    "https://example.com/original.mp4",
  );
  expect(edits.at(-1)?.id).toBe("manual-redo.manual-preview");
  badAudio = "The name changed pitch sharply compared with your recording.";
  const badVoice = await poll(newEdit.take!.ticket);
  expect(badVoice.take?.stage).toBe("transcribing");
  expect(badVoice.take?.retryReason).toBe(badAudio);
  badAudio = undefined;
  previewSpoken = "Pippa";
  const preview = await poll(checking.take!.ticket);
  expect(seconds).toBe(34 / 30);
  expect(preview.take?.greetingPrice).toBe(0.19);
  expect(calls).not.toContain("generate");
  const data = {
    action: "generate" as const,
    app,
    ticket: preview.take!.ticket,
    soundsLikeMe: true as const,
    price: 0.19,
  };
  await expect(
    manualVideo(actor, { ...data, soundsLikeMe: undefined }),
  ).rejects.toThrow();
  await expect(manualVideo(actor, { ...data, price: 0.01 })).rejects.toThrow();
  await expect(
    manualVideo(actor, { ...data, app: "wrong firm" }),
  ).rejects.toThrow();
  await expect(manualVideo("other", data)).rejects.toThrow();
  expect(calls).not.toContain("generate");
  const rendering = await manualVideo(actor, data);
  expect(submitted?.outputAudio).toEqual({ refId: "greeting" });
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
  const checkOutput = await poll(rendering.take!.ticket);
  expect(checkOutput.take?.stage).toBe("checking-video");
  expect(checkOutput.take?.url).toBeUndefined();
  videoSpoken = "Justin";
  const wrongVideo = await poll(checkOutput.take!.ticket);
  expect(wrongVideo.take?.stage).toBe("blocked");
  expect(wrongVideo.take?.url).toBeUndefined();
  expect((await poll(wrongVideo.take!.ticket)).take?.stage).toBe("blocked");
  await expect(
    manualVideo(actor, {
      action: "save-render",
      app,
      ticket: wrongVideo.take!.ticket,
    }),
  ).rejects.toThrow();
  videoSpoken = "Another";
  expect((await poll(checkOutput.take!.ticket)).take?.stage).toBe("blocked");
  videoSpoken = "Pippa";
  const good = await poll(checkOutput.take!.ticket);
  expect(good.take?.url).toBe("https://example.com/finished.mp4");
  expect(good.take?.heardWords).toContain("Pippa");
  expect((await poll(good.take!.ticket)).take?.stage).toBe("finished");
  expect(calls.filter((call) => call === "generate")).toHaveLength(1);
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
