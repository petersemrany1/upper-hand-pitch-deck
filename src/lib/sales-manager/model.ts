export const teams = ["hair", "legal"] as const;
export type Team = (typeof teams)[number];
export const windows = [7, 30, 90] as const;
export type Days = number;
export type Stage =
  | "opening"
  | "discovery"
  | "depth"
  | "reflection"
  | "education"
  | "future"
  | "commitment"
  | "consult"
  | "funding"
  | "booking"
  | "callback";
export const stages: Record<Stage, string> = {
  opening: "Opening",
  discovery: "Why now",
  depth: "Deeper discovery",
  reflection: "Summarising",
  education: "Explaining options",
  future: "What the caller wants to change",
  commitment: "Readiness to book",
  consult: "Consultation value",
  funding: "Funding",
  booking: "Booking",
  callback: "Follow-up",
};
export type Focus =
  | Stage
  | "hold"
  | "conversion"
  | "data"
  | "quiet"
  | "qualification";
export type Totals = {
  paid: number;
  won: number;
  answers: number;
  held: number;
  uncertain: number;
  dials: number;
  reached: number;
  dialled: number;
  contacted: number;
  calledWins: number;
  estimated: number;
};
export type Recovery = {
  caseId: string;
  name: string;
  rep: string;
  reason: string;
  due: string;
  attempted: boolean;
  action: string;
  at: number;
};
export type Checkpoint = {
  skill: string;
  since: string;
  verified: number;
  applied: number;
  missed: number;
  repeated: boolean;
  observed: number;
  readable: number;
  before: Totals;
  after: Totals;
};
export type Review = {
  callId: string;
  at: number;
  skill: string;
  action: "coached" | "applied" | "missed" | "no_opportunity" | "unclear";
  repId: string;
};
export type Signal = { stage: Stage; observed: number; reviewed: number };
export type Reason = { label: string; count: number; next: string };
export type Study = {
  stage: Stage;
  paid: number;
  hit: number;
  lost: number;
  miss: number;
  validated: boolean;
};
export type RepReview = {
  repeatedSignals?: {
    stage: Stage;
    earlier: { hit: number; paid: number; miss: number; lost: number };
    later: { hit: number; paid: number; miss: number; lost: number };
  }[];
  working: string;
  gap: string;
  next: string;
  booked: number;
  unbooked: number;
  stage?: Stage;
  match?: Match;
};
export type RepStats = Totals & {
  review?: RepReview;
  checkpoint?: Checkpoint;
  process?: Signal[];
  reasons?: Reason[];
  rep: string;
  recoveries: number;
  recovered: number;
  skills: { stage: Stage; observed: number; reviewed: number }[];
  trend: {
    days: Days;
    paid: number;
    won: number;
    held: number;
    uncertain: number;
  }[];
};
export type Sound = {
  rep: string;
  callId: string;
  start: number | null;
  end: number | null;
  topic: string;
};
export type Match = { loss: Sound; win: Sound; count: number };
export type Priority = {
  key: Focus;
  headline: string;
  detail: string;
  action: string;
  support: string;
  match?: Match;
};
export type Card = Totals & {
  biz: Team;
  from: string;
  through: string;
  lastDay: string | null;
  days: Days;
  incoming: number;
  fromIncoming: number;
  fresh: number;
  fromFresh: number;
  unassigned: number;
  warnings: string[];
  weeks?: {
    through: string;
    paid: number;
    won: number;
    held: number;
    uncertain: number;
    answers: number;
  }[];
  reps: RepStats[];
  priority: Priority;
  process?: Signal[];
  reasons?: Reason[];
  study?: Study;
  coverage?: { readable: number; total: number };
  show?: { attended: number; resolved: number };
  quality?: { checked: number; unverified: number };
  recover: Recovery[];
  verifiedQueue: boolean;
  alerts: { title: string; detail: string; serious: boolean }[];
};
export type CallRates = Pick<
  Card,
  "answers" | "held" | "won" | "from" | "through"
>;
export type Board = {
  notices?: string[];
  hasRepReviews?: boolean;
  calendar?: Record<Team, Record<string, Card>>;
  version?: number;
  asOf: number;
  reports: Record<Team, Record<Days, Card>>;
};
export type EvidenceCall = {
  ad?: string;
  previousDials?: number;
  previousAnswers?: number;
  callId: string;
  rep: string;
  date: string;
  outcome: string;
  age: string;
  seconds: number;
  excerpt: string;
  audio: boolean;
};
export type ChatTurn = { text: string; answer: string; refs: string[] };
export type Message = {
  model?: string;
  math?: string[];
  evidence?: EvidenceCall[];
  text: string;
  answer: string;
  at: number;
  focus: Focus;
};
export const teamName = (b: Team) => (b === "hair" ? "Hair" : "Legal");
export function pct(n: number, d: number) {
  return d ? ((n * 100) / d).toFixed(1).replace(/\.0$/, "") + "%" : "—";
}
export const conversion = (t: Pick<Totals, "won" | "held">) =>
  pct(t.won, t.held);
export const holdRate = (t: Pick<Totals, "held" | "answers">) =>
  pct(t.held, t.answers);
export function shortDate(day: string) {
  return new Date(day + "T12:00Z").toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}
export const goal = { hold: 85, conversion: 56 } as const;
export const targetBookings = (conversations: number) =>
  Math.ceil((conversations * goal.conversion) / 100);
export const refreshAge = 15 * 60_000;
export type Turn = {
  who: "rep" | "caller";
  at: number;
  end: number;
  stage?: Stage;
  prompt?: boolean;
};
export type Lead = {
  key: number;
  created: number;
  kind: string;
  test: boolean;
  paid: number | null;
  booked: number | null;
  owner: string | null;
  status: string;
  due: number | null;
  name: string;
  id: string;
  fit?: "passed" | "failed" | "unknown";
  fitReason?: string;
  qualityNote?: string;
  show?: "attended" | "no_show";
  blocked?: boolean;
  noContact?: boolean;
};
export type Call = {
  key: number;
  id: string;
  lead: number;
  rep: string;
  ts: number;
  out: boolean;
  seconds: number;
  status: string;
  outcome: string;
  child: boolean;
  recorded: boolean;
  cue: string;
  screen: boolean;
  machine: boolean;
  dialogue: boolean;
  intro: boolean;
  humanStart?: number;
  stages: Stage[];
  turns: Turn[];
  anchors?: Partial<Record<Stage, number>>;
  obstacle?: string;
  promisedDay?: string;
  safeAudio?: boolean;
  readable?: boolean;
  repId?: string;
  revision?: string;
  requestStop?: boolean;
  conflict?: boolean;
  price?: boolean;
};
export type Data = {
  calls: Call[];
  leads: Lead[];
  warnings: string[];
  queue: boolean;
};
export type Scored = Call & {
  answered: boolean;
  fallback: boolean;
  held: boolean;
  timedByDuration: boolean;
  won: boolean;
};
export type BusinessHistory = {
  unknownCalls?: number[];
  biz: Team;
  rows: Scored[];
  reviews?: Review[];
  leads: Lead[];
  warnings: string[];
  queue: boolean;
};
export type Correction = {
  context?: string;
  biz: Team;
  rep?: string;
  focus: Focus;
  at: number;
  target: Stage | null;
  scope: "case" | "pattern" | "question";
  caseId?: string;
};
