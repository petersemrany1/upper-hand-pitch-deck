export const manualMasters = {
  walkthrough: {
    label: "Full walkthrough",
    oldName: "Justin",
    file: "No-Walkthrough-No-Answer-Justin.mp4",
  },
  benefits: {
    label: "Short follow-up",
    oldName: "John",
    file: "Received-Walkthrough-No-Answer-John.mp4",
  },
} as const;
export type Master = keyof typeof manualMasters;

type Word = { id: string; text: string; startMs: number };
export function sourceGreeting(words: Word[], oldName: string) {
  const clean = (word: string) => word.toLowerCase().replace(/[^\p{L}]/gu, "");
  if (
    words.length < 2 ||
    !["hey", "hi", "hello"].includes(clean(words[0].text)) ||
    clean(words[1].text) !== clean(oldName) ||
    words[1].startMs > 2200
  )
    throw Error(
      "The original greeting didn’t match the recording. Check it in Sync Studio.",
    );
  return {
    word: words[1],
    sentence: words
      .slice(0, 12)
      .map((w) => w.text)
      .join(" "),
  };
}
export type ManualTake = {
  stage: "transcribing" | "previewing" | "preview" | "rendering" | "finished";
  ticket: string;
  name: string;
  master: Master;
  sentence?: string;
  audio?: string;
  greetingPrice?: number;
  quoteExpires?: number;
  previewExpires?: number;
  openingEnd?: number;
  pronunciation?: string;
  seconds?: number;
  url?: string;
};

export type EditSlot = {
  sourceStartMs: number;
  sourceDurationMs: number;
  outputStartMs: number;
  outputDurationMs: number;
};

// A bounded segment keeps the rest of the source recording, including its audio.
// Starting at zero preserves the pause before the name. The short tail joins
// the original audio at the same point on both timelines.
export function greetingSegment(
  slots: EditSlot[] | undefined,
  previewMs: number,
) {
  const slot = slots?.[0];
  if (
    slots?.length !== 1 ||
    !slot ||
    ![
      slot.sourceStartMs,
      slot.outputStartMs,
      slot.sourceDurationMs,
      slot.outputDurationMs,
      previewMs,
    ].every(Number.isFinite) ||
    slot.sourceStartMs < 0 ||
    slot.outputStartMs < 0 ||
    slot.sourceDurationMs <= 0 ||
    slot.outputDurationMs <= 0 ||
    slot.sourceStartMs > 2200 ||
    Math.abs(slot.outputStartMs - slot.sourceStartMs) > 40
  )
    throw Error("The name timing is unclear. Make a new preview.");
  const audioEnd = slot.outputStartMs + slot.outputDurationMs;
  if (Math.max(audioEnd, slot.sourceStartMs + slot.sourceDurationMs) > 5000)
    throw Error(
      "Sync could not isolate the opening name. Make a new greeting preview.",
    );
  const tail = Math.min(160, previewMs - audioEnd);
  if (tail < 0 || audioEnd + tail >= previewMs)
    throw Error("Sync could not isolate the greeting. Make a new preview.");
  const audioSeconds = (audioEnd + tail) / 1000;
  const videoSeconds =
    (slot.sourceStartMs + slot.sourceDurationMs + tail) / 1000;
  return {
    audioSeconds,
    videoSeconds,
    quotedSeconds: Math.ceil(Math.max(audioSeconds, videoSeconds) * 30) / 30,
  };
}
