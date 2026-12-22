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
          : /(?:what|which|how).{0,40}(?:question|want|expect|learn|find out|clarify|know|help|hold you back).{0,45}(?:consult|appointment|deposit|specialist)|(?:consult|appointment|deposit).{0,24}(?:make sense|holding you back|work for you|questions)/i.test(
                line,
              )
            ? "consult"
            : /(?:what|which).{0,40}(?:do you|are you|would you|you.re|is most|are the|are important|matters).{0,35}(?:looking for|compare|important to you|hold(?:ing)? you back|hoping to|achieve|like to see|want to see|result\b)/i.test(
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
      ? ["priceWhy"]
      : p.bucket === "comparing" || p.bucket === "outcome"
        ? ["choice"]
        : p.bucket === "value"
          ? ["consult"]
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
