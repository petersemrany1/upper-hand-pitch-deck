import { redact } from "./redact.server";
import type { PaidMoment } from "./diagnosis";
import type { Example, Practice } from "./daily";
import type { Rep } from "./evidence";

// Select whole questions from the original transcript only. Reject a sentence
// if anything would have to be masked, including the customer's name.
export function paidQuestions(text: string, names: string[]) {
  const out = new Map<string, string>();
  for (const line of text.split(/(?<=[.!?])\s+|\n+/)) {
    if (
      line.length > 145 ||
      line.length < 24 ||
      !line.endsWith("?") ||
      /\[|\]|\d|\$|@|\b(?:super|card|account|details|guarantee|promise|citizen|insurance|income|medical|surgery)\b/i.test(
        line,
      ) ||
      redact(line, names) !== line
    )
      continue;
    const why =
      /(?:what(?:'s| has)?|why).{0,36}(?:looking into|look into|researching|look at|prompted).{0,25}(?:now|today|this stage|moment)/i.test(
        line,
      );
    const skill =
      why && /payment plan|upfront|budget/i.test(line)
        ? "priceWhy"
        : why
          ? "whyNow"
          : /(?:how|what).{0,60}(?:photos|social settings|day to day|appearance|wear a hat|styling|feel about)/i.test(
                line,
              )
            ? "impact"
            : /(?:what|which).{0,46}(?:looking for|compare|important to you|hold(?:ing)? you back|hoping to|result)/i.test(
                  line,
                )
              ? "choice"
              : "";
    if (skill && !out.has(skill)) out.set(skill, line);
  }
  return [...out].map(([skill, words]) => ({ skill, words }));
}
export function matchQuestion(
  p: Practice | undefined,
  rep: Rep,
  lead: string,
  examples: PaidMoment[],
): Example | undefined {
  if (!p) return;
  const skills =
    p.bucket === "price"
      ? ["priceWhy", "whyNow"]
      : p.bucket === "comparing" || p.bucket === "outcome"
        ? ["choice", "impact"]
        : p.bucket === "value"
          ? ["choice"]
          : [];
  for (const skill of skills) {
    const match = examples.find(
      (x) =>
        x.rep === "Nina" &&
        rep !== "Nina" &&
        x.skill === skill &&
        x.lead !== lead,
    );
    if (match)
      return {
        id: match.id,
        rep: "Nina",
        at: match.at,
        skill,
        words: match.words,
      };
  }
}
