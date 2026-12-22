import { expect, test } from "bun:test";
import {
  blocks,
  compact,
  align,
  splitWav,
  safeLines,
  sensitiveAudio,
} from "./channel.server";
import { combine, chooseAnchor } from "./script-coach.server";
import { passage } from "./script";
import { coachingDays } from "./daily";
import { story, type Lead, type Call } from "./evidence";
const words = (s: string) =>
  s.split(" ").map((word, i) => ({ word, start: i, end: i + 1 }));
const v = {
  decision: "They asked why a deposit was needed.",
  focus: "Deposit",
  why: "The refund timing did not address the purpose of the hold.",
  anchor: 2,
  next: "Ask about the hold.",
  say: "What would help?",
  draft: "Tomorrow, check the reason for hesitation.",
  caller: "1-2",
  rep: "3",
};
test("two-channel alignment keeps exact original lines, rejects ambiguity, never overrides audio", () => {
  const source = "We refund it on arrival. Why is a deposit required? Okay.";
  const lines = align(
    safeLines(source),
    words("We refund it on arrival"),
    words("Why is a deposit required"),
  );
  expect(lines.map((l) => l.text).join(" ")).toBe(source);
  expect(lines.map((l) => l.who)).toEqual(["rep", "caller", "unknown"]);
  const a = combine(lines, v);
  expect(a.lines.map((l) => l.source)).toEqual([
    "channel",
    "channel",
    "unknown",
  ]);
  expect(a.lines[0].who).toBe("rep");
  expect(a.read.anchor).toBe(1);
  expect(passage(lines, 1)).toEqual({ from: 0, to: 3 });
  expect(() => combine(lines, { ...v, anchor: 999 })).toThrow();
});
test("credential exchanges stay out of channel requests and owner script", () => {
  const raw =
    "Why a deposit? Your card number please. Four. Five. Six. Security code. 239.";
  expect(sensitiveAudio(raw)).toBe(true);
  expect(
    safeLines(raw)
      .slice(1)
      .every((l) => l.text === "[private]"),
  ).toBe(true);
  expect(sensitiveAudio("Why do you need a deposit?")).toBe(false);
});
test("PCM stereo is separated without confusing the channels or processing mono", async () => {
  const buffer = new ArrayBuffer(32044),
    w = new DataView(buffer);
  w.setUint32(0, 0x52494646);
  w.setUint32(8, 0x57415645);
  w.setUint32(12, 0x666d7420);
  w.setUint32(16, 16, true);
  w.setUint16(20, 1, true);
  w.setUint16(22, 2, true);
  w.setUint32(24, 8000, true);
  w.setUint16(34, 16, true);
  w.setUint32(36, 0x64617461);
  w.setUint32(40, 32000, true);
  for (let i = 44; i < 32044; i += 4) {
    w.setInt16(i, 1100, true);
    w.setInt16(i + 2, -2010, true);
  }
  const streamed = [];
  const stream = new ReadableStream({
    start(c) {
      for (let j = 0; j < buffer.byteLength; j += 57)
        c.enqueue(new Uint8Array(buffer.slice(j, j + 57)));
      c.close();
    },
  });
  for await (const pair of blocks(stream)) streamed.push(pair);
  expect(streamed.length).toBe(1);
  expect(compact(streamed[0].a).restore(0.3)).toBe(0.3);
  expect(safeLines("That is $12,500 or $150 a week.")[0].text).toBe(
    "That is $12,500 or $150 a week.",
  );
  expect(
    combine(safeLines("Okay. Why a deposit?"), {
      ...v,
      why: "The caller at line 183 asked why the hold was needed.",
    }).read.why,
  ).toBe("The caller asked why the hold was needed.");
  const audio = splitWav(buffer)!;
  expect(new DataView(audio.a).getInt16(44, true)).toBe(1100);
  expect(new DataView(audio.b).getInt16(44, true)).toBe(-2010);
  expect(splitWav(audio.a)).toBeNull();
});
test("over two minutes, still unsold after a booking alone, no service calls after sale", () => {
  const l = { id: "lead", booked: 5, paid: null } as Lead;
  const c = {
    lead: "lead",
    at: 15,
    rep: "A",
    secs: 121,
    status: "completed",
    id: "A",
  } as Call;
  expect(
    story(l, [c, { ...c, secs: 120 }], "A", 30, true).conversations,
  ).toHaveLength(1);
  expect(
    story({ ...l, paid: 10 }, [c], "A", 30, true).conversations,
  ).toHaveLength(0);
});
test("draft uses one vote per lead, separates reps and Sydney dates, and splits paid outcomes from unsold reviews", () => {
  const read = combine(safeLines("Hello. Is this required?"), v).read;
  const c = {
    lead: "a",
    at: Date.parse("2026-12-21T13:01Z"),
    rep: "Bec",
    paid: false,
    script: { state: "ready", read },
  };
  const b = {
    ...c,
    lead: "b",
    script: { ...c.script, read: { ...read, focus: "Callback" as const } },
  };
  const days = coachingDays([
    c,
    c,
    c,
    b,
    { ...b, lead: "c" },
    { ...b, rep: "Nina" },
    { ...b, at: c.at - 120000 },
    { ...c, lead: "paid", paid: true, won: true },
  ]);
  expect(days.length).toBe(3);
  expect(days[0].paid).toHaveLength(1);
  expect(days[0].people).toHaveLength(4);
  expect(days[0].groups.flatMap((g) => g.people)).toHaveLength(3);
  expect(days[0]).toMatchObject({
    goal: 2,
    total: 5,
    reviewed: 5,
  });
});

test("a later explicit reply can correct an earlier deposit reference", () => {
  const conversation = [
    "Why the deposit?",
    "Will it be an issue later?",
    "No, not in the New Year.",
    "Bye.",
  ];
  expect(chooseAnchor(conversation, 1, "No, not in the New Year.")).toBe(3);
  expect(() => chooseAnchor(conversation, 4, "Bye")).toThrow();
  expect(() => chooseAnchor(conversation, 200, "unfounded")).toThrow();
});
