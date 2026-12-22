import type { Diagnosis } from "./diagnosis";

// Read the sequence back from the source. Only bounded, fixed sales phrases
// may be lifted here. Never expose the surrounding unredacted text.
export function inContext(d: Diagnosis, source: string): Diagnosis {
  const text = source.replace(/[’‘]/g, "'").replace(/\s+/g, " ");
  const purpose =
    /\b(?:just )?to secure your (?:appointment|spot|booking)\b/i.exec(text);
  const refund =
    /\b(?:and then )?(?:you(?:'ll| will)? get (?:that |it )?)?(?:fully )?refunded(?: back)?(?: to you)? (?:as soon as|when|once) you (?:arrive(?: at the clinic)?|come in|attend|show up)\b/i.exec(
      text,
    );
  const asked =
    /\bi (?:still )?(?:don't|do not) understand why you need a deposit\b/i.exec(
      text,
    );
  const phone =
    /\bi (?:don't|do not) know if i'm comfortable(?: enough)? to give that over the phone\b/i.exec(
      text,
    );
  const link =
    /\b(?:is the link working|has that link come through to you)\b/i.exec(text);
  const budget =
    /\b(?:(?:it|that)(?:'s| is) )?(?:(?:way|definitely|well) )?out of (?:the|my) budget\b/i.exec(
      text,
    );
  const evidence = { ...d.evidence };
  if (
    purpose &&
    refund &&
    purpose.index < refund.index &&
    refund.index - purpose.index < 200
  ) {
    const both = text.slice(purpose.index, refund.index + refund[0].length);
    evidence.hold =
      /^(?:just )?to secure your (?:appointment|spot|booking)[, .]+(?:and then )?(?:you(?:'ll| will)? get (?:that |it )?)?(?:fully )?refunded(?: back)?(?: to you)? (?:as soon as|when|once) you (?:arrive(?: at the clinic)?|come in|attend|show up)$/i.test(
        both,
      )
        ? both
        : refund[0];
  }
  const review = { ...d, evidence };
  if (d.issue === "Declined") return review;
  if (
    asked &&
    refund &&
    purpose &&
    refund.index < asked.index &&
    purpose.index < asked.index
  ) {
    return {
      ...review,
      stage: 9,
      issue: "Deposit concern",
      action: "Check understanding",
      quote: refund[0],
      reply: asked[0],
      observed:
        "The reason for the hold and the refund came up before the caller questioned the deposit.",
      keep: "Explain what the deposit holds and when it comes back.",
      change:
        "Pause and find out which part of the deposit still feels unclear.",
      line: "Is it why we hold it, when it comes back, or how you’d pay?",
      check: "Listen for a clear answer before moving on. Respect a no.",
    };
  }
  if (phone && link && link.index > phone.index) {
    return {
      ...review,
      issue: "Deposit concern",
      stage: 9,
      action: "Respect a boundary",
      quote: phone[0],
      reply: link[0],
      observed:
        "The caller was hesitant about paying by phone. The rep checked whether the link came through.",
      keep: "Offer the secure link and check that it works.",
      change:
        "If the person is driving, stop the payment discussion. Agree a safe time to finish.",
      line: "Let’s leave it until you’re parked. When would suit you for a quick call?",
      check:
        "Confirm the agreed time, then check the callback history and payment status separately.",
    };
  }
  if (
    budget &&
    d.issue === "Cost concern" &&
    !d.barrier &&
    d.action !== "Respect a boundary"
  ) {
    return {
      ...review,
      issue: "Cost concern",
      action: "Clarify cost",
      quote: budget[0],
      reply: "",
      observed:
        "The price was described as outside the budget. The reason for that limit is unconfirmed.",
      change:
        "With permission, separate total cost from cash flow before discussing alternatives.",
      line: "Can I check whether it’s the total cost or paying it all at once?",
      check:
        "Listen for the actual constraint. Leave it there if they decline.",
    };
  }
  if (
    d.action === "Check the recording" &&
    /\bpayment plan\b/i.test(text) &&
    /\b(?:might not|may not|probably not) be eligible for finance\b/i.test(
      d.quote,
    )
  ) {
    return {
      ...review,
      stage: 8,
      issue: "Cost concern",
      observed:
        "A payment plan came up. The finance check sounded uncertain. Neither a final decision nor the other options are confirmed.",
      change:
        "Check the actual finance outcome before discussing alternatives. See the funding check below.",
      line: "Would you like to check what that result means before we go any further?",
      check:
        "Separate a preliminary indication from a confirmed outcome. Respect a refusal.",
    };
  }
  return review;
}
