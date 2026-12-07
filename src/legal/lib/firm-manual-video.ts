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
  fullPrice?: number;
  seconds?: number;
  url?: string;
};
