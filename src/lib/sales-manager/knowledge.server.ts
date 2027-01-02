import { sections } from "../hair-lessons.server";
import { OBJECTIONS } from "../hair-objections";
import { READ_ALONG_SECTIONS } from "@/legal/lib/training/read-along";
import {
  SALES_BEATS,
  SPECIALIST_RULE,
  QUALIFYING_RULE,
  OBJECTION_LOOP,
  trainingPlayText,
  trainingPriceText,
  objectionCardNote,
} from "@/legal/lib/training/sales-framework";
import {
  OBJECTION_CARDS,
  DISCOVERY,
  OPENING,
  MUST_DOS,
  PRICE_JOURNEY,
  AMPLIFY,
  COMMITMENT,
  AUDIOBOOK,
  ELIGIBILITY_QUESTIONS,
} from "@/legal/lib/sales-script";
import type { Team } from "./model";

export type HairStage = {
  stage_no: number;
  name: string;
  job: string;
  moves: unknown;
  move_on: string | null;
  never_do: string | null;
  say_text: string | null;
  gun_tell: string | null;
  notes: string | null;
};
const words = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .match(/[a-z]{4,}/g)
      ?.filter(
        (w) =>
          ![
            "what",
            "which",
            "when",
            "where",
            "that",
            "their",
            "about",
            "should",
            "they",
            "said",
            "this",
            "would",
            "from",
            "with",
            "tell",
            "these",
            "your",
            "last",
            "month",
            "week",
            "hair",
            "legal",
            "nina",
            "show",
            "calls",
            "leads",
          ].includes(w),
      ) ?? [],
  );
// Reuse the same teaching material and current objection cards as the call
// screen. Keep held wording out of examples and only retrieve relevant lessons.
export function handbook(biz: Team, q: string, hair: HairStage[] = []) {
  const terms = words(q);
  const rank = (text: string) =>
    Array.from(words(text)).filter((w) => terms.has(w)).length;
  const legal = biz === "legal";
  const chapters = legal
    ? READ_ALONG_SECTIONS.map((x) => ({ title: x.title, body: x.paragraphs }))
    : sections.map((x) => ({ title: x.heading, body: x.body }));
  const lessons = chapters
    .flatMap((x) =>
      x.body.map((body) => ({
        section: x.title,
        body,
        score: 3 * rank(x.title) + rank(body),
      })),
    )
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map(({ section, body }) => ({
      section,
      body: legal ? trainingPriceText(trainingPlayText(body)) : body,
    }));
  const script = legal
    ? [
        ["Opening", OPENING],
        ["Discovery and conflict check", DISCOVERY],
        ["Summarise", AMPLIFY],
        ["Picture the change", AUDIOBOOK],
        ["Commitment", COMMITMENT],
        [
          "Price and specialist value",
          PRICE_JOURNEY.map((x) => trainingPriceText(x.text)),
        ],
        ["Funding", ELIGIBILITY_QUESTIONS],
        ["Booking", MUST_DOS],
      ]
        .map(([title, body]) => ({
          title,
          body,
          rank: rank(String(title)) * 6 + rank(JSON.stringify(body)),
        }))
        .sort((a, b) => b.rank - a.rank)
        .filter((s) => s.rank)
        .slice(0, 2)
    : hair
        .filter((x) => x.say_text)
        .map((x) => ({
          title: x.name,
          body: x.say_text,
          rank: rank(x.name) * 6 + rank(x.say_text!),
        }))
        .sort((a, b) => b.rank - a.rank)
        .filter((s) => s.rank)
        .slice(0, 3);
  const plays = legal
    ? OBJECTION_CARDS.map((x) => ({
        title: x.chip,
        response: objectionCardNote(x) ?? x.say.map(trainingPlayText).join(" "),
        avoid: x.never,
      }))
    : OBJECTIONS.map((x) => ({
        title: x.q,
        response: x.a,
        avoid: "Respect a refusal or unsafe time to talk.",
      }));
  const objections = plays
    .map((x) => ({ ...x, rank: 6 * rank(x.title) + rank(x.response) }))
    .sort((a, b) => b.rank - a.rank)
    .slice(
      0,
      /objection|pushback|handle|resistance/i.test(q) ? plays.length : 3,
    );
  return {
    source: legal
      ? "Legal training and call screen"
      : "Hair training and call screen",
    steps: legal
      ? SALES_BEATS.map((x) => ({
          stage: x.name,
          job: x.job,
          moves: x.moves,
          advance: x.moveOn,
          avoid: x.never,
        }))
      : hair.map((x) => ({
          stage: x.name,
          job: x.job,
          moves: x.moves,
          advance: x.move_on,
          avoid: x.never_do,
        })),
    safeguards: legal
      ? [
          QUALIFYING_RULE,
          SPECIALIST_RULE,
          "Never promise confidentiality, safety, a likely property split or funding. Litigation funding is property-only. Check that it is safe to speak before sensitive discovery.",
        ]
      : [
          "Affordability is a reason to rule out a Hair consult only if they failed finance AND lack enough savings to pay. Require evidence of both. Missing or contradictory evidence means unknown. Never infer either condition from a price objection, refusal, or preferred payment option. Clinicians assess candidacy. Finance eligibility and suitability for a consultation are different. Never promise results or funding. A refusal or unsafe time to talk takes priority over an objection response.",
        ],
    objectionLoop: legal
      ? OBJECTION_LOOP
      : "Agree, link back to their reason, and offer the free consultation without pressure.",
    script,
    objections,
    lessons,
    sectionCount: chapters.length,
    objectionCount: plays.length,
  };
}
