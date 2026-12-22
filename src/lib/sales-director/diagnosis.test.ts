import { test, expect } from "bun:test";
import { redact } from "./redact.server";
import { validate } from "./assess.server";
import { relevantExample, isPractice } from "./diagnosis";
const first = "We offer a payment plan.";
const second = "Would you be open to information about super?";
const last = "I still can't afford it.";
const full = [first, second, last].join(" ");
const raw = {
  plan: first,
  superInfo: second,
  barrier: last,
  stage: 8,
  issue: "Cost concern",
  quote: first,
  action: "Clarify cost",
  observed: "Cost came up.",
  change: "Check what part matters.",
  line: "Is it the total or the timing?",
};
test("only recognised words survive, including through a payment and contact exchange", () => {
  const clean = redact(
    "Hi Will, this is Nina. How long has this been going on? I live at 42 XYZ Road. My email is will@invalid.example. My credit card is four zero. 1234 5678. seven eight zero nine. I take finasteride. " +
      full,
    ["Will", "Nina"],
  );
  expect(clean).not.toMatch(
    /will|nina|road|xyz|@|four|zero|seven|eight|nine|finasteride|\d/i,
  );
  expect(clean).toContain("How long has this been going on?");
  expect(clean).toContain(first);
  expect(clean).toContain(last);
});
test("cost needs two ordered offers and a subsequent explicit inability, never a tag", () => {
  expect(validate(raw, full).barrier).toBe(last);
  for (const source of [
    first + " " + last,
    second + " " + last,
    last + " " + first + " " + second,
    first + " " + last + " " + second,
    first + " " + second,
    first + " " + second + " No thanks.",
  ]) {
    expect(validate(raw, source).barrier).toBe("");
  }
  expect(
    validate(
      { ...raw, plan: "I don't have a payment plan." },
      "I don't have a payment plan. " + second + " " + last,
    ).barrier,
  ).toBe("");
});
test("invented passages, quotes containing redactions and unsafe advice are suppressed", () => {
  const result = validate(
    {
      ...raw,
      quote: "I think you should book.",
      why: "What made you come in?",
      ready: "I was [private] about that.",
    },
    full + " I was [private] about that.",
  );
  expect(result.action).toBe("Check the recording");
  expect(result.quote).toBe("");
  expect(result.evidence).toEqual({});
  expect(result.change).toBe("");
  expect(validate({ ...raw, line: "You qualify for super." }, full).line).toBe(
    "",
  );
  expect(
    validate({ ...raw, change: "You get guaranteed access." }, full).change,
  ).toBe("");
});
test("respect a decline without proposing a retry", () => {
  const result = validate({ ...raw, issue: "Declined" }, full);
  expect(result.action).toBe("Respect a boundary");
  expect(isPractice(result)).toBe(false);
  expect(result.line).toBe("");
});
test("comparison must match the behaviour, age, direction, different enquiry and rep", () => {
  const c = { age: "Within 24 hours", rep: "Bec", outbound: true, lead: "a" };
  const win = {
    ...c,
    rep: "Nina",
    lead: "b",
    words: "Why are you considering it now?",
    skill: "why",
    id: "b1",
    at: 0,
  };
  const d = validate({ ...raw, action: "Explore why now" }, full);
  expect(relevantExample(d, c, [win])).toEqual(win);
  for (const overrides of [
    { rep: "Bec" },
    { lead: "a" },
    { skill: "time" },
    { outbound: false },
    { age: null },
  ]) {
    expect(relevantExample(d, c, [{ ...win, ...overrides }])).toBeUndefined();
  }
});

test("fallback uses only redacted words and never persists provider error text", async () => {
  const { assess } = await import("./assess.server");
  const original = globalThis.fetch;
  const sent: string[] = [];
  try {
    globalThis.fetch = (async (_url, init) => {
      sent.push(String(init?.body));
      if (sent.length === 1)
        return Response.json(
          {
            error: {
              code: "model_not_found",
              message: "private provider message",
            },
          },
          { status: 404 },
        );
      return Response.json({
        content: [{ type: "tool_use", name: "hair_coaching", input: raw }],
        usage: { input_tokens: 1200, output_tokens: 220 },
      });
    }) as typeof fetch;
    const result = await assess(
      redact("Hello Monica. " + full, ["Monica"]),
      "first",
      "second",
    );
    expect(sent).toHaveLength(2);
    expect(sent.join("")).not.toContain("Monica");
    expect(result.result.provider).toBe("haiku-4-5");
    expect(result.result.quote).toBe(first);
    expect(JSON.stringify(result)).not.toContain("private provider message");
  } finally {
    globalThis.fetch = original;
  }
});

test("source selection uses exact indexed turns even when speech is masked or repeated", () => {
  const text =
    "Hello there. I would rather wait until [time]. Is the link working? Hello there.";
  const result = validate({ ...raw, quote: 2, reply: 3 }, text);
  expect(result.quote).toBe("I would rather wait until [time].");
  expect(result.reply).toBe("Is the link working?");
  expect(validate({ ...raw, quote: 77 }, text).action).toBe(
    "Check the recording",
  );
  expect(validate({ ...raw, quote: 2, reply: 1 }, text).reply).toBe("");
  expect(validate({ ...raw, quote: 0 }, text).quote).toBe("");
});

import { inContext } from "./context.server";
test("an earlier refund explanation changes the coaching when the caller asks again", () => {
  const d = validate(raw, full);
  const objection = "I don't understand why you need a deposit";
  const intro =
    "This is just to secure your spot, and then you get that fully refunded when you arrive.";
  const next = inContext(d, intro + " " + objection);
  expect(next.action).toBe("Check understanding");
  expect(next.reply).toBe(objection);
  expect(next.evidence.hold).toContain("secure your spot");
  expect(inContext(d, objection + " " + intro).action).toBe(d.action);
  const masked = {
    rep: "Nina",
    lead: "b",
    age: "old",
    outbound: true,
    words: "your [private] is fully refunded when you arrive",
    skill: "hold",
    id: "1",
    at: 1,
  };
  const c = { rep: "Bec", lead: "a", age: "old", outbound: true };
  expect(relevantExample(next, c, [masked])).toBeUndefined();
  expect(
    relevantExample(next, c, [masked, { ...masked, words: next.evidence.hold }])
      ?.words,
  ).toBe(next.evidence.hold);
});
test("payment reluctance and subsequent link check are both shown without revealing intervening details", () => {
  const d = validate(raw, full);
  const q =
    "I don't know if I'm comfortable enough to give that over the phone.";
  const next = inContext(
    d,
    q + " My name is [contact]. Has that link come through to you?",
  );
  expect(next.quote).toContain("comfortable");
  expect(next.reply).toContain("link");
  expect(next.action).toBe("Respect a boundary");
  expect(JSON.stringify(next)).not.toContain("contact");
});
