import { describe, expect, test } from "bun:test";
import { replyPlan, ruleIntent, intentPrompt, type ReplyIntent } from "./lead-auto-text-replies";
import { classifyReply } from "./lead-auto-text-replies.server";

describe("keyword fallback", () => {
  const cases: [string, "intro" | "nudge", ReplyIntent][] = [
    ["Thanks 👍", "intro", "thanks"],
    ["👍", "intro", "thanks"],
    ["ok", "intro", "thanks"],
    ["Cheers mate", "intro", "thanks"],
    ["ok", "nudge", "call_me"],
    ["Yes please", "nudge", "call_me"],
    ["Yes", "nudge", "call_me"],
    ["call me now", "intro", "call_me"],
    ["I'm free now", "intro", "call_me"],
    ["Can you call after 5pm", "nudge", "later"],
    ["At work, tomorrow?", "nudge", "later"],
    ["How much does it cost?", "intro", "question"],
    ["No thanks", "nudge", "not_interested"],
    ["STOP", "intro", "not_interested"],
    ["Wrong number", "intro", "wrong_number"],
    ["I never enquired", "intro", "wrong_number"],
    ["My brother filled it in for me", "intro", "other"],
  ];
  for (const [body, answered, want] of cases) test(`${answered}: "${body}" → ${want}`, () => expect(ruleIntent(body, answered)).toBe(want));
});

describe("what happens next", () => {
  test("only 'wants a call' gets an automatic answer", () => {
    for (const i of ["thanks", "later", "question", "not_interested", "wrong_number", "other"] as ReplyIntent[]) expect(replyPlan(i).autoAnswer).toBe(false);
    expect(replyPlan("call_me").autoAnswer).toBe(true);
  });
  test("thanks and questions still go to the top of the queue; later and no don't", () => {
    expect(replyPlan("thanks").topOfQueue).toBe(true);
    expect(replyPlan("question").topOfQueue).toBe(true);
    expect(replyPlan("later").topOfQueue).toBe(false);
    expect(replyPlan("not_interested").stopTexts).toBe(true);
    expect(replyPlan("wrong_number").stopTexts).toBe(true);
  });
  test("the AI prompt guards against instructions inside replies", () => {
    expect(intentPrompt("legal")).toContain("untrusted data");
    expect(intentPrompt("legal")).not.toMatch(/family|divorce/i);
  });
});

describe("AI reading", () => {
  const ok = (content: string) => (async () => new Response(JSON.stringify({ choices: [{ message: { content } }] }))) as unknown as typeof fetch;
  test("uses the AI's answer, sending only the message text", async () => {
    process.env.LOVABLE_API_KEY = "test";
    let sent = "";
    const fake = (async (_u: string, init: RequestInit) => { sent = String(init.body); return new Response(JSON.stringify({ choices: [{ message: { content: '{"intent":"later"}' } }] })); }) as unknown as typeof fetch;
    expect(await classifyReply({ body: "maybe arvo", sentText: "Hi Sam…", answered: "intro", business: "hair" }, fake)).toMatchObject({ intent: "later", source: "ai" });
    expect(sent).toContain("maybe arvo");
    expect(sent).not.toMatch(/04\d{8}|\+614/);
  });
  test("reads when they want the call", async () => {
    process.env.LOVABLE_API_KEY = "test";
    const r = await classifyReply({ body: "call me friday at 2", sentText: null, answered: "intro", business: "hair", now: "Thursday 2026-12-03 14:00" },
      ok('{"intent":"later","when":{"day":"friday","time":"14:00","part":null}}'));
    expect(r.when).toEqual({ day: "friday", time: "14:00", part: null });
    // The AI said later but gave no time: the keyword reading fills it in.
    const r2 = await classifyReply({ body: "tomorrow arvo pls", sentText: null, answered: "intro", business: "hair" }, ok('{"intent":"later"}'));
    expect(r2.when).toEqual({ day: "tomorrow", time: null, part: "afternoon" });
    // No time for anything but "later".
    const r3 = await classifyReply({ body: "yes call me at 2", sentText: null, answered: "nudge", business: "hair" }, ok('{"intent":"call_me","when":{"time":"14:00"}}'));
    expect(r3.when).toEqual({ day: null, time: null, part: null });
    // Without AI, keywords alone.
    delete process.env.LOVABLE_API_KEY;
    const r4 = await classifyReply({ body: "busy now, after 5?", sentText: null, answered: "intro", business: "legal" }, ok("{}"));
    expect(r4).toMatchObject({ intent: "later", source: "rules", when: { time: "17:00" } });
  });
  test("prompt carries their clock", () => {
    expect(intentPrompt("hair", "Thursday 2026-12-03 14:00")).toContain("Their local time now: Thursday 2026-12-03 14:00");
  });
  test("falls back to keywords on a bad answer, an error, or no key", async () => {
    process.env.LOVABLE_API_KEY = "test";
    expect(await classifyReply({ body: "Thanks 👍", sentText: null, answered: "intro", business: "hair" }, ok('{"intent":"buy now"}'))).toMatchObject({ intent: "thanks", source: "rules" });
    const boom = (async () => { throw new Error("down"); }) as unknown as typeof fetch;
    expect((await classifyReply({ body: "yes", sentText: null, answered: "nudge", business: "legal" }, boom)).source).toBe("rules");
    delete process.env.LOVABLE_API_KEY;
    expect((await classifyReply({ body: "yes", sentText: null, answered: "nudge", business: "legal" }, ok('{"intent":"thanks"}'))).intent).toBe("call_me");
  });
});
