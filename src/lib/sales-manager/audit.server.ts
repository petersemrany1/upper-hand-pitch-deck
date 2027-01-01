import type { Call, Lead, Team, Data, BusinessHistory, Scored } from "./model";

// Same evidence and cutoffs for the two streams. Never infer a person from
// voicemail length or the presence of an audio file.
const screen =
  /record your name|reason for calling|name and reason|stay on the line|screening|why you are calling|please hold/;
const bot =
  /forwarded|diverted|voicemail|voice mail|mailbox|reached|not available|unavailable|unable|take your call|please leave|leave message|no message|message after|at the tone|after the tone|beep|switched off|not connected|phone answer busy|try again|please record|number you|not in service|out of service/;
const intro =
  /hello (?:hi|hey|speaking|hair transplant|legal group|family law|legal team|calling from)|speaking (?:hi|hey)|how are you .+how are you|good morning good morning/;
const replies = (t: string) =>
  new Set(
    t.match(
      /\b(?:yeah|yep|yes|okay|ok|sure|mate|alright|speaking|good|sorry|nah|who is this|not interested|no worries|work|driving|tomorrow|call me back|call you back|can you|can i|bye)\b/g,
    ),
  ).size;
const misses = new Set([
  "no-answer",
  "no_answer",
  "failed",
  "busy",
  "canceled",
  "cancelled",
  "blocked",
  "missed",
  "voicemail",
]);
const inactive = new Set([
  "queued",
  "initiated",
  "ringing",
  "in-progress",
  "pending",
  "skipped",
]);
export function classify(c: Call) {
  if (misses.has(c.status)) return "miss";
  if (c.status !== "completed" || (!c.out && !c.child && !c.rep && !c.seconds))
    return "unknown";
  const t = c.cue;
  if (screen.test(t) || (c.screen && t.search(intro) !== 0)) {
    const tail = (
      t.includes("stay on the line")
        ? t.split("stay on the line").at(-1)!
        : t.replace(
            /^.*?(?:see if available|see if|reason for calling|record your name|please hold)/,
            "",
          )
    ).trim();
    const n = replies(tail);
    return /hello (?:speaking|hey|hi)|how are you|who is this|call me back|not interested|can you hear|can i call/.test(
      tail,
    ) ||
      (tail.includes("hello") && n >= 2) ||
      (n >= 3 && !bot.test(tail))
      ? "handover"
      : "screen";
  }
  const n = replies(t),
    human =
      (n >= 3 && (c.seconds >= 15 || c.dialogue || c.intro)) ||
      (c.dialogue &&
        c.intro &&
        (intro.test(t) ||
          n > 0 ||
          ["not_interested", "callback_scheduled"].includes(c.outcome)));
  if (c.machine || bot.test(t)) {
    if (
      !human ||
      (/leave message after the tone|please record message/.test(t) && n < 3)
    )
      return "machine";
    if (/^(?:forwarded|voicemail|voice mail)/.test(t) && intro.test(t))
      return "handover";
  }
  return human || (c.dialogue && intro.test(t)) ? "human" : "fallback";
}
const spans = (c: Call, at: number) =>
  c.ts <= at && at <= c.ts + c.seconds * 1000;
export const sold = (l: Lead) => l.booked != null && l.paid != null;
export function score(biz: Team, data: Data): BusinessHistory {
  const leads = data.leads.filter((l) => !l.test).map((l) => ({ ...l })),
    byLead = new Map(leads.map((l) => [l.key, l]));
  const rows: Scored[] = [],
    seen = new Set<string>(),
    talks = new Map<number, Scored[]>();
  const unknownCalls: number[] = [];
  for (const c of [...data.calls].sort(
    (a, b) => a.ts - b.ts || a.key - b.key,
  )) {
    const l = byLead.get(c.lead);
    if (!l || inactive.has(c.status) || seen.has(c.id)) continue;
    seen.add(c.id);
    if (sold(l) && c.ts > Math.max(l.booked!, l.paid!)) continue;
    const kind = classify(c);
    if (kind === "unknown") {
      unknownCalls.push(c.ts);
      continue;
    }
    const during =
      !!l.paid && sold(l) && !!c.rep && l.owner === c.rep && spans(c, l.paid);
    const answered =
      kind === "human" ||
      kind === "handover" ||
      (kind === "fallback" &&
        (c.seconds >= 15 || c.outcome === "connected" || during));
    const fallback =
      kind === "fallback" &&
      !(during && c.seconds < 15 && c.outcome !== "connected");
    // A screening system alone is not an answer. After a verified handover,
    // prefer the actual pickup time. Use recorded duration if it is absent.
    const start =
      kind === "handover" &&
      c.humanStart != null &&
      c.humanStart > 0 &&
      c.humanStart <= c.seconds
        ? c.humanStart
        : 0;
    const held = answered && c.seconds - start >= 120;
    const timedByDuration = held && kind === "handover" && start === 0;
    const record = {
      ...c,
      answered,
      fallback,
      held,
      timedByDuration,
      won: false,
    };
    rows.push(record);
    if (answered) {
      if (!talks.has(c.lead)) talks.set(c.lead, []);
      talks.get(c.lead)!.push(record);
    }
  }
  for (const l of leads) {
    if (!sold(l)) continue;
    const list = talks.get(l.key) ?? [];
    if (!l.owner) {
      const during = list.filter(
        (c) => !!c.rep && !c.fallback && spans(c, l.paid!),
      );
      if (during.length === 1) l.owner = during[0].rep;
    }
    if (!l.owner) continue;
    const mine = list.filter((c) => c.rep === l.owner).reverse();
    const winner =
      mine.find((c) => spans(c, l.paid!)) ??
      mine.find((c) => c.outcome === "booked_deposit_paid") ??
      mine.find((c) => spans(c, l.booked!)) ??
      mine.find((c) => c.ts <= l.paid! && c.seconds >= 120);
    if (winner) {
      winner.won = true;
      winner.held = true;
      winner.timedByDuration = false;
    }
  }
  const warnings = [...data.warnings];
  return { biz, leads, rows, warnings, queue: data.queue, unknownCalls };
}

// Both the database and the private replay return the same packets. Numeric
// row keys are local to the export. Database identifiers stay server-side.
export type Packet = {
  biz: Team;
  part: "call" | "lead" | "totals";
  batch: number;
  qty: number;
  packet: string;
};
export function unpack(
  source: Packet[],
  biz: Team,
  start: number,
  end: number,
  times: Record<string, number[]> = {},
): Data {
  const leads: Lead[] = [],
    calls: Call[] = [],
    warnings: string[] = [];
  const blocks = new Set<string>(),
    unique = new Set<number>();
  let size: number[] | undefined,
    rows = 0,
    payments = 0,
    queue = false;
  for (const p of source.filter((p) => p.biz === biz)) {
    const block = p.part + p.batch;
    if (blocks.has(block)) throw Error("Duplicate packet");
    blocks.add(block);
    const a = JSON.parse(p.packet);
    if (p.part === "totals") {
      if (size || a.length !== 3) throw Error("Bad controls");
      size = a;
      continue;
    }
    if (!Array.isArray(a) || a.length !== +p.qty || !a.length || a.length > 80)
      throw Error("Incomplete packet");
    for (const x of a) {
      if (Math.floor((x[0] - 1) / 80) !== +p.batch) throw Error("Wrong packet");
      if (p.part === "lead") {
        const [key, created, kind, test, , paid, ap, proof, extra] = x;
        if (unique.has(key) || created >= end || paid >= end)
          throw Error("Ambiguous lead or appointment");
        unique.add(key);
        if (paid != null && paid >= start) payments++;
        const [
          stamp,
          earned,
          ,
          actor,
          verified,
          positive,
          ref,
          copies,
          matches,
        ] = proof;
        const [booked, rep, payment, amount] = ap[0] ?? [];
        const valid = positive && ref && copies === 1;
        const linked =
          booked &&
          ap.length === 1 &&
          (paid < start || (valid && payment && amount && matches === 1));
        const historical =
          !ap.length &&
          valid &&
          matches === 0 &&
          stamp &&
          earned &&
          stamp < end &&
          earned < end;
        if (extra?.id) queue = true;
        leads.push({
          key,
          created,
          kind,
          test: !!test,
          paid,
          booked: linked ? booked : historical ? stamp : null,
          owner: linked ? rep : historical && verified ? actor : null,
          status: extra?.status ?? "",
          id: extra?.id ?? String(key),
          name: extra?.name ?? "",
          due: extra?.due ?? null,
          blocked: !!paid && !linked && !historical,
          noContact: extra?.stop === true,
          show: ["show", "showed", "proceeded", "signed"].includes(
            extra?.outcome,
          )
            ? "attended"
            : ["no_show", "noshow"].includes(extra?.outcome)
              ? "no_show"
              : undefined,
          qualityNote:
            extra?.conflict === true
              ? "There’s an unresolved conflict flag. Verify it with the firm."
              : undefined,
          fit:
            extra?.review === "qualify"
              ? "passed"
              : extra?.review === "exclude" || extra?.disqualified
                ? "failed"
                : "unknown",
          fitReason:
            extra?.review === "qualify"
              ? "Previously marked qualified"
              : extra?.review === "exclude"
                ? "Previously excluded"
                : "Appointment marked disqualified",
        });
      } else if (p.part === "call") {
        const [
          key,
          lead,
          rep,
          ts,
          dir,
          status,
          outcome,
          d,
          s,
          child,
          recorded,
          att,
          clinic,
          copies,
          ,
          cue,
          screen,
          machine,
          dialogue,
          intro,
          ,
          id,
          repId,
          revision,
        ] = x;
        rows++;
        if (ts < start || ts >= end || copies < 1)
          throw Error("Call outside snapshot");
        if (
          att ||
          !lead ||
          !["inbound", "outbound"].includes(dir) ||
          inactive.has(status)
        )
          continue;
        if (copies !== 1 && !(status === "missed" && dir === "inbound"))
          throw Error("Duplicated call reference");
        const offset = times[key];
        if (offset && (offset[0] !== ts || offset[1] !== (d ?? s ?? 0)))
          throw Error("Pickup evidence mismatch");
        calls.push({
          key,
          lead,
          id: id ?? String(key),
          rep: rep ?? "",
          repId,
          revision,
          ts,
          out: dir === "outbound",
          status,
          seconds: d ?? s ?? 0,
          outcome: outcome ?? "",
          child: !!child,
          recorded: !!recorded,
          cue: cue ?? "",
          screen,
          machine,
          dialogue,
          intro,
          humanStart: offset?.[2],
          stages: [],
          turns: [],
        });
      } else throw Error("Unknown packet type");
    }
  }
  if (
    !size ||
    rows !== size[0] ||
    leads.length !== size[1] ||
    payments !== size[2] ||
    calls.some((c) => !unique.has(c.lead))
  )
    throw Error("Partial snapshot");
  return { leads, calls, warnings, queue };
}

// The reporting RPC suffixes duplicate first names with #1, #2, etc.
// Never use a suffix or the shared first name to identify the call reviewer.
export async function linkReviewNames(
  source: Data,
  biz: Team,
  resolve: (
    biz: Team,
    name: import("../sales-director/evidence").Rep,
  ) => Promise<string>,
) {
  for (const name of ["Bec", "Nina", "Peter"] as const) {
    const candidates = source.calls.filter((c) =>
      c.rep.startsWith(name + " #"),
    );
    if (
      !candidates.length ||
      source.calls.some((c) => c.rep === name) ||
      source.leads.some((l) => l.owner === name)
    )
      continue;
    const id = await resolve(biz, name).catch(() => null);
    if (!id) continue;
    const aliases = new Set(
      candidates.filter((c) => c.repId === id).map((c) => c.rep),
    );
    if (aliases.size !== 1) continue;
    const [label] = aliases;
    if (candidates.some((c) => c.rep === label && c.repId !== id)) continue;
    for (const c of candidates) if (c.rep === label) c.rep = name;
    for (const l of source.leads) if (l.owner === label) l.owner = name;
  }
}
