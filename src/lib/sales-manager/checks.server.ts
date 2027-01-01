// Runs behind the same owner gate as the board. No database, messages or saved training.
import { canReview } from "../sales-director/evidence";
import { score } from "./audit.server";
import { buildReport } from "./insights.server";
import { enrich } from "./process.server";
import { answerLocal, interpret } from "./conversation";
import {
  conversion,
  holdRate,
  teamName,
  type Card,
  type Lead,
  type Call,
  type Data,
} from "./model";

export function checkReport(live: Card) {
  const biz = live.biz,
    now = Date.parse("2026-12-31T09:00:00Z"),
    day = 86400000;
  const lead = (key: number, paid: number | null = null): Lead => ({
    key,
    id: String(key),
    name: "Fixture",
    created: now - 45 * day,
    kind: "new",
    test: false,
    paid,
    booked: paid,
    owner: paid ? "Nina" : null,
    status: "",
    due: null,
  });
  const call = (key: number, ts = now - 2 * day): Call => ({
    key,
    id: "c" + key,
    lead: key,
    rep: "Nina",
    repId: "r",
    ts,
    seconds: 120,
    out: true,
    status: "completed",
    child: false,
    recorded: true,
    cue: "hello hi yeah good sure",
    outcome: "",
    intro: true,
    dialogue: true,
    machine: false,
    screen: false,
    stages: [],
    turns: [],
  });
  const sample: Data = { calls: [], leads: [], queue: true, warnings: [] };
  for (let i = 1; i <= 30; i++) {
    const ts = now - (45 - i) * day,
      win = i % 2 === 0;
    const c = call(i, ts);
    if (!win) c.rep = "Bec";
    enrich(
      c,
      win
        ? "[30.0–35.0] Speaker Unknown: Tell me more. I'm at work."
        : "[40.0–44.0] Speaker Unknown: How can I help? I'm at work.",
    );
    sample.calls.push(c);
    sample.leads.push(lead(i, win ? ts + 5000 : null));
  }
  const h = score(biz, sample),
    result = buildReport(h, now)[90];
  const q = "Why is Nina converting better than Bec?";
  const coaching = answerLocal(result, q, [], interpret(result, q, now), false);
  const corrected = buildReport(h, now, [
    interpret(result, "No because I want to check the opening", now),
  ])[90];
  const follow = score(biz, {
    calls: [1, 2, 3, 4, 5].map((k) => ({
      ...call(k, now - (6 - k) * day),
      readable: true,
      stages: ["depth"],
    })),
    leads: [lead(1), lead(2), lead(3), lead(4), lead(5, now - 9999)],
    queue: true,
    warnings: [],
  });
  const review = { skill: "Discovery", repId: "r", at: now - 10 };
  follow.reviews = [
    { ...review, action: "coached", callId: "c1", at: now - 3.5 * day },
    { ...review, action: "missed", callId: "c4" },
    { ...review, action: "missed", callId: "c5" },
  ];
  const checkpoint = buildReport(follow, now)[30].reps[0]?.checkpoint;
  const blocked = call(3);
  enrich(blocked, "Please stop calling me");
  const exceptions = buildReport(
    score(biz, {
      calls: [
        call(1),
        { ...call(2), stages: ["commitment", "booking"] },
        blocked,
        call(4),
      ],
      leads: [
        { ...lead(1, now - day), status: "did_not_qualify" },
        { ...lead(2), status: "did_not_qualify" },
        { ...lead(3), due: now - day },
        { ...lead(4), due: now - day },
      ],
      queue: true,
      warnings: [],
    }),
    now,
  )[7];
  const prompt =
    "What follow-up question could I ask to dig deeper in discovery?";
  const discovery = answerLocal(
    live,
    prompt,
    [],
    interpret(live, prompt, now),
    false,
  );
  const checks = {
    process:
      sample.calls[1].stages.includes("depth") &&
      !sample.calls[0].stages.includes("depth"),
    performance:
      result.won === 15 &&
      result.held === 30 &&
      conversion(result) === "50%" &&
      holdRate(result) === "100%" &&
      live.won <= live.held &&
      live.uncertain <= live.held && live.held <= live.answers,
    diagnosis: result.reasons?.some(
      (x) => x.label === "Timing" && x.count === 15,
    ),
    coaching:
      coaching?.includes("Deeper discovery") &&
      result.study?.hit === 5 &&
      discovery?.includes("?") &&
      !/Peter|paid leads/i.test(discovery),
    accountability: checkpoint?.repeated && checkpoint.missed === 2,
    quality:
      exceptions.alerts.some((a) => a.serious) &&
      exceptions.alerts.some((a) => !a.serious),
    improvement:
      result.study?.validated &&
      corrected.priority.key === "opening" &&
      corrected.won === result.won,
    intervention:
      exceptions.recover.length === 1 &&
      exceptions.recover[0].caseId === "4" &&
      exceptions.recover[0].reason === "Missed callback",
  };
  const failed = Object.entries(checks)
    .filter(([, ok]) => !ok)
    .map(([k]) => k);
  const gate =
    !canReview("another-user", "admin") &&
    !canReview("another-user", "rep") &&
    !canReview(null, null);
  return [
    teamName(biz) + " · " + live.days + " days",
    "Live report · " +
      live.paid +
      " paid, " +
      live.won +
      " converted, " +
      live.held +
      " held, " +
      live.uncertain +
      " timed by duration, " +
      live.answers +
      " answers. " +
      (live.coverage?.readable ?? 0) +
      " readable, " +
      (live.reasons?.[0]?.label ?? "no leading reason") +
      ", " +
      live.alerts.length +
      " alerts, " +
      live.recover.length +
      " recoverable, " +
      live.reps.filter((r) => r.checkpoint).length +
      " coaching checkpoints. " +
      (live.study ? "Repeated pattern found." : "No confirmed pattern.") +
      " " +
      live.warnings.join(" "),
    "Isolated scenarios · " +
      (failed.length ? "Check " + failed.join(", ") : "8/8 passed") +
      ". Other accounts " +
      (gate ? "excluded" : "check failed") +
      " by the owner rule. No changes saved.",
  ].join("\n");
}
